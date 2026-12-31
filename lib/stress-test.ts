// 家庭压力测试：对各大类施加涨跌幅，看总资产损失、冲击后的配置和恢复目标需要的金额。纯函数，可在浏览器端使用。

export type StressRow = { assetClass: string; value: number };
export type StressScenario = { key: string; name: string; shocks: Record<string, number> };

export const STRESS_CLASSES = ["EQUITY", "FIXED_INCOME", "GOLD", "OTHER"] as const;

export const STRESS_PRESETS: StressScenario[] = [
  { key: "crash", name: "股市大跌", shocks: { EQUITY: -30, FIXED_INCOME: -3, GOLD: 5, OTHER: 0 } },
  { key: "both", name: "股债双杀", shocks: { EQUITY: -20, FIXED_INCOME: -8, GOLD: -5, OTHER: 0 } },
  { key: "mild", name: "温和回调", shocks: { EQUITY: -10, FIXED_INCOME: -1, GOLD: 0, OTHER: 0 } },
];

export type StressResult = {
  before: number;
  after: number;
  loss: number;
  lossPercent: number;
  rows: Array<{ assetClass: string; before: number; after: number; beforePercent: number; afterPercent: number; targetPercent: number; gap: number }>;
  /** 冲击后恢复目标配置需要买入的金额（低配大类缺口之和，不含现金流）。 */
  buyNeeded: number;
  /** 冲击后可直接动用的现金（现金流不受冲击，减去长期锁定部分）。 */
  liquidCash: number;
};

const round = (value: number) => Math.round(value * 100) / 100;

/** 现金流不受冲击；涨跌幅单位为百分比，-30 表示下跌 30%。 */
export function stressTest(rows: StressRow[], targets: Record<string, number>, shocks: Record<string, number>, liquidCash: number): StressResult {
  const before = rows.reduce((sum, row) => sum + row.value, 0);
  const shocked = rows.map((row) => ({ ...row, after: row.assetClass === "CASH_FLOW" ? row.value : row.value * (1 + (shocks[row.assetClass] ?? 0) / 100) }));
  const after = shocked.reduce((sum, row) => sum + row.after, 0);
  const result = shocked.map((row) => {
    const targetPercent = targets[row.assetClass] ?? 0;
    return {
      assetClass: row.assetClass,
      before: round(row.value),
      after: round(row.after),
      beforePercent: before > 0 ? round(row.value / before * 100) : 0,
      afterPercent: after > 0 ? round(row.after / after * 100) : 0,
      targetPercent,
      gap: round(after * targetPercent / 100 - row.after),
    };
  });
  const buyNeeded = result.filter((row) => row.assetClass !== "CASH_FLOW" && row.gap > 0).reduce((sum, row) => sum + row.gap, 0);
  return { before: round(before), after: round(after), loss: round(before - after), lossPercent: before > 0 ? round((before - after) / before * 100) : 0, rows: result, buyNeeded: round(buyNeeded), liquidCash: round(Math.max(0, liquidCash)) };
}
