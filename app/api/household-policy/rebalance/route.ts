import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getAuthenticatedUserId } from "@/lib/auth-scope";
import { parseRebalanceFunds } from "@/lib/fund-signal-engine";

const categories = ["EQUITY", "FIXED_INCOME", "GOLD", "CASH_FLOW", "OTHER"] as const;

export async function GET(request: Request) {
  const userId = await getAuthenticatedUserId();
  if (!userId) return NextResponse.json({ error: "未登录" }, { status: 401 });
  const [policy, householdResponse] = await Promise.all([
    prisma.householdAssetPolicy.findUnique({ where: { userId } }),
    fetch(new URL("/api/household-assets", request.url), { headers: { cookie: request.headers.get("cookie") || "" }, cache: "no-store" }),
  ]);
  const household = await householdResponse.json() as { allocationCurrent?: Array<{ category: string; value: number }>; assets?: Array<{ balance: string; platform?: string }>; allocationScopeNote?: string };
  if (!householdResponse.ok) return NextResponse.json({ error: "加载家庭资产配置失败" }, { status: 502 });
  const targetAllocation = policy ? JSON.parse(policy.targetAllocationJson) as Record<string, number> : { EQUITY: 40, FIXED_INCOME: 30, GOLD: 10, CASH_FLOW: 20, OTHER: 0 };
  const band = Number(policy?.rebalanceBandPercent ?? 5);
  const currentByCategory = new Map((household.allocationCurrent || []).map((row) => [row.category, Number(row.value)]));
  const total = [...currentByCategory.values()].reduce((sum, value) => sum + value, 0);
  const rows = categories.map((category) => {
    const currentValue = currentByCategory.get(category) || 0;
    const currentPercent = total > 0 ? currentValue / total * 100 : 0;
    const targetPercent = Number(targetAllocation[category] || 0);
    const targetValue = total * targetPercent / 100;
    const gapAmount = targetValue - currentValue;
    const outsideBand = Math.abs(currentPercent - targetPercent) > band;
    return { category, currentValue, currentPercent, targetPercent, targetValue, gapAmount, recommendedAction: outsideBand ? gapAmount > 0 ? "BUY" : "SELL" : "NONE", recommendedAmount: outsideBand ? Math.abs(gapAmount) : 0, status: outsideBand ? gapAmount > 0 ? "UNDERWEIGHT" : "OVERWEIGHT" : "WITHIN_BAND" };
  });
  const cashFlow = rows.find((row) => row.category === "CASH_FLOW");
  const emergencyCashAmount = Number(policy?.emergencyCashAmount ?? 0);
  // 个人养老金退休前不能支取，不计入现金安全垫
  const lockedCashValue = (household.assets || []).filter((asset) => asset.platform === "PERSONAL_PENSION").reduce((sum, asset) => sum + Math.max(0, Number(asset.balance) || 0), 0);
  const liquidCashValue = Math.max(0, (cashFlow?.currentValue || 0) - lockedCashValue);
  return NextResponse.json({ total, generatedAt: new Date().toISOString(), band, emergencyCashAmount, liquidCashValue, lockedCashValue, cashReserveGap: Math.max(0, emergencyCashAmount - liquidCashValue), rebalanceFunds: parseRebalanceFunds(policy?.rebalanceFundsJson), rows, note: "为权益、固收、黄金指定再平衡基金后，首页计划会按市值缺口的 25% 分批生成买卖动作（同一基金 30 天一次，买入不动用现金安全垫）；系统不会自动下单，卖出前请确认赎回费和到账时间。" });
}
