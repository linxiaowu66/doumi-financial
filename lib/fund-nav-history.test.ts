import assert from "node:assert/strict";
import test from "node:test";
import { buildAdjustedRows, toAdjustedHistory } from "./fund-nav-history";

test("分红日用官方日增长率链接复权净值", () => {
  const rows = buildAdjustedRows([
    { date: "2026-01-05", unit: 1.2, growthPct: null },
    { date: "2026-01-06", unit: 1.212, growthPct: 1 },
    // 每份分红 0.2 元：单位净值下跌约 16%，官方日增长率为 +0.5%
    { date: "2026-01-07", unit: 1.01802, growthPct: 0.5 },
  ]);
  assert.equal(rows.length, 3);
  assert.ok(Math.abs(rows[1].adjusted - 1.212) < 1e-9);
  assert.ok(Math.abs(rows[2].adjusted - 1.212 * 1.005) < 1e-9);
});

test("增量同步从库中已有复权值续接", () => {
  const rows = buildAdjustedRows([
    { date: "2026-01-05", unit: 1, growthPct: null },
    { date: "2026-01-06", unit: 1.1, growthPct: 10 },
  ], { date: "2026-01-05", adjusted: 3 });
  assert.deepEqual(rows.map((row) => Number(row.adjusted.toFixed(6))), [3, 3.3]);
  assert.deepEqual(buildAdjustedRows([{ date: "2026-01-06", unit: 1, growthPct: null }], { date: "2026-01-01", adjusted: 3 }), []);
});

test("信号序列混用复权和单位净值，并缩放到最新单位净值", () => {
  const history = toAdjustedHistory([
    { date: "2026-01-05", netWorth: 1.2, adjustedNetWorth: 2.4 },
    { date: "2026-01-06", netWorth: 1.0, adjustedNetWorth: 2.4 }, // 分红日：复权不变
    { date: "2026-01-07", netWorth: 1.1, adjustedNetWorth: null }, // 每日任务新写入、尚无复权值
  ]);
  assert.deepEqual(history.map((point) => Number(point.value.toFixed(6))), [1, 1, 1.1]);
});
