import assert from "node:assert/strict";
import test from "node:test";
import { buildFundSignalResult } from "./fund-signal-engine";
import { fundValuationState, matchTrackingIndex, parseDanjuanValuations, sellZoneRun, suggestValuationIndex, valuationTier } from "./index-valuation";
import prisma from "./prisma";

const thresholds = { low: 30, high: 70, sell: 90 };

test("估值档位、高位区间和名称推荐", () => {
  assert.equal(valuationTier(29.9, thresholds), "LOW");
  assert.equal(valuationTier(30, thresholds), "FAIR");
  assert.equal(valuationTier(70, thresholds), "HIGH");
  assert.deepEqual(sellZoneRun([{ date: "a", percentile: 88 }, { date: "b", percentile: 91 }, { date: "c", percentile: 93 }], 90), { start: "b", points: 2 });
  assert.equal(sellZoneRun([{ date: "a", percentile: 95 }, { date: "b", percentile: 80 }], 90), null);
  const indices = [{ indexCode: "SH000300", name: "沪深300" }, { indexCode: "SH000922", name: "中证红利" }, { indexCode: "SH000015", name: "上证红利" }];
  assert.equal(suggestValuationIndex("某某沪深300ETF联接A", indices), "SH000300");
  assert.equal(suggestValuationIndex("某某中证红利指数C", indices), "SH000922");
  assert.equal(suggestValuationIndex("某某现金流ETF联接", indices), null);
});

test("解析蛋卷估值：百分位换算为 0-100，PE 无效时不给 PE 百分位，按 pb_flag 选指标", () => {
  const [bank, estate] = parseDanjuanValuations({ data: { items: [
    { index_code: "SZ399986", name: "中证银行", pe: 6.1, pb: 0.6, pe_percentile: 0.9876, pb_percentile: 0.6268, pb_flag: true, eva_type: "high", ts: 1798646400000 },
    { index_code: "SZ399393", name: "国证地产", pe: 0, pb: 0.70, pe_percentile: 0, pb_percentile: 0.0692, pb_flag: true, eva_type: "low", ts: 1798646400000 },
  ] } });
  assert.equal(bank.metric, "PB");
  assert.equal(bank.pePercentile, 98.76);
  assert.equal(bank.pbPercentile, 62.68);
  assert.equal(bank.date, "2026-12-31");
  assert.equal(estate.pe, null);
  assert.equal(estate.pePercentile, null);
  const state = fundValuationState("SZ399986", [{ date: "2026-12-10", name: "中证银行", metric: "PB", percentile: 62.68 }], thresholds, "2026-12-31");
  assert.equal(state?.stale, true);
});

