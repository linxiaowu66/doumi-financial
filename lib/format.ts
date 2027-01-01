const twoDecimals = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 金额、份额统一按两位小数显示（带千分位），与支付宝等平台一致；非数字显示为 0.00。 */
export function formatAmount(value: number | string | null | undefined): string {
  const number = Number(value);
  return twoDecimals.format(Number.isFinite(number) ? number : 0);
}
