import { NextResponse } from "next/server";
import { getAuthenticatedUserId } from "@/lib/auth-scope";
import { valuationPercentile, VALUATION_PROVIDERS } from "@/lib/index-valuation";
import { currentValuationProvider, latestIndexValuations, syncIndexValuations } from "@/lib/sync-index-valuation";

// GET - 当前数据源下每个指数的最新估值，供基金关联指数和策略中枢展示
export async function GET() {
  const userId = await getAuthenticatedUserId();
  if (!userId) return NextResponse.json({ error: "未登录" }, { status: 401 });
  const provider = await currentValuationProvider();
  const rows = await latestIndexValuations(provider);
  return NextResponse.json({
    provider,
    providerLabel: VALUATION_PROVIDERS.find((item) => item.value === provider)?.label ?? provider,
    indices: rows.map((row) => {
      const reading = { metric: row.metric as "PE" | "PB", pePercentile: row.pePercentile === null ? null : Number(row.pePercentile), pbPercentile: row.pbPercentile === null ? null : Number(row.pbPercentile) };
      return { indexCode: row.indexCode, name: row.name, date: row.date, metric: row.metric, pe: row.pe === null ? null : Number(row.pe), pb: row.pb === null ? null : Number(row.pb), percentile: valuationPercentile(reading) };
    }).sort((a, b) => a.name.localeCompare(b.name, "zh-CN")),
  });
}

// POST - 立即同步指数估值
export async function POST() {
  const userId = await getAuthenticatedUserId();
  if (!userId) return NextResponse.json({ error: "未登录" }, { status: 401 });
  try {
    return NextResponse.json(await syncIndexValuations(userId, "manual"));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "指数估值同步失败" }, { status: 502 });
  }
}
