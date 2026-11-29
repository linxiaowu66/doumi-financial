import prisma from "@/lib/prisma";
import { fetchFundMetadata } from "@/lib/fund-metadata";
import { finishDataSyncRun, startDataSyncRun } from "@/lib/data-sync";

export async function syncFundMetadata(userId: number, scope: "all" | "cron") {
  const run = await startDataSyncRun(userId, "METADATA", scope);
  const results: Array<{ id: number; name: string; success: boolean; error?: string }> = [];
  try {
    const funds = await prisma.fund.findMany({ where: { direction: { userId } }, select: { id: true, code: true, name: true } });
    const snapshots = new Map<string, Awaited<ReturnType<typeof fetchFundMetadata>>>();
    for (const { id, code, name } of funds) {
      try {
        const metadata = snapshots.get(code) ?? await fetchFundMetadata(code);
        snapshots.set(code, metadata);
        await prisma.fund.update({ where: { id, code, direction: { userId } }, data: { ...metadata, metadataFetchedAt: metadata.purchaseLimitAsOf } });
        results.push({ id, name, success: true });
      } catch (error) {
        results.push({ id, name, success: false, error: error instanceof Error ? error.message : "同步失败" });
      }
    }
    const total = funds.length;
    const success = results.filter((item) => item.success).length;
    const failed = total - success;
    await finishDataSyncRun(run.id, {
      status: failed ? "FAILED" : "SUCCESS", itemCount: success,
      errorMessage: failed ? `${total} 条中 ${failed} 条同步失败` : null,
      detailsJson: { total, success, failed },
    });
    return { total, success, results };
  } catch (error) {
    await finishDataSyncRun(run.id, { status: "FAILED", errorMessage: error instanceof Error ? error.message : "基金资料同步失败" });
    throw error;
  }
}
