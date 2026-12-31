import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getAuthenticatedUserId } from "@/lib/auth-scope";

export async function GET() {
  const userId = await getAuthenticatedUserId();
  if (!userId) return NextResponse.json({ error: "未登录" }, { status: 401 });
  const where = { OR: [{ userId }, { userId: null }] };
  const orderBy = [{ startedAt: "desc" as const }, { id: "desc" as const }];
  const [runs, entries] = await Promise.all([
    prisma.dataSyncRun.findMany({ where, orderBy, take: 30 }),
    Promise.all(["NET_WORTH", "QIEMAN", "METADATA", "VALUATION"].map(async (kind) =>
      [kind, await prisma.dataSyncRun.findFirst({ where: { ...where, kind }, orderBy })] as const)),
  ]);
  const latest = Object.fromEntries(entries);
  return NextResponse.json({ latest, runs });
}
