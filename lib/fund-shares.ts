/**
 * 两位小数四舍五入：先放大到百万分位取整消除浮点误差，再做整数运算，
 * 避免 2.34995 这类值因浮点表示被错误舍入。
 */
function roundTo2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const sign = value < 0 ? -1 : 1;
  const micro = Math.round(Math.abs(value) * 1e6);
  return (sign * Math.floor((micro + 5000) / 10000)) / 100;
}

/** 场外基金份额按销售平台（如支付宝）的确认规则保留两位小数，第三位四舍五入。 */
export const roundFundShares = roundTo2;

/** 金额按分四舍五入。 */
export const roundMoney = roundTo2;

/** 买入确认份额 = (申购金额 − 手续费) ÷ 成交净值，保留两位小数。 */
export function fundBuyShares(amount: number, fee: number, price: number): number {
  return price > 0 ? roundTo2((amount - (fee || 0)) / price) : 0;
}
