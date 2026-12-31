import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthenticatedUserId } from '@/lib/auth-scope';
import { beijingDay, holidayKey, isWeekendDay } from '@/lib/workday';

const dayParam = (value: unknown) => {
  const day = String(value ?? '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
};

// GET - 获取指定年份的节假日配置（日期按北京时间）
export async function GET(request: Request) {
  const userId = await getAuthenticatedUserId();
  if (!userId) return NextResponse.json({ error: '未登录' }, { status: 401 });
  try {
    const { searchParams } = new URL(request.url);
    const year = Number(searchParams.get('year'));
    const where = Number.isInteger(year) && year > 1900
      ? { date: { gte: holidayKey(`${year}-01-01`), lte: holidayKey(`${year}-12-31`) } }
      : {};
    const holidays = await prisma.holiday.findMany({ where, orderBy: { date: 'asc' } });
    return NextResponse.json(holidays.map((holiday) => ({ ...holiday, day: beijingDay(holiday.date) })));
  } catch (error) {
    console.error('获取节假日配置失败:', error);
    return NextResponse.json({ error: '获取节假日配置失败' }, { status: 500 });
  }
}

// POST - 把一个工作日标记为休市日
export async function POST(request: Request) {
  const userId = await getAuthenticatedUserId();
  if (!userId) return NextResponse.json({ error: '未登录' }, { status: 401 });
  try {
    const body = await request.json();
    const day = dayParam(body.date);
    if (!day) return NextResponse.json({ error: '日期格式无效' }, { status: 400 });
    if (body.type !== 'HOLIDAY') return NextResponse.json({ error: '只支持把工作日标记为休市日；周末调休上班日交易所不开市，无需设置' }, { status: 400 });
    if (isWeekendDay(day)) return NextResponse.json({ error: '周末本来就不是交易日，无需设置' }, { status: 400 });
    const remark = typeof body.remark === 'string' ? body.remark.slice(0, 100) : null;
    const holiday = await prisma.holiday.upsert({
      where: { date: holidayKey(day) },
      update: { type: 'HOLIDAY', remark },
      create: { date: holidayKey(day), type: 'HOLIDAY', remark },
    });
    return NextResponse.json({ ...holiday, day });
  } catch (error) {
    console.error('保存节假日配置失败:', error);
    return NextResponse.json({ error: '保存节假日配置失败' }, { status: 500 });
  }
}

// DELETE - 删除节假日配置（恢复为默认）
export async function DELETE(request: Request) {
  const userId = await getAuthenticatedUserId();
  if (!userId) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const day = dayParam(new URL(request.url).searchParams.get('date'));
  if (!day) return NextResponse.json({ error: '日期不能为空' }, { status: 400 });
  await prisma.holiday.deleteMany({ where: { date: holidayKey(day) } });
  return NextResponse.json({ success: true });
}
