import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getAuthenticatedUserId } from "@/lib/auth-scope";
import { buildFundSignalResult } from "@/lib/fund-signal-engine";
import { householdChecks, periodReturn, type ReviewFund } from "@/lib/household-review";
import { isHouseholdAssetUpdateDue } from "@/lib/household-assets";
import { beijingDay } from "@/lib/workday";

const DEFAULT_ALLOCATION: Record<string, number> = { EQUITY: 40, FIXED_INCOME: 30, GOLD: 10, CASH_FLOW: 20, OTHER: 0 };
const CASH_PLATFORMS = new Set(["YUEBAO", "PERSONAL_PENSION"]);
const SNAPSHOT_STALE_DAYS = 20;

const addDays = (day: string, days: number) => beijingDay(new Date(new Date(`${day}T00:00:00+08:00`).getTime() + days * 86400000));

function holdingNames(metadataJson: string | null): string[] {
  try {
    const parsed = metadataJson ? JSON.parse(metadataJson) as { holdings?: Array<{ name?: string }> } : {};
    return (parsed.holdings ?? []).map((item) => item.name?.trim()).filter((name): name is string => !!name).slice(0, 10);
  } catch {
    return [];
  }
}

// GET - 家庭体检：多区间资金加权收益 + 风险体检清单
export async function GET() {
  const userId = await getAuthenticatedUserId();
  if (!userId) return NextResponse.json({ error: "未登录" }, { status: 401 });
  try {
    const today = beijingDay(new Date());
    const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
    const periodStarts = {
      week: addDays(today, -((weekday + 6) % 7)),
      month: `${today.slice(0, 7)}-01`,
      year: `${today.slice(0, 4)}-01-01`,
      "1y": addDays(today, -365),
      "3y": addDays(today, -3 * 365),
    };
    // 每个区间只需要期初前最后一个净值：只取各期初前 20 天和最近 20 天的净值，避免加载数万行历史
    const navWindows = [...Object.values(periodStarts), addDays(today, 1)].map((start) => ({ date: { gte: addDays(start, -20), lt: start } }));
    const [signalResult, policy, directions, assets] = await Promise.all([
      buildFundSignalResult(userId),
      prisma.householdAssetPolicy.findUnique({ where: { userId } }),
      prisma.investmentDirection.findMany({
        where: { userId },
        select: {
          id: true, name: true, householdMember: { select: { name: true } },
          funds: {
            select: {
              id: true, code: true, name: true, latestNetWorth: true, metadataJson: true,
              transactions: { orderBy: [{ date: "asc" }, { id: "asc" }], select: { type: true, date: true, amount: true, shares: true, price: true, fee: true, dividendReinvest: true } },
              netWorthHistory: { where: { OR: navWindows }, orderBy: { date: "asc" }, select: { date: true, netWorth: true } },
            },
          },
        },
      }),
      prisma.householdAsset.findMany({
        where: { userId },
        select: { name: true, platform: true, balance: true, asOfDate: true, strategyAccount: { select: { holdings: { orderBy: { asOfDate: "desc" }, take: 1, select: { asOfDate: true } } } } },
      }),
    ]);

    /* ---------- 多区间收益 ---------- */
    const reviewFunds = directions.flatMap((direction) => direction.funds.map((fund) => ({
      directionId: direction.id,
      directionName: direction.name,
      member: direction.householdMember?.name ?? "家庭共有",
      fund: {
        fundId: fund.id,
        transactions: fund.transactions.map((tx) => ({ type: tx.type, date: beijingDay(tx.date), amount: Number(tx.amount), shares: Number(tx.shares), price: Number(tx.price), fee: Number(tx.fee), dividendReinvest: tx.dividendReinvest })),
        navs: fund.netWorthHistory.map((row) => ({ date: row.date, nav: Number(row.netWorth) })),
        endNav: fund.latestNetWorth !== null ? Number(fund.latestNetWorth) : fund.netWorthHistory.at(-1) ? Number(fund.netWorthHistory.at(-1)!.netWorth) : null,
      } satisfies ReviewFund,
      lastNavDate: fund.netWorthHistory.at(-1)?.date ?? null,
    }))).filter((item) => item.fund.transactions.length > 0);

    const lastTradeDay = reviewFunds.map((item) => item.lastNavDate).filter((day): day is string => !!day).sort().at(-1) ?? today;
    const periods = [
      { key: "day", label: "最近交易日", from: lastTradeDay as string | null },
      { key: "week", label: "本周", from: periodStarts.week },
      { key: "month", label: "本月", from: periodStarts.month },
      { key: "year", label: "今年", from: periodStarts.year },
      { key: "1y", label: "近 1 年", from: periodStarts["1y"] },
      { key: "3y", label: "近 3 年", from: periodStarts["3y"] },
      { key: "all", label: "开始以来", from: null },
    ];
    const scopeReturns = (funds: ReviewFund[]) => periods.map((period) => ({ key: period.key, label: period.label, from: period.from, ...periodReturn(funds, period.from, today) }));
    const scopes = [
      { key: "household", type: "household", label: "全家（基金方向）", periods: scopeReturns(reviewFunds.map((item) => item.fund)) },
      ...[...new Set(reviewFunds.map((item) => item.member))].map((member) => ({ key: `member-${member}`, type: "member", label: member, periods: scopeReturns(reviewFunds.filter((item) => item.member === member).map((item) => item.fund)) })),
      ...directions.filter((direction) => reviewFunds.some((item) => item.directionId === direction.id)).map((direction) => ({
        key: `direction-${direction.id}`, type: "direction", label: direction.name,
        periods: scopeReturns(reviewFunds.filter((item) => item.directionId === direction.id).map((item) => item.fund)),
      })),
    ];

    /* ---------- 风险体检 ---------- */
    const { signals, household } = signalResult;
    const metadataByFund = new Map(directions.flatMap((direction) => direction.funds.map((fund) => [fund.id, { code: fund.code, metadataJson: fund.metadataJson }] as const)));
    // 同一只基金可能出现在多个投资方向，按基金代码合并后再看集中度和持仓重复
    const fundsByCode = new Map<string, { fundName: string; marketValue: number; holdings: string[] }>();
    for (const signal of signals.filter((item) => item.marketValue > 1)) {
      const meta = metadataByFund.get(signal.fundId);
      const code = meta?.code || String(signal.fundId);
      const row = fundsByCode.get(code) ?? { fundName: signal.fundName, marketValue: 0, holdings: holdingNames(meta?.metadataJson ?? null) };
      row.marketValue += signal.marketValue;
      fundsByCode.set(code, row);
    }
    const directionValues = new Map<string, number>();
    for (const signal of signals) directionValues.set(signal.directionName, (directionValues.get(signal.directionName) ?? 0) + Math.max(0, signal.marketValue));
    const accounts = [
      ...[...directionValues.entries()].filter(([, value]) => value > 1).map(([name, value]) => ({ name, value })),
      ...assets.filter((asset) => !CASH_PLATFORMS.has(asset.platform) && Number(asset.balance) > 0).map((asset) => ({ name: asset.name, value: Number(asset.balance) })),
    ];
    const now = new Date();
    const staleSnapshots = assets.flatMap((asset) => {
      const asOf = asset.strategyAccount?.holdings[0]?.asOfDate;
      if (!asOf || Number(asset.balance) <= 0) return [];
      const days = Math.floor((now.getTime() - asOf.getTime()) / 86400000);
      return days > SNAPSHOT_STALE_DAYS ? [{ name: asset.name, asOf: beijingDay(asOf), days }] : [];
    });
    const targets = { ...DEFAULT_ALLOCATION, ...(policy ? JSON.parse(policy.targetAllocationJson) as Record<string, number> : {}) };
    const checks = householdChecks({
      householdTotal: household.combinedValue,
      rows: household.rows,
      targets,
      bandPercent: Number(policy?.rebalanceBandPercent ?? 5),
      emergencyCashAmount: Number(policy?.emergencyCashAmount ?? 0),
      liquidCash: household.liquidCashValue,
      lockedCash: household.lockedCashValue,
      satellite: household.satellite,
      accounts,
      funds: [...fundsByCode.values()],
      staleNavFunds: signals.filter((item) => item.marketValue > 1 && !item.dataFresh).map((item) => item.fundName),
      staleSnapshots,
      dueAssets: assets.filter((asset) => Number(asset.balance) > 0 && isHouseholdAssetUpdateDue([asset.asOfDate], now)).map((asset) => asset.name),
      pendingSells: signals.filter((item) => item.action === "SELL" && item.actionAmount > 0).map((item) => ({ fundName: item.fundName, signal: item.signal, amount: item.actionAmount })),
      belowStopLine: signals.filter((item) => item.signal === "低于止损线").map((item) => item.fundName),
      heldBySkip: signals.filter((item) => item.signal === "选择持有").map((item) => item.fundName),
      purchaseBlocked: signals.filter((item) => ["申购受限", "申购待核实"].includes(item.signal) && (item.targetPercent ?? 0) > 0).map((item) => item.fundName),
      rebalanceNotes: household.rebalanceNotes,
    });
    const counts = { alert: 0, warn: 0, info: 0, ok: 0 };
    for (const check of checks) counts[check.status] += 1;

    return NextResponse.json({
      generatedAt: new Date().toISOString(),
      today,
      lastTradeDay,
      returns: { scopes, note: "收益只覆盖投资方向里的基金，按资金加权（Modified Dietz）计算；且慢、证券、养老金等外部账户没有逐笔资金进出记录，不计入。期初缺少净值的基金不计入该区间。" },
      checks,
      counts,
      householdTotal: household.combinedValue,
      allocation: { rows: household.rows.map((row) => ({ assetClass: row.assetClass, value: row.value })), targets, liquidCash: household.liquidCashValue },
    });
  } catch (error) {
    console.error("生成家庭体检失败:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "生成家庭体检失败" }, { status: 500 });
  }
}
