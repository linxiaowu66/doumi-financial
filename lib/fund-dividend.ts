import { Decimal } from "@prisma/client/runtime/library";
import { calcFundSnapshot } from "@/lib/fund-daily-profit";
import prisma from "@/lib/prisma";

type DividendTransaction = {
  type: string;
  amount: { toString(): string } | string | number;
  shares: { toString(): string } | string | number;
  price: { toString(): string } | string | number;
  fee: { toString(): string } | string | number;
  date: Date;
  dividendReinvest: boolean;
};

export type FundDividend = {
  recordDate: string;
  exDate: string;
  perShare: string;
  paymentDate: string;
};

const EASTMONEY_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (iPhone; CPU iPhone OS 14_0 like Mac OS X) AppleWebKit/605.1.15",
};

const stripHtml = (value: string) =>
  value.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").trim();

export function parseFundDividendPage(html: string): FundDividend[] {
  const table = html.match(/<table[^>]*\bcfxq\b[^>]*>([\s\S]*?)<\/table>/i)?.[1];
  if (!table) return [];

  return [...table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].flatMap(
    ([, row]) => {
      const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(
        ([, cell]) => stripHtml(cell),
      );
      if (cells.length < 5) return [];

      const distribution = cells[3].match(
        /每\s*(?:(\d+(?:\.\d+)?)\s*)?份\D*?(\d+(?:\.\d+)?)\s*元/,
      );
      if (!distribution) return [];

      const baseShares = new Decimal(distribution[1] || 1);
      return [{
        recordDate: cells[1],
        exDate: cells[2],
        perShare: new Decimal(distribution[2]).dividedBy(baseShares).toString(),
        paymentDate: cells[4],
      }];
    },
  );
}

// 权益登记日当天申购的份额不享有分红、当天赎回的份额仍享有：只统计该日之前的交易
function holdingShares(
  transactions: DividendTransaction[],
  beforeDate?: string,
): Decimal {
  const cutoff = beforeDate
    ? new Date(`${beforeDate}T00:00:00+08:00`).getTime()
    : Infinity;
  const snapshot = calcFundSnapshot(
    transactions
      .filter((transaction) => transaction.date.getTime() < cutoff)
      .map((transaction) => ({
        ...transaction,
        amount: new Decimal(transaction.amount.toString()),
        shares: new Decimal(transaction.shares.toString()),
        price: new Decimal(transaction.price.toString()),
        fee: new Decimal(transaction.fee.toString()),
      })),
    null,
  );
  return snapshot.holdingShares;
}

export function calculateDividendAmount(
  transactions: DividendTransaction[],
  recordDate: string,
  perShare: string,
): Decimal {
  return holdingShares(transactions, recordDate)
    .times(perShare)
    .toDecimalPlaces(2);
}

