import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getAuthenticatedUserId } from "@/lib/auth-scope";
import { toAdjustedHistory } from "@/lib/fund-nav-history";
import { parseRebalanceFunds } from "@/lib/fund-signal-engine";
import { modifiedDietz } from "@/lib/portfolio-health";

const shanghaiDay = (date: Date) => new Date(date.getTime() + 8 * 3600000).toISOString().slice(0, 10);
const DEFAULT_ALLOCATION: Record<string, number> = { EQUITY: 40, FIXED_INCOME: 30, GOLD: 10, CASH_FLOW: 20, OTHER: 0 };
const LABELS: Record<string, string> = { EQUITY: "权益", FIXED_INCOME: "固收", GOLD: "黄金", CASH_FLOW: "现金流", OTHER: "其他" };

// GET - 今年基金方向收益率 vs 按目标比例持有再平衡基金的政策基准
export async function GET() {
  const userId = await getAuthenticatedUserId();
  if (!userId) return NextResponse.json({ error: "未登录" }, { status: 401 });
  const today = shanghaiDay(new Date());
  const yearStart = `${today.slice(0, 4)}-01-01`;
  const navFrom = shanghaiDay(new Date(new Date(`${yearStart}T00:00:00+08:00`).getTime() - 20 * 86400000));
  const [policy, funds] = await Promise.all([
    prisma.householdAssetPolicy.findUnique({ where: { userId } }),
    prisma.fund.findMany({
      where: { direction: { userId } },
      select: {
        id: true, name: true, latestNetWorth: true,
        transactions: { orderBy: [{ date: "asc" }, { id: "asc" }], select: { type: true, date: true, amount: true, shares: true, price: true, fee: true, dividendReinvest: true } },
        netWorthHistory: { where: { date: { gte: navFrom } }, orderBy: { date: "asc" }, select: { date: true, netWorth: true, adjustedNetWorth: true } },
      },
    }),
  ]);

  // 基金方向：资金加权（Modified Dietz）今年收益率
  let startValue = 0;
  let endValue = 0;
  const flows: Array<{ date: string; amount: number }> = [];
  const missingStartNav: string[] = [];
  for (const fund of funds) {
    let shares = 0;
    let startShares = 0;
    for (const tx of fund.transactions) {
      const date = shanghaiDay(tx.date);
      const inYear = date >= yearStart;
      if (tx.type === "BUY") {
        shares += Number(tx.shares);
        if (inYear) flows.push({ date, amount: Number(tx.amount) });
      } else if (tx.type === "SELL") {
        const sold = Math.abs(Number(tx.shares));
        shares -= sold;
        if (inYear) flows.push({ date, amount: -(sold * Number(tx.price) - Number(tx.fee)) });
      } else if (tx.type === "DIVIDEND") {
        if (tx.dividendReinvest) shares += Number(tx.shares);
        else if (inYear) flows.push({ date, amount: -Number(tx.amount) });
      }
      if (!inYear) startShares = shares;
    }
    if (startShares > 0.001) {
      const startRow = fund.netWorthHistory.filter((row) => row.date < yearStart).at(-1);
      if (startRow) startValue += startShares * Number(startRow.netWorth);
      else missingStartNav.push(fund.name);
    }
    if (shares > 0.001 && fund.latestNetWorth !== null) endValue += shares * Number(fund.latestNetWorth);
  }
  const portfolio = modifiedDietz({ startValue, endValue, flows, startDate: yearStart, endDate: today });

  // 政策基准：按目标比例持有各大类再平衡基金（复权净值），现金按 0 计
  const target = { ...DEFAULT_ALLOCATION, ...(policy ? JSON.parse(policy.targetAllocationJson) as Record<string, number> : {}) };
  const designated = parseRebalanceFunds(policy?.rebalanceFundsJson);
  const classes = Object.keys(LABELS).filter((category) => Number(target[category] || 0) > 0).map((category) => {
    const weight = Number(target[category] || 0);
    if (category === "CASH_FLOW" || category === "OTHER") return { category, label: LABELS[category], weight, fundName: null as string | null, return: 0, assumed: true };
    const fund = funds.find((item) => item.id === designated[category]);
    if (!fund) return { category, label: LABELS[category], weight, fundName: null, return: null as number | null, assumed: false };
    const history = toAdjustedHistory(fund.netWorthHistory);
    const start = history.filter((point) => point.date < yearStart).at(-1);
    const end = history.at(-1);
    return { category, label: LABELS[category], weight, fundName: fund.name, return: start && end && start.value > 0 ? (end.value / start.value - 1) * 100 : null, assumed: false };
  });
  const covered = classes.filter((item) => item.return !== null);
  const coveredWeight = covered.reduce((sum, item) => sum + item.weight, 0);
  const benchmarkReturn = coveredWeight > 0 ? covered.reduce((sum, item) => sum + item.weight * item.return!, 0) / coveredWeight : null;

  return NextResponse.json({
    year: Number(yearStart.slice(0, 4)),
    asOf: today,
    portfolio: { rate: portfolio.rate, profit: portfolio.profit, startValue, endValue, netFlow: flows.reduce((sum, flow) => sum + flow.amount, 0), missingStartNav },
    benchmark: { rate: benchmarkReturn, classes, coveredWeight },
    note: "基金方向收益率按资金加权（Modified Dietz）计算，只覆盖投资方向里的基金，不含且慢、养老金等外部账户；政策基准按家庭目标比例持有各大类再平衡基金并假设年初配置到位，现金流按 0% 计，未指定再平衡基金的大类不计入基准。",
  });
}
