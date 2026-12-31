import assert from "node:assert/strict";
import test from "node:test";
import { householdChecks, periodReturn, type ReviewInput } from "./household-review";

const tx = (type: string, date: string, amount: number, shares: number, price = 1) => ({ type, date, amount, shares, price, fee: 0, dividendReinvest: false });

test("区间收益按资金加权：年中投入只按持有天数计入本金", () => {
  const fund = { fundId: 1, transactions: [tx("BUY", "2025-06-01", 100, 100), tx("BUY", "2026-07-02", 100, 100)], navs: [{ date: "2025-12-31", nav: 1 }], endNav: 1.05 };
  const year = periodReturn([fund], "2026-01-01", "2026-12-31");
  assert.equal(Math.round(year.profit), 10);
  assert.ok(Math.abs(year.rate! - 10 / 150 * 100) < 0.5);
  assert.equal(year.excluded, 0);
  // 缺少期初净值的基金不计入
  const missing = periodReturn([{ ...fund, navs: [] }], "2026-01-01", "2026-12-31");
  assert.equal(missing.excluded, 1);
  assert.equal(missing.rate, null);
  // 开始以来：期初为 0
  assert.equal(Math.round(periodReturn([fund], null, "2026-12-31").profit), 10);
});

test("体检清单：安全垫不足为严重，集中账户和配置偏离为警告", () => {
  const input: ReviewInput = {
    householdTotal: 1000000,
    rows: [{ assetClass: "EQUITY", value: 520000 }, { assetClass: "FIXED_INCOME", value: 230000 }, { assetClass: "CASH_FLOW", value: 250000 }],
    targets: { EQUITY: 40, FIXED_INCOME: 30, GOLD: 5, CASH_FLOW: 25 }, bandPercent: 5,
    emergencyCashAmount: 200000, liquidCash: 190000, lockedCash: 60000,
    satellite: { value: 50000, percent: 5, capPercent: 8, overCap: false },
    accounts: [{ name: "示例证券账户", value: 250000 }, { name: "示例基金组合", value: 100000 }],
    funds: [
      { fundName: "示例红利A", marketValue: 30000, holdings: ["甲", "乙", "丙", "丁", "戊", "己"] },
      { fundName: "示例红利B", marketValue: 20000, holdings: ["甲", "乙", "丙", "丁", "戊", "庚"] },
    ],
    staleNavFunds: [], staleSnapshots: [{ name: "示例策略账户", asOf: "2026-11-30", days: 31 }], dueAssets: [],
    pendingSells: [], belowStopLine: [], heldBySkip: [], purchaseBlocked: [], rebalanceNotes: [],
  };
  const checks = householdChecks(input);
  const byKey = new Map(checks.map((check) => [check.key, check]));
  assert.equal(checks[0].key, "reserve");
  assert.equal(byKey.get("reserve")?.status, "alert");
  assert.equal(byKey.get("allocation")?.status, "warn");
  assert.equal(byKey.get("account-concentration")?.status, "warn");
  assert.equal(byKey.get("holding-overlap")?.status, "info");
  assert.equal(byKey.get("freshness")?.status, "warn");
  assert.equal(byKey.get("satellite")?.status, "ok");
});
