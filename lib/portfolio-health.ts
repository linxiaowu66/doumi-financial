import type { HistoryPoint } from "@/lib/fund-nav-history";

export type HealthTransaction = {
  type: string;
  date: string; // YYYY-MM-DD
  amount: number;
  shares: number;
  price: number;
  fee: number;
  dividendReinvest: boolean;
};

export type FlowProfit = { profit: number | null; startValue: number; endValue: number; buys: number; inflows: number; endShares: number };

/**
 * 现金流口径收益：期末市值 + 卖出到账 + 现金分红 − 期初市值 − 买入金额。
 * 分红再投资只增加份额，不算现金流，避免把分红计两次。
 * from 为空表示从第一笔交易起算（期初市值为 0）。
 */
export function flowProfit(transactions: HealthTransaction[], options: { from?: string; startNav: number | null; endNav: number | null }): FlowProfit {
  const sorted = [...transactions].sort((a, b) => a.date.localeCompare(b.date));
  let shares = 0;
  let startShares = 0;
  let buys = 0;
  let inflows = 0;
  for (const tx of sorted) {
    const inPeriod = !options.from || tx.date >= options.from;
    if (tx.type === "BUY") {
      shares += tx.shares;
      if (inPeriod) buys += tx.amount;
    } else if (tx.type === "SELL") {
      const sold = Math.abs(tx.shares);
      shares -= sold;
      if (inPeriod) inflows += sold * tx.price - tx.fee;
    } else if (tx.type === "DIVIDEND") {
      if (tx.dividendReinvest) shares += tx.shares;
      else if (inPeriod) inflows += tx.amount;
    }
    if (!inPeriod) startShares = shares;
  }
  if (Math.abs(shares) < 0.001) shares = 0;
  if (Math.abs(startShares) < 0.001) startShares = 0;
  const startKnown = startShares === 0 || options.startNav !== null;
  const endKnown = shares === 0 || options.endNav !== null;
  const startValue = startShares > 0 && options.startNav !== null ? startShares * options.startNav : 0;
  const endValue = shares > 0 && options.endNav !== null ? shares * options.endNav : 0;
  return {
    profit: startKnown && endKnown ? endValue + inflows - startValue - buys : null,
    startValue, endValue, buys, inflows, endShares: shares,
  };
}

export type PortfolioRiskResult = {
  currentDrawdown: number;
  maxDrawdown: number;
  volatility: number;
  observations: number;
  coveredWeight: number; // 有足够历史的持仓占当前市值的比例（%）
  firstDate: string | null;
  lastDate: string | null;
};

/**
 * 按当前持仓市值权重回看近 window 个交易日：每只基金用复权净值的日收益，缺失日期沿用前值（收益为 0）。
 * 结果回答"如果一年前就按现在的仓位持有，会经历怎样的回撤和波动"，不代表实际账户曲线。
 */
