import { addDays } from 'date-fns';
import prisma from '@/lib/prisma';

/**
 * 交易日历：基金确认、每日盈亏都以交易所交易日为准。
 * - 周末一律不是交易日（周末调休上班日交易所也不开市）
 * - 工作日被标记为 HOLIDAY 时不是交易日
 * 节假日按北京时间日期保存（当天 00:00 +08:00），与服务器时区无关。
 */

/** 某个时刻对应的北京时间日期 YYYY-MM-DD。 */
export function beijingDay(date: Date): string {
  return new Date(date.getTime() + 8 * 3600000).toISOString().slice(0, 10);
}

/** 节假日表中某个北京日期对应的存储值。 */
export function holidayKey(day: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error(`日期格式无效：${day}`);
  return new Date(`${day}T00:00:00+08:00`);
}

export function isWeekendDay(day: string): boolean {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return weekday === 0 || weekday === 6;
}

export function isTradingDay(day: string, holidayTypes: Map<string, string>): boolean {
  if (isWeekendDay(day)) return false;
  return holidayTypes.get(day) !== 'HOLIDAY';
}

async function loadHolidayTypes(from: Date, to: Date): Promise<Map<string, string>> {
  const holidays = await prisma.holiday.findMany({
    where: { date: { gte: holidayKey(beijingDay(from)), lte: holidayKey(beijingDay(to)) } },
  });
  return new Map(holidays.map((holiday) => [beijingDay(holiday.date), holiday.type]));
}

/**
 * 下一个交易日（不含当天）
 */
export async function getNextWorkday(date: Date): Promise<Date> {
  const holidayTypes = await loadHolidayTypes(date, addDays(date, 30));
  let currentDate = new Date(date);
  for (let i = 0; i < 30; i++) {
    currentDate = addDays(currentDate, 1);
    if (isTradingDay(beijingDay(currentDate), holidayTypes)) return currentDate;
  }
  return currentDate;
}

/**
 * 某天是否为交易日
 */
export async function isWorkday(date: Date): Promise<boolean> {
  const day = beijingDay(date);
  if (isWeekendDay(day)) return false;
  const holiday = await prisma.holiday.findUnique({ where: { date: holidayKey(day) } });
  return holiday?.type !== 'HOLIDAY';
}

/**
 * 计算确认日期：申请日之后第 days 个交易日（T+N）
 */
export async function calculateConfirmDate(applyDate: Date, days: number): Promise<Date> {
  const holidayTypes = await loadHolidayTypes(applyDate, addDays(applyDate, 60));
  let currentDate = new Date(applyDate);
  let remainingDays = days;
  while (remainingDays > 0) {
    currentDate = addDays(currentDate, 1);
    if (isTradingDay(beijingDay(currentDate), holidayTypes)) remainingDays--;
  }
  return currentDate;
}
