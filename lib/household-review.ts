import { modifiedDietz, type HealthTransaction } from "@/lib/portfolio-health";

/* ---------------- 多区间收益 ---------------- */

export type ReviewFund = {
  fundId: number;
  transactions: HealthTransaction[];
  /** 升序的单位净值历史 */
  navs: Array<{ date: string; nav: number }>;
  endNav: number | null;
};

export type PeriodReturn = { profit: number; rate: number | null; startValue: number; endValue: number; netFlow: number; excluded: number };

function navBefore(navs: ReviewFund["navs"], day: string): number | null {
  let result: number | null = null;
  for (const row of navs) {
    if (row.date >= day) break;
    result = row.nav;
  }
  return result;
}

/**
 * 区间收益：期末市值 − 期初市值 − 区间净流入；收益率按 Modified Dietz 资金加权。
 * from 为 null 表示从第一笔交易开始。期初持有份额却没有期初净值的基金不计入，并计数返回。
 */
export function periodReturn(funds: ReviewFund[], from: string | null, today: string): PeriodReturn {
  let startValue = 0;
  let endValue = 0;
  let excluded = 0;
  const flows: Array<{ date: string; amount: number }> = [];
  let firstDate: string | null = null;
  for (const fund of funds) {
    const sorted = [...fund.transactions].sort((a, b) => a.date.localeCompare(b.date));
    let shares = 0;
    let startShares = 0;
    const fundFlows: typeof flows = [];
    for (const tx of sorted) {
      const inPeriod = from === null || tx.date >= from;
      if (tx.type === "BUY") {
        shares += tx.shares;
        if (inPeriod) fundFlows.push({ date: tx.date, amount: tx.amount });
      } else if (tx.type === "SELL") {
        const sold = Math.abs(tx.shares);
        shares -= sold;
        if (inPeriod) fundFlows.push({ date: tx.date, amount: -(sold * tx.price - tx.fee) });
      } else if (tx.type === "DIVIDEND") {
        if (tx.dividendReinvest) shares += tx.shares;
        else if (inPeriod) fundFlows.push({ date: tx.date, amount: -tx.amount });
      }
      if (!inPeriod) startShares = shares;
    }
    if (Math.abs(shares) < 0.001) shares = 0;
    if (Math.abs(startShares) < 0.001) startShares = 0;
    const startNav = from === null || startShares === 0 ? null : navBefore(fund.navs, from);
    if ((startShares > 0 && startNav === null) || (shares > 0 && fund.endNav === null)) {
      excluded += 1;
      continue;
    }
    startValue += startShares * (startNav ?? 0);
    endValue += shares * (fund.endNav ?? 0);
    flows.push(...fundFlows);
    for (const flow of fundFlows) if (!firstDate || flow.date < firstDate) firstDate = flow.date;
  }
  // 期初没有持仓时，从第一笔投入开始计算，避免把空仓的日子也算进分母
  const startDate = from !== null && startValue > 0 ? from : firstDate ?? from ?? today;
  const result = modifiedDietz({ startValue, endValue, flows, startDate, endDate: today });
  return { profit: result.profit, rate: result.rate, startValue, endValue, netFlow: flows.reduce((sum, flow) => sum + flow.amount, 0), excluded };
}

/* ---------------- 风险体检 ---------------- */

export type CheckStatus = "ok" | "info" | "warn" | "alert";
export type ReviewCheck = { key: string; title: string; status: CheckStatus; summary: string; details: string[]; suggestion?: string; link?: string };

export type ReviewInput = {
  householdTotal: number;
  rows: Array<{ assetClass: string; value: number }>;
  targets: Record<string, number>;
  bandPercent: number;
  emergencyCashAmount: number;
  liquidCash: number;
  lockedCash: number;
  satellite: { value: number; percent: number; capPercent: number; overCap: boolean };
  /** 非现金账户：投资方向和外部风险资产账户 */
  accounts: Array<{ name: string; value: number }>;
  funds: Array<{ fundName: string; marketValue: number; holdings: string[] }>;
  staleNavFunds: string[];
  staleSnapshots: Array<{ name: string; asOf: string; days: number }>;
  dueAssets: string[];
  pendingSells: Array<{ fundName: string; signal: string; amount: number }>;
  belowStopLine: string[];
  heldBySkip: string[];
  purchaseBlocked: string[];
  rebalanceNotes: Array<{ category: string; reason: string }>;
};

