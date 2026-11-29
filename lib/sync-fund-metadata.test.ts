import assert from "node:assert/strict";
import test from "node:test";
import prisma from "./prisma";
import { syncFundMetadata } from "./sync-fund-metadata";

test("按用户登记资料同步，部分来源失败时只更新成功的基金", async (context) => {
  const start = context.mock.fn(async (input: { data: unknown }) => ({ id: 73, ...input }));
  const finish = context.mock.fn(async (input: { where: { id: number }; data: { status: string; itemCount: number } }) => input);
  const list = context.mock.fn(async (_input: { where: unknown }) => [
    { id: 1, code: "111111", name: "甲" }, { id: 2, code: "222222", name: "乙" },
    { id: 3, code: "111111", name: "甲" },
  ]);
  const write = context.mock.fn(async (input: { where: { id: number }; data: { purchaseStatus: string } }) => input);
  const previousFund = { findMany: prisma.fund.findMany, update: prisma.fund.update };
  const previousRun = { create: prisma.dataSyncRun.create, update: prisma.dataSyncRun.update };
  Object.assign(prisma.fund, { findMany: list, update: write });
  Object.assign(prisma.dataSyncRun, { create: start, update: finish });
  context.after(() => {
    Object.assign(prisma.fund, previousFund);
    Object.assign(prisma.dataSyncRun, previousRun);
  });
  const source = context.mock.method(globalThis, "fetch", async (url: string) =>
    url.includes("222222") ? new Response(null, { status: 503 }) : new Response("交易状态：暂停申购"));
  const result = await syncFundMetadata(12, "cron");
  assert.deepEqual(start.mock.calls[0].arguments[0].data, { userId: 12, kind: "METADATA", scope: "cron" });
  assert.deepEqual(list.mock.calls[0].arguments[0].where, { direction: { userId: 12 } });
  assert.equal(source.mock.callCount(), 4);
  assert.equal(result.success, 2);
  assert.deepEqual(write.mock.calls.map(call => call.arguments[0].where.id), [1, 3]);
  assert.equal(write.mock.calls[0].arguments[0].data.purchaseStatus, "SUSPENDED");
  const stored = finish.mock.calls[0].arguments[0];
  assert.equal(stored.where.id, 73);
  assert.equal(stored.data.status, "FAILED");
  assert.equal(stored.data.itemCount, 2);
});
