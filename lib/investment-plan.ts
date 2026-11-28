export type InvestmentPlanGate = "READY" | "REVIEW" | "BLOCKED";

export interface InvestmentPlanInput {
  household: {
    combinedValue: number;
    unclassifiedExternalValue: number;
    accountsNeedingReview: Array<{ name: string; value: number; reason: string }>;
  };
  rebalance: {
    cashReserveGap: number;
    rows: Array<{
      category: string;
      currentPercent: number;
      targetPercent: number;
      gapAmount: number;
      recommendedAction: string;
      recommendedAmount: number;
      status: string;
    }>;
  };
  signals: Array<{
    fundId: number;
    fundName: string;
    directionName: string;
    action: "BUY" | "SELL" | "NONE";
    actionAmount: number;
    signal: string;
    signalRank: number;
    reason: string;
    dataFresh: boolean;
    dataPoints: number;
    purchaseBlocked?: boolean;
    purchaseStatus?: string;
    purchaseLimit?: number | null;
    purchaseRestrictionFresh?: boolean;
  }>;
}

export interface InvestmentPlanAction {
  key: string;
  kind: "BUY" | "SELL" | "REVIEW";
  title: string;
  amount: number;
  priority: number;
  reason: string;
  fundId?: number;
}

export interface InvestmentPlan {
  gate: InvestmentPlanGate;
  decision: string;
  guardrails: string[];
  actions: InvestmentPlanAction[];
  reviewItems: string[];
  generatedAt: string;
}

export function buildInvestmentPlan(input: InvestmentPlanInput, generatedAt = new Date().toISOString()): InvestmentPlan {
  const guardrails: string[] = [];
  const reviewItems = input.household.accountsNeedingReview.map((item) => `${item.name}：${item.reason}`);
  const cashBlocked = input.rebalance.cashReserveGap > 0;
  const classificationBlocked = input.household.unclassifiedExternalValue > 0;
  if (cashBlocked) guardrails.push(`现金安全垫还缺 ¥${input.rebalance.cashReserveGap.toLocaleString()}，暂停新增买入`);
  if (classificationBlocked) guardrails.push(`有 ¥${input.household.unclassifiedExternalValue.toLocaleString()} 外部资产未完成底层分类`);
  const hasStaleSignals = input.signals.some((item) => item.action !== "NONE" && (!item.dataFresh || item.dataPoints < 20));
  if (hasStaleSignals) guardrails.push("部分信号数据不足或过旧，执行前先更新净值");
  if (input.signals.some((item) => item.purchaseBlocked && item.signal === "申购待核实")) guardrails.push("部分基金申购限制资料超过 3 天未更新，先同步基金资料");

  const actions: InvestmentPlanAction[] = [];
  for (const signal of input.signals.filter((item) => item.action !== "NONE" && item.actionAmount > 0)) {
    if (signal.action === "BUY" && (cashBlocked || classificationBlocked || hasStaleSignals)) continue;
    if (signal.action === "SELL" && hasStaleSignals) continue;
    const signalTitle = signal.action === "SELL"
      ? signal.signal === "盈利减仓" ? "盈利减仓" : "卖出观察"
      : signal.signal === "分批买入"
        ? signal.reason.includes("左侧回撤空间买入")
          ? "左侧回撤买入"
          : signal.reason.includes("右侧趋势确认买入")
            ? "右侧趋势确认买入"
            : "时间分批买入"
        : "买入观察";
    actions.push({
      key: `fund-${signal.fundId}`,
      kind: signal.action === "BUY" ? "BUY" : "SELL",
      title: `${signalTitle} · ${signal.fundName}`,
      amount: signal.actionAmount,
      priority: signal.signalRank + (signal.action === "SELL" ? 2 : 0),
      reason: `${signal.directionName}：${signal.reason}`,
      fundId: signal.fundId,
    });
  }
  for (const signal of input.signals.filter((item) => item.purchaseBlocked && ["申购受限", "申购待核实"].includes(item.signal))) {
    actions.push({ key: `purchase-review-${signal.fundId}`, kind: "REVIEW", title: `${signal.signal} · ${signal.fundName}`, amount: 0, priority: 1, reason: `${signal.directionName}：${signal.reason}` });
  }
  for (const row of input.rebalance.rows.filter((item) => item.recommendedAction !== "NONE" && item.recommendedAmount > 0)) {
    actions.push({
      key: `allocation-review-${row.category}`,
      kind: "REVIEW",
      title: `配置待复核 · ${row.category}`,
      amount: 0,
      priority: 0,
      reason: `当前 ${row.currentPercent.toFixed(1)}%，目标 ${row.targetPercent.toFixed(1)}%，偏离金额约 ¥${Math.abs(row.gapAmount).toLocaleString()}；家庭层配置不直接生成基金买卖订单。`,
    });
  }
  for (const item of reviewItems.slice(0, 3)) {
    actions.push({ key: `review-${item}`, kind: "REVIEW", title: "补充资产资料", amount: 0, priority: 0, reason: item });
  }
  actions.sort((a, b) => b.priority - a.priority || b.amount - a.amount);

  const gate: InvestmentPlanGate = cashBlocked ? "BLOCKED" : classificationBlocked || hasStaleSignals ? "REVIEW" : "READY";
  const decision = cashBlocked
    ? "先补足家庭现金安全垫，再考虑新增风险资产。"
    : classificationBlocked
      ? "先补齐外部账户底层分类，避免重复计算和错误加仓。"
      : hasStaleSignals
        ? "先更新净值和基金资料，再生成可执行的买卖计划。"
      : actions.length > 0
        ? "按优先级分批执行，执行后记录实际金额并在下次复盘。"
        : "当前没有需要执行的动作，继续持有并等待新数据。";
  return { gate, decision, guardrails, actions: actions.slice(0, 8), reviewItems, generatedAt };
}
