import prisma from "@/lib/prisma";
import { calcFundSnapshot } from "@/lib/fund-daily-profit";
import { classifyFundAsset, type FundAssetClass } from "@/lib/fund-asset-classification";
import { allocationCategoryForPlatform } from "@/lib/household-assets";
import { normalizeQiemanHoldingClass } from "@/lib/qieman-client";
import type { PurchaseStatus } from "@/lib/fund-metadata";
import { toAdjustedHistory, type HistoryPoint } from "@/lib/fund-nav-history";
import { describeValuation, fundValuationState, HIGH_VALUATION_SELL_RATIO, LOW_VALUATION_BUY_MULTIPLIER, VALUATION_SELL_FRESH_POINTS, valuationPercentile, type FundValuationState } from "@/lib/index-valuation";

export type SignalAction = "BUY" | "SELL" | "NONE";

export type HouseholdAllocationRow = {
  assetClass: FundAssetClass | "CASH_FLOW";
  value: number;
  percent: number;
};

export type HouseholdStrategySummary = {
  combinedValue: number;
  directionValue: number;
  externalAccountValue: number;
  unclassifiedExternalValue: number;
  rows: HouseholdAllocationRow[];
  accountsNeedingReview: Array<{ name: string; value: number; reason: string }>;
  note: string;
  /** 趋势策略（卫星）基金当前总市值、占家庭总资产比例和上限。 */
  satellite: { value: number; percent: number; capPercent: number; overCap: boolean };
  /** 现金流中可随时动用的部分（不含个人养老金等长期锁定资金）。 */
  liquidCashValue: number;
  lockedCashValue: number;
  /** 按家庭成员拆分的大类金额。 */
  members: Array<{ name: string; total: number; byClass: Record<string, number>; liquidCash: number; lockedCash: number }>;
  /** 大类偏离超过允许带但无法生成再平衡订单的原因。 */
  rebalanceNotes: Array<{ category: string; reason: string }>;
};

export type FundSignal = {
  fundId: number;
  fundCode: string;
  fundName: string;
  directionId: number;
  directionName: string;
  strategyType: "CORE" | "TREND";
  action: SignalAction;
  actionAmount: number;
  signal: string;
  signalRank: number;
  score: number;
  scoreBreakdown: { trend: number; momentum: number; risk: number; allocation: number; data: number };
  reason: string;
  trend: string;
  latestNetWorth: number | null;
  return5: number;
  return20: number;
  return60: number;
  marketValue: number;
  holdingCost: number;
  weight: number;
  marketWeight: number;
  targetPercent: number | null;
  ma20: number | null;
  ma60: number | null;
  volatility20: number | null;
  currentDrawdown: number;
  maxDrawdown: number;
  dataPoints: number;
  dataDate: string | null;
  dataFresh: boolean;
  metadataFresh: boolean;
  metadataCategory: string | null;
  assetClass: FundAssetClass;
  purchaseStatus: PurchaseStatus;
  purchaseLimit: number | null;
  purchaseRestrictionFresh: boolean;
  purchaseBlocked: boolean;
  /** 该基金被指定为家庭某大类的再平衡基金时的大类，否则为 null。 */
  rebalanceCategory: string | null;
  /** 关联指数的估值状态；未关联或无数据时为 null。 */
  valuation?: FundValuationState | null;
};

export type PortfolioRisk = {
  directionId: number;
  directionName: string;
  expectedAmount: number;
  investedAmount: number;
  marketValue: number;
  budgetUsedPercent: number;
  concentrationHHI: number;
  categoryConcentrationHHI: number;
  averageCorrelation: number | null;
  highestCorrelation: number | null;
  stressTests: Array<{ name: string; estimatedLoss: number; note: string }>;
  signalCounts: Record<string, number>;
  dataQuality: { totalFunds: number; heldFunds: number; freshFunds: number; insufficientFunds: number; staleMetadataFunds: number; categoryReviewFunds: number };
  categories: Array<{ category: string; investedAmount: number; targetAmount: number; investedPercent: number; marketWeight: number }>;
};

export type FundSignalResult = { generatedAt: string; asOfDate: string; signals: FundSignal[]; portfolio: PortfolioRisk[]; household: HouseholdStrategySummary };

const pct = (value: number) => Number(value.toFixed(2));
const average = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
const money = (value: number) => Math.max(0, Math.floor(value / 100) * 100);
const MIN_EFFECTIVE_PURCHASE_LIMIT = 1000;
/** 回撤基准只看近 250 个净值点（约 1 年），避免多年前的高点让回撤买入长期触发。 */
const DRAWDOWN_WINDOW = 250;
/** 只加载近 800 天净值，满足均线、回撤窗口和波动率计算。 */
const SIGNAL_HISTORY_DAYS = 800;
const STOP_LOSS_PERCENT = 15;
/** 跌破止损线后多少个净值点内仍提醒；更早跌破的仓位视为已经错过止损时点，由用户自行决定。 */
const STOP_LOSS_FRESH_POINTS = 20;
const REBALANCE_INTERVAL_DAYS = 30;
/** 再平衡开始后，持续分批直到偏离目标不超过该百分点（滞后区间，避免停在允许带边缘）。 */
const REBALANCE_STOP_WITHIN_PERCENT = 2;
/** 最近多少天内出现过同向再平衡信号，视为"再平衡进行中"。 */
const REBALANCE_ACTIVE_DAYS = 45;
const REBALANCE_CATEGORIES = ["EQUITY", "FIXED_INCOME", "GOLD"] as const;
const CATEGORY_LABELS: Record<string, string> = { EQUITY: "权益", FIXED_INCOME: "固收", GOLD: "黄金", CASH_FLOW: "现金流", OTHER: "其他" };
const DEFAULT_TARGET_ALLOCATION: Record<string, number> = { EQUITY: 40, FIXED_INCOME: 30, GOLD: 10, CASH_FLOW: 20, OTHER: 0 };

export function isPurchaseBlocked(status: PurchaseStatus | null | undefined, limit: number | null | undefined, fresh: boolean): boolean {
  return !(fresh && (status === "OPEN" || (status === "LIMITED" && Number.isFinite(limit) && limit >= MIN_EFFECTIVE_PURCHASE_LIMIT)));
}

/** Buy budget follows cumulative cost; market value is only for allocation and risk views. */
export function calculateCategoryBuyGap(targetAmount: number, categoryHoldingCost: number): number {
  return Math.max(0, targetAmount - categoryHoldingCost);
}

export function shouldSellOnTrendBreak(marketValue: number, holdingCost: number, confirmedTrendBreak: boolean): boolean {
  return confirmedTrendBreak && holdingCost > 0 && marketValue > holdingCost;
}

export type TrendExit = { signal: "止损减仓" | "盈利减仓" | "趋势止损"; sellRatio: number };

/**
 * 趋势资产的退出规则：
 * - 止损：刚跌破成本 15% 止损线（20 个净值点内）且弱于 20 日均线时减仓；同一轮跌破已卖出或已跳过就不再提醒。
 * - 趋势破坏：确认破坏时不论盈亏都减仓；同一轮破坏已卖出或已跳过就不再提醒。
 */
