import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { roundFundShares } from '@/lib/fund-shares';
import { updateActualAmountByFundId } from '@/lib/investment-direction';
import { getAuthenticatedUserId } from '@/lib/auth-scope';

// POST - 创建交易记录
export async function POST(request: Request) {
  try {
    const userId = await getAuthenticatedUserId();
    if (!userId) return NextResponse.json({ error: '未登录' }, { status: 401 });
    const body = await request.json();
    const {
      fundId,
      type,
      amount,
      shares,
      price,
      fee,
      date,
      dividendReinvest,
      remark,
      pendingTransactionId,
    } = body;

    if (!fundId || !type || !date) {
      return NextResponse.json(
        { error: '基金ID、交易类型和日期不能为空' },
        { status: 400 }
      );
    }

    // 验证交易类型
    if (!['BUY', 'SELL', 'DIVIDEND'].includes(type)) {
      return NextResponse.json(
        { error: '交易类型必须是 BUY、SELL 或 DIVIDEND' },
        { status: 400 }
      );
    }

    // 分红的净值只用于展示（现金分红为 0，再投资为 金额 ÷ 份额），允许为 0；其他类型必须大于 0
    let finalPrice = 0;
    if (type === 'DIVIDEND') {
      finalPrice = price === undefined || price === null || price === '' ? 0 : parseFloat(price);
      if (!Number.isFinite(finalPrice) || finalPrice < 0) {
        return NextResponse.json({ error: '净值不能为负数' }, { status: 400 });
      }
    } else {
      // 其他类型：price必须有效
      if (price === undefined || price === null) {
        return NextResponse.json(
          { error: '净值不能为空' },
          { status: 400 }
        );
      }
      finalPrice = parseFloat(price);
      if (isNaN(finalPrice) || finalPrice <= 0) {
        return NextResponse.json(
          { error: '净值必须大于0' },
          { status: 400 }
        );
      }
    }

    const parsedFundId = parseInt(fundId);
    const owner = await prisma.fund.findFirst({ where: { id: parsedFundId, direction: { userId } }, select: { id: true, direction: { select: { type: true } } } });
    if (!owner) return NextResponse.json({ error: '基金不存在' }, { status: 404 });
    // 基金份额按平台确认规则保留两位小数；股票保持原值
    const parsedShares = parseFloat(shares);
    const finalShares = owner.direction.type === 'STOCK' ? parsedShares : roundFundShares(parsedShares);
    const transactionData = {
      fundId: parsedFundId,
      type,
      amount: parseFloat(amount),
      shares: finalShares,
      price: finalPrice,
      fee: fee ? parseFloat(fee) : 0,
      date: new Date(date),
      dividendReinvest: dividendReinvest || false,
      remark,
    };
    const pendingId = pendingTransactionId ? parseInt(pendingTransactionId) : null;

    if (pendingId) {
      const pending = await prisma.pendingTransaction.findFirst({
        where: { id: pendingId, fundId: parsedFundId, type: "DIVIDEND", status: "WAITING" },
        select: { id: true },
      });
      if (!pending || type !== "DIVIDEND") {
        return NextResponse.json({ error: "待确认分红不存在或已处理" }, { status: 400 });
      }
    }

    const transaction = pendingId
      ? await prisma.$transaction(async (tx) => {
          const claimed = await tx.pendingTransaction.updateMany({
            where: { id: pendingId, status: "WAITING" },
            data: { status: "CONFIRMED" },
          });
          if (claimed.count !== 1) throw new Error("待确认分红已处理");
          return tx.transaction.create({ data: transactionData, include: { fund: true } });
        })
      : await prisma.transaction.create({
          data: transactionData,
          include: { fund: true },
        });

    // 更新投资方向的实际投入金额
    await updateActualAmountByFundId(parsedFundId);

    return NextResponse.json(transaction);
  } catch (error) {
    console.error('创建交易记录失败:', error);
    return NextResponse.json({ error: '创建交易记录失败' }, { status: 500 });
  }
}

// GET - 获取交易记录列表
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const fundId = searchParams.get('fundId');

    const where = fundId ? { fundId: parseInt(fundId) } : {};

    const transactions = await prisma.transaction.findMany({
      where,
      include: {
        fund: true,
      },
      orderBy: {
        date: 'desc',
      },
    });

    return NextResponse.json(transactions);
  } catch (error) {
    console.error('获取交易记录失败:', error);
    return NextResponse.json({ error: '获取交易记录失败' }, { status: 500 });
  }
}
