import assert from "node:assert/strict";
import test from "node:test";
import { transactionCashFlows, xirr } from "./xirr";

test("xirr matches a one-year simple return", () => {
  const rate = xirr([{ date: "2025-01-01", amount: -1000 }, { date: "2026-01-01", amount: 1100 }]);
  assert.ok(rate !== null && Math.abs(rate - 10) < 0.01);
});

test("xirr weights a late large purchase by its holding time", () => {
  const flows = transactionCashFlows([
    { type: "BUY", amount: 1000, date: "2025-12-01" },
    { type: "BUY", amount: 50000, date: "2026-08-01" },
  ], 46000, "2026-12-01");
  const rate = xirr(flows);
  // 累计约 -9.8%；按首笔买入日摊成一年也约 -9.8%，但大部分资金只投了四个月，真实年化亏损大得多
  assert.ok(rate !== null && rate < -20);
});

test("xirr skips annualizing when money was invested on average for under 90 days", () => {
  const flows = transactionCashFlows([
    { type: "BUY", amount: 100, date: "2025-01-01" },
    { type: "BUY", amount: 20000, date: "2026-11-01" },
    { type: "SELL", amount: 0, shares: 200, price: 105, fee: 0, date: "2026-11-20" },
  ], 0, "2026-12-01");
  assert.equal(xirr(flows), null);
});

test("xirr ignores reinvested dividends, counts cash dividends and returns null when too short", () => {
  const flows = transactionCashFlows([
    { type: "BUY", amount: 1000, date: "2025-01-01" },
    { type: "DIVIDEND", amount: 50, date: "2025-06-01", dividendReinvest: true },
    { type: "DIVIDEND", amount: 30, date: "2025-07-01", dividendReinvest: false },
    { type: "SELL", amount: 500, date: "2025-09-01" },
  ], 600, "2026-01-01");
  assert.equal(flows.length, 4);
  assert.ok((xirr(flows) ?? 0) > 0);
  assert.equal(xirr([{ date: "2026-11-01", amount: -1000 }, { date: "2026-12-01", amount: 1010 }]), null);
});