export function decideTrendExit(input: { marketValue: number; holdingCost: number; confirmedTrendBreak: boolean; handledThisBreak: boolean; below20: boolean; stopLossFresh: boolean; handledThisStop: boolean }): TrendExit | null {
  if (input.holdingCost <= 0 || input.marketValue <= 1) return null;
  const lossPercent = (input.holdingCost - input.marketValue) / input.holdingCost * 100;
  if (lossPercent >= STOP_LOSS_PERCENT) {
    if (input.below20 && input.stopLossFresh && !input.handledThisStop) return { signal: "止损减仓", sellRatio: 0.5 };
    // 已错过止损时点（早已跌破止损线）：不再用趋势止损追溯卖出，等待回到止损线以内后再按趋势规则处理
    if (!input.stopLossFresh) return null;
  }
  if (!input.confirmedTrendBreak || input.handledThisBreak) return null;
  if (shouldSellOnTrendBreak(input.marketValue, input.holdingCost, true)) return { signal: "盈利减仓", sellRatio: 0.25 };
  return { signal: "趋势止损", sellRatio: 0.5 };
}

export type RebalanceFundState = {
  fundId: number;
  marketValue: number;
  dataOk: boolean;
  hasOtherAction: boolean;
  purchaseBlocked: boolean;
  dailyLimit: number | null;
  waitingBuy: boolean;
  daysSinceBuy: number;
  daysSinceSell: number;
};

export type RebalanceOrder = { fundId: number; category: string; action: SignalAction; amount: number; reason: string };

/**
 * 家庭层再平衡：大类偏离超过允许带时，在指定的再平衡基金上按市值缺口的 25% 分批买卖。
 * 买入资金不超过"现金流 − 安全垫"；安全垫未设置时不买入。同一基金 30 天内不重复同向操作。
 */
export function planHouseholdRebalance(input: {
  rows: Array<{ assetClass: string; value: number }>;
  targetAllocation: Record<string, number>;
  bandPercent: number;
  emergencyCashAmount: number;
  /** 计入现金流但不能随时动用的金额（如个人养老金），不计入可投资现金。 */
  lockedCashValue?: number;
  rebalanceFunds: Record<string, number | null | undefined>;
  funds: Map<number, RebalanceFundState>;
  /** 最近仍在进行中的再平衡方向（按再平衡基金）。 */
  activeRebalance?: Map<number, "BUY" | "SELL">;
}): RebalanceOrder[] {
  const total = input.rows.reduce((sum, row) => sum + row.value, 0);
  if (total <= 0) return [];
  const valueOf = (category: string) => input.rows.filter((row) => row.assetClass === category).reduce((sum, row) => sum + row.value, 0);
  const liquidCash = Math.max(0, valueOf("CASH_FLOW") - (input.lockedCashValue ?? 0));
  let investableCash = input.emergencyCashAmount > 0 ? Math.max(0, liquidCash - input.emergencyCashAmount) : 0;
  const candidates = REBALANCE_CATEGORIES.map((category) => {
    const value = valueOf(category);
    const targetPercent = Number(input.targetAllocation[category] || 0);
    const gap = total * targetPercent / 100 - value;
    const deviation = Math.abs(value / total * 100 - targetPercent);
    const fundId = input.rebalanceFunds[category];
    const continuing = !!fundId && input.activeRebalance?.get(fundId) === (gap > 0 ? "BUY" : "SELL") && deviation > REBALANCE_STOP_WITHIN_PERCENT;
    return { category, value, currentPercent: value / total * 100, targetPercent, gap, outsideBand: deviation > input.bandPercent, continuing };
  }).filter((row) => row.outsideBand || row.continuing).sort((a, b) => b.gap - a.gap);
  const orders: RebalanceOrder[] = [];
  for (const row of candidates) {
    const fundId = input.rebalanceFunds[row.category];
    const fund = fundId ? input.funds.get(fundId) : undefined;
    if (!fundId) continue;
    if (!fund) {
      orders.push({ fundId, category: row.category, action: "NONE", amount: 0, reason: `家庭${CATEGORY_LABELS[row.category]}偏离目标，但指定的再平衡基金不在当前投资方向中，请在策略中枢重新指定` });
      continue;
    }
    const label = CATEGORY_LABELS[row.category];
    const head = row.outsideBand
      ? `家庭${label}当前 ${row.currentPercent.toFixed(1)}%，目标 ${row.targetPercent.toFixed(1)}%，偏离超过 ${input.bandPercent} 个百分点`
      : `家庭${label}当前 ${row.currentPercent.toFixed(1)}%，目标 ${row.targetPercent.toFixed(1)}%，再平衡进行中，继续分批直到偏离不超过 ${REBALANCE_STOP_WITHIN_PERCENT} 个百分点`;
    const skip = (why: string) => orders.push({ fundId, category: row.category, action: "NONE", amount: 0, reason: `${head}；${why}` });
    if (!fund.dataOk) { skip("净值数据不足或过旧，暂不再平衡"); continue; }
    if (fund.hasOtherAction) continue;
    if (row.gap > 0) {
      if (input.emergencyCashAmount <= 0) { skip("现金安全垫未设置，再平衡买入暂停"); continue; }
      if (fund.waitingBuy) { skip("已有买入申请等待确认"); continue; }
      if (fund.purchaseBlocked) { skip("该基金当前不可有效申购，请更换再平衡基金"); continue; }
      if (fund.daysSinceBuy < REBALANCE_INTERVAL_DAYS) { skip(`距离上次买入 ${fund.daysSinceBuy} 天，未满 ${REBALANCE_INTERVAL_DAYS} 天分批间隔`); continue; }
      const amount = money(Math.min(row.gap * 0.25, investableCash, fund.dailyLimit ?? Infinity));
      if (amount < 100) { skip(`可动用现金（不含个人养老金）扣除安全垫后剩余 ¥${Math.floor(investableCash).toLocaleString()}，不足以生成买入；可补充现金或下调安全垫`); continue; }
      investableCash -= amount;
      orders.push({ fundId, category: row.category, action: "BUY", amount, reason: `${head}；按市值缺口 ¥${Math.round(row.gap).toLocaleString()} 的 25% 分批买入约 ¥${amount.toLocaleString()}，资金来自安全垫以外的可动用现金（不含个人养老金）` });
    } else {
      if (fund.daysSinceSell < REBALANCE_INTERVAL_DAYS) { skip(`距离上次卖出 ${fund.daysSinceSell} 天，未满 ${REBALANCE_INTERVAL_DAYS} 天分批间隔`); continue; }
      const amount = money(Math.min(-row.gap * 0.25, fund.marketValue));
      if (amount < 100) { skip(`指定的再平衡基金当前持仓 ¥${Math.round(fund.marketValue).toLocaleString()}，无法通过它减持约 ¥${Math.round(-row.gap).toLocaleString()}；可从该大类的其他持仓（如股票账户、且慢）手动减持，或更换有持仓的再平衡基金、调整目标比例`); continue; }
      orders.push({ fundId, category: row.category, action: "SELL", amount, reason: `${head}；按市值超配 ¥${Math.round(-row.gap).toLocaleString()} 的 25% 分批卖出约 ¥${amount.toLocaleString()}` });
    }
  }
  return orders;
}

function classifyExternalAsset(asset: { name: string; platform: string; strategyName: string | null; remark: string | null }): { assetClass: FundAssetClass | "CASH_FLOW"; review: boolean; reason?: string } {
  const text = `${asset.name} ${asset.remark ?? ""}`;
  if (/股票|证券|券商/.test(text)) return { assetClass: "EQUITY", review: false };
  if (/黄金|贵金属/.test(text)) return { assetClass: "GOLD", review: false };
  if (/债券|固收/.test(text)) return { assetClass: "FIXED_INCOME", review: false };
  if (asset.platform === "YUEBAO" || asset.platform === "PERSONAL_PENSION" || /余额宝|零钱通|现金流|个人养老金/.test(text)) return { assetClass: "CASH_FLOW", review: false };
  if (asset.strategyName) return { assetClass: "OTHER", review: true, reason: `已识别为策略账户（${asset.strategyName}），但尚未录入底层基金持仓` };
  return { assetClass: "OTHER", review: true, reason: "缺少底层持仓，不能确认股票、债券或现金比例" };
}

