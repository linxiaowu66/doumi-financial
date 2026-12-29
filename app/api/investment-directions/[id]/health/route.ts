import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getAuthenticatedUserId } from "@/lib/auth-scope";
import { toAdjustedHistory } from "@/lib/fund-nav-history";
import { categoryHealth, flowProfit, holdingsRisk, type HealthTransaction } from "@/lib/portfolio-health";

const shanghaiDay = (date: Date) => new Date(date.getTime() + 8 * 3600000).toISOString().slice(0, 10);

// GET - 组合体检：收益来源、分类配置、按当前持仓回看的风险
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getAuthenticatedUserId();
  if (!userId) return NextResponse.json({ error: "未登录" }, { status: 401 });
  const directionId = Number((await params).id);
  if (!Number.isInteger(directionId)) return NextResponse.json({ error: "参数错误" }, { status: 400 });

  const today = shanghaiDay(new Date());
  const yearStart = `${today.slice(0, 4)}-01-01`;
  const historyStart = shanghaiDay(new Date(Date.now() - 420 * 86400000));
  const direction = await prisma.investmentDirection.findFirst({
    where: { id: directionId, userId },
    include: {
      categoryTargets: true,
      funds: {
        include: {
          transactions: { orderBy: [{ date: "asc" }, { id: "asc" }] },
          netWorthHistory: { where: { date: { gte: historyStart, lte: today } }, orderBy: { date: "asc" }, select: { date: true, netWorth: true, adjustedNetWorth: true } },
        },
      },
    },
  });
  if (!direction) return NextResponse.json({ error: "投资方向不存在" }, { status: 404 });

  const funds = direction.funds.map((fund) => {
    const transactions: HealthTransaction[] = fund.transactions.map((tx) => ({
      type: tx.type, date: shanghaiDay(tx.date), amount: Number(tx.amount), shares: Number(tx.shares), price: Number(tx.price), fee: Number(tx.fee), dividendReinvest: tx.dividendReinvest,
    }));
    const lastRow = fund.netWorthHistory.at(-1);
    const endNav = fund.latestNetWorth !== null ? Number(fund.latestNetWorth) : lastRow ? Number(lastRow.netWorth) : null;
    const startRow = fund.netWorthHistory.filter((row) => row.date < yearStart).at(-1);
    const year = flowProfit(transactions, { from: yearStart, startNav: startRow ? Number(startRow.netWorth) : null, endNav });
    const total = flowProfit(transactions, { startNav: null, endNav });
    return {
      fundId: fund.id,
      fundName: fund.name,
      category: fund.category || "未分类",
      marketValue: total.endValue,
      yearProfit: year.profit,
      totalProfit: total.profit,
      history: toAdjustedHistory(fund.netWorthHistory),
    };
  });

  const totalValue = funds.reduce((sum, fund) => sum + fund.marketValue, 0);
  const sum = (key: "yearProfit" | "totalProfit") => funds.reduce((acc, fund) => acc + (fund[key] ?? 0), 0);
  const contributions = (key: "yearProfit" | "totalProfit") => {
    const rows = funds.filter((fund) => fund[key] !== null && Math.abs(fund[key]!) >= 0.5).map((fund) => ({ fundId: fund.fundId, fundName: fund.fundName, category: fund.category, profit: fund[key]!, held: fund.marketValue > 1 }));
    return {
      total: sum(key),
      gainers: rows.filter((row) => row.profit > 0).sort((a, b) => b.profit - a.profit).slice(0, 3),
      losers: rows.filter((row) => row.profit < 0).sort((a, b) => a.profit - b.profit).slice(0, 3),
      unavailable: funds.filter((fund) => fund[key] === null).map((fund) => fund.fundName),
    };
  };
  const risk = holdingsRisk(funds.filter((fund) => fund.marketValue > 1).map((fund) => ({ weight: fund.marketValue, history: fund.history })));

  return NextResponse.json({
    directionId,
    year: Number(yearStart.slice(0, 4)),
    totalValue,
    contributions: { year: contributions("yearProfit"), total: contributions("totalProfit") },
    categories: categoryHealth(funds.map((fund) => ({ category: fund.category, marketValue: fund.marketValue })), direction.categoryTargets.map((target) => ({ categoryName: target.categoryName, targetPercent: Number(target.targetPercent) }))),
    risk,
  });
}