const LABELS: Record<string, string> = { EQUITY: "权益", FIXED_INCOME: "固收", GOLD: "黄金", CASH_FLOW: "现金流", OTHER: "其他" };
const money = (value: number) => `¥${Math.round(value).toLocaleString("zh-CN")}`;
const percent = (value: number) => `${value.toFixed(1)}%`;
export const ACCOUNT_CONCENTRATION_PERCENT = 20;
export const FUND_CONCENTRATION_PERCENT = 10;
export const HOLDING_OVERLAP_MIN = 5;
const list = (items: string[], limit = 6) => items.length > limit ? [...items.slice(0, limit), `等 ${items.length} 项`] : items;

export function householdChecks(input: ReviewInput): ReviewCheck[] {
  const total = input.householdTotal;
  const share = (value: number) => (total > 0 ? value / total * 100 : 0);
  const checks: ReviewCheck[] = [];

  // 1. 配置偏离
  const deviations = Object.keys(LABELS).map((category) => {
    const value = input.rows.filter((row) => row.assetClass === category).reduce((sum, row) => sum + row.value, 0);
    const current = share(value);
    const target = Number(input.targets[category] || 0);
    return { category, current, target, deviation: current - target };
  }).filter((row) => row.target > 0 || row.current > 0.5);
  const outside = deviations.filter((row) => Math.abs(row.deviation) > input.bandPercent);
  checks.push({
    key: "allocation", title: "家庭配置偏离",
    status: outside.length ? "warn" : "ok",
    summary: outside.length ? `${outside.map((row) => `${LABELS[row.category]} ${percent(row.current)}（目标 ${row.target}%）`).join("、")} 超出允许偏离 ${input.bandPercent} 个百分点` : `各大类都在目标 ±${input.bandPercent} 个百分点以内`,
    details: deviations.map((row) => `${LABELS[row.category]}：当前 ${percent(row.current)}，目标 ${row.target}%，偏离 ${row.deviation >= 0 ? "+" : ""}${row.deviation.toFixed(1)}`),
    suggestion: outside.length ? "按首页计划在再平衡基金上分批调整；如果某类长期偏离是有意为之（例如长期持有的个股），可以调整目标比例。" : undefined,
    link: "/strategy-center",
  });

  // 2. 现金安全垫
  const reserveGap = input.emergencyCashAmount - input.liquidCash;
  checks.push({
    key: "reserve", title: "现金安全垫",
    status: input.emergencyCashAmount <= 0 ? "warn" : reserveGap > 0 ? "alert" : "ok",
    summary: input.emergencyCashAmount <= 0
      ? "尚未设置现金安全垫，再平衡买入暂停"
      : reserveGap > 0
        ? `可动用现金 ${money(input.liquidCash)}，比安全垫 ${money(input.emergencyCashAmount)} 少 ${money(reserveGap)}，新增买入暂停`
        : `可动用现金 ${money(input.liquidCash)}，覆盖安全垫 ${money(input.emergencyCashAmount)} 的 ${(input.liquidCash / input.emergencyCashAmount * 100).toFixed(0)}%`,
    details: [`可动用现金不含个人养老金等长期锁定资金（${money(input.lockedCash)}）`],
    suggestion: input.emergencyCashAmount <= 0 ? "按 6-12 个月家庭支出设置安全垫。" : reserveGap > 0 ? "补充活期现金，或把安全垫调整到家庭真实需要的金额。" : undefined,
    link: "/strategy-center",
  });

  // 3. 卫星仓位
  const s = input.satellite;
  checks.push({
    key: "satellite", title: "卫星仓位（趋势/主题基金）",
    status: s.overCap ? "warn" : s.percent >= s.capPercent * 0.8 ? "info" : "ok",
    summary: `合计 ${money(s.value)}，占家庭资产 ${percent(s.percent)}，上限 ${s.capPercent}%`,
    details: [],
    suggestion: s.overCap ? "趋势基金买入已暂停；如需继续，先减持部分卫星仓位或调高上限。" : undefined,
    link: "/strategy-center",
  });

  // 4. 单一账户集中度
  const bigAccounts = input.accounts.filter((account) => share(account.value) > ACCOUNT_CONCENTRATION_PERCENT).sort((a, b) => b.value - a.value);
  checks.push({
    key: "account-concentration", title: "单一账户集中度",
    status: bigAccounts.length ? "warn" : "ok",
    summary: bigAccounts.length ? `${bigAccounts.map((account) => `${account.name} 占 ${percent(share(account.value))}`).join("、")}，超过 ${ACCOUNT_CONCENTRATION_PERCENT}%` : `没有风险资产账户超过家庭资产的 ${ACCOUNT_CONCENTRATION_PERCENT}%`,
    details: input.accounts.slice().sort((a, b) => b.value - a.value).slice(0, 5).map((account) => `${account.name}：${money(account.value)}（${percent(share(account.value))}）`),
    suggestion: bigAccounts.length ? "确认集中是有意安排；单一账户或平台出问题时影响较大，可逐步分散。" : undefined,
  });

  // 5. 单一基金集中度
  const bigFunds = input.funds.filter((fund) => share(fund.marketValue) > FUND_CONCENTRATION_PERCENT).sort((a, b) => b.marketValue - a.marketValue);
  const topFunds = input.funds.slice().sort((a, b) => b.marketValue - a.marketValue).slice(0, 3);
  checks.push({
    key: "fund-concentration", title: "单一基金集中度",
    status: bigFunds.length ? "warn" : "ok",
    summary: bigFunds.length ? `${bigFunds.map((fund) => `${fund.fundName} 占 ${percent(share(fund.marketValue))}`).join("、")}` : `没有基金超过家庭资产的 ${FUND_CONCENTRATION_PERCENT}%${topFunds[0] ? `；最大的是 ${topFunds[0].fundName}（${percent(share(topFunds[0].marketValue))}）` : ""}`,
    details: topFunds.map((fund) => `${fund.fundName}：${money(fund.marketValue)}（${percent(share(fund.marketValue))}）`),
  });

  // 6. 底层持仓重复
  const withHoldings = input.funds.filter((fund) => fund.marketValue > 1 && fund.holdings.length >= HOLDING_OVERLAP_MIN);
  const pairs: Array<{ a: string; b: string; common: string[] }> = [];
  for (let i = 0; i < withHoldings.length; i += 1) for (let j = i + 1; j < withHoldings.length; j += 1) {
    const set = new Set(withHoldings[i].holdings);
    const common = withHoldings[j].holdings.filter((name) => set.has(name));
    if (common.length >= HOLDING_OVERLAP_MIN) pairs.push({ a: withHoldings[i].fundName, b: withHoldings[j].fundName, common });
  }
  pairs.sort((x, y) => y.common.length - x.common.length);
  checks.push({
    key: "holding-overlap", title: "底层持仓重复",
    status: pairs.length ? "info" : "ok",
    summary: pairs.length ? `${pairs.length} 对基金的前十大持仓有 ${HOLDING_OVERLAP_MIN} 只以上相同` : withHoldings.length < 2 ? "可比对的持仓资料不足" : "持有基金的前十大持仓没有明显重复",
    details: list(pairs.map((pair) => `${pair.a} 与 ${pair.b}：${pair.common.length} 只相同（${pair.common.slice(0, 3).join("、")}…）`), 5),
    suggestion: pairs.length ? "重复度高的基金实际是同一批股票，分散效果有限，可以考虑合并。" : undefined,
  });

  // 7. 长期锁定资金
  checks.push({
    key: "locked-cash", title: "长期锁定资金",
    status: input.lockedCash > 0 ? "info" : "ok",
    summary: input.lockedCash > 0 ? `个人养老金等 ${money(input.lockedCash)}，占家庭资产 ${percent(share(input.lockedCash))}，退休前不可支取，不计入安全垫` : "没有长期锁定资金",
    details: [],
  });

  // 8. 数据新鲜度
  const staleItems = [
    ...input.staleNavFunds.map((name) => `${name}：净值超过 5 天未更新`),
    ...input.staleSnapshots.map((item) => `${item.name}：底层持仓停在 ${item.asOf}（${item.days} 天前）`),
    ...input.dueAssets.map((name) => `${name}：本月余额尚未更新`),
  ];
  checks.push({
    key: "freshness", title: "数据新鲜度",
    status: staleItems.length ? "warn" : "ok",
    summary: staleItems.length ? `${staleItems.length} 项数据需要更新` : "净值、策略账户持仓和账户余额都是最新的",
    details: list(staleItems),
    suggestion: staleItems.length ? "在策略中枢同步且慢持仓、在家庭资产页更新月末余额；数据过旧会影响配置比例和买卖建议。" : undefined,
    link: staleItems.length ? "/household-assets" : undefined,
  });

  // 9. 待处理卖出
  checks.push({
    key: "pending-sells", title: "待处理的卖出建议",
    status: input.pendingSells.length ? "warn" : "ok",
    summary: input.pendingSells.length ? `${input.pendingSells.length} 条，合计约 ${money(input.pendingSells.reduce((sum, item) => sum + item.amount, 0))}` : "没有待处理的卖出建议",
    details: list(input.pendingSells.map((item) => `${item.signal} · ${item.fundName}：约 ${money(item.amount)}`)),
    suggestion: input.pendingSells.length ? "在首页逐条记录执行或跳过；跳过即视为本轮继续持有。" : undefined,
    link: input.pendingSells.length ? "/dashboard" : undefined,
  });

  // 10. 低于止损线 / 选择持有
  const holdItems = [...input.belowStopLine.map((name) => `${name}：早已低于止损线`), ...input.heldBySkip.map((name) => `${name}：已选择继续持有`)];
  checks.push({
    key: "held-losers", title: "亏损仓位",
    status: holdItems.length ? "info" : "ok",
    summary: holdItems.length ? `${holdItems.length} 只趋势基金低于止损线或已选择持有，暂停新增买入` : "没有低于止损线的趋势仓位",
    details: list(holdItems),
  });

  // 11. 申购受限
  checks.push({
    key: "purchase-blocked", title: "申购受限",
    status: input.purchaseBlocked.length ? "info" : "ok",
    summary: input.purchaseBlocked.length ? `${input.purchaseBlocked.length} 只目标基金暂停申购或限额过低，相应缺口无法补齐` : "目标基金都可以正常申购",
    details: list(input.purchaseBlocked),
    suggestion: input.purchaseBlocked.length ? "可在该分类中换一只能申购的同类基金，或由家庭层再平衡基金承接。" : undefined,
  });

  // 12. 再平衡受阻
  checks.push({
    key: "rebalance-blocked", title: "再平衡受阻",
    status: input.rebalanceNotes.length ? "warn" : "ok",
    summary: input.rebalanceNotes.length ? `${input.rebalanceNotes.map((note) => LABELS[note.category] ?? note.category).join("、")}偏离目标但无法生成订单` : "没有受阻的再平衡",
    details: input.rebalanceNotes.map((note) => note.reason),
    link: input.rebalanceNotes.length ? "/strategy-center" : undefined,
  });

  const order: Record<CheckStatus, number> = { alert: 0, warn: 1, info: 2, ok: 3 };
  return checks.sort((a, b) => order[a.status] - order[b.status]);
}