function movingAverage(history: HistoryPoint[], period: number, end = history.length - 1) {
  if (end + 1 < period) return null;
  return average(history.slice(end - period + 1, end + 1).map((point) => point.value));
}

function periodReturn(history: HistoryPoint[], period: number) {
  if (history.length <= period) return null;
  const start = history[history.length - period - 1].value;
  const end = history.at(-1)?.value ?? start;
  return start > 0 ? ((end / start) - 1) * 100 : null;
}

function annualizedVolatility(history: HistoryPoint[], period = 20) {
  const points = history.slice(-(period + 1));
  if (points.length < period + 1) return null;
  const returns = points.slice(1).map((point, index) => point.value / points[index].value - 1);
  const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
  const variance = returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / returns.length;
  return Math.sqrt(variance) * Math.sqrt(252) * 100;
}

function maxDrawdown(history: HistoryPoint[]) {
  let high = 0;
  let max = 0;
  for (const point of history) {
    high = Math.max(high, point.value);
    if (high > 0) max = Math.max(max, (high - point.value) / high * 100);
  }
  return max;
}

function consecutiveBelow(history: HistoryPoint[], period: number, count: number) {
  if (history.length < period + count - 1) return false;
  for (let offset = 0; offset < count; offset += 1) {
    const end = history.length - 1 - offset;
    const ma = movingAverage(history, period, end);
    if (ma === null || history[end].value >= ma) return false;
  }
  return true;
}

function dayKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

function isTrendAsset(strategyType: string | null | undefined, category: string | null) {
  // 分类描述资产，strategyType 才决定交易方式；不能把“成长/创业”文字自动当成趋势策略。
  return strategyType === "TREND";
}

function daysSince(date: Date | undefined, now = new Date()) {
  if (!date) return Infinity;
  return Math.max(0, Math.floor((now.getTime() - date.getTime()) / 86400000));
}

function shanghaiDay(date: Date) {
  return dayKey(new Date(date.getTime() + 8 * 3600000));
}

function rollingHigh(history: HistoryPoint[], end = history.length - 1) {
  let high = 0;
  for (let index = Math.max(0, end - DRAWDOWN_WINDOW + 1); index <= end; index += 1) high = Math.max(high, history[index].value);
  return high;
}

function trendBreakAt(history: HistoryPoint[], index: number) {
  if (index < 59) return false;
  const ma20 = movingAverage(history, 20, index);
  const previousMa20 = movingAverage(history, 20, index - 1);
  const ma60 = movingAverage(history, 60, index);
  if (ma20 === null || previousMa20 === null || ma60 === null) return false;
  const value = history[index].value;
  return value < ma20 && history[index - 1].value < previousMa20 && value < ma60 && ma20 < ma60 && value < history[index - 20].value;
}

/** 当前这一轮连续低于止损价的起始位置；没有跌破时返回 null。 */
export function stopLossRun(history: HistoryPoint[], stopPrice: number): { start: string; points: number } | null {
  let index = history.length - 1;
  if (index < 0 || !(stopPrice > 0) || history[index].value >= stopPrice) return null;
  while (index > 0 && history[index - 1].value < stopPrice) index -= 1;
  return { start: history[index].date, points: history.length - index };
}

/** 当前这一轮连续趋势破坏的起始日期。 */
function trendBreakStart(history: HistoryPoint[]) {
  let start: string | null = null;
  for (let index = history.length - 1; index >= 0 && trendBreakAt(history, index); index -= 1) start = history[index].date;
  return start;
}

function currentBuyTriggerStart(history: HistoryPoint[], trend: boolean) {
  let start: string | null = null;
  for (const [index, point] of history.entries()) {
    if (index < 20) continue;
    const high = trend ? 0 : rollingHigh(history, index);
    const matches = trend
      ? point.value > history[index - 20].value && point.value > movingAverage(history, 20, index)!
        && (index < 59 || point.value > movingAverage(history, 60, index)!)
      : (high - point.value) / high * 100 >= 12;
    start = matches ? start ?? point.date : null;
  }
  return start;
}

function correlation(left: Map<string, number>, right: Map<string, number>) {
  const dates = [...left.keys()].filter((date) => right.has(date)).slice(-60);
  if (dates.length < 10) return null;
  const a = dates.map((date) => left.get(date)!);
  const b = dates.map((date) => right.get(date)!);
  const avgA = a.reduce((sum, value) => sum + value, 0) / dates.length;
  const avgB = b.reduce((sum, value) => sum + value, 0) / dates.length;
  const numerator = a.reduce((sum, value, index) => sum + (value - avgA) * (b[index] - avgB), 0);
  const denominator = Math.sqrt(a.reduce((sum, value) => sum + (value - avgA) ** 2, 0) * b.reduce((sum, value) => sum + (value - avgB) ** 2, 0));
  return denominator > 0 ? numerator / denominator : null;
}

function dailyReturns(history: HistoryPoint[]) {
  const points = history.slice(-61);
  return new Map(points.slice(1).map((point, index) => [point.date, point.value / points[index].value - 1]));
}

const DEFAULT_SATELLITE_CAP_PERCENT = 8;

/**
 * 卫星仓位上限：趋势策略基金总市值不超过家庭总资产的 capPercent。
 * 已超限时暂停全部趋势买入；未超限时把单笔买入削减到剩余额度以内（不足 ¥100 则不买）。
 */
export function applySatelliteCap(signals: FundSignal[], householdValue: number, capPercent: number) {
  const value = signals.filter((item) => item.strategyType === "TREND").reduce((sum, item) => sum + Math.max(0, item.marketValue), 0);
  const percent = householdValue > 0 ? value / householdValue * 100 : 0;
  // 家庭总资产未知时无法判断占比，不施加上限
  if (householdValue <= 0) return { value: pct(value), percent: 0, capPercent, overCap: false };
  const capValue = householdValue * capPercent / 100;
  let room = Math.max(0, capValue - value);
  for (const item of signals.filter((signal) => signal.strategyType === "TREND" && signal.action === "BUY").sort((a, b) => b.signalRank - a.signalRank || b.score - a.score)) {
    const amount = money(Math.min(item.actionAmount, room));
    if (amount >= 100) {
      if (amount < item.actionAmount) item.reason = `${item.reason}；受卫星仓位上限 ${capPercent}% 约束，买入额从 ¥${item.actionAmount.toLocaleString()} 削减为 ¥${amount.toLocaleString()}`;
      item.actionAmount = amount;
      room -= amount;
      continue;
    }
    item.action = "NONE";
    item.actionAmount = 0;
    item.signal = "卫星超上限";
    item.signalRank = 1;
    item.reason = `趋势/主题基金合计 ¥${Math.round(value).toLocaleString()}，占家庭总资产 ${percent.toFixed(1)}%，已达到卫星仓位上限 ${capPercent}%，暂停买入`;
  }
  return { value: pct(value), percent: pct(percent), capPercent, overCap: percent > capPercent };
}

export function parseRebalanceFunds(value: string | null | undefined): Record<string, number | null> {
  try {
    const parsed = value ? JSON.parse(value) as Record<string, unknown> : {};
    return Object.fromEntries(REBALANCE_CATEGORIES.map((category) => {
      const fundId = Number(parsed[category]);
      return [category, Number.isInteger(fundId) && fundId > 0 ? fundId : null];
    }));
  } catch {
    return Object.fromEntries(REBALANCE_CATEGORIES.map((category) => [category, null]));
  }
}