function shanghaiDate(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

const DAY_MS = 24 * 60 * 60 * 1000;
const addDays = (day: string, days: number) =>
  shanghaiDate(new Date(new Date(`${day}T12:00:00+08:00`).getTime() + days * DAY_MS));

/** 回看最近多少天的发放日；某晚抓取失败时，后续几晚还能补上。 */
export const DIVIDEND_LOOKBACK_DAYS = 30;
/** 已登记的分红交易日期落在 [登记日, 发放日 + 7 天] 内时，视为这次分红已经入账。 */
const RECORDED_GRACE_DAYS = 7;

export type DividendPendingPlan = {
  recordDate: string;
  exDate: string;
  paymentDate: string;
  perShare: string;
  amount: Decimal;
  shares: Decimal | null;
  exNav: number | null;
};

/**
 * 根据分红公告和交易记录，算出需要生成待确认记录的分红：
 * 金额 = 权益登记日持仓 × 每份分红；再投资份额 = 金额 ÷ 除息日净值（净值缺失时留空）。
 */
export function planDividendPending(input: {
  transactions: DividendTransaction[];
  dividends: FundDividend[];
  fromPaymentDate: string;
  toPaymentDate: string;
  reinvest: boolean;
  exNav: (exDate: string) => number | null;
}): DividendPendingPlan[] {
  const recordedDays = input.transactions
    .filter((transaction) => transaction.type === "DIVIDEND")
    .map((transaction) => shanghaiDate(transaction.date));
  return input.dividends.flatMap((dividend) => {
    if (dividend.paymentDate < input.fromPaymentDate || dividend.paymentDate > input.toPaymentDate) return [];
    const latest = addDays(dividend.paymentDate, RECORDED_GRACE_DAYS);
    if (recordedDays.some((day) => day >= dividend.recordDate && day <= latest)) return [];
    const amount = calculateDividendAmount(input.transactions, dividend.recordDate, dividend.perShare);
    if (!amount.greaterThan(0)) return [];
    const exDate = dividend.exDate || dividend.recordDate;
    const exNav = input.reinvest ? input.exNav(exDate) : null;
    const shares = exNav && exNav > 0 ? amount.dividedBy(exNav).toDecimalPlaces(2) : null;
    return [{ recordDate: dividend.recordDate, exDate, paymentDate: dividend.paymentDate, perShare: dividend.perShare, amount, shares, exNav }];
  });
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function detectRecentFundDividends(now = new Date()) {
  const toPaymentDate = shanghaiDate(new Date(now.getTime() - DAY_MS));
  const fromPaymentDate = shanghaiDate(new Date(now.getTime() - DIVIDEND_LOOKBACK_DAYS * DAY_MS));
  const funds = await prisma.fund.findMany({
    where: { direction: { type: "FUND" } },
    select: {
      id: true,
      code: true,
      name: true,
      dividendReinvest: true,
      transactions: { orderBy: { date: "asc" } },
    },
  });
  // 当前有持仓，或回看窗口之前还有持仓（登记日后已清仓的也要算）
  const holdingCutoff = addDays(fromPaymentDate, -15);
  const candidates = funds.filter(
    (fund) => holdingShares(fund.transactions).greaterThan(0) || holdingShares(fund.transactions, holdingCutoff).greaterThan(0),
  );
  const pending: Array<{
    fundId: number;
    type: string;
    applyDate: Date;
    applyAmount: Decimal;
    applyShares: Decimal | null;
    dividendReinvest: boolean;
    dividendRecordDate: Date;
    dividendPerShare: Decimal;
    sourceKey: string;
    remark: string;
  }> = [];
  const errors: string[] = [];
  const pages = new Map<string, FundDividend[]>();

  for (const fund of candidates) {
    try {
      let dividends = pages.get(fund.code);
      if (!dividends) {
        const response = await fetch(
          `https://fundf10.eastmoney.com/fhsp_${encodeURIComponent(fund.code)}.html`,
          { cache: "no-store", headers: EASTMONEY_HEADERS },
        );
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        dividends = parseFundDividendPage(await response.text());
        pages.set(fund.code, dividends);
        await delay(300);
      }

      const recent = dividends.filter((dividend) => dividend.paymentDate >= fromPaymentDate && dividend.paymentDate <= toPaymentDate);
      const navs = new Map<string, number>();
      if (fund.dividendReinvest && recent.length > 0) {
        const rows = await prisma.fundNetWorthHistory.findMany({
          where: { fundId: fund.id, date: { in: recent.map((dividend) => dividend.exDate || dividend.recordDate) } },
          select: { date: true, netWorth: true },
        });
        rows.forEach((row) => navs.set(row.date, Number(row.netWorth)));
      }

      for (const plan of planDividendPending({
        transactions: fund.transactions,
        dividends: recent,
        fromPaymentDate,
        toPaymentDate,
        reinvest: fund.dividendReinvest,
        exNav: (exDate) => navs.get(exDate) ?? null,
      })) {
        const sharesNote = plan.shares
          ? `再投资份额按除息日净值 ${plan.exNav} 估算为 ${plan.shares.toString()} 份`
          : fund.dividendReinvest ? "缺少除息日净值，请按到账份额填写" : "现金分红";
        pending.push({
          fundId: fund.id,
          type: "DIVIDEND",
          applyDate: new Date(`${plan.exDate}T00:00:00+08:00`),
          applyAmount: plan.amount,
          applyShares: plan.shares,
          dividendReinvest: fund.dividendReinvest,
          dividendRecordDate: new Date(`${plan.recordDate}T00:00:00+08:00`),
          dividendPerShare: new Decimal(plan.perShare),
          sourceKey: `eastmoney:${fund.id}:${fund.code}:${plan.recordDate}:${plan.paymentDate}:${plan.perShare}`,
          remark: `自动识别：权益登记日 ${plan.recordDate}，除息日 ${plan.exDate}，发放日 ${plan.paymentDate}，每份分红 ¥${plan.perShare}；${sharesNote}，请以实际到账为准`,
        });
      }
    } catch (error) {
      errors.push(
        `基金 ${fund.code}: ${error instanceof Error ? error.message : "获取失败"}`,
      );
    }
  }

  const result = pending.length
    ? await prisma.pendingTransaction.createMany({ data: pending, skipDuplicates: true })
    : { count: 0 };

  return {
    paymentDate: `${fromPaymentDate}~${toPaymentDate}`,
    scanned: candidates.length,
    created: result.count,
    duplicates: pending.length - result.count,
    errors,
  };
}
