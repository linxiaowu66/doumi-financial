import prisma from "@/lib/prisma";
import { fetchFundMetadata } from "@/lib/fund-metadata";
import { finishDataSyncRun, startDataSyncRun } from "@/lib/data-sync";
import { matchTrackingIndex } from "@/lib/index-valuation";
import { currentValuationProvider, latestIndexValuations } from "@/lib/sync-index-valuation";

export async function syncFundMetadata(userId: number, scope: "all" | "cron") {
  const run = await startDataSyncRun(userId, "METADATA", scope);
  const results: Array<{ id: number; name: string; success: boolean; error?: string }> = [];
  try {
    const funds = await prisma.fund.findMany({ where: { direction: { userId } }, select: { id: true, code: true, name: true, valuationIndexCode: true, valuationIndexSource: true } });
    // 估值数据为空（例如估值同步失败）时不动已有的自动关联，避免被清空
    const indices = await latestIndexValuations(await currentValuationProvider());
    const valuation = { auto: 0, unmatched: [] as Array<{ id: number; name: string; trackingIndexName: string }> };
    const snapshots = new Map<string, Awaited<ReturnType<typeof fetchFundMetadata>>>();
    for (const { id, code, name, valuationIndexCode, valuationIndexSource } of funds) {
      try {
        const metadata = snapshots.get(code) ?? await fetchFundMetadata(code);
        snapshots.set(code, metadata);
        // 按跟踪标的自动关联估值指数；用户手动设置过的不改
        const match = indices.length > 0 ? matchTrackingIndex(metadata.trackingIndexName, indices) : undefined;
        const autoLink = valuationIndexSource !== "MANUAL" && match !== undefined
          ? { valuationIndexCode: match?.indexCode ?? null, valuationIndexSource: match ? "AUTO" : null }
          : {};
        await prisma.fund.update({ where: { id, code, direction: { userId } }, data: { ...metadata, ...autoLink, metadataFetchedAt: metadata.purchaseLimitAsOf } });
        const linked = "valuationIndexCode" in autoLink ? autoLink.valuationIndexCode : valuationIndexCode;
        if (linked && (autoLink.valuationIndexSource ?? valuationIndexSource) === "AUTO") valuation.auto += 1;
        else if (!linked && valuationIndexSource !== "MANUAL" && metadata.trackingIndexName) valuation.unmatched.push({ id, name, trackingIndexName: metadata.trackingIndexName });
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
      detailsJson: { total, success, failed, valuationAuto: valuation.auto, valuationUnmatched: valuation.unmatched.length },
    });
    return { total, success, results, valuation };
  } catch (error) {
    await finishDataSyncRun(run.id, { status: "FAILED", errorMessage: error instanceof Error ? error.message : "基金资料同步失败" });
    throw error;
  }
}