/** 读取基金关联指数近 120 天的估值，按指数给出当前状态。没有关联指数时不查库。 */
async function loadValuationStates(codes: Array<string | null>, thresholds: { low: number; high: number; sell: number }, today: string) {
  const indexCodes = [...new Set(codes.filter((code): code is string => !!code))];
  const states = new Map<string, FundValuationState>();
  if (indexCodes.length === 0) return states;
  const since = dayKey(new Date(Date.now() - 120 * 86400000));
  const rows = await prisma.indexValuation.findMany({ where: { indexCode: { in: indexCodes }, date: { gte: since } }, orderBy: { date: "asc" } });
  // 同一指数可能来自多个数据源，按最近更新的数据源取
  const byIndex = new Map<string, typeof rows>();
  for (const row of rows) byIndex.set(row.indexCode, [...(byIndex.get(row.indexCode) ?? []), row]);
  for (const [code, list] of byIndex) {
    const provider = list.at(-1)!.provider;
    const history = list.filter((row) => row.provider === provider).map((row) => {
      const reading = { metric: row.metric as "PE" | "PB", pePercentile: row.pePercentile === null ? null : Number(row.pePercentile), pbPercentile: row.pbPercentile === null ? null : Number(row.pbPercentile) };
      return { date: row.date, name: row.name, metric: reading.metric, percentile: valuationPercentile(reading) };
    });
    const state = fundValuationState(code, history, thresholds, today);
    if (state) states.set(code, state);
  }
  return states;
}