export function holdingsRisk(funds: Array<{ weight: number; history: HistoryPoint[] }>, window = 250, minPoints = 120): PortfolioRiskResult | null {
  const usable = funds.filter((fund) => fund.weight > 0 && fund.history.length >= 2);
  const totalWeight = funds.reduce((sum, fund) => sum + Math.max(0, fund.weight), 0);
  if (usable.length === 0 || totalWeight <= 0) return null;
  const dates = [...new Set(usable.flatMap((fund) => fund.history.map((point) => point.date)))].sort().slice(-(window + 1));
  if (dates.length < 21) return null;
  const firstDate = dates[0];
  const maps = usable.map((fund) => new Map(fund.history.map((point) => [point.date, point.value])));
  const covered = usable.filter((fund) => fund.history.filter((point) => point.date >= firstDate).length >= Math.min(minPoints, dates.length - 1));
  const coveredWeight = covered.reduce((sum, fund) => sum + fund.weight, 0) / totalWeight * 100;
  const weightSum = usable.reduce((sum, fund) => sum + fund.weight, 0);
  const lastValues: Array<number | null> = usable.map((fund, index) => {
    const before = fund.history.filter((point) => point.date <= firstDate).at(-1);
    return before?.value ?? maps[index].get(firstDate) ?? null;
  });
  let index = 1;
  let peak = 1;
  let maxDrawdown = 0;
  const returns: number[] = [];
  for (const date of dates.slice(1)) {
    let dailyReturn = 0;
    usable.forEach((fund, i) => {
      const value = maps[i].get(date);
      if (value === undefined) return;
      const previous = lastValues[i];
      if (previous !== null && previous > 0) dailyReturn += fund.weight / weightSum * (value / previous - 1);
      lastValues[i] = value;
    });
    returns.push(dailyReturn);
    index *= 1 + dailyReturn;
    peak = Math.max(peak, index);
    maxDrawdown = Math.max(maxDrawdown, (peak - index) / peak * 100);
  }
  const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
  const variance = returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, returns.length - 1);
  return {
    currentDrawdown: (peak - index) / peak * 100,
    maxDrawdown,
    volatility: Math.sqrt(variance) * Math.sqrt(252) * 100,
    observations: returns.length,
    coveredWeight,
    firstDate,
    lastDate: dates.at(-1) ?? null,
  };
}

export type CategoryHealth = { category: string; targetPercent: number | null; marketPercent: number; marketValue: number; deviation: number | null; status: "OVER" | "UNDER" | "OK" | "NO_TARGET" };

/** 分类目标比例 vs 当前市值占比；偏离超过 band 个百分点标为超配或低配。 */
export function categoryHealth(rows: Array<{ category: string; marketValue: number }>, targets: Array<{ categoryName: string; targetPercent: number }>, band = 5): CategoryHealth[] {
  const byCategory = new Map<string, number>();
  for (const row of rows) byCategory.set(row.category, (byCategory.get(row.category) ?? 0) + Math.max(0, row.marketValue));
  for (const target of targets) if (!byCategory.has(target.categoryName)) byCategory.set(target.categoryName, 0);
  const total = [...byCategory.values()].reduce((sum, value) => sum + value, 0);
  return [...byCategory.entries()].map(([category, marketValue]) => {
    const target = targets.find((item) => item.categoryName === category);
    const targetPercent = target ? target.targetPercent : null;
    const marketPercent = total > 0 ? marketValue / total * 100 : 0;
    const deviation = targetPercent === null ? null : marketPercent - targetPercent;
    const status: CategoryHealth["status"] = deviation === null ? "NO_TARGET" : deviation > band ? "OVER" : deviation < -band ? "UNDER" : "OK";
    return { category, targetPercent, marketPercent, marketValue, deviation, status };
  })
    .filter((row) => row.marketValue > 1 || (row.targetPercent ?? 0) > 0)
    .sort((a, b) => (b.targetPercent ?? -1) - (a.targetPercent ?? -1) || b.marketValue - a.marketValue);
}


/**
 * Modified Dietz 资金加权收益率：收益 ÷ (期初市值 + 按剩余天数加权的净流入)。
 * flows 中 amount 为正表示投入（买入），为负表示取出（卖出到账、现金分红）。
 */
export function modifiedDietz(input: { startValue: number; endValue: number; flows: Array<{ date: string; amount: number }>; startDate: string; endDate: string }): { profit: number; rate: number | null } {
  const day = (value: string) => new Date(`${value}T00:00:00Z`).getTime();
  const totalDays = Math.max(1, (day(input.endDate) - day(input.startDate)) / 86400000);
  const netFlow = input.flows.reduce((sum, flow) => sum + flow.amount, 0);
  const weighted = input.flows.reduce((sum, flow) => {
    const remaining = Math.min(totalDays, Math.max(0, (day(input.endDate) - day(flow.date)) / 86400000));
    return sum + flow.amount * remaining / totalDays;
  }, 0);
  const profit = input.endValue - input.startValue - netFlow;
  const capital = input.startValue + weighted;
  return { profit, rate: capital > 0 ? profit / capital * 100 : null };
}
