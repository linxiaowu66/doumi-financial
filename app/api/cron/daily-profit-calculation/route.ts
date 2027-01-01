import { NextResponse } from "next/server";
import { saveDirectionDailyProfitRange } from "@/lib/direction-daily-profit";
import { saveFundDailyProfitToday } from "@/lib/fund-daily-profit";
import { updateInvestmentDirectionActualAmount } from "@/lib/investment-direction";
import prisma from "@/lib/prisma";
import { isStockCode } from "@/lib/fund-price";
import { fetchHkFundLatestNav, isHkMutualFund } from "@/lib/hk-fund-nav";
import { isWorkday } from "@/lib/workday";
import { detectRecentFundDividends } from "@/lib/fund-dividend";
import { buildFundSignalResult } from "@/lib/fund-signal-engine";
import { syncFundMetadata } from "@/lib/sync-fund-metadata";
import { syncIndexValuations } from "@/lib/sync-index-valuation";
import dayjs from "dayjs";
import { finishDataSyncRun, startDataSyncRun } from "@/lib/data-sync";
import { syncFundNavHistory } from "@/lib/fund-nav-history";

// 延迟函数，用于避免限流
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// 获取单个基金净值（复用批量更新的逻辑）
async function fetchFundNetWorth(code: string) {
  try {
    const stockCheck = isStockCode(code);
    if (stockCheck.isStock) {
      const url = `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${stockCheck.secid}.${stockCheck.stockCode}&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61&klt=101&fqt=1&end=20500101&lmt=1`;
      const res = await fetch(url, { cache: "no-store" });
      const data = await res.json();

      if (data?.data?.klines && data.data.klines.length > 0) {
        const parts = data.data.klines[0].split(",");
        return {
          netWorth: parseFloat(parts[2]),
          netWorthDate: parts[0],
        };
      }
      return null;
    }

    // 优先尝试东方财富移动端API
    try {
      const eastmoneyUrl = `https://fundmobapi.eastmoney.com/FundMNewApi/FundMNFInfo?pageIndex=1&pageSize=20&plat=Android&appType=ttjj&product=EFund&Version=1&deviceid=123&Fcodes=${code}`;
      const eastmoneyResponse = await fetch(eastmoneyUrl, {
        cache: "no-store",
        headers: {
          "User-Agent":
            "Mozilla/5.0 (iPhone; CPU iPhone OS 14_0 like Mac OS X) AppleWebKit/605.1.15",
        },
      });
      const eastmoneyData = await eastmoneyResponse.json();

      if (
        eastmoneyData.Success &&
        eastmoneyData.Datas &&
        eastmoneyData.Datas.length > 0
      ) {
        const fund = eastmoneyData.Datas[0];
        // 上游偶尔返回其他基金的数据，代码不一致时不采用
        if (fund.NAV && String(fund.FCODE) === code) {
          return {
            success: true,
            code: fund.FCODE,
            netWorth: fund.NAV,
            netWorthDate: fund.PDATE || "",
          };
        }
      }
    } catch (eastmoneyError) {
      // 静默失败，继续尝试备用接口
    }

    // 香港互认基金：移动端接口不可用时改用海外基金站
    if (isHkMutualFund(code)) {
      try {
        const hk = await fetchHkFundLatestNav(code);
        if (hk) return { success: true, code, netWorth: hk.netWorth, netWorthDate: hk.netWorthDate };
        return { success: false, code, error: "海外基金净值接口未返回数据" };
      } catch (hkError) {
        return { success: false, code, error: hkError instanceof Error ? hkError.message : "海外基金净值获取失败" };
      }
    }

    // 备用方案：使用天天基金网的JSONP接口
    const url = `http://fundgz.1234567.com.cn/js/${code}.js`;
    const response = await fetch(url, { cache: "no-store" });
    const text = await response.text();

    if (!text || text.trim().length === 0) {
      return { success: false, code, error: "接口返回空数据" };
    }

    const jsonMatch = text.match(/jsonpgz\((.*)\)/);
    if (!jsonMatch || !jsonMatch[1] || jsonMatch[1].trim().length === 0) {
      if (text.trim() === "jsonpgz();" || text.trim() === "jsonpgz()") {
        return { success: false, code, error: "基金不存在或已停售" };
      }
      return { success: false, code, error: "解析净值数据失败" };
    }

    let fundData;
    try {
      fundData = JSON.parse(jsonMatch[1]);
    } catch (parseError) {
      return { success: false, code, error: "解析JSON数据失败" };
    }

    if (fundData?.fundcode && String(fundData.fundcode) !== code) {
      return { success: false, code, error: "接口返回了其他基金的数据，未写入" };
    }

    if (!fundData || !fundData.dwjz) {
      return { success: false, code, error: "未获取到正式净值，未写入估算净值" };
    }

    return {
      success: true,
      code: fundData.fundcode,
      netWorth: fundData.dwjz,
      netWorthDate: fundData.jzrq || "",
    };
  } catch (error) {
    return {
      success: false,
      code,
      error: error instanceof Error ? error.message : "获取失败",
    };
  }
}

