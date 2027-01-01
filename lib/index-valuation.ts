// 指数估值：从公开数据源同步 PE/PB 及其历史百分位，并给出估值档位。
// 纯函数部分（档位、高位区间、名称匹配）不依赖数据库，可在浏览器端和测试中使用。

export type ValuationProvider = "DANJUAN";
export const VALUATION_PROVIDERS: Array<{ value: ValuationProvider; label: string }> = [
  { value: "DANJUAN", label: "蛋卷基金指数估值（免费公开）" },
];

export type ValuationReading = {
  indexCode: string;
  name: string;
  date: string;
  metric: "PE" | "PB";
  pe: number | null;
  pb: number | null;
  /** 0-100 */
  pePercentile: number | null;
  /** 0-100 */
  pbPercentile: number | null;
  providerTier: string | null;
};

export type ValuationTier = "LOW" | "FAIR" | "HIGH";
export type ValuationThresholds = { low: number; high: number; sell: number };
export const DEFAULT_VALUATION_THRESHOLDS: ValuationThresholds = { low: 30, high: 70, sell: 90 };
export const VALUATION_TIER_LABEL: Record<ValuationTier, string> = { LOW: "低估", FAIR: "正常", HIGH: "高估" };
/** 低估时常规买入金额的倍数。 */
export const LOW_VALUATION_BUY_MULTIPLIER = 1.5;
/** 进入高位减仓区间时建议卖出的市值比例。 */
export const HIGH_VALUATION_SELL_RATIO = 0.2;
/** 高位区间连续读数超过该数量时视为旧区间，不再首次提醒。 */
export const VALUATION_SELL_FRESH_POINTS = 20;

const num = (value: unknown) => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

export function valuationPercentile(reading: Pick<ValuationReading, "metric" | "pePercentile" | "pbPercentile">): number | null {
  return reading.metric === "PB" ? reading.pbPercentile : reading.pePercentile;
}

export function valuationTier(percentile: number, thresholds: ValuationThresholds): ValuationTier {
  if (percentile < thresholds.low) return "LOW";
  if (percentile >= thresholds.high) return "HIGH";
  return "FAIR";
}

/**
 * 高位减仓区间：从最新读数往前数连续处在 sell 阈值以上的读数。
 * 返回区间开始日期和连续读数数量；最新读数不在区间内时返回 null。
 */
export function sellZoneRun(history: Array<{ date: string; percentile: number | null }>, sellPercentile: number): { start: string; points: number } | null {
  let points = 0;
  let start: string | null = null;
  for (let index = history.length - 1; index >= 0; index--) {
    const value = history[index].percentile;
    if (value === null || value < sellPercentile) break;
    points += 1;
    start = history[index].date;
  }
  return start ? { start, points } : null;
}

/** 估值数据超过该自然日数（约 10 个交易日）未更新时不参与判断。 */
export const VALUATION_STALE_DAYS = 14;

export type FundValuationState = {
  indexCode: string;
  name: string;
  metric: "PE" | "PB";
  percentile: number;
  date: string;
  tier: ValuationTier;
  stale: boolean;
  /** 最新读数处在高位减仓区间时的区间信息。 */
  sellRun: { start: string; points: number } | null;
};

/** 由某指数按日期升序的估值读数得出当前状态；没有可用百分位时返回 null。 */
export function fundValuationState(
  indexCode: string,
  history: Array<{ date: string; name: string; metric: "PE" | "PB"; percentile: number | null }>,
  thresholds: ValuationThresholds,
  today: string,
): FundValuationState | null {
  const latest = history.at(-1);
  if (!latest || latest.percentile === null) return null;
  const ageDays = Math.floor((new Date(`${today}T00:00:00Z`).getTime() - new Date(`${latest.date}T00:00:00Z`).getTime()) / 86400000);
  return {
    indexCode,
    name: latest.name,
    metric: latest.metric,
    percentile: latest.percentile,
    date: latest.date,
    tier: valuationTier(latest.percentile, thresholds),
    stale: ageDays > VALUATION_STALE_DAYS,
    sellRun: sellZoneRun(history, thresholds.sell),
  };
}

export function describeValuation(state: FundValuationState): string {
  if (state.stale) return `估值数据停在 ${state.date}（${state.name}），超过 ${VALUATION_STALE_DAYS} 天未更新，本次不参与判断`;
  return `估值：${state.name} ${state.metric} 历史百分位 ${state.percentile.toFixed(1)}%（${VALUATION_TIER_LABEL[state.tier]}，${state.date}）`;
}

/** 按指数名称在基金名称里的出现情况推荐关联指数，最长匹配优先。 */
export function suggestValuationIndex(fundName: string, indices: Array<{ indexCode: string; name: string }>): string | null {
  const normalized = fundName.replace(/\s+/g, "");
  let best: { code: string; length: number } | null = null;
  for (const index of indices) {
    const name = index.name.replace(/\s+/g, "");
    if (name.length >= 2 && normalized.includes(name) && (!best || name.length > best.length)) best = { code: index.indexCode, length: name.length };
  }
  return best?.code ?? null;
}

