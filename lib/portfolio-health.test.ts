import assert from "node:assert/strict";
import test from "node:test";
import { categoryHealth, flowProfit, holdingsRisk, modifiedDietz, type HealthTransaction } from "./portfolio-health";

const tx = (type: string, date: string, amount: number, shares: number, price = 1, extra: Partial<HealthTransaction> = {}): HealthTransaction => ({ type, date, amount, shares, price, fee: 0, dividendReinvest: false, ...extra });

test("今年清仓的基金：卖出到账减去年初市值", () => {
  const txs = [tx("BUY", "2025-03-01", 10000, 10000), tx("SELL", "2026-05-01", 0, -10000, 0.9)];
  const year = flowProfit(txs, { from: "2026-01-01", startNav: 0.95, endNav: 0.8 });
  assert.equal(Math.round(year.profit!), 9000 - 9500);
  const all = flowProfit(txs, { startNav: null, endNav: 0.8 });
  assert.equal(Math.round(all.profit!), -1000);
});

test("分红再投资不重复计入，缺少年初净值时不猜测", () => {
  const txs = [tx("BUY", "2026-02-01", 1000, 1000), tx("DIVIDEND", "2026-06-01", 50, 50, 1, { dividendReinvest: true })];
  assert.equal(Math.round(flowProfit(txs, { from: "2026-01-01", startNav: null, endNav: 1 }).profit!), 50);
  assert.equal(flowProfit([tx("BUY", "2025-02-01", 1000, 1000)], { from: "2026-01-01", startNav: null, endNav: 1 }).profit, null);
});

test("持仓加权风险：最大回撤在 0-100% 之间", () => {
  const days = Array.from({ length: 60 }, (_, i) => `2026-0${1 + Math.floor(i / 28)}-${String(1 + (i % 28)).padStart(2, "0")}`);
  const falling = days.map((date, i) => ({ date, value: 100 - i }));
  const flat = days.map((date) => ({ date, value: 1 }));
  const risk = holdingsRisk([{ weight: 50, history: falling }, { weight: 50, history: flat }], 250, 20)!;
  assert.ok(risk.maxDrawdown > 0 && risk.maxDrawdown < 100);
  assert.ok(Math.abs(risk.currentDrawdown - risk.maxDrawdown) < 1e-9);
  assert.equal(Math.round(risk.coveredWeight), 100);
});

test("分类偏离超过 5 个百分点标为超配或低配", () => {
  const rows = categoryHealth([{ category: "红利", marketValue: 60 }, { category: "黄金", marketValue: 40 }], [{ categoryName: "红利", targetPercent: 50 }, { categoryName: "黄金", targetPercent: 50 }, { categoryName: "债券", targetPercent: 0 }]);
  assert.deepEqual(rows.map((row) => [row.category, row.status]), [["红利", "OVER"], ["黄金", "UNDER"]]);
});

test("Modified Dietz：年中投入的资金只按持有天数计入本金", () => {
  // 年初 100，年中投入 100，年末 210：收益 10，平均本金约 150
  const result = modifiedDietz({ startValue: 100, endValue: 210, flows: [{ date: "2026-07-02", amount: 100 }], startDate: "2026-01-01", endDate: "2026-12-31" });
  assert.equal(Math.round(result.profit), 10);
  assert.ok(Math.abs(result.rate! - 10 / 150 * 100) < 0.5);
  assert.equal(modifiedDietz({ startValue: 0, endValue: 0, flows: [], startDate: "2026-01-01", endDate: "2026-12-31" }).rate, null);
});
