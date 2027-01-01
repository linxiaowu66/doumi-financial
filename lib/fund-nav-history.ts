import prisma from "@/lib/prisma";
import { Prisma } from "@/app/generated/prisma";
import { isStockCode } from "@/lib/fund-price";
import { fetchHkFundNavHistory, isHkMutualFund } from "@/lib/hk-fund-nav";

export type NavItem = { date: string; unit: number; growthPct: number | null };
export type AdjustedNavRow = { date: string; unit: number; adjusted: number };
export type HistoryPoint = { date: string; value: number };

/** 约 5 年交易日（每年约 243 个）再留出余量。 */
export const FULL_HISTORY_PAGE_SIZE = 1300;
const INCREMENTAL_PAGE_SIZE = 40;
/** 单位净值涨跌与官方日增长率相差超过该值时，视为分红或拆分日，改用官方日增长率。 */
const DIVIDEND_GAP = 0.002;

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function fetchFundNavHistory(code: string, pageSize = FULL_HISTORY_PAGE_SIZE): Promise<NavItem[]> {
  // 香港互认基金的历史净值只用海外基金站（带基金代码可校验）
  if (isHkMutualFund(code)) return fetchHkFundNavHistory(code, pageSize);
  const url = `https://fundmobapi.eastmoney.com/FundMNewApi/FundMNHisNetList?FCODE=${encodeURIComponent(code)}&pageIndex=1&pageSize=${pageSize}&plat=Android&appType=ttjj&product=EFund&Version=1&deviceid=123`;
  const response = await fetch(url, { cache: "no-store", headers: { "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 14_0 like Mac OS X) AppleWebKit/605.1.15" } });
  if (!response.ok) throw new Error(`历史净值接口返回 ${response.status}`);
  const data = await response.json() as { Datas?: Array<{ FSRQ?: string; DWJZ?: string; JZZZL?: string }> };
  if (!Array.isArray(data.Datas)) throw new Error("历史净值接口返回格式无效");
  const byDate = new Map<string, NavItem>();
  for (const row of data.Datas) {
    const date = String(row.FSRQ || "").slice(0, 10);
    const unit = Number(row.DWJZ);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(unit) || unit <= 0) continue;
    const growth = Number(row.JZZZL);
    byDate.set(date, { date, unit, growthPct: row.JZZZL && row.JZZZL !== "--" && Number.isFinite(growth) ? growth : null });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * 用单位净值涨跌链接复权净值；分红或拆分日单位净值会跳变，此时改用官方日增长率。
 * 提供 anchor 时从该日期已有的复权值继续链接，保证与库中旧数据同一尺度。
 */
export function buildAdjustedRows(items: NavItem[], anchor?: { date: string; adjusted: number }): AdjustedNavRow[] {
  const start = anchor ? items.findIndex((item) => item.date === anchor.date) : 0;
  if (start < 0 || items.length === 0) return [];
  let value = anchor ? anchor.adjusted : items[0].unit;
  const rows: AdjustedNavRow[] = [{ date: items[start].date, unit: items[start].unit, adjusted: value }];
  for (let index = start + 1; index < items.length; index += 1) {
    const unitReturn = items[index].unit / items[index - 1].unit - 1;
    const reported = items[index].growthPct === null ? null : items[index].growthPct! / 100;
    const dailyReturn = reported !== null && Math.abs(unitReturn - reported) > DIVIDEND_GAP ? reported : unitReturn;
    value *= 1 + dailyReturn;
    rows.push({ date: items[index].date, unit: items[index].unit, adjusted: value });
  }
  return rows;
}

/**
 * 信号与回测使用的价格序列：相邻两点都有复权值时用复权涨跌，否则用单位净值涨跌；
 * 最后整体缩放到最新单位净值，便于与界面上的净值对照。
 */
export function toAdjustedHistory(rows: Array<{ date: string; netWorth: unknown; adjustedNetWorth?: unknown }>): HistoryPoint[] {
  const points: HistoryPoint[] = [];
  let previous: { unit: number; adjusted: number | null } | null = null;
  let value = 0;
  for (const row of rows) {
    const unit = Number(row.netWorth);
    if (!Number.isFinite(unit) || unit <= 0) continue;
    const rawAdjusted = row.adjustedNetWorth === null || row.adjustedNetWorth === undefined ? NaN : Number(row.adjustedNetWorth);
    const adjusted = Number.isFinite(rawAdjusted) && rawAdjusted > 0 ? rawAdjusted : null;
    if (!previous) value = unit;
    else value *= adjusted !== null && previous.adjusted !== null ? adjusted / previous.adjusted : unit / previous.unit;
    points.push({ date: String(row.date).slice(0, 10), value });
    previous = { unit, adjusted };
  }
  const last = points.at(-1);
  const lastUnit = previous?.unit;
  if (!last || !lastUnit) return points;
  const scale = lastUnit / last.value;
  return points.map((point) => ({ date: point.date, value: point.value * scale }));
}

async function writeRows(fundId: number, rows: AdjustedNavRow[]) {
  for (let index = 0; index < rows.length; index += 500) {
    const chunk = rows.slice(index, index + 500);
    await prisma.$executeRaw`
      INSERT INTO \`FundNetWorthHistory\` (\`fundId\`, \`date\`, \`netWorth\`, \`adjustedNetWorth\`, \`createdAt\`, \`updatedAt\`)
      VALUES ${Prisma.join(chunk.map((row) => Prisma.sql`(${fundId}, ${row.date}, ${row.unit.toFixed(4)}, ${row.adjusted.toFixed(6)}, NOW(3), NOW(3))`))}
      ON DUPLICATE KEY UPDATE \`netWorth\` = VALUES(\`netWorth\`), \`adjustedNetWorth\` = VALUES(\`adjustedNetWorth\`), \`updatedAt\` = NOW(3)`;
  }
}

export type NavHistorySyncResult = { total: number; success: number; skipped: number; rows: number; errors: string[]; firstDate: string | null; lastDate: string | null };

/**
 * full：重新拉取约 5 年历史并重算复权净值。
 * incremental：只拉最近 40 个点，从库中已有复权值续接；找不到续接点时自动退回 full。
 */
export async function syncFundNavHistory(funds: Array<{ id: number; code: string }>, mode: "full" | "incremental", delayMs = 300): Promise<NavHistorySyncResult> {
  const result: NavHistorySyncResult = { total: funds.length, success: 0, skipped: 0, rows: 0, errors: [], firstDate: null, lastDate: null };
  const byCode = new Map<string, number[]>();
  for (const fund of funds) {
    const code = fund.code?.trim();
    if (!code || isStockCode(code).isStock) { result.skipped += 1; continue; }
    byCode.set(code, [...(byCode.get(code) ?? []), fund.id]);
  }
  for (const [code, fundIds] of byCode) {
    try {
      let full: NavItem[] | null = null;
      const recent = mode === "incremental" ? await fetchFundNavHistory(code, INCREMENTAL_PAGE_SIZE) : null;
      for (const fundId of fundIds) {
        let rows: AdjustedNavRow[] = [];
        if (recent && recent.length > 0) {
          const anchor = await prisma.fundNetWorthHistory.findFirst({
            where: { fundId, adjustedNetWorth: { not: null }, date: { gte: recent[0].date, lte: recent.at(-1)!.date } },
            orderBy: { date: "desc" },
            select: { date: true, netWorth: true, adjustedNetWorth: true },
          });
          if (anchor) {
            // 历史单位净值不会再变；锚点日与库中不一致说明上游返回了错误数据，跳过以免覆盖
            const fetched = recent.find((item) => item.date === anchor.date);
            if (fetched && Math.abs(fetched.unit - Number(anchor.netWorth)) > 0.00005) {
              throw new Error(`${anchor.date} 单位净值 ${fetched.unit} 与库中 ${Number(anchor.netWorth)} 不一致，已跳过`);
            }
            rows = buildAdjustedRows(recent, { date: anchor.date, adjusted: Number(anchor.adjustedNetWorth) });
          }
        }
        if (rows.length === 0) {
          full ??= await fetchFundNavHistory(code, FULL_HISTORY_PAGE_SIZE);
          rows = buildAdjustedRows(full);
        }
        if (rows.length === 0) throw new Error("没有可用的历史净值");
        await writeRows(fundId, rows);
        result.rows += rows.length;
        result.success += 1;
        if (!result.firstDate || rows[0].date < result.firstDate) result.firstDate = rows[0].date;
        if (!result.lastDate || rows.at(-1)!.date > result.lastDate) result.lastDate = rows.at(-1)!.date;
      }
    } catch (error) {
      result.errors.push(`${code}: ${error instanceof Error ? error.message : "历史净值同步失败"}`);
    }
    if (delayMs > 0) await delay(delayMs);
  }
  return result;
}
