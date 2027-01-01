import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthenticatedUserId } from '@/lib/auth-scope';

// GET - 获取基金列表（可按投资方向筛选）
export async function GET(request: Request) {
  try {
    const userId = await getAuthenticatedUserId();
    if (!userId) return NextResponse.json({ error: '未登录' }, { status: 401 });
    const { searchParams } = new URL(request.url);
    const directionId = searchParams.get('directionId');

    const where = directionId
      ? { directionId: parseInt(directionId), direction: { userId } }
      : { direction: { userId } };

    const funds = await prisma.fund.findMany({
      where,
      include: {
        direction: true,
        transactions: {
          orderBy: { date: 'desc' },
        },
        plannedPurchases: {
          where: { status: 'PENDING' },
        },
        pendingTransactions: {
          where: { status: 'WAITING' },
          select: { id: true },
        },
        _count: {
          select: {
            transactions: true,
            plannedPurchases: {
              where: { status: 'PENDING' },
            },
          },
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    // 处理数据，将待确认交易数量注入到 _count 中
    const fundsWithCount = funds.map((fund) => {
      const pendingCount = fund.pendingTransactions.length;
      // 移除 pendingTransactions 数组，避免返回冗余数据（如果前端不需要详情）
      const { pendingTransactions, ...rest } = fund;
      
      return {
        ...rest,
        _count: {
          ...fund._count,
          pendingTransactions: pendingCount,
        },
      };
    });

    return NextResponse.json(fundsWithCount);
  } catch (error) {
    console.error('获取基金列表失败:', error);
    return NextResponse.json({ error: '获取基金列表失败' }, { status: 500 });
  }
}

// POST - 创建新基金
export async function POST(request: Request) {
  try {
    const userId = await getAuthenticatedUserId();
    if (!userId) return NextResponse.json({ error: '未登录' }, { status: 401 });
    const body = await request.json();
    const { 
      directionId, 
      code, 
      name, 
      category, 
      strategyType = 'CORE',
      remark,
      confirmDays = 1,
      defaultBuyFee = 0.15,
      defaultSellFee = 0.50,
      dividendReinvest = false,
      alertThreshold = 5,
      takeProfitTrigger = 8,
      takeProfitDrawdown = 3,
      takeProfitSellPercent = 50,
      valuationIndexCode = null,
    } = body;

    if (!directionId || !code || !name) {
      return NextResponse.json(
        { error: '投资方向、基金代码和名称不能为空' },
        { status: 400 }
      );
    }

    if (!['CORE', 'TREND'].includes(strategyType)) {
      return NextResponse.json({ error: '投资策略类型无效' }, { status: 400 });
    }

    if (valuationIndexCode !== null && (typeof valuationIndexCode !== 'string' || valuationIndexCode.length > 40)) {
      return NextResponse.json({ error: '估值指数代码无效' }, { status: 400 });
    }

    const takeProfitValues = [takeProfitTrigger, takeProfitDrawdown, takeProfitSellPercent];
    if (![alertThreshold, ...takeProfitValues].every((value) => Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 100)) {
      return NextResponse.json({ error: '涨跌预警比例必须在 0 到 100 之间' }, { status: 400 });
    }

    const owner = await prisma.investmentDirection.findFirst({ where: { id: parseInt(directionId), userId }, select: { id: true } });
    if (!owner) return NextResponse.json({ error: '投资方向不存在' }, { status: 404 });
    const fund = await prisma.fund.create({
      data: {
        directionId: parseInt(directionId),
        code,
        name,
        category,
        strategyType,
        remark,
        confirmDays: parseInt(confirmDays),
        defaultBuyFee,
        defaultSellFee,
        dividendReinvest: dividendReinvest === true,
        alertThreshold: Number(alertThreshold),
        takeProfitTrigger: Number(takeProfitTrigger),
        takeProfitDrawdown: Number(takeProfitDrawdown),
        takeProfitSellPercent: Number(takeProfitSellPercent),
        valuationIndexCode: valuationIndexCode || null,
        // 新建时选了就是手动；未选的等基金资料同步后按跟踪标的自动匹配
        valuationIndexSource: valuationIndexCode ? 'MANUAL' : null,
      },
      include: {
        direction: true,
      },
    });

    return NextResponse.json(fund);
  } catch (error) {
    console.error('创建基金失败:', error);
    return NextResponse.json({ error: '创建基金失败' }, { status: 500 });
  }
}