// POST - 定时任务：更新所有基金的净值并计算每日盈亏
// 这个API应该由外部定时任务（如cron）调用
export async function POST(request: Request) {
  try {
    // 验证请求来源（可选，增加安全性）
    const authHeader = request.headers.get("authorization");
    const cronSecret = process.env.CRON_SECRET;

    if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const startTime = Date.now();
    let netWorthSyncRunId: number | null = null;
    const results = {
      dividendDetection: {
        paymentDate: "",
        scanned: 0,
        created: 0,
        duplicates: 0,
        errors: [] as string[],
      },
      netWorthUpdate: { success: 0, failed: 0, errors: [] as string[] },
      navHistory: { success: 0, rows: 0, errors: [] as string[] },
      metadataUpdate: { success: 0, errors: [] as string[] },
      valuationUpdate: { success: 0, asOfDate: null as string | null, errors: [] as string[] },
      signalSnapshots: { saved: 0, errors: [] as string[] },
      dailyProfit: { success: 0, failed: 0, errors: [] as string[] },
    };

    // 凌晨任务检查上海时区最近 30 天发放的基金分红（漏抓的会补上），只生成待确认记录
    try {
      results.dividendDetection = await detectRecentFundDividends();
    } catch (error) {
      results.dividendDetection.errors.push(
        error instanceof Error ? error.message : "分红检测失败",
      );
    }

    // 1. 更新所有基金的净值
    try {
      const syncRun = await startDataSyncRun(null, "NET_WORTH", "cron");
      netWorthSyncRunId = syncRun.id;
      const funds = await prisma.fund.findMany({
        select: {
          id: true,
          code: true,
          name: true,
          netWorthDate: true,
        },
      });

      for (const fund of funds) {
        if (!fund.code) continue;

        const result = await fetchFundNetWorth(fund.code);
        const dateStr = result.success ? result.netWorthDate || null : null;

        if (result.success && dateStr && fund.netWorthDate && dateStr < fund.netWorthDate) {
          results.netWorthUpdate.failed++;
          results.netWorthUpdate.errors.push(`基金 ${fund.code}: 接口净值日期 ${dateStr} 早于已保存的 ${fund.netWorthDate}，未写入`);
        } else if (result.success) {
          await prisma.$transaction([
            prisma.fund.update({
              where: { id: fund.id },
              data: {
                latestNetWorth: result.netWorth,
                netWorthDate: dateStr,
                netWorthUpdateAt: new Date(),
              },
            }),
            ...(dateStr
              ? [
                  prisma.fundNetWorthHistory.upsert({
                    where: { fundId_date: { fundId: fund.id, date: dateStr } },
                    create: { fundId: fund.id, date: dateStr, netWorth: result.netWorth },
                    update: { netWorth: result.netWorth },
                  }),
                ]
              : []),
          ]);
          results.netWorthUpdate.success++;
        } else {
          results.netWorthUpdate.failed++;
          results.netWorthUpdate.errors.push(
            `基金 ${fund.code}: ${result.error || "获取失败"}`,
          );
        }

        // 延迟避免限流
        await delay(500);
      }
      await finishDataSyncRun(syncRun.id, {
        status: results.netWorthUpdate.failed > 0 && results.netWorthUpdate.success === 0 ? "FAILED" : "SUCCESS",
        itemCount: results.netWorthUpdate.success,
        errorMessage: results.netWorthUpdate.failed > 0 ? `${results.netWorthUpdate.failed} 个基金净值同步失败` : null,
        detailsJson: { total: funds.length, success: results.netWorthUpdate.success, failed: results.netWorthUpdate.failed },
      });
    } catch (error) {
      if (netWorthSyncRunId !== null) await finishDataSyncRun(netWorthSyncRunId, { status: "FAILED", errorMessage: error instanceof Error ? error.message : "净值同步失败" });
      results.netWorthUpdate.errors.push(
        `更新净值失败: ${error instanceof Error ? error.message : "未知错误"}`,
      );
    }

    // 增量维护复权净值；新基金或缺少续接点时会自动补齐约 5 年历史
    try {
      const funds = await prisma.fund.findMany({ select: { id: true, code: true } });
      const sync = await syncFundNavHistory(funds, "incremental");
      results.navHistory = { success: sync.success, rows: sync.rows, errors: sync.errors };
    } catch (error) {
      results.navHistory.errors.push(error instanceof Error ? error.message : "复权净值同步失败");
    }

    // 同步指数估值（公开数据，不区分用户），必须在生成信号之前
    try {
      const valuation = await syncIndexValuations(null, "cron");
      results.valuationUpdate = { success: valuation.count, asOfDate: valuation.asOfDate, errors: [] };
    } catch (error) {
      results.valuationUpdate = { success: 0, asOfDate: null, errors: [error instanceof Error ? error.message : "指数估值同步失败"] };
    }

    // 保存当日 T-1 研究信号快照，供后续信号复盘和历史回测使用。
    try {
      const users = await prisma.user.findMany({ select: { id: true } });
      const snapshotDate = dayjs().format("YYYY-MM-DD");
      for (const user of users) {
        try {
          const sync = await syncFundMetadata(user.id, "cron");
          results.metadataUpdate.success += sync.success;
          if (sync.success < sync.total) results.metadataUpdate.errors.push(`${sync.total - sync.success} 条基金资料同步失败`);
        } catch (error) {
          results.metadataUpdate.errors.push(error instanceof Error ? error.message : "基金资料同步失败");
        }
        const result = await buildFundSignalResult(user.id);
        for (const signal of result.signals) {
          await prisma.fundSignalDailySnapshot.upsert({
            where: { fundId_date: { fundId: signal.fundId, date: snapshotDate } },
            create: { userId: user.id, directionId: signal.directionId, fundId: signal.fundId, date: snapshotDate, signal: signal.signal, action: signal.action, actionAmount: signal.actionAmount, score: signal.score, reason: signal.reason, dataDate: signal.dataDate },
            update: { userId: user.id, directionId: signal.directionId, signal: signal.signal, action: signal.action, actionAmount: signal.actionAmount, score: signal.score, reason: signal.reason, dataDate: signal.dataDate },
          });
          results.signalSnapshots.saved++;
        }
      }
    } catch (error) {
      results.signalSnapshots.errors.push(error instanceof Error ? error.message : "策略信号快照保存失败");
    }

    // 2. 更新所有投资方向的实际投入金额
    try {
      const directions = await prisma.investmentDirection.findMany({
        select: { id: true },
      });

      for (const direction of directions) {
        try {
          await updateInvestmentDirectionActualAmount(direction.id);
        } catch (error) {
          console.error(`更新投资方向 ${direction.id} 实际投入失败:`, error);
        }
      }
    } catch (error) {
      console.error("批量更新实际投入失败:", error);
    }

    // 3. 计算并保存所有投资方向的每日盈亏（使用历史净值）
    // 为每个投资方向回填最近1天的数据（即今天），使用历史净值API确保准确性
    const directions = await prisma.investmentDirection.findMany({
      select: { id: true },
    });

    for (const direction of directions) {
      try {
        let targetDate = dayjs().subtract(1, "day");
        while (!(await isWorkday(targetDate.toDate()))) {
          targetDate = targetDate.subtract(1, "day");
        }
        const today = dayjs().startOf("day");
        await prisma.directionDailyProfit.deleteMany({
          where: {
            directionId: direction.id,
            date: {
              gte: today.toDate(),
              lt: today.add(1, "day").toDate(),
            },
          },
        });
        const result = await saveDirectionDailyProfitRange(
          direction.id,
          1,
          targetDate.toDate(),
        );
        if (result.success > 0) {
          results.dailyProfit.success++;
        } else {
          results.dailyProfit.failed++;
          results.dailyProfit.errors.push(
            ...result.errors.map((e) => `投资方向 ${direction.id}: ${e}`),
          );
        }
      } catch (error) {
        results.dailyProfit.failed++;
        results.dailyProfit.errors.push(
          `投资方向 ${direction.id}: ${
            error instanceof Error ? error.message : "未知错误"
          }`,
        );
      }
    }

    // 4. 计算每只基金今日盈亏快照
    try {
      const allFunds = await prisma.fund.findMany({ select: { id: true } });
      for (const fund of allFunds) {
        try {
          await saveFundDailyProfitToday(fund.id);
        } catch (err) {
          console.error(`基金 ${fund.id} 今日盈亏计算失败:`, err);
        }
      }
    } catch (err) {
      console.error("批量计算基金每日盈亏失败:", err);
    }

    const duration = Date.now() - startTime;

    return NextResponse.json({
      success: true,
      message: "定时任务执行完成",
      duration: `${(duration / 1000).toFixed(2)}秒`,
      results,
    });
  } catch (error: unknown) {
    console.error("定时任务执行失败:", error);
    const message = error instanceof Error ? error.message : "未知错误";
    return NextResponse.json(
      {
        error: "定时任务执行失败",
        message,
      },
      { status: 500 },
    );
  }
}

// GET - 手动触发（用于测试）
export async function GET() {
  return NextResponse.json({
    message: "请使用 POST 方法调用此API",
    usage: "POST /api/cron/daily-profit-calculation",
    note: "建议设置 CRON_SECRET 环境变量以保护此API",
  });
}
