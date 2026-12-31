import prisma from "@/lib/prisma";
import { finishDataSyncRun, startDataSyncRun } from "@/lib/data-sync";
import { fetchValuations, VALUATION_PROVIDERS, type ValuationProvider } from "@/lib/index-valuation";
import { getSystemSettings } from "@/lib/system-settings";

export async function currentValuationProvider(): Promise<ValuationProvider> {
  const settings = await getSystemSettings();
  const value = settings.valuation_provider as ValuationProvider;
  return VALUATION_PROVIDERS.some((item) => item.value === value) ? value : "DANJUAN";
}

/** 指数估值是公开数据，不区分用户；cron 调用时 userId 为 null。 */
export async function syncIndexValuations(userId: number | null, scope: "manual" | "cron") {
  const provider = await currentValuationProvider();
  const run = await startDataSyncRun(userId, "VALUATION", `${scope}:${provider}`);
  try {
    const readings = await fetchValuations(provider);
    for (const reading of readings) {
      const data = { name: reading.name, metric: reading.metric, pe: reading.pe, pb: reading.pb, pePercentile: reading.pePercentile, pbPercentile: reading.pbPercentile, providerTier: reading.providerTier };
      await prisma.indexValuation.upsert({
        where: { provider_indexCode_date: { provider, indexCode: reading.indexCode, date: reading.date } },
        update: data,
        create: { provider, indexCode: reading.indexCode, date: reading.date, ...data },
      });
    }
    const asOfDate = readings.map((item) => item.date).sort().at(-1) ?? null;
    await finishDataSyncRun(run.id, { status: "SUCCESS", itemCount: readings.length, asOfDate, detailsJson: { provider } });
    return { provider, count: readings.length, asOfDate };
  } catch (error) {
    await finishDataSyncRun(run.id, { status: "FAILED", errorMessage: error instanceof Error ? error.message : "指数估值同步失败" });
    throw error;
  }
}

/** 每个指数最新一条估值（只取最近 60 天内有数据的指数）。 */
export async function latestIndexValuations(provider: ValuationProvider) {
  const since = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
  const rows = await prisma.indexValuation.findMany({ where: { provider, date: { gte: since } }, orderBy: [{ indexCode: "asc" }, { date: "desc" }] });
  const latest = new Map<string, (typeof rows)[number]>();
  for (const row of rows) if (!latest.has(row.indexCode)) latest.set(row.indexCode, row);
  return [...latest.values()];
}
