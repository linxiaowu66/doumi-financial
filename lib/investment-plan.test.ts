import assert from "node:assert/strict";
import test from "node:test";
import { buildInvestmentPlan } from "./investment-plan";

const base = {
  household: { combinedValue: 100000, unclassifiedExternalValue: 0, accountsNeedingReview: [] },
  rebalance: { cashReserveGap: 0, rows: [] },
  signals: [],
};

test("blocks buys when the cash reserve is short", () => {
    const plan = buildInvestmentPlan({
      ...base,
      rebalance: { cashReserveGap: 5000, rows: [] },
      signals: [{ fundId: 1, fundName: "基金", directionName: "长期", action: "BUY", actionAmount: 1000, signal: "分批买入", signalRank: 1, reason: "缺口", dataFresh: true, dataPoints: 30 }],
    });
    assert.equal(plan.gate, "BLOCKED");
    assert.equal(plan.actions.length, 0);
});

test("keeps sell actions available while review is required", () => {
    const plan = buildInvestmentPlan({
      ...base,
      household: { ...base.household, unclassifiedExternalValue: 1000, accountsNeedingReview: [{ name: "策略账户", value: 1000, reason: "缺少底层持仓" }] },
      signals: [{ fundId: 1, fundName: "基金", directionName: "趋势", action: "SELL", actionAmount: 1000, signal: "分批卖出", signalRank: 4, reason: "趋势破坏", dataFresh: true, dataPoints: 30 }],
    });
    assert.equal(plan.gate, "REVIEW");
    assert.equal(plan.actions[0]?.kind, "SELL");
});

test("turns household allocation gaps into review items", () => {
    const plan = buildInvestmentPlan({
      ...base,
      rebalance: {
        cashReserveGap: 0,
        rows: [{ category: "EQUITY", currentPercent: 60, targetPercent: 45, gapAmount: -15000, recommendedAction: "SELL", recommendedAmount: 15000, status: "OVERWEIGHT" }],
      },
    });
    assert.equal(plan.actions[0]?.kind, "REVIEW");
    assert.match(plan.actions[0]?.reason || "", /未指定再平衡基金/);
});

test("rebalance orders replace the review item and missing reserve is flagged", () => {
    const plan = buildInvestmentPlan({
      ...base,
      rebalance: {
        cashReserveGap: 0,
        emergencyCashAmount: 0,
        rebalanceFunds: { EQUITY: 1 },
        rows: [{ category: "EQUITY", currentPercent: 60, targetPercent: 45, gapAmount: -15000, recommendedAction: "SELL", recommendedAmount: 15000, status: "OVERWEIGHT" }],
      },
      signals: [
        { fundId: 1, fundName: "宽基", directionName: "核心", action: "SELL", actionAmount: 3700, signal: "再平衡卖出", signalRank: 1, reason: "超配", dataFresh: true, dataPoints: 300, rebalanceCategory: "EQUITY" },
        { fundId: 2, fundName: "主题", directionName: "卫星", action: "SELL", actionAmount: 5000, signal: "止损减仓", signalRank: 5, reason: "亏损", dataFresh: true, dataPoints: 300 },
      ],
    });
    assert.equal(plan.gate, "REVIEW");
    assert.match(plan.guardrails.join(), /现金安全垫未设置/);
    assert.deepEqual(plan.actions.map((action) => action.title), ["止损减仓 · 主题", "再平衡卖出 · 宽基"]);
});

test("review items show why a rebalance order could not be produced", () => {
    const plan = buildInvestmentPlan({
      ...base,
      household: { ...base.household, rebalanceNotes: [{ category: "EQUITY", reason: "指定的再平衡基金当前持仓 ¥0，无法通过它减持" }] },
      rebalance: { cashReserveGap: 5879, emergencyCashAmount: 360000, rebalanceFunds: { EQUITY: 1 }, rows: [{ category: "EQUITY", currentPercent: 49, targetPercent: 40, gapAmount: -170000, recommendedAction: "SELL", recommendedAmount: 170000, status: "OVERWEIGHT" }] },
    });
    assert.equal(plan.gate, "BLOCKED");
    assert.match(plan.guardrails.join(), /不含个人养老金/);
    assert.match(plan.actions[0]?.reason || "", /当前持仓 ¥0/);
});
