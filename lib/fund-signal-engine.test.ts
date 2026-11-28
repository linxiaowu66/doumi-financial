import assert from "node:assert/strict";
import test from "node:test";
import { parsePurchaseRestriction } from "./fund-metadata";
import { calculateCategoryBuyGap, isPurchaseBlocked, shouldSellOnTrendBreak } from "./fund-signal-engine";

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
