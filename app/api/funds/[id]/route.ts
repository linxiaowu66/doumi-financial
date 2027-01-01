import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { updateInvestmentDirectionActualAmount } from '@/lib/investment-direction';
import { getAuthenticatedUserId } from '@/lib/auth-scope';
import { matchTrackingIndex } from '@/lib/index-valuation';
import { currentValuationProvider, latestIndexValuations } from '@/lib/sync-index-valuation';

// GET - 获取基金详情
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await getAuthenticatedUserId();
    if (!userId) return NextResponse.json({ error: '未登录' }, { status: 401 });
    const { id } = await params;
    const fund = await prisma.fund.findUnique({
      where: { id: parseInt(id), direction: { userId } },
      include: {
        direction: true,
        transactions: {
          orderBy: { date: 'desc' },
        },
        plannedPurchases: {
          orderBy: { createdAt: 'desc' },
        },
        pendingTransactions: {
          where: { status: 'WAITING' },
          orderBy: { applyDate: 'desc' },
        },
      },
    });

    if (!fund) {
      return NextResponse.json({ error: '基金不存在' }, { status: 404 });
    }

    return NextResponse.json(fund);
  } catch (error) {
    console.error('获取基金详情失败:', error);
    return NextResponse.json({ error: '获取基金详情失败' }, { status: 500 });
  }
}

// PUT - 更新基金
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await getAuthenticatedUserId();
    if (!userId) return NextResponse.json({ error: '未登录' }, { status: 401 });
    const { id } = await params;
    const fundId = parseInt(id);
    const body = await request.json();
    const {
      code,
      name,
      category,
      strategyType,
      remark,
      confirmDays,
      defaultBuyFee,
      defaultSellFee,
      dividendReinvest,
      alertThreshold,
      takeProfitTrigger,
      takeProfitDrawdown,
      takeProfitSellPercent,
      directionId,
      valuationIndexCode,
      valuationIndexAuto,
    } = body;

    const optionalRules = { alertThreshold, takeProfitTrigger, takeProfitDrawdown, takeProfitSellPercent };
    if (strategyType !== undefined && !['CORE', 'TREND'].includes(strategyType)) {
      return NextResponse.json({ error: '投资策略类型无效' }, { status: 400 });
    }
    if (valuationIndexCode !== undefined && valuationIndexCode !== null && (typeof valuationIndexCode !== 'string' || valuationIndexCode.length > 40)) {
      return NextResponse.json({ error: '估值指数代码无效' }, { status: 400 });
    }
    if (Object.values(optionalRules).some((value) => value !== undefined && (!Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > 100))) {
      return NextResponse.json({ error: '涨跌预警比例必须在 0 到 100 之间' }, { status: 400 });
    }

    const oldFund = await prisma.fund.findUnique({
      where: { id: fundId },
      select: { directionId: true, valuationIndexCode: true, trackingIndexName: true, direction: { select: { userId: true } } },
    });

    if (!oldFund || oldFund.direction.userId !== userId) {
      return NextResponse.json({ error: '基金不存在' }, { status: 404 });
    }
    if (directionId !== undefined && !await prisma.investmentDirection.findFirst({ where: { id: parseInt(directionId), userId }, select: { id: true } })) {
      return NextResponse.json({ error: '目标投资方向不存在' }, { status: 404 });
    }

    // 估值指数：恢复自动时按跟踪标的立即匹配；用户改动（含清空）后记为手动，之后同步不再覆盖
    let valuationLink: { valuationIndexCode: string | null; valuationIndexSource: string | null } | null = null;
    if (valuationIndexAuto === true) {
      const match = matchTrackingIndex(oldFund.trackingIndexName, await latestIndexValuations(await currentValuationProvider()));
      valuationLink = { valuationIndexCode: match?.indexCode ?? null, valuationIndexSource: match ? 'AUTO' : null };
    } else if (valuationIndexCode !== undefined && (valuationIndexCode || null) !== oldFund.valuationIndexCode) {
      valuationLink = { valuationIndexCode: valuationIndexCode || null, valuationIndexSource: 'MANUAL' };
    }

    const fund = await prisma.fund.update({
      where: { id: fundId },
      data: {
        code,
        name,
        category,
        strategyType,
        remark,
        confirmDays: confirmDays ? parseInt(confirmDays) : undefined,
        defaultBuyFee,
        defaultSellFee,
        dividendReinvest: dividendReinvest === undefined ? undefined : dividendReinvest === true,
        alertThreshold: alertThreshold === undefined ? undefined : Number(alertThreshold),
        takeProfitTrigger: takeProfitTrigger === undefined ? undefined : Number(takeProfitTrigger),
        takeProfitDrawdown: takeProfitDrawdown === undefined ? undefined : Number(takeProfitDrawdown),
        takeProfitSellPercent: takeProfitSellPercent === undefined ? undefined : Number(takeProfitSellPercent),
        ...(directionId !== undefined && { directionId: parseInt(directionId) }),
        ...(valuationLink ?? {}),
      },
    });

    if (oldFund.directionId !== fund.directionId) {
      await Promise.all([
        updateInvestmentDirectionActualAmount(oldFund.directionId),
        updateInvestmentDirectionActualAmount(fund.directionId),
      ]);
    }

    return NextResponse.json(fund);
  } catch (error) {
    console.error('更新基金失败:', error);
    return NextResponse.json({ error: '更新基金失败' }, { status: 500 });
  }
}

// DELETE - 删除基金
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await getAuthenticatedUserId();
    if (!userId) return NextResponse.json({ error: '未登录' }, { status: 401 });
    const { id } = await params;
    const fundId = parseInt(id);

    const fund = await prisma.fund.findUnique({
      where: { id: fundId },
      select: { directionId: true, direction: { select: { userId: true } } },
    });

    if (!fund || fund.direction.userId !== userId) {
      return NextResponse.json({ error: '基金不存在' }, { status: 404 });
    }

    await prisma.fund.delete({
      where: { id: fundId },
    });

    await updateInvestmentDirectionActualAmount(fund.directionId);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('删除基金失败:', error);
    return NextResponse.json({ error: '删除基金失败' }, { status: 500 });
  }
}
