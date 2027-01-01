import assert from "node:assert/strict";
import test from "node:test";
import { fundBuyShares, roundFundShares } from "./fund-shares";

test("rounds fund shares to two decimals, half up, without float artifacts", () => {
  assert.equal(roundFundShares(17.18343), 17.18);
  assert.equal(roundFundShares(3257.6555), 3257.66);
  assert.equal(roundFundShares(2379.24995), 2379.25);
  assert.equal(roundFundShares(-11.84995), -11.85);
});

test("buy shares = (amount - fee) / NAV rounded to two decimals", () => {
  assert.equal(fundBuyShares(3000, 6, 174.2376), 17.18);
  assert.equal(fundBuyShares(2000, 6, 168.2707), 11.85);
  assert.equal(fundBuyShares(1000, 0, 0), 0);
});
