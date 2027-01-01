import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { fundBuyShares, roundFundShares } from '@/lib/fund-shares';
import { updateActualAmountByFundId } from '@/lib/investment-direction';
import { getAuthenticatedUserId } from '@/lib/auth-scope';

// DELETE - 删除交易记录
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await getAuthenticatedUserId();
    if (!userId) return NextResponse.json({ error: '未登录' }, { status: 401 });
    const { id } = await params;

    // 先获取交易记录以获取 fundId
    const transaction = await prisma.transaction.findUnique({
      where: { id: parseInt(id) },
      select: { fundId: true, fund: { select: { direction: { select: { userId: true } } } } },
    });

    if (!transaction || transaction.fund.direction.userId !== userId) {
      return NextResponse.json({ error: '交易记录不存在' }, { status: 404 });
    }

    await prisma.transaction.delete({
      where: { id: parseInt(id) },
    });

    // 更新投资方向的实际投入金额
    await updateActualAmountByFundId(transaction.fundId);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('删除交易记录失败:', error);
    return NextResponse.json({ error: '删除交易记录失败' }, { status: 500 });
  }
}

// PUT - 更新交易记录
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await getAuthenticatedUserId();
    if (!userId) return NextResponse.json({ error: '未登录' }, { status: 401 });
    const { id } = await params;
    const body = await request.json();
    const { type, amount, shares, price, fee, date, dividendReinvest, remark } =
      body;

    // 先获取交易记录以获取 fundId
    const oldTransaction = await prisma.transaction.findUnique({
      where: { id: parseInt(id) },
      select: {
        fundId: true,
        fund: { select: { direction: { select: { type: true, userId: true } } } },
      },
    });

    if (!oldTransaction || oldTransaction.fund.direction.userId !== userId) {
      return NextResponse.json({ error: '交易记录不存在' }, { status: 404 });
    }

    const finalAmount = parseFloat(amount);
    // 分红的净值只用于展示，允许为 0（现金分红）
    const finalPrice = type === 'DIVIDEND' && (price === undefined || price === null || price === '') ? 0 : parseFloat(price);
    const finalFee = fee ? parseFloat(fee) : 0;
    const priceValid = type === 'DIVIDEND' ? finalPrice >= 0 : finalPrice > 0;
    if (!Number.isFinite(finalAmount) || !Number.isFinite(finalPrice) || !priceValid || !Number.isFinite(finalFee)) {
      return NextResponse.json({ error: '交易金额、净值和手续费必须是有效数字' }, { status: 400 });
    }
    // 基金份额按平台确认规则保留两位小数；股票保持原值
    const isStockDirection = oldTransaction.fund.direction.type === 'STOCK';
    const finalShares = isStockDirection
      ? parseFloat(shares)
      : type === 'BUY'
        ? fundBuyShares(finalAmount, finalFee, finalPrice)
        : roundFundShares(parseFloat(shares));

    const transaction = await prisma.transaction.update({
      where: { id: parseInt(id) },
      data: {
        type,
        amount: finalAmount,
        shares: finalShares,
        price: finalPrice,
        fee: finalFee,
        date: new Date(date),
        dividendReinvest: dividendReinvest || false,
        remark,
      },
    });

    // 更新投资方向的实际投入金额
    await updateActualAmountByFundId(oldTransaction.fundId);

    return NextResponse.json(transaction);
  } catch (error) {
    console.error('更新交易记录失败:', error);
    return NextResponse.json({ error: '更新交易记录失败' }, { status: 500 });
  }
}
