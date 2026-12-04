import assert from "node:assert/strict";
import test from "node:test";
import { parsePurchaseRestriction } from "./fund-metadata";
import { buildFundSignalResult, calculateCategoryBuyGap, isPurchaseBlocked, shouldSellOnTrendBreak } from "./fund-signal-engine";
import prisma from "./prisma";

test("已达到分类投入上限时，市值下跌不产生买入缺口", () => {
  assert.equal(calculateCategoryBuyGap(72000, 72000), 0);
  assert.equal(calculateCategoryBuyGap(72000, 70000), 2000);
  assert.equal(calculateCategoryBuyGap(72000, 73000), 0);
});

test("趋势破坏只有在持仓盈利时才产生卖出动作", () => {
  assert.equal(shouldSellOnTrendBreak(110, 100, true), true);
  assert.equal(shouldSellOnTrendBreak(100, 100, true), false);
  assert.equal(shouldSellOnTrendBreak(90, 100, true), false);
  assert.equal(shouldSellOnTrendBreak(110, 100, false), false);
});

test("暂停申购、低限购或过期资料不产生买入动作", () => {
  assert.equal(isPurchaseBlocked("SUSPENDED", null, true), true);
  assert.equal(isPurchaseBlocked("LIMITED", 50, true), true);
  assert.equal(isPurchaseBlocked("LIMITED", 999, true), true);
  assert.equal(isPurchaseBlocked("LIMITED", 1000, true), false);
  assert.equal(isPurchaseBlocked("OPEN", null, false), true);
});

test("解析基金详情页申购限制", () => {
  assert.deepEqual(parsePurchaseRestriction("<span>交易状态：</span>暂停申购 ( 单日累计购买上限10.00元 )"), { status: "SUSPENDED", dailyLimit: 10 });
  assert.deepEqual(parsePurchaseRestriction("交易状态：限大额（单日累计购买上限50.00元）开放赎回"), { status: "LIMITED", dailyLimit: 50 });
  assert.deepEqual(parsePurchaseRestriction("交易状态：限大额(单日累计购买上限1,000.00元)"), { status: "LIMITED", dailyLimit: 1000 });
  assert.deepEqual(parsePurchaseRestriction("交易状态：开放申购"), { status: "OPEN", dailyLimit: null });
  assert.deepEqual(parsePurchaseRestriction("页面没有交易状态"), { status: "UNKNOWN", dailyLimit: null });
});

test("每日重算识别执行与在途申购，只在新触发或分批间隔届满时买入", async (context) => {
  const today = new Date("2026-12-04T04:00:00Z");
  context.mock.timers.enable({ apis: ["Date"], now: today });
  const rising = Array.from({ length: 32 }, (_, i) => 100 + i);
  const flat = rising.map(() => 100);
  const dip = [...flat.slice(0, -5), 85, 84, 83, 84, 82];
  const lastBuy = new Date("2026-12-01T05:00:00Z");
  function position(strategyType: string, prices: number[], executedDate?: Date, waiting = false) {
    return {
      name: "测试基金", category: "股票", strategyType, transactions: [],
      netWorthHistory: prices.map((netWorth, i) => ({
        date: new Date(Date.UTC(2026, 11, 3 - prices.length + i)).toISOString().slice(0, 10), netWorth,
      })),
      metadataFetchedAt: today, purchaseStatus: "LIMITED", purchaseLimit: 2000, purchaseLimitAsOf: today,
      pendingTransactions: waiting ? [{ id: 1 }] : [], signalExecutions: executedDate ? [{ executedDate }] : [],
    };
  }
  const cases = [
    { fund: position("CORE", flat, lastBuy), expected: 0 },
    { fund: position("CORE", flat, new Date("2026-11-01")), expected: 2000 },
    { fund: position("TREND", rising, undefined, true), expected: 0 },
    { fund: position("TREND", rising, lastBuy), expected: 0 },
    { fund: position("TREND", [...rising.slice(0, -2), 80, 135], lastBuy), expected: 2000 },
    { fund: position("CORE", dip, lastBuy), expected: 0 },
    { fund: position("CORE", [...dip.slice(0, -2), 100, 85], lastBuy), expected: 2000 },
    { fund: { ...position("CORE", flat), purchaseLimit: 50 }, expected: 0 },
  ];
  const previousDirections = prisma.investmentDirection.findMany;
  const previousAssets = prisma.householdAsset.findMany;
  Object.assign(prisma.investmentDirection, { findMany: async () => cases.map(({ fund }, id) => ({
    id, name: "测试组合", expectedAmount: 40000, categoryTargets: [{ categoryName: "股票", targetPercent: 100 }],
    funds: [{ id, code: String(id), ...fund }],
  })) });
  Object.assign(prisma.householdAsset, { findMany: async () => [] });
  context.after(() => {
    Object.assign(prisma.investmentDirection, { findMany: previousDirections });
    Object.assign(prisma.householdAsset, { findMany: previousAssets });
  });
  const { signals } = await buildFundSignalResult(1);
  assert.deepEqual(signals.map(s => s.actionAmount), cases.map(c => c.expected));
  assert.deepEqual(signals.map(s => s.action), cases.map(c => c.expected ? "BUY" : "NONE"));
  assert.ok(signals.every(s => s.holdingCost === 0));
});
