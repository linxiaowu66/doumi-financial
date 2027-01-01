import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { fundBuyShares } from '@/lib/fund-shares';
import { updateActualAmountByFundId } from '@/lib/investment-direction';
import { getAuthenticatedUserId } from '@/lib/auth-scope';

// DELETE - 删除计划买入
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await getAuthenticatedUserId();
    if (!userId) return NextResponse.json({ error: '未登录' }, { status: 401 });
    const { id } = await params;
    const result = await prisma.plannedPurchase.deleteMany({
      where: { id: parseInt(id), fund: { direction: { userId } } },
    });
    if (!result.count) return NextResponse.json({ error: '计划不存在' }, { status: 404 });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('删除计划买入失败:', error);
    return NextResponse.json({ error: '删除计划买入失败' }, { status: 500 });
  }
}

// PUT - 更新计划买入（标记为已完成）
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await getAuthenticatedUserId();
    if (!userId) return NextResponse.json({ error: '未登录' }, { status: 401 });
    const { id } = await params;
    const body = await request.json();
    const nextStatus = body.status || 'COMPLETED';
    const plan = await prisma.plannedPurchase.updateMany({
      where: { id: parseInt(id), fund: { direction: { userId } } },
      data: {
        status: nextStatus,
        purchasedAt: nextStatus === 'COMPLETED' ? new Date() : null,
      },
    });

    if (!plan.count) return NextResponse.json({ error: '计划不存在' }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('更新计划买入失败:', error);
    return NextResponse.json({ error: '更新计划买入失败' }, { status: 500 });
  }
}

// POST - 执行计划买入（转为实际交易）
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await getAuthenticatedUserId();
    if (!userId) return NextResponse.json({ error: '未登录' }, { status: 401 });
    const { id } = await params;
    const body = await request.json();
    const { price, fee, date } = body;

    if (!price || !date) {
      return NextResponse.json(
        { error: '净值和日期不能为空' },
        { status: 400 }
      );
    }

    // 获取计划
    const plan = await prisma.plannedPurchase.findUnique({
      where: { id: parseInt(id) },
      include: { fund: { include: { direction: { select: { userId: true, type: true } } } } },
    });

    if (!plan || plan.fund.direction.userId !== userId) {
      return NextResponse.json({ error: '计划不存在' }, { status: 404 });
    }

    // 计算份额
    const plannedAmount = parseFloat(plan.plannedAmount.toString());
    // 基金份额按平台确认规则保留两位小数
    const shares = plan.fund.direction.type === 'STOCK'
      ? (plannedAmount - (fee || 0)) / parseFloat(price)
      : fundBuyShares(plannedAmount, fee || 0, parseFloat(price));

    // 创建交易记录
    const transaction = await prisma.transaction.create({
      data: {
        fundId: plan.fundId,
        type: 'BUY',
        amount: parseFloat(plan.plannedAmount.toString()),
        shares,
        price: parseFloat(price),
        fee: fee || 0,
        date: new Date(date),
        remark: `执行计划买入 #${id}`,
      },
    });

    // 标记计划为已完成
    await prisma.plannedPurchase.update({
      where: { id: parseInt(id) },
      data: {
        status: 'COMPLETED',
        purchasedAt: new Date(date),
      },
    });

    // 更新投资方向的实际投入金额
    await updateActualAmountByFundId(plan.fundId);

    return NextResponse.json({ transaction, plan });
  } catch (error) {
    console.error('执行计划买入失败:', error);
    return NextResponse.json({ error: '执行计划买入失败' }, { status: 500 });
  }
}