test("信号引擎：低估加码、高估暂停、首次进入高位减仓区间卖出 20%，过期估值不参与", async (context) => {
  const today = new Date("2026-12-04T04:00:00Z");
  context.mock.timers.enable({ apis: ["Date"], now: today });
  const flat = Array.from({ length: 32 }, () => 100);
  const history = flat.map((netWorth, i) => ({ date: new Date(Date.UTC(2026, 11, 3 - flat.length + i)).toISOString().slice(0, 10), netWorth }));
  const fund = (valuationIndexCode: string | null, holding = false) => ({
    name: "测试基金", category: "股票", strategyType: "CORE", valuationIndexCode,
    transactions: holding ? [{ id: 1, type: "BUY", amount: 10000, shares: 100, price: 100, fee: 0, date: new Date("2026-11-20T02:00:00Z"), dividendReinvest: false }] : [],
    netWorthHistory: history, metadataFetchedAt: today, purchaseStatus: "OPEN", purchaseLimit: null, purchaseLimitAsOf: today,
    pendingTransactions: [], signalExecutions: [],
  });
  const valuations = [
    { indexCode: "LOW", date: "2026-12-03", percentile: 20 },
    { indexCode: "FAIR", date: "2026-12-03", percentile: 50 },
    { indexCode: "HIGH", date: "2026-12-03", percentile: 75 },
    { indexCode: "SELL", date: "2026-12-02", percentile: 88 },
    { indexCode: "SELL", date: "2026-12-03", percentile: 91 },
    { indexCode: "STALE", date: "2026-11-01", percentile: 95 },
  ].map((row, id) => ({ id, provider: "DANJUAN", name: `指数${row.indexCode}`, metric: "PE", pe: 10, pb: 1, pePercentile: row.percentile, pbPercentile: null, providerTier: null, ...row }));
  const cases = [
    { fund: fund("FAIR"), action: "BUY", amount: 10000, signal: "分批买入" },
    { fund: fund("LOW"), action: "BUY", amount: 15000, signal: "分批买入" },
    { fund: fund("HIGH"), action: "NONE", amount: 0, signal: "估值偏高暂缓" },
    { fund: fund("SELL", true), action: "SELL", amount: 2000, signal: "估值高位减仓" },
    { fund: fund("STALE"), action: "BUY", amount: 10000, signal: "分批买入" },
    { fund: fund(null), action: "BUY", amount: 10000, signal: "分批买入" },
    { fund: { ...fund("SELL", true), signalExecutions: [{ executedDate: null, action: "SELL", status: "SKIPPED", signalDate: "2026-12-03" }] }, action: "NONE", amount: 0, signal: "持有" },
  ];
  const previous = { directions: prisma.investmentDirection.findMany, assets: prisma.householdAsset.findMany, policy: prisma.householdAssetPolicy.findUnique, valuations: prisma.indexValuation.findMany };
  Object.assign(prisma.investmentDirection, { findMany: async () => cases.map((item, id) => ({
    id, name: "测试组合", expectedAmount: 40000, categoryTargets: [{ categoryName: "股票", targetPercent: 100 }],
    funds: [{ id, code: String(id), ...item.fund }],
  })) });
  Object.assign(prisma.householdAsset, { findMany: async () => [] });
  Object.assign(prisma.householdAssetPolicy, { findUnique: async () => null });
  Object.assign(prisma.indexValuation, { findMany: async () => valuations });
  context.after(() => {
    Object.assign(prisma.investmentDirection, { findMany: previous.directions });
    Object.assign(prisma.householdAsset, { findMany: previous.assets });
    Object.assign(prisma.householdAssetPolicy, { findUnique: previous.policy });
    Object.assign(prisma.indexValuation, { findMany: previous.valuations });
  });
  const { signals } = await buildFundSignalResult(1);
  assert.deepEqual(signals.map((item) => item.signal), cases.map((item) => item.signal));
  assert.deepEqual(signals.map((item) => item.action), cases.map((item) => item.action));
  assert.deepEqual(signals.map((item) => item.actionAmount), cases.map((item) => item.amount));
  assert.match(signals[1].reason, /低估加码 ×1\.5/);
  assert.match(signals[4].reason, /超过 14 天未更新/);
});

test("按跟踪标的整名匹配估值指数，不做子串匹配", () => {
  const indices = [
    { indexCode: "SH000300", name: "沪深300" }, { indexCode: "SH000922", name: "中证红利" }, { indexCode: "SH000015", name: "上证红利" },
    { indexCode: "CSIH30269", name: "红利低波" }, { indexCode: "SZ399006", name: "创业板" }, { indexCode: "HKHSTECH", name: "恒生科技" },
    { indexCode: "HKHSI", name: "恒生指数" }, { indexCode: "HKHSCEI", name: "国企指数" }, { indexCode: "SH000688", name: "科创50" },
    { indexCode: "SH000978", name: "医药100" }, { indexCode: "NDX", name: "纳指100" }, { indexCode: "SP500", name: "标普500" }, { indexCode: "CSI930782", name: "500低波" },
  ];
  const code = (name: string) => matchTrackingIndex(name, indices)?.indexCode ?? null;
  assert.equal(code("沪深300指数"), "SH000300");
  assert.equal(code("中证红利指数"), "SH000922");
  assert.equal(code("上证红利指数"), "SH000015");
  assert.equal(code("中证红利低波动指数"), "CSIH30269");
  assert.equal(code("创业板指数(价格)"), "SZ399006");
  assert.equal(code("恒生科技指数"), "HKHSTECH");
  assert.equal(code("恒生指数"), "HKHSI");
  assert.equal(code("恒生中国企业指数"), "HKHSCEI");
  assert.equal(code("上证科创板50成份指数"), "SH000688");
  assert.equal(code("中证医药100指数"), "SH000978");
  assert.equal(code("纳斯达克100指数"), "NDX");
  assert.equal(code("标准普尔500指数"), "SP500");
  assert.equal(code("中证500低波动指数"), "CSI930782");
  assert.equal(code("恒生港股通红利低波动指数"), null);
  assert.equal(code("标普中国A股大盘红利低波50指数"), null);
  assert.equal(code("中证央企红利50指数"), null);
  assert.equal(code(null), null);
});
