export type InvestmentPlanGate = "READY" | "REVIEW" | "BLOCKED";

export interface InvestmentPlanInput {
  household: {
    combinedValue: number;
    unclassifiedExternalValue: number;
    accountsNeedingReview: Array<{ name: string; value: number; reason: string }>;
    satellite?: { value: number; percent: number; capPercent: number; overCap: boolean };
    rebalanceNotes?: Array<{ category: string; reason: string }>;
  };
  rebalance: {
    cashReserveGap: number;
    emergencyCashAmount?: number;
    rebalanceFunds?: Record<string, number | null>;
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
    rebalanceCategory?: string | null;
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

const CATEGORY_LABELS: Record<string, string> = { EQUITY: "权益", FIXED_INCOME: "固收", GOLD: "黄金", CASH_FLOW: "现金流", OTHER: "其他" };

export function buildInvestmentPlan(input: InvestmentPlanInput, generatedAt = new Date().toISOString()): InvestmentPlan {
  const guardrails: string[] = [];
  const reviewItems = input.household.accountsNeedingReview.map((item) => `${item.name}：${item.reason}`);
  const cashBlocked = input.rebalance.cashReserveGap > 0;
  const classificationBlocked = input.household.unclassifiedExternalValue > 0;
  if (cashBlocked) guardrails.push(`可动用现金（不含个人养老金）比现金安全垫少 ¥${Math.round(input.rebalance.cashReserveGap).toLocaleString()}，暂停新增买入；可补充现金或下调安全垫`);
  const emergencyUnset = input.rebalance.emergencyCashAmount !== undefined && input.rebalance.emergencyCashAmount <= 0;
  if (emergencyUnset) guardrails.push("现金安全垫未设置，家庭再平衡买入暂停；请在策略中枢按 6-12 个月家庭支出填写");
  const satellite = input.household.satellite;
  if (satellite?.overCap) guardrails.push(`趋势/主题（卫星）仓位 ${satellite.percent.toFixed(1)}% 超过上限 ${satellite.capPercent}%，暂停趋势基金买入`);
  if (classificationBlocked) guardrails.push(`有 ¥${input.household.unclassifiedExternalValue.toLocaleString()} 外部资产未完成底层分类`);
  const hasStaleSignals = input.signals.some((item) => item.action !== "NONE" && (!item.dataFresh || item.dataPoints < 20));
  if (hasStaleSignals) guardrails.push("部分信号数据不足或过旧，执行前先更新净值");
  if (input.signals.some((item) => item.purchaseBlocked && item.signal === "申购待核实")) guardrails.push("部分基金申购限制资料超过 3 天未更新，先同步基金资料");

  const actions: InvestmentPlanAction[] = [];
  for (const signal of input.signals.filter((item) => item.action !== "NONE" && item.actionAmount > 0)) {
    if (signal.action === "BUY" && (cashBlocked || classificationBlocked || hasStaleSignals)) continue;
    if (signal.action === "SELL" && hasStaleSignals) continue;
    const signalTitle = signal.action === "SELL"
      ? ["止损减仓", "趋势止损", "盈利减仓", "估值高位减仓", "再平衡卖出"].includes(signal.signal) ? signal.signal : "卖出观察"
      : signal.signal === "再平衡买入"
        ? "再平衡买入"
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
  const rebalancedCategories = new Set(actions.filter((action) => action.kind !== "REVIEW").map((action) => input.signals.find((signal) => signal.fundId === action.fundId)?.rebalanceCategory).filter(Boolean));
  for (const row of input.rebalance.rows.filter((item) => item.recommendedAction !== "NONE" && item.recommendedAmount > 0 && !rebalancedCategories.has(item.category))) {
    const designated = input.rebalance.rebalanceFunds?.[row.category];
    const blocker = input.household.rebalanceNotes?.find((item) => item.category === row.category)?.reason;
    const note = blocker
      ? blocker
      : row.category === "CASH_FLOW" || row.category === "OTHER"
        ? "现金流和其他资产由权益、固收、黄金的再平衡订单承接，不单独生成订单。"
        : designated
          ? "已指定再平衡基金，本次未生成订单的原因见该基金信号。"
          : "未指定再平衡基金，请在策略中枢为该大类指定一只基金后自动生成分批订单。";
    actions.push({
      key: `allocation-review-${row.category}`,
      kind: "REVIEW",
      title: `配置待复核 · ${CATEGORY_LABELS[row.category] ?? row.category}`,
      amount: 0,
      // 家庭配置偏离比单只基金的申购限制更重要，排在申购复核之前
      priority: 1.5,
      reason: `当前 ${row.currentPercent.toFixed(1)}%，目标 ${row.targetPercent.toFixed(1)}%，偏离金额约 ¥${Math.round(Math.abs(row.gapAmount)).toLocaleString()}；${note}`,
    });
  }
  for (const item of reviewItems.slice(0, 3)) {
    actions.push({ key: `review-${item}`, kind: "REVIEW", title: "补充资产资料", amount: 0, priority: 0, reason: item });
  }
  actions.sort((a, b) => b.priority - a.priority || b.amount - a.amount);

  const gate: InvestmentPlanGate = cashBlocked ? "BLOCKED" : classificationBlocked || hasStaleSignals || emergencyUnset ? "REVIEW" : "READY";
  const decision = cashBlocked
    ? "先补足家庭现金安全垫，再考虑新增风险资产。"
    : classificationBlocked
      ? "先补齐外部账户底层分类，避免重复计算和错误加仓。"
      : hasStaleSignals
        ? "先更新净值和基金资料，再生成可执行的买卖计划。"
      : emergencyUnset
        ? "先设置现金安全垫，再按家庭目标配置分批再平衡；已有的卖出和基金买入可照常执行。"
      : actions.length > 0
        ? "按优先级分批执行，执行后记录实际金额并在下次复盘。"
        : "当前没有需要执行的动作，继续持有并等待新数据。";
  // 买卖动作全部展示，避免多条止损时被截断；复核项最多展示 4 条。
  const tradeActions = actions.filter((action) => action.kind !== "REVIEW");
  const visibleActions = [...tradeActions, ...actions.filter((action) => action.kind === "REVIEW").slice(0, Math.max(0, 8 - tradeActions.length) || 4)];
  return { gate, decision, guardrails, actions: visibleActions, reviewItems, generatedAt };
}
