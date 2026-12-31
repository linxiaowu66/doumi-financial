// 资金加权年化收益（XIRR）：按每笔现金流的实际日期求解使净现值为 0 的年化收益率。
// 约定：流出（买入）为负，流入（卖出到账、现金分红、期末市值）为正。

export type CashFlow = { date: Date | string; amount: number };
export type FlowTransaction = { type: string; amount: unknown; shares?: unknown; price?: unknown; fee?: unknown; date: Date | string; dividendReinvest?: boolean | null };

const DAY = 86400000;
/** 资金平均投入不足该天数时不年化，避免短期波动被放大成夸张的年化数字。 */
export const XIRR_MIN_DAYS = 90;

const time = (value: Date | string) => (value instanceof Date ? value : new Date(value)).getTime();

/** 返回年化收益率（%），无法求解或期限不足时返回 null。 */
export function xirr(flows: CashFlow[], minDays = XIRR_MIN_DAYS): number | null {
  const points = flows
    .map((flow) => ({ t: time(flow.date), amount: Number(flow.amount) }))
    .filter((flow) => Number.isFinite(flow.t) && Number.isFinite(flow.amount) && Math.abs(flow.amount) > 1e-9)
    .sort((a, b) => a.t - b.t);
  if (!points.some((flow) => flow.amount < 0) || !points.some((flow) => flow.amount > 0)) return null;
  const start = points[0].t;
  const end = points[points.length - 1].t;
  // 资金平均投入时长（按每笔流出金额加权，到最后一笔现金流为止）不足 minDays 时不年化，
  // 避免"早期小额 + 近期大额后很快卖出"这类情形被放大成夸张的年化
  const outflows = points.filter((flow) => flow.amount < 0);
  const outTotal = outflows.reduce((sum, flow) => sum - flow.amount, 0);
  const weightedDays = outflows.reduce((sum, flow) => sum - flow.amount * (end - flow.t) / DAY, 0) / outTotal;
  if (weightedDays < minDays) return null;
  const years = points.map((flow) => (flow.t - start) / (365 * DAY));
  const npv = (rate: number) => points.reduce((sum, flow, index) => sum + flow.amount / Math.pow(1 + rate, years[index]), 0);

  // NPV 随利率单调递减（先流出后流入的常规情形），用二分法求根，稳定且不依赖初值
  let low = -0.9999;
  let high = 1;
  while (npv(high) > 0 && high < 1e6) high *= 2;
  if (npv(low) < 0 || npv(high) > 0) return null;
  for (let index = 0; index < 200; index++) {
    const mid = (low + high) / 2;
    if (npv(mid) > 0) low = mid;
    else high = mid;
    if (high - low < 1e-10) break;
  }
  return ((low + high) / 2) * 100;
}

/**
 * 把交易记录转成现金流：买入为流出；卖出到账 = 份额 × 净值 − 手续费（与盈亏计算一致），为流入；
 * 现金分红为流入；红利再投资只转成份额，不产生现金流。期末市值作为最后一笔流入。
 */
export function transactionCashFlows(transactions: FlowTransaction[], marketValue: number, asOf: Date | string): CashFlow[] {
  const flows: CashFlow[] = [];
  for (const tx of transactions) {
    const amount = Math.abs(Number(tx.amount));
    if (tx.type === "SELL") {
      const proceeds = tx.shares !== undefined && tx.price !== undefined
        ? Math.abs(Number(tx.shares)) * Number(tx.price) - Number(tx.fee ?? 0)
        : amount;
      if (Number.isFinite(proceeds) && proceeds > 0) flows.push({ date: tx.date, amount: proceeds });
      continue;
    }
    if (!Number.isFinite(amount) || amount === 0) continue;
    if (tx.type === "BUY") flows.push({ date: tx.date, amount: -amount });
    else if (tx.type === "DIVIDEND" && !tx.dividendReinvest) flows.push({ date: tx.date, amount });
  }
  // 已清仓基金常留下不足 1 元的份额尾差，不当作期末市值，否则会把期末日期拖到今天
  if (marketValue >= 1) flows.push({ date: asOf, amount: marketValue });
  return flows;
}