/** 估值数据源用简称的指数：键为清洗后的跟踪标的名称，值为估值数据源中的指数名称。 */
const TRACKING_INDEX_ALIASES: Record<string, string> = {
  上证科创板50成份: "科创50",
  中证全指证券公司: "证券公司",
  中证新能源汽车: "新能源车",
  中证海外中国互联网50: "中概互联50",
  中证海外中国互联网: "中国互联",
  恒生中国企业: "国企指数",
  纳斯达克100: "纳指100",
  标准普尔500: "标普500",
  中证全指可选消费: "全指可选",
  中证全指医药卫生: "全指医药",
  中证全指信息技术: "全指信息",
  中证红利成长低波: "红利成长LV",
  沪深300红利低波: "300红利LV",
  沪深300价值: "300价值",
  国证食品饮料行业: "国证食品",
  国证房地产行业: "国证地产",
  中证5G通信主题: "5G通讯",
  中证科技龙头: "科技龙头",
  中证锐联基本面50: "基本面50",
};
const INDEX_PROVIDER_PREFIX = /^(中证|国证|上证|深证)/;

function cleanIndexName(name: string): string {
  return name
    .replace(/\s+/g, "")
    .replace(/[（(](价格|全收益|人民币|美元|CNY|USD)[）)]/gi, "")
    .replace(/(价格|全收益|收益率)$/g, "")
    .replace(/低波动/g, "低波");
}

/**
 * 按基金公开的跟踪标的匹配估值指数，只做整名比较（去掉"指数"等后缀、常见简称、指数公司前缀），
 * 不做子串匹配，避免"恒生港股通红利低波动"误配到"红利低波"。匹配不到返回 null，交给用户决定。
 */
export function matchTrackingIndex<T extends { indexCode: string; name: string }>(trackingIndexName: string | null | undefined, indices: T[]): T | null {
  if (!trackingIndexName) return null;
  const byName = new Map<string, T>();
  for (const index of indices) {
    const name = cleanIndexName(index.name);
    if (!byName.has(name)) byName.set(name, index);
    const short = name.replace(/指数$/, "");
    if (short.length >= 2 && !byName.has(short)) byName.set(short, index);
  }
  const raw = cleanIndexName(trackingIndexName);
  const short = raw.replace(/指数$/, "");
  const candidates = [raw, short, TRACKING_INDEX_ALIASES[short], short.replace(INDEX_PROVIDER_PREFIX, "")];
  for (const candidate of candidates) {
    if (candidate && candidate.length >= 2 && byName.has(candidate)) return byName.get(candidate)!;
  }
  return null;
}

const beijingDate = (timestamp: number) => new Date(timestamp + 8 * 3600000).toISOString().slice(0, 10);

type DanjuanItem = { index_code?: string; name?: string; pe?: unknown; pb?: unknown; pe_percentile?: unknown; pb_percentile?: unknown; pb_flag?: boolean; eva_type?: string; ts?: number };

export function parseDanjuanValuations(payload: unknown): ValuationReading[] {
  const items = (payload as { data?: { items?: DanjuanItem[] } })?.data?.items;
  if (!Array.isArray(items)) throw new Error("蛋卷估值数据格式异常");
  return items.flatMap((item) => {
    if (!item.index_code || !item.name || !item.ts) return [];
    const pePercentile = num(item.pe_percentile);
    const pbPercentile = num(item.pb_percentile);
    const pe = num(item.pe);
    return [{
      indexCode: String(item.index_code),
      name: String(item.name).slice(0, 60),
      date: beijingDate(Number(item.ts)),
      metric: item.pb_flag ? "PB" as const : "PE" as const,
      // 蛋卷在 PE 无意义（如亏损）时给 0，此时百分位也不可用
      pe: pe && pe > 0 ? pe : null,
      pb: num(item.pb),
      pePercentile: pe && pe > 0 && pePercentile !== null ? Math.round(pePercentile * 10000) / 100 : null,
      pbPercentile: pbPercentile !== null ? Math.round(pbPercentile * 10000) / 100 : null,
      providerTier: item.eva_type ? String(item.eva_type).slice(0, 10) : null,
    }];
  });
}

export async function fetchValuations(provider: ValuationProvider): Promise<ValuationReading[]> {
  if (provider !== "DANJUAN") throw new Error(`暂不支持的估值数据源：${provider}`);
  const response = await fetch("https://danjuanfunds.com/djapi/index_eva/dj", {
    headers: { "User-Agent": "Mozilla/5.0" },
    signal: AbortSignal.timeout(15000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`蛋卷估值接口返回 ${response.status}`);
  return parseDanjuanValuations(await response.json());
}
