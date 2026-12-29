import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getAuthenticatedUserId } from "@/lib/auth-scope";
import { finishDataSyncRun, startDataSyncRun } from "@/lib/data-sync";
import { syncFundNavHistory } from "@/lib/fund-nav-history";

// POST - 补齐当前用户全部基金约 5 年的历史净值和复权净值
export async function POST() {
  const userId = await getAuthenticatedUserId();
  if (!userId) return NextResponse.json({ error: "未登录" }, { status: 401 });
  const run = await startDataSyncRun(userId, "NET_WORTH", "history-backfill");
  try {
    const funds = await prisma.fund.findMany({ where: { direction: { userId } }, select: { id: true, code: true } });
    const result = await syncFundNavHistory(funds, "full");
    await finishDataSyncRun(run.id, {
      status: result.success === 0 && result.errors.length > 0 ? "FAILED" : "SUCCESS",
      asOfDate: result.lastDate,
      itemCount: result.rows,
      errorMessage: result.errors.length > 0 ? `${result.errors.length} 个基金代码历史净值补齐失败` : null,
      detailsJson: result,
    });
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "历史净值补齐失败";
    await finishDataSyncRun(run.id, { status: "FAILED", errorMessage: message });
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
