import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getAuthenticatedUserId } from "@/lib/auth-scope";

export async function GET(request: Request) {
  const userId = await getAuthenticatedUserId();
  if (!userId) return NextResponse.json({ error: "未登录" }, { status: 401 });
  const days = Math.min(90, Math.max(7, Number(new URL(request.url).searchParams.get("days") || 30)));
  const from = new Date();
  from.setDate(from.getDate() - days);
  const executions = await prisma.fundSignalExecution.findMany({
    where: { userId, signalDate: { gte: from.toISOString().slice(0, 10) } },
    select: { action: true, status: true, suggestedAmount: true, executedAmount: true },
  });
  const suggestedAmount = executions.reduce((sum, item) => sum + Number(item.suggestedAmount), 0);
  const executedAmount = executions.reduce((sum, item) => sum + Number(item.executedAmount), 0);
  const completed = executions.filter((item) => item.status === "EXECUTED" || item.status === "PARTIAL");
  const buyCount = executions.filter((item) => item.action === "BUY").length;
  const sellCount = executions.filter((item) => item.action === "SELL").length;
  const skippedCount = executions.filter((item) => item.status === "SKIPPED").length;
  return NextResponse.json({
    days,
    count: executions.length,
    completedCount: completed.length,
    buyCount,
    sellCount,
    skippedCount,
    suggestedAmount: Number(suggestedAmount.toFixed(2)),
    executedAmount: Number(executedAmount.toFixed(2)),
    adherenceRate: suggestedAmount > 0 ? Number((executedAmount / suggestedAmount * 100).toFixed(1)) : null,
    note: executions.length === 0 ? "最近没有已确认的信号执行记录；先记录执行或跳过，系统才能评估策略是否适合你。" : "执行率只衡量是否按建议金额记录，不代表收益，也不代表建议一定正确。",
  });
}
