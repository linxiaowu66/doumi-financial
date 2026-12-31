import assert from "node:assert/strict";
import test from "node:test";
import { beijingDay, holidayKey, isTradingDay } from "./workday";

test("节假日按北京时间日期存储，与服务器时区无关", () => {
  assert.equal(holidayKey("2026-10-01").toISOString(), "2026-09-30T16:00:00.000Z");
  assert.equal(beijingDay(holidayKey("2026-10-01")), "2026-10-01");
  // 北京时间 10 月 1 日 07:00（UTC 前一天 23:00）仍算 10 月 1 日
  assert.equal(beijingDay(new Date("2026-09-30T23:00:00Z")), "2026-10-01");
});

test("周末一律休市，调休上班日也不是交易日；工作日标记休市才休市", () => {
  const holidays = new Map([["2026-10-01", "HOLIDAY"], ["2026-10-10", "WORKDAY"]]);
  assert.equal(isTradingDay("2026-10-01", holidays), false);
  assert.equal(isTradingDay("2026-10-10", holidays), false); // 周六调休上班
  assert.equal(isTradingDay("2026-10-11", holidays), false); // 周日
  assert.equal(isTradingDay("2026-10-09", holidays), true);
});
