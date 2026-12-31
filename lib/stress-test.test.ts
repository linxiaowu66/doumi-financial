import assert from "node:assert/strict";
import test from "node:test";
import { stressTest } from "./stress-test";

test("equity crash shrinks equity share and shows buy needed to restore targets", () => {
  const result = stressTest(
    [{ assetClass: "EQUITY", value: 400000 }, { assetClass: "FIXED_INCOME", value: 300000 }, { assetClass: "CASH_FLOW", value: 300000 }],
    { EQUITY: 40, FIXED_INCOME: 30, CASH_FLOW: 30 },
    { EQUITY: -30 },
    200000,
  );
  assert.equal(result.loss, 120000);
  assert.equal(result.lossPercent, 12);
  const equity = result.rows.find((row) => row.assetClass === "EQUITY")!;
  assert.equal(equity.afterPercent, 31.82);
  assert.equal(equity.gap, 72000); // 880000 × 40% − 280000
  assert.equal(result.buyNeeded, 72000);
  assert.equal(result.rows.find((row) => row.assetClass === "CASH_FLOW")!.after, 300000);
});