export async function buildFundSignalResult(userId: number): Promise<FundSignalResult> {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 1);
  const cutoffKey = dayKey(cutoff);
  const historyStartKey = dayKey(new Date(cutoff.getTime() - SIGNAL_HISTORY_DAYS * 86400000));
  const [directions, householdAssets, policy] = await Promise.all([
    prisma.investmentDirection.findMany({
      where: { userId },
      include: {
        funds: {
          include: {
            transactions: { orderBy: [{ date: "asc" }, { id: "asc" }] },
            pendingTransactions: { where: { type: "BUY", status: "WAITING" }, take: 1, select: { id: true } },
            signalExecutions: {
              where: { userId, action: { in: ["BUY", "SELL"] }, OR: [{ status: { in: ["EXECUTED", "PARTIAL"] }, executedAmount: { gt: 0 }, executedDate: { not: null } }, { status: "SKIPPED" }] },
              orderBy: { signalDate: "desc" }, take: 20, select: { executedDate: true, action: true, status: true, signalDate: true },
            },
            netWorthHistory: { where: { date: { gte: historyStartKey } }, orderBy: { date: "asc" }, select: { date: true, netWorth: true, adjustedNetWorth: true } },
          },
        },
        categoryTargets: true,
        householdMember: { select: { name: true } },
      },
    }),
    prisma.householdAsset.findMany({ where: { userId }, select: { name: true, platform: true, strategyName: true, balance: true, remark: true, member: { select: { name: true } }, strategyAccount: { select: { id: true, holdings: { orderBy: [{ asOfDate: "desc" }, { marketValue: "desc" }] } } } } }),
    prisma.householdAssetPolicy.findUnique({ where: { userId } }),
  ]);
  const valuationByIndex = await loadValuationStates(directions.flatMap((direction) => direction.funds.map((fund) => fund.valuationIndexCode)), {
    low: Number(policy?.valuationLowPercentile ?? 30),
    high: Number(policy?.valuationHighPercentile ?? 70),
    sell: Number(policy?.valuationSellPercentile ?? 90),
  }, cutoffKey);
  const rebalanceFunds = parseRebalanceFunds(policy?.rebalanceFundsJson);
  const rebalanceCategoryByFund = new Map(Object.entries(rebalanceFunds).filter(([, fundId]) => fundId).map(([category, fundId]) => [fundId!, category]));
  const tradeTiming = new Map<number, { lastBuy?: Date; lastSell?: Date; waitingBuy: boolean }>();

  const signals: FundSignal[] = [];
  const portfolio: PortfolioRisk[] = [];
  for (const direction of directions) {
    const expectedAmount = Number(direction.expectedAmount ?? 0);
    const directionSignals: FundSignal[] = [];
    const buyCandidates: Array<{ fundId: number; item?: FundSignal; gap: number; priority: number; reason: string; multiplier: number }> = [];
    const series = new Map<number, Map<string, number>>();
    const fundData = new Map<number, { history: HistoryPoint[]; latest: number; marketValue: number; holdingCost: number; holdingShares: number }>();
    const categoryHoldingCosts = new Map<string, number>();
    const categoryMarketValues = new Map<string, number>();
    for (const fund of direction.funds) {
      // 复权序列用于均线、回撤和收益率；最后一点缩放为单位净值，可直接用于市值计算。
      const history = toAdjustedHistory(fund.netWorthHistory.filter((row) => String(row.date).slice(0, 10) <= cutoffKey));
      const latest = history.at(-1)?.value ?? 0;
      const snapshot = calcFundSnapshot(fund.transactions, latest || null);
      const marketValue = Number(snapshot.holdingValue);
      const holdingCost = Number(snapshot.holdingCost);
      fundData.set(fund.id, { history, latest, marketValue, holdingCost, holdingShares: Number(snapshot.holdingShares) });
      const category = fund.category ?? "未分类";
      categoryHoldingCosts.set(category, (categoryHoldingCosts.get(category) ?? 0) + holdingCost);
      categoryMarketValues.set(category, (categoryMarketValues.get(category) ?? 0) + marketValue);
    }
    for (const fund of direction.funds) {
      const { history, latest, marketValue, holdingCost, holdingShares } = fundData.get(fund.id)!;
      const dataDate = history.at(-1)?.date ?? null;
      const target = direction.categoryTargets.find((item) => item.categoryName === fund.category);
      const classification = classifyFundAsset({ actualCategory: fund.actualCategory, metadataJson: fund.metadataJson, personalCategory: fund.category, fundName: fund.name });
      const targetPercent = target ? Number(target.targetPercent) : null;
      const investedPercent = expectedAmount > 0 ? holdingCost / expectedAmount * 100 : 0;
      const categoryInvestedPercent = expectedAmount > 0 ? (categoryHoldingCosts.get(fund.category ?? "未分类") ?? 0) / expectedAmount * 100 : 0;
      const ma20 = movingAverage(history, 20);
      const ma60 = movingAverage(history, 60);
      const return5 = periodReturn(history, 5);
      const return20 = periodReturn(history, 20);
      const return60 = periodReturn(history, 60);
      const volatility20 = annualizedVolatility(history);
      const high = rollingHigh(history);
      const drawdown = high > 0 ? (high - latest) / high * 100 : 0;
      const historicalMaxDrawdown = maxDrawdown(history);
      const tactical = isTrendAsset(fund.strategyType, fund.category);
      const enoughData = history.length >= 20 && ma20 !== null && return20 !== null;
      const dataAgeDays = dataDate ? Math.max(0, Math.floor((cutoff.getTime() - new Date(dataDate).getTime()) / 86400000)) : null;
      const stale = dataAgeDays !== null && dataAgeDays > 5;
      const metadataFetchedAt = fund.metadataFetchedAt?.getTime() ?? 0;
      const metadataFresh = metadataFetchedAt > 0 && Date.now() - metadataFetchedAt < 180 * 86400000;
      const purchaseRestrictionFresh = !!fund.purchaseLimitAsOf && Date.now() - fund.purchaseLimitAsOf.getTime() < 3 * 86400000;
      const purchaseStatus = (fund.purchaseStatus as PurchaseStatus | null) ?? null;
      const purchaseLimit = fund.purchaseLimit === null || fund.purchaseLimit === undefined ? null : Number(fund.purchaseLimit);
      const purchaseBlocked = isPurchaseBlocked(purchaseStatus, purchaseLimit, purchaseRestrictionFresh);
      const metadataCategory = fund.actualCategory ?? null;
      const categoryReview = classification.categoryReview;
      const below20 = ma20 !== null && latest < ma20;
      const mediumTrendBreak = ma20 !== null && ma60 !== null && latest < ma60 && ma20 < ma60 && (return20 ?? 0) < 0;
      const confirmedTrendBreak = consecutiveBelow(history, 20, 2) && mediumTrendBreak;
      const highDrawdown = drawdown >= 15;
      const riskElevated = volatility20 !== null && volatility20 >= 35;
      const holdingTrendAsset = tactical && holdingCost > 0 && marketValue > 1;
      const trendScore = ma60 === null ? 10 : latest > ma20! && latest > ma60 ? 30 : latest > ma60 ? 20 : latest > ma20! ? 10 : 0;
      const momentumScore = (return20 ?? 0) > 0 && (return60 ?? 0) > 0 ? 20 : (return20 ?? 0) > 0 || (return60 ?? 0) > 0 ? 10 : 0;
      const riskScore = drawdown < 8 && (volatility20 ?? 0) < 20 ? 20 : drawdown < 15 && (volatility20 ?? 0) < 35 ? 12 : drawdown < 25 ? 5 : 0;
      const targetScore = targetPercent === null || targetPercent <= 0 ? 10 : categoryInvestedPercent < targetPercent ? 20 : 0;
      const dataScore = enoughData && !stale ? 10 : 0;
      const scoreBreakdown = { trend: trendScore, momentum: momentumScore, risk: riskScore, allocation: targetScore, data: dataScore };
      const score = Object.values(scoreBreakdown).reduce((sum, value) => sum + value, 0);
      const categoryMarketValue = categoryMarketValues.get(fund.category ?? "未分类") ?? 0;
      const targetAmount = expectedAmount > 0 && targetPercent !== null ? expectedAmount * targetPercent / 100 : 0;
      const categoryBuyGap = calculateCategoryBuyGap(targetAmount, categoryHoldingCosts.get(fund.category ?? "未分类") ?? 0);
      const latestDate = (...dates: Array<Date | null | undefined>) => dates.filter((date): date is Date => !!date).sort((a, b) => b.getTime() - a.getTime())[0];
      const executed = fund.signalExecutions.filter((item) => item.status !== "SKIPPED");
      const lastBuy = latestDate(fund.transactions.findLast((item) => item.type === "BUY")?.date, executed.find((item) => item.action === "BUY")?.executedDate);
      const lastSell = latestDate(fund.transactions.findLast((item) => item.type === "SELL")?.date, executed.find((item) => item.action === "SELL")?.executedDate);
      // 首页"跳过"卖出 = 本轮选择继续持有
      const lastSkippedSell = fund.signalExecutions.find((item) => item.status === "SKIPPED" && item.action === "SELL")?.signalDate ?? null;
      const handledSince = (start: string | null) => !!start && ((!!lastSell && shanghaiDay(lastSell) >= start) || (!!lastSkippedSell && lastSkippedSell >= start));
      const breakStart = holdingTrendAsset && confirmedTrendBreak ? trendBreakStart(history) : null;
      const stopRun = holdingTrendAsset && holdingShares > 0 ? stopLossRun(history, holdingCost / holdingShares * (1 - STOP_LOSS_PERCENT / 100)) : null;
      const trendExit = holdingTrendAsset ? decideTrendExit({
        marketValue, holdingCost, confirmedTrendBreak, below20,
        handledThisBreak: handledSince(breakStart),
        stopLossFresh: !!stopRun && stopRun.points <= STOP_LOSS_FRESH_POINTS,
        handledThisStop: handledSince(stopRun?.start ?? null),
      }) : null;
      const heldBySkip = !!lastSkippedSell && (handledSince(breakStart) || handledSince(stopRun?.start ?? null)) && !(lastSell && shanghaiDay(lastSell) >= lastSkippedSell);
      const triggerStart = categoryBuyGap > 0 ? currentBuyTriggerStart(history, tactical) : null;
      const newTrigger = triggerStart !== null && (!lastBuy || triggerStart > shanghaiDay(lastBuy));
      const spaceBuy = !tactical && newTrigger;
      const timeBuy = categoryBuyGap > 0 && daysSince(lastBuy) >= 30;
      const waitingBuy = fund.pendingTransactions.length > 0;
      tradeTiming.set(fund.id, { lastBuy, lastSell, waitingBuy });
      const strategyBuyReady = !waitingBuy && enoughData && !stale && targetPercent !== null && targetPercent > 0 && (
        tactical ? !confirmedTrendBreak && newTrigger : spaceBuy || timeBuy
      );
      const buyReady = strategyBuyReady && !purchaseBlocked;
      const valuationRaw = fund.valuationIndexCode ? valuationByIndex.get(fund.valuationIndexCode) ?? null : null;
      const valuation = valuationRaw && !valuationRaw.stale ? valuationRaw : null;
      // 估值首次进入高位减仓区间：每个区间只提醒一次，区间内卖出或跳过（=持有）后不再提醒
      const valuationSell = !!valuation?.sellRun && holdingCost > 0 && marketValue > 1
        && valuation.sellRun.points <= VALUATION_SELL_FRESH_POINTS && !handledSince(valuation.sellRun.start);
      let buyCandidate: (typeof buyCandidates)[number] | null = null;
      let signal = "持有";
      let signalRank = 0;
      let sellRatio = 0;
      const reasons: string[] = [];
      if (!enoughData) {
        signal = "数据不足";
        reasons.push("至少需要 21 个已确认净值点");
      } else if (stale) {
        signal = "数据过旧";
        reasons.push(`最新净值为 ${dataDate}，请先同步净值`);
      } else if (trendExit) {
        signal = trendExit.signal;
        signalRank = trendExit.signal === "止损减仓" ? 5 : 4;
        sellRatio = trendExit.sellRatio;
        const pnl = marketValue - holdingCost;
        const pnlText = `${pnl >= 0 ? "盈利" : "亏损"} ¥${Math.abs(pnl).toFixed(0)}（${(pnl / holdingCost * 100).toFixed(1)}%）`;
        if (trendExit.signal === "止损减仓") reasons.push(`持仓${pnlText}，超过成本 ${STOP_LOSS_PERCENT}% 止损线且低于 20 日均线`);
        else reasons.push(`持仓${pnlText}，连续跌破 20 日均线且 20 日均线低于 60 日均线，趋势确认破坏（${breakStart} 起）`);
      } else if (valuationSell) {
        signal = "估值高位减仓";
        signalRank = 3;
        sellRatio = HIGH_VALUATION_SELL_RATIO;
        reasons.push(`${valuation!.name} ${valuation!.metric} 历史百分位 ${valuation!.percentile.toFixed(1)}%，自 ${valuation!.sellRun!.start} 起进入高位减仓区间，分批卖出锁定部分收益；跳过即本轮继续持有`);
      } else if (holdingTrendAsset && heldBySkip) {
        signal = "选择持有";
        signalRank = 1;
        reasons.push(`已于 ${lastSkippedSell} 跳过卖出建议，本轮${stopRun ? `跌破止损线（${stopRun.start} 起）` : "趋势破坏"}期间不再提醒；暂停新增买入，等待趋势重新确认`);
      } else if (holdingTrendAsset && confirmedTrendBreak && handledSince(breakStart)) {
        signal = "趋势破坏，已减仓";
        signalRank = 2;
        reasons.push(`本轮趋势破坏（${breakStart} 起）已于 ${lastSell ? shanghaiDay(lastSell) : "近期"} 卖出，等待新的信号`);
      } else if (holdingTrendAsset && stopRun && stopRun.points > STOP_LOSS_FRESH_POINTS && (holdingCost - marketValue) / holdingCost * 100 >= STOP_LOSS_PERCENT) {
        signal = "低于止损线";
        signalRank = 2;
        reasons.push(`自 ${stopRun.start} 起低于成本 ${STOP_LOSS_PERCENT}% 止损线，已超过 ${STOP_LOSS_FRESH_POINTS} 个净值点，不再追溯提醒止损；暂停新增买入，等待趋势重新确认`);
      } else if (holdingTrendAsset && (highDrawdown || (below20 && (return20 ?? 0) < 0) || (riskElevated && mediumTrendBreak))) {
        signal = "减仓观察";
        signalRank = 3;
        if (highDrawdown) reasons.push(`距离历史高点回撤 ${drawdown.toFixed(1)}%`);
        if (below20) reasons.push("低于 20 日均线且近 20 日为负");
        if (riskElevated) reasons.push(`20 日年化波动率 ${volatility20!.toFixed(1)}%`);
      } else if (below20 && (return5 ?? 0) < 0 && tactical) {
        signal = "暂缓加仓";
        signalRank = 2;
        reasons.push("低于 20 日均线且短期趋势转弱");
      } else if (waitingBuy) {
        reasons.push("已有买入申请等待确认");
      } else if (strategyBuyReady && purchaseBlocked) {
        signal = purchaseRestrictionFresh ? "申购受限" : "申购待核实";
        signalRank = 2;
        if (!purchaseRestrictionFresh) reasons.push("申购状态资料超过 3 天未更新，先同步基金资料");
        else if (purchaseStatus === "SUSPENDED") reasons.push("当前暂停申购，跳过本次买入计划");
        else if (purchaseStatus === "LIMITED") reasons.push(`单日限购 ¥${purchaseLimit?.toLocaleString() ?? "未知"}，低于最低有效建仓额度 ¥${MIN_EFFECTIVE_PURCHASE_LIMIT.toLocaleString()}，跳过本次买入计划`);
        else reasons.push("申购状态未确认，跳过本次买入计划");
      } else if (buyReady && valuation?.tier === "HIGH") {
        signal = "估值偏高暂缓";
        signalRank = 2;
        reasons.push(`买入条件已满足，但${valuation.name}估值处于高估区间，暂停常规买入，等估值回落`);
      } else if (buyReady) {
        const buyMode = tactical ? "右侧趋势确认买入" : spaceBuy ? "左侧回撤空间买入" : "时间分批买入";
        reasons.push(buyMode);
        if (!tactical && spaceBuy) reasons.push(`距离历史高点回撤 ${drawdown.toFixed(1)}%`);
        if (!tactical && !spaceBuy) reasons.push(lastBuy ? `距离上次买入 ${daysSince(lastBuy)} 天` : "尚无买入记录");
        reasons.push(`综合评分 ${score}/100`);
        reasons.push(`分类当前市值占预期 ${expectedAmount > 0 ? (categoryMarketValue / expectedAmount * 100).toFixed(1) : "0.0"}%，投入缺口约 ¥${categoryBuyGap.toFixed(0)}`);
        const priority = spaceBuy || (tactical && drawdown >= 12) ? 3 : tactical ? 2 : 1;
        buyCandidate = { fundId: fund.id, gap: categoryBuyGap, priority, reason: reasons.join("；"), multiplier: valuation?.tier === "LOW" ? LOW_VALUATION_BUY_MULTIPLIER : 1 };
        buyCandidates.push(buyCandidate);
      } else if (lastBuy && triggerStart && !newTrigger) {
        reasons.push(`${shanghaiDay(lastBuy)} 已买入，本轮${tactical ? "趋势" : "回撤"}条件持续满足，等待新的买入信号`);
      } else if (!tactical && categoryBuyGap > 0 && lastBuy && !timeBuy) {
        reasons.push(`${shanghaiDay(lastBuy)} 已买入，尚未达到 30 天分批买入间隔`);
      } else {
        reasons.push(targetPercent !== null && targetAmount > 0 && categoryBuyGap <= 0 ? "该分类已达到预计投入上限，市值下跌不触发补仓" : tactical ? "趋势暂未触发退出条件" : "核心资产按长期持有规则观察");
      }
      if (!metadataFresh) reasons.push("基金官方资料超过 180 天未更新");
      if (categoryReview) reasons.push(`个人分类与官方分类可能不一致（${metadataCategory}）`);
      if (valuationRaw) reasons.push(describeValuation(valuationRaw));
      const signalItem: FundSignal = {
        fundId: fund.id, fundCode: fund.code, fundName: fund.name, directionId: direction.id, directionName: direction.name,
        strategyType: tactical ? "TREND" : "CORE", action: money(marketValue * sellRatio) >= 100 ? "SELL" : "NONE", actionAmount: money(marketValue * sellRatio) >= 100 ? money(marketValue * sellRatio) : 0, signal, signalRank, score, scoreBreakdown, reason: reasons.join("；"), trend: below20 ? "弱于20日均线" : "高于20日均线",
        latestNetWorth: latest || null, return5: pct(return5 ?? 0), return20: pct(return20 ?? 0), return60: pct(return60 ?? 0), marketValue: pct(marketValue), holdingCost: pct(holdingCost), weight: pct(investedPercent), marketWeight: 0, targetPercent,
        ma20: ma20 === null ? null : pct(ma20), ma60: ma60 === null ? null : pct(ma60), volatility20: volatility20 === null ? null : pct(volatility20), currentDrawdown: pct(drawdown), maxDrawdown: pct(historicalMaxDrawdown), dataPoints: history.length, dataDate, dataFresh: !stale, metadataFresh, metadataCategory, assetClass: classification.assetClass,
        purchaseStatus: purchaseStatus ?? "UNKNOWN", purchaseLimit, purchaseRestrictionFresh, purchaseBlocked, rebalanceCategory: rebalanceCategoryByFund.get(fund.id) ?? null,
        valuation: valuationRaw,
      };
      if (buyCandidate) buyCandidate.item = signalItem;
      if (signalItem.action === "SELL" && signalItem.actionAmount > 0) {
        signalItem.reason = `${signalItem.reason}；建议卖出约 ¥${signalItem.actionAmount.toLocaleString()}（当前市值的 ${sellRatio * 100}%）`;
      }
      directionSignals.push(signalItem);
      if (holdingCost > 0 && marketValue > 1) series.set(fund.id, dailyReturns(history));
    }

    const directionHoldingCost = directionSignals.reduce((sum, item) => sum + item.holdingCost, 0);
    const directionBudget = Math.max(0, expectedAmount - directionHoldingCost);
    const selectedByCategory = new Map<string, typeof buyCandidates[number]>();
    for (const candidate of buyCandidates) {
      if (!candidate.item) continue;
      const category = direction.funds.find((fund) => fund.id === candidate.fundId)?.category ?? "未分类";
      const current = selectedByCategory.get(category);
      if (!current || candidate.priority > current.priority || (candidate.priority === current.priority && candidate.item.score > (current.item?.score ?? 0))) selectedByCategory.set(category, candidate);
    }
    const categoryCount = selectedByCategory.size;
    for (const candidate of selectedByCategory.values()) {
      if (!candidate.item) continue;
      const dailyLimit = candidate.item.purchaseStatus === "LIMITED" ? candidate.item.purchaseLimit : null;
      const actionAmount = money(Math.min(candidate.gap * 0.25 * candidate.multiplier, directionBudget / categoryCount, dailyLimit ?? Infinity));
      if (actionAmount < 100) {
        candidate.item.reason = candidate.gap < 1
          ? "该分类已达到预计投入上限（剩余缺口不足 ¥1），本次不生成买入"
          : `分类投入缺口约 ¥${candidate.gap.toFixed(0)}，按缺口 25% 且不超过方向剩余预算 ¥${directionBudget.toFixed(0)} 计算后不足 ¥100，缺口过小，本次不生成买入`;
        continue;
      }
      candidate.item.action = "BUY";
      candidate.item.actionAmount = actionAmount;
      candidate.item.signal = "分批买入";
      candidate.item.signalRank = 1;
      const valuationNote = candidate.item.valuation ? `；${describeValuation(candidate.item.valuation)}${candidate.multiplier > 1 ? `，低估加码 ×${candidate.multiplier}` : ""}` : "";
      candidate.item.reason = `${candidate.reason}${valuationNote}；建议买入约 ¥${actionAmount.toLocaleString()}（目标缺口的 ${25 * candidate.multiplier}%，不超过方向剩余预算${dailyLimit === null ? "" : `及单日限额 ¥${dailyLimit.toLocaleString()}`}）`;
    }
    signals.push(...directionSignals);

    const marketValue = directionSignals.reduce((sum, item) => sum + item.marketValue, 0);
    for (const item of directionSignals) item.marketWeight = marketValue > 0 ? pct(item.marketValue / marketValue * 100) : 0;
    const concentrationHHI = directionSignals.reduce((sum, item) => sum + (item.marketWeight / 100) ** 2, 0) * 100;
    const categories = new Map<string, { investedAmount: number; marketValue: number; targetPercent: number }>();
    const categoryByFund = new Map(direction.funds.map((fund) => [fund.id, fund.category ?? "未分类"]));
    for (const item of directionSignals) {
      const category = categoryByFund.get(item.fundId) ?? "未分类";
      const target = direction.categoryTargets.find((entry) => entry.categoryName === category);
      const current = categories.get(category) ?? { investedAmount: 0, marketValue: 0, targetPercent: target ? Number(target.targetPercent) : 0 };
      current.investedAmount += item.holdingCost;
      current.marketValue += item.marketValue;
      categories.set(category, current);
    }
    const categoryRows = [...categories.entries()].map(([category, value]) => ({ category, ...value }));
    const categoryMarketTotal = categoryRows.reduce((sum, item) => sum + item.marketValue, 0);
    const categoryConcentrationHHI = categoryRows.reduce((sum, item) => sum + (categoryMarketTotal > 0 ? item.marketValue / categoryMarketTotal * 100 / 100 : 0) ** 2, 0) * 100;
    const correlations: number[] = [];
    const entries = [...series.entries()];
    for (let i = 0; i < entries.length; i += 1) for (let j = i + 1; j < entries.length; j += 1) {
      const value = correlation(entries[i][1], entries[j][1]);
      if (value !== null) correlations.push(value);
    }
    const signalCounts = directionSignals.reduce<Record<string, number>>((counts, item) => { counts[item.signal] = (counts[item.signal] ?? 0) + 1; return counts; }, {});
    const marketFor = (assetClass: FundAssetClass) => directionSignals.filter((item) => item.assetClass === assetClass).reduce((sum, item) => sum + item.marketValue, 0);
    const stressTests = [
      { name: "权益资产下跌 20%", estimatedLoss: pct(marketFor("EQUITY") * 0.2), note: "优先按基金官方分类和 metadata 识别，个人分类仅作兜底" },
      { name: "黄金资产下跌 10%", estimatedLoss: pct(marketFor("GOLD") * 0.1), note: "官方分类缺少黄金细分时参考个人分类" },
      { name: "固收资产下跌 5%", estimatedLoss: pct(marketFor("FIXED_INCOME") * 0.05), note: "优先按基金官方分类和 metadata 识别" },
    ];
    const heldSignals = directionSignals.filter((item) => item.holdingCost > 0 && item.marketValue > 1);
    if (heldSignals.length === 0) continue;
    portfolio.push({ directionId: direction.id, directionName: direction.name, expectedAmount, investedAmount: pct(directionSignals.reduce((sum, item) => sum + item.holdingCost, 0)), marketValue: pct(marketValue), budgetUsedPercent: expectedAmount > 0 ? pct(directionSignals.reduce((sum, item) => sum + item.holdingCost, 0) / expectedAmount * 100) : 0, concentrationHHI: pct(concentrationHHI), categoryConcentrationHHI: pct(categoryConcentrationHHI), averageCorrelation: correlations.length ? pct(correlations.reduce((sum, value) => sum + value, 0) / correlations.length * 100) : null, highestCorrelation: correlations.length ? pct(Math.max(...correlations) * 100) : null, stressTests, signalCounts, dataQuality: { totalFunds: directionSignals.length, heldFunds: heldSignals.length, freshFunds: heldSignals.filter((item) => item.dataFresh).length, insufficientFunds: heldSignals.filter((item) => item.signal === "数据不足").length, staleMetadataFunds: heldSignals.filter((item) => !item.metadataFresh).length, categoryReviewFunds: heldSignals.filter((item) => item.metadataCategory && item.reason.includes("官方分类")).length }, categories: categoryRows.map((item) => ({ category: item.category, investedAmount: pct(item.investedAmount), targetAmount: pct(expectedAmount * item.targetPercent / 100), investedPercent: expectedAmount > 0 ? pct(item.investedAmount / expectedAmount * 100) : 0, marketWeight: categoryMarketTotal > 0 ? pct(item.marketValue / categoryMarketTotal * 100) : 0 })) });
  }
  const allocation = new Map<FundAssetClass | "CASH_FLOW", number>();
  const memberOfDirection = new Map(directions.map((direction) => [direction.id, direction.householdMember?.name ?? "家庭共有"]));
  const memberAllocation = new Map<string, { byClass: Record<string, number>; lockedCash: number }>();
  const addMember = (member: string, category: string, value: number, locked = false) => {
    const row = memberAllocation.get(member) ?? { byClass: {}, lockedCash: 0 };
    row.byClass[category] = (row.byClass[category] ?? 0) + value;
    if (locked) row.lockedCash += value;
    memberAllocation.set(member, row);
  };
  let lockedCashValue = 0;
  let directionValue = 0;
  for (const item of signals) {
    if (item.marketValue <= 0) continue;
    directionValue += item.marketValue;
    allocation.set(item.assetClass, (allocation.get(item.assetClass) ?? 0) + item.marketValue);
    addMember(memberOfDirection.get(item.directionId) ?? "家庭共有", item.assetClass, item.marketValue);
  }
  const accountsNeedingReview: HouseholdStrategySummary["accountsNeedingReview"] = [];
  const possibleDuplicateAccounts = householdAssets.filter((asset) => /且慢|华泰/.test(asset.name)).map((asset) => asset.name);
  let externalAccountValue = 0;
  let unclassifiedExternalValue = 0;
  for (const asset of householdAssets) {
    const value = Number(asset.balance);
    if (!Number.isFinite(value) || value <= 0) continue;
    externalAccountValue += value;
    const member = asset.member?.name ?? "家庭共有";
    const holdings = asset.strategyAccount?.holdings ?? [];
    const latestDate = holdings.map((holding) => new Date(holding.asOfDate).toISOString().slice(0, 10)).sort().at(-1);
    const latestHoldings = asset.platform === "QIEMAN" && latestDate
      ? holdings.filter((holding) => new Date(holding.asOfDate).toISOString().slice(0, 10) === latestDate)
      : [];
    if (latestHoldings.length > 0) {
      const holdingValue = latestHoldings.reduce((sum, holding) => sum + Number(holding.marketValue), 0);
      for (const holding of latestHoldings) {
        const category = allocationCategoryForPlatform(normalizeQiemanHoldingClass(holding.assetClass, holding.fundName, holding.note));
        allocation.set(category, (allocation.get(category) ?? 0) + Number(holding.marketValue));
        addMember(member, category, Number(holding.marketValue));
      }
      const residual = value - holdingValue;
      if (residual > 0.01) {
        allocation.set("OTHER", (allocation.get("OTHER") ?? 0) + residual);
        addMember(member, "OTHER", residual);
        unclassifiedExternalValue += residual;
        accountsNeedingReview.push({ name: asset.name, value: pct(residual), reason: "且慢账户余额与最新底层持仓合计存在差额" });
      }
      continue;
    }
    const classification = classifyExternalAsset(asset);
    allocation.set(classification.assetClass, (allocation.get(classification.assetClass) ?? 0) + value);
    // 个人养老金退休前不能支取：计入现金流占比，但不算可动用现金
    const locked = asset.platform === "PERSONAL_PENSION";
    if (locked) lockedCashValue += value;
    addMember(member, classification.assetClass, value, locked);
    if (classification.review) {
      unclassifiedExternalValue += value;
      accountsNeedingReview.push({ name: asset.name, value: pct(value), reason: classification.reason ?? "资产类别待确认" });
    }
  }
  const combinedValue = directionValue + externalAccountValue;
  const rows = [...allocation.entries()].map(([assetClass, value]) => ({ assetClass, value: pct(value), percent: combinedValue > 0 ? pct(value / combinedValue * 100) : 0 }));
  const householdNotes = [];
  if (accountsNeedingReview.length > 0) householdNotes.push("外部账户没有底层持仓明细，暂不把待确认金额用于基金买卖金额计算；补充分类后再纳入家庭配比");
  if (possibleDuplicateAccounts.length > 0 && directionValue > 0) householdNotes.push(`请确认 ${possibleDuplicateAccounts.join("、")} 是否已包含投资方向里的基金，避免重复计算`);
  const rebalanceNotes: HouseholdStrategySummary["rebalanceNotes"] = [];
  const satelliteCap = applySatelliteCap(signals, combinedValue, Number(policy?.satelliteCapPercent ?? DEFAULT_SATELLITE_CAP_PERCENT));
  if (policy && rebalanceCategoryByFund.size > 0) {
    const targetAllocation = { ...DEFAULT_TARGET_ALLOCATION, ...(JSON.parse(policy.targetAllocationJson) as Record<string, number>) };
    const funds = new Map<number, RebalanceFundState>();
    for (const item of signals) {
      if (!rebalanceCategoryByFund.has(item.fundId)) continue;
      const timing = tradeTiming.get(item.fundId);
      funds.set(item.fundId, {
        fundId: item.fundId, marketValue: item.marketValue, dataOk: item.dataFresh && item.dataPoints >= 21,
        hasOtherAction: item.action !== "NONE", purchaseBlocked: item.purchaseBlocked,
        dailyLimit: item.purchaseStatus === "LIMITED" ? item.purchaseLimit : null,
        waitingBuy: timing?.waitingBuy ?? false, daysSinceBuy: daysSince(timing?.lastBuy), daysSinceSell: daysSince(timing?.lastSell),
      });
    }
    const activeSince = dayKey(new Date(Date.now() - REBALANCE_ACTIVE_DAYS * 86400000));
    const recentRebalance = await prisma.fundSignalDailySnapshot.findMany({
      where: { userId, fundId: { in: [...rebalanceCategoryByFund.keys()] }, date: { gte: activeSince }, signal: { in: ["再平衡买入", "再平衡卖出"] } },
      orderBy: { date: "desc" }, select: { fundId: true, action: true },
    });
    const activeRebalance = new Map<number, "BUY" | "SELL">();
    for (const row of recentRebalance) if (!activeRebalance.has(row.fundId) && (row.action === "BUY" || row.action === "SELL")) activeRebalance.set(row.fundId, row.action);
    const orders = planHouseholdRebalance({ activeRebalance, lockedCashValue, rows: [...allocation.entries()].map(([assetClass, value]) => ({ assetClass, value })), targetAllocation, bandPercent: Number(policy.rebalanceBandPercent), emergencyCashAmount: Number(policy.emergencyCashAmount), rebalanceFunds, funds });
    const cashByMember = [...memberAllocation.entries()].map(([name, row]) => ({ name, liquid: (row.byClass.CASH_FLOW ?? 0) - row.lockedCash })).sort((a, b) => b.liquid - a.liquid);
    for (const order of orders) {
      const item = signals.find((signal) => signal.fundId === order.fundId);
      if (order.action === "NONE" || !item) {
        rebalanceNotes.push({ category: order.category, reason: order.reason });
        if (item) item.reason = `${item.reason}；${order.reason}`;
        continue;
      }
      const owner = memberOfDirection.get(item.directionId) ?? "家庭共有";
      const account = `在 ${owner} 的「${item.directionName}」${order.action === "BUY" ? "买入" : "卖出"}`;
      const ownerCash = cashByMember.find((row) => row.name === owner);
      const cashHint = order.action !== "BUY" ? "" : ownerCash && ownerCash.liquid >= order.amount
        ? `，建议使用 ${owner} 的可动用现金（约 ¥${Math.round(ownerCash.liquid).toLocaleString()}）`
        : cashByMember[0] ? `，${owner} 的可动用现金不足，可先从 ${cashByMember[0].name} 的现金（约 ¥${Math.round(cashByMember[0].liquid).toLocaleString()}）转入` : "";
      item.action = order.action;
      item.actionAmount = order.amount;
      item.signal = order.action === "BUY" ? "再平衡买入" : "再平衡卖出";
      item.signalRank = 1;
      item.reason = `${order.reason}；${account}${cashHint}`;
    }
  }
  const household: HouseholdStrategySummary = {
    combinedValue: pct(combinedValue),
    directionValue: pct(directionValue),
    externalAccountValue: pct(externalAccountValue),
    unclassifiedExternalValue: pct(unclassifiedExternalValue),
    rows,
    accountsNeedingReview,
    note: householdNotes.length > 0 ? `${householdNotes.join("；")}。` : "家庭资产已按当前可识别的基金分类和账户名称汇总。",
    satellite: satelliteCap,
    liquidCashValue: pct(Math.max(0, (allocation.get("CASH_FLOW") ?? 0) - lockedCashValue)),
    lockedCashValue: pct(lockedCashValue),
    members: [...memberAllocation.entries()].map(([name, row]) => ({
      name,
      total: pct(Object.values(row.byClass).reduce((sum, value) => sum + value, 0)),
      byClass: Object.fromEntries(Object.entries(row.byClass).map(([category, value]) => [category, pct(value)])),
      liquidCash: pct((row.byClass.CASH_FLOW ?? 0) - row.lockedCash),
      lockedCash: pct(row.lockedCash),
    })).sort((a, b) => b.total - a.total),
    rebalanceNotes,
  };
  return { generatedAt: new Date().toISOString(), asOfDate: cutoffKey, signals, portfolio, household };
}
