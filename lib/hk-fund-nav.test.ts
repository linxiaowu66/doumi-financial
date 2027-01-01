import assert from "node:assert/strict";
import test from "node:test";
import { fetchHkFundLatestNav, fetchHkFundNavHistory, isHkMutualFund } from "./hk-fund-nav";

function mockFetch(rows: Array<Record<string, unknown>>) {
  const calls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    if (url.includes("OpenApiHander")) return new Response(JSON.stringify({ Code: "1", Message: "Ok", Data: rows }));
    return new Response("<script>var hkfcode = '1000000001';</script>");
  }) as typeof fetch;
  return calls;
}

test("recognizes mainland-Hong Kong mutual recognition fund codes", () => {
  assert.equal(isHkMutualFund("968001"), true);
  assert.equal(isHkMutualFund("110020"), false);
  assert.equal(isHkMutualFund("9680011"), false);
});

test("reads NAV history through the internal code and sorts ascending", async () => {
  const calls = mockFetch([
    { FCODE: "968001", NAV: 101.5, NAVCHGRT: 0.5, PDATE: "2026-12-30" },
    { FCODE: "968001", NAV: 101, NAVCHGRT: "", PDATE: "2026-12-29" },
  ]);
  const rows = await fetchHkFundNavHistory("968001", 10);
  assert.deepEqual(rows, [
    { date: "2026-12-29", unit: 101, growthPct: null },
    { date: "2026-12-30", unit: 101.5, growthPct: 0.5 },
  ]);
  assert.ok(calls.some((url) => url.includes("hkfcode=1000000001") && url.includes("pagesize=10")));
  assert.deepEqual(await fetchHkFundLatestNav("968001"), { netWorth: 101.5, netWorthDate: "2026-12-30", growthPct: 0.5 });
});

test("rejects a response that contains another fund", async () => {
  mockFetch([{ FCODE: "968002", NAV: 18, NAVCHGRT: 0, PDATE: "2026-12-30" }]);
  await assert.rejects(fetchHkFundNavHistory("968001"), /其他基金/);
});
