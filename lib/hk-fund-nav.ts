/**
 * 香港互认基金（代码 968 开头）的净值数据源：天天基金海外基金站。
 * 东方财富移动端接口对这类基金的历史净值不可用，且偶尔返回其他基金的数据；
 * 这里的每条记录都带基金代码，不一致时整批丢弃。
 */
export type HkNavItem = { date: string; unit: number; growthPct: number | null };

const OVERSEAS_ORIGIN = "https://overseas.1234567.com.cn";
const HEADERS = { "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 14_0 like Mac OS X) AppleWebKit/605.1.15" };
const internalCodes = new Map<string, string>();

export function isHkMutualFund(code: string | null | undefined): boolean {
  return /^968\d{3}$/.test(String(code ?? "").trim());
}

/** 海外基金站的接口使用内部代码，从基金页面中解析并在进程内缓存。 */
async function resolveInternalCode(code: string): Promise<string> {
  const cached = internalCodes.get(code);
  if (cached) return cached;
  const response = await fetch(`${OVERSEAS_ORIGIN}/${encodeURIComponent(code)}`, { cache: "no-store", headers: HEADERS });
  if (!response.ok) throw new Error(`海外基金页面返回 ${response.status}`);
  const internal = (await response.text()).match(/hkfcode\s*=\s*['"](\d+)['"]/)?.[1];
  if (!internal) throw new Error(`未找到 ${code} 的海外基金内部代码`);
  internalCodes.set(code, internal);
  return internal;
}

/** 按日期升序返回单位净值；日增长率为百分比。 */
export async function fetchHkFundNavHistory(code: string, pageSize = 40): Promise<HkNavItem[]> {
  const internal = await resolveInternalCode(code);
  const url = `${OVERSEAS_ORIGIN}/overseasapi/OpenApiHander.ashx?api=HKFDApi&m=MethodJZ&hkfcode=${internal}&action=2&pageindex=0&pagesize=${pageSize}`;
  const response = await fetch(url, { cache: "no-store", headers: { ...HEADERS, Referer: `${OVERSEAS_ORIGIN}/${code}` } });
  if (!response.ok) throw new Error(`海外基金净值接口返回 ${response.status}`);
  const data = await response.json() as { Code?: string; Data?: Array<{ FCODE?: string; NAV?: number | string; NAVCHGRT?: number | string; PDATE?: string }> };
  if (data.Code !== "1" || !Array.isArray(data.Data)) throw new Error("海外基金净值接口返回格式无效");
  if (data.Data.some((row) => String(row.FCODE) !== code)) throw new Error("海外基金净值接口返回了其他基金的数据");
  const byDate = new Map<string, HkNavItem>();
  for (const row of data.Data) {
    const date = String(row.PDATE ?? "").slice(0, 10);
    const unit = Number(row.NAV);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(unit) || unit <= 0) continue;
    const growth = Number(row.NAVCHGRT);
    byDate.set(date, { date, unit, growthPct: row.NAVCHGRT === "" || row.NAVCHGRT === undefined || !Number.isFinite(growth) ? null : growth });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export async function fetchHkFundLatestNav(code: string): Promise<{ netWorth: number; netWorthDate: string; growthPct: number | null } | null> {
  const latest = (await fetchHkFundNavHistory(code, 5)).at(-1);
  return latest ? { netWorth: latest.unit, netWorthDate: latest.date, growthPct: latest.growthPct } : null;
}
