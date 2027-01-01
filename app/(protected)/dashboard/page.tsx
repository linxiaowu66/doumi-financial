"use client";

import {
  Card,
  Row,
  Col,
  Statistic,
  Empty,
  Button,
  Space,
  App,
  Alert,
  Modal,
  List,
  Tag,
  InputNumber,
  Typography,
} from "antd";
import {
  FundOutlined,
  DollarOutlined,
  RiseOutlined,
  FallOutlined,
  LineChartOutlined,
  PlusOutlined,
  SyncOutlined,
} from "@ant-design/icons";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import dayjs from "dayjs";
import { formatAmount } from "@/lib/format";

interface DirectionSummary {
  id: number;
  name: string;
  type: "FUND" | "STOCK";
  expectedAmount: string;
  actualAmount: string;
  _count: {
    funds: number;
  };
}

interface DashboardSummary {
  totalProfit: string; // 累计盈亏
  totalProfitRate: string; // 累计盈亏率(%)
  todayProfit: string; // 最近交易日盈亏
  todayProfitRate: string; // 最近交易日盈亏率(%)
  monthProfit: string; // 本月盈亏
  monthProfitRate: string; // 本月盈亏率(%)
  yearProfit: string; // 今年盈亏
  yearProfitRate: string; // 今年盈亏率(%)
  annualTargetAmount?: string; // 本年度盈利目标
  targetGap?: string;
  remainingDays?: number;
  requiredReturnRate?: string;
  lastTradeDate: string; // 最近交易日日期
  totalCurrentValue: string; // 当前总市值
  totalCost: string; // 持仓总成本
  totalInvested: string; // 历史总投入
  directionCount: number; // 投资方向数量
  directionStats: Record<
    number,
    {
      holdingProfit: string;
      totalProfitRate: string;
      monthProfit: string;
      yesterdayProfit?: string;
    }
  >;
}

interface UpdateResult {
  fundName: string;
  code: string;
  success: boolean;
  netWorth?: string;
  netWorthDate?: string;
  error?: string;
}

interface FundSignal {
  fundId: number;
  fundName: string;
  directionName: string;
  action: "BUY" | "SELL" | "NONE";
  actionAmount: number;
  signal: string;
  signalRank: number;
  score: number;
  reason: string;
  strategyType: "CORE" | "TREND";
  trend: string;
  return5: number;
  return20: number;
  return60: number;
  weight: number;
  currentDrawdown: number;
  volatility20: number | null;
  targetPercent: number | null;
  dataPoints: number;
  dataDate?: string | null;
}

interface SignalExecution {
  fundId: number;
  signalDate: string;
  status: "PENDING" | "EXECUTED" | "PARTIAL" | "SKIPPED";
  suggestedAmount: number;
  executedAmount: number;
}

interface InvestmentPlan {
  gate: "READY" | "REVIEW" | "BLOCKED";
  decision: string;
  guardrails: string[];
  actions: Array<{ key: string; kind: "BUY" | "SELL" | "REVIEW"; title: string; amount: number; reason: string; fundId?: number }>;
  generatedAt: string;
}

export default function HomePage() {
  const { message } = App.useApp();
  const { status } = useSession();
  const router = useRouter();
  const [directions, setDirections] = useState<DirectionSummary[]>([]);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);
  const [updateResults, setUpdateResults] = useState<UpdateResult[]>([]);
  const [showResultModal, setShowResultModal] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [fundSignals, setFundSignals] = useState<FundSignal[]>([]);
  const [signalExecutions, setSignalExecutions] = useState<Record<number, SignalExecution>>({});
  const [investmentPlan, setInvestmentPlan] = useState<InvestmentPlan | null>(null);
  const [review, setReview] = useState<{ counts: Record<"alert" | "warn" | "info" | "ok", number>; yearRate: number | null } | null>(null);
  const displayLastTradeDate = summary?.lastTradeDate || "";

  // 检测屏幕尺寸
  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth < 768);
    };

    checkMobile();
    window.addEventListener("resize", checkMobile);

    return () => window.removeEventListener("resize", checkMobile);
  }, []);

  useEffect(() => {
    if (status === "unauthenticated") {
      router.push("/auth/signin");
    } else if (status === "authenticated") {
      loadDirections();
      loadSummary();
      loadFundSignals();
      loadInvestmentPlan();
      loadReview();
    }
  }, [status, router]);

  const loadDirections = async () => {
    try {
      const response = await fetch("/api/investment-directions");
      const data = await response.json();
      setDirections(data);
    } catch (error) {
      console.error("加载投资方向失败:", error);
    } finally {
      setLoading(false);
    }
  };

  const loadReview = async () => {
    try {
      const response = await fetch("/api/household-review", { cache: "no-store" });
      if (!response.ok) return;
      const data = await response.json() as { counts: Record<"alert" | "warn" | "info" | "ok", number>; returns: { scopes: Array<{ key: string; periods: Array<{ key: string; rate: number | null }> }> } };
      const year = data.returns.scopes.find((scope) => scope.key === "household")?.periods.find((period) => period.key === "year");
      setReview({ counts: data.counts, yearRate: year?.rate ?? null });
    } catch (error) {
      console.error("加载家庭体检失败:", error);
    }
  };

  const loadInvestmentPlan = async () => {
    try {
      const response = await fetch("/api/investment-plan", { cache: "no-store" });
      if (response.ok) setInvestmentPlan(await response.json());
    } catch (error) {
      console.error("加载家庭投资计划失败:", error);
    }
  };

  const loadSummary = async () => {
    try {
      const response = await fetch("/api/dashboard/summary");
      const data = await response.json();
      setSummary(data);
    } catch (error) {
      console.error("加载汇总数据失败:", error);
    }
  };

  // 批量更新净值
  const handleBatchUpdateNetWorth = async () => {
    const totalFunds = directions.reduce(
      (sum, d) => sum + (d._count?.funds || 0),
      0,
    );

    if (totalFunds === 0) {
      message.warning("暂无资产需要更新");
      return;
    }

    Modal.confirm({
      title: "批量更新最新净值/股价",
      content: `即将更新 ${totalFunds} 个资产的最新价格，每只资产间隔 0.5 秒请求，预计需要 ${Math.ceil(
        (totalFunds * 0.5) / 60,
      )} 分钟。是否继续？`,
      okText: "开始更新",
      cancelText: "取消",
      onOk: () => {
        return new Promise(async (resolve) => {
          setUpdating(true);
          setUpdateResults([]);

          try {
            const response = await fetch("/api/funds/batch-update-networth", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({}),
            });

            const data = await response.json();

            if (response.ok) {
              setUpdateResults(data.results);
              setShowResultModal(true);
              message.success(data.message);
              // 刷新投资方向数据和汇总数据
              loadDirections();
              loadSummary();
              loadInvestmentPlan();
            } else {
              message.error(data.error || "更新失败");
            }
          } catch {
            message.error("更新失败，请重试");
          } finally {
            setUpdating(false);
            resolve(true);
          }
        });
      },
    });
  };

  const loadFundSignals = async () => {
    try {
      const response = await fetch("/api/fund-signals");
      if (response.ok) {
        const result = await response.json();
        setFundSignals(result.signals ?? []);
        const executionResponse = await fetch(`/api/fund-signals/executions?date=${encodeURIComponent(dayjs().format("YYYY-MM-DD"))}`);
        if (executionResponse.ok) {
          const executions = await executionResponse.json() as SignalExecution[];
          setSignalExecutions(Object.fromEntries(executions.map((execution) => [execution.fundId, execution])));
        }
      }
    } catch (error) {
      console.error("加载基金信号失败:", error);
    }
  };

  const saveSignalExecution = async (item: FundSignal, status: SignalExecution["status"], executedAmount: number) => {
    try {
      const response = await fetch("/api/fund-signals/executions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fundId: item.fundId, signalDate: dayjs().format("YYYY-MM-DD"), status, executedAmount }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "保存执行记录失败");
      setSignalExecutions((current) => ({ ...current, [item.fundId]: data }));
      message.success(status === "SKIPPED" ? "已记录为暂不执行" : "已记录执行金额");
    } catch (error) {
      message.error(error instanceof Error ? error.message : "保存执行记录失败");
    }
  };

  const confirmSignalExecution = (item: FundSignal) => {
    let amount = item.actionAmount;
    Modal.confirm({
      title: `记录${item.action === "BUY" ? "买入" : "卖出"}执行`,
      content: <InputNumber min={0} max={item.actionAmount} precision={2} defaultValue={item.actionAmount} addonAfter="元" style={{ width: "100%" }} onChange={(value) => { amount = Number(value || 0); }} />,
      okText: "保存",
      cancelText: "取消",
      onOk: () => saveSignalExecution(item, amount >= item.actionAmount ? "EXECUTED" : "PARTIAL", amount),
    });
  };


  if (status === "loading" || loading) {
    return <div style={{ textAlign: "center", padding: 40 }}>加载中...</div>;
  }

  return (
    <App>
      <div>
        {/* 页面标题 */}
        <div style={{ marginBottom: isMobile ? 16 : 24 }}>
          <div
            style={{
              display: "flex",
              flexDirection: isMobile ? "column" : "row",
              justifyContent: "space-between",
              alignItems: isMobile ? "stretch" : "center",
              gap: isMobile ? 12 : 0,
              marginBottom: 8,
            }}
          >
            <h1 style={{ fontSize: isMobile ? 20 : 24, margin: 0 }}>
              <DollarOutlined style={{ marginRight: 8 }} />
              投资概览
            </h1>
            <Space wrap>
              <Button
                type="primary"
                icon={<SyncOutlined spin={updating} />}
                onClick={handleBatchUpdateNetWorth}
                loading={updating}
                block={isMobile}
              >
                {updating ? "更新中..." : "更新所有净值"}
              </Button>
            </Space>
          </div>
          {!isMobile && (
            <p style={{ color: "#666", margin: 0 }}>
              欢迎使用豆米理财投资管理系统，管理您的投资组合
            </p>
          )}
        </div>

        {/* 功能卡片 */}
        <Row gutter={[16, 16]} style={{ marginBottom: isMobile ? 16 : 24 }}>
          <Col xs={12} sm={12} lg={6}>
            <Card>
              <Statistic
                title="投资方向"
                value={directions.length}
                suffix="个"
                prefix={<FundOutlined />}
                styles={{
                  content: { color: "#1890ff", fontSize: isMobile ? 20 : 24 },
                }}
              />
            </Card>
          </Col>
          <Col xs={12} sm={12} lg={6}>
            <Card>
              <Statistic
                title="管理资产"
                value={directions.reduce(
                  (sum, d) => sum + (d._count?.funds || 0),
                  0,
                )}
                suffix="只"
                prefix={<LineChartOutlined />}
                styles={{
                  content: { color: "#52c41a", fontSize: isMobile ? 20 : 24 },
                }}
              />
            </Card>
          </Col>
          <Col xs={12} sm={12} lg={6}>
            <Card>
              <Statistic
                title="预期投入"
                value={directions.reduce(
                  (sum, d) => sum + parseFloat(d.expectedAmount),
                  0,
                )}
                precision={2}
                prefix="¥"
                styles={{
                  content: { color: "#faad14", fontSize: isMobile ? 18 : 24 },
                }}
              />
            </Card>
          </Col>
          <Col xs={12} sm={12} lg={6}>
            <Card>
              <Statistic
                title="实际投入"
                value={directions.reduce(
                  (sum, d) => sum + parseFloat(d.actualAmount),
                  0,
                )}
                precision={2}
                prefix="¥"
                styles={{
                  content: { color: "#722ed1", fontSize: isMobile ? 18 : 24 },
                }}
              />
            </Card>
          </Col>
        </Row>

        {summary?.annualTargetAmount && parseFloat(summary.annualTargetAmount) > 0 && (
          <Card title="年度目标驾驶舱" style={{ marginBottom: isMobile ? 16 : 24 }}>
            <Row gutter={[16, 16]}>
              <Col xs={12} sm={6}><Statistic title="目标缺口" value={parseFloat(summary.targetGap || "0")} precision={2} prefix="¥" valueStyle={{ color: parseFloat(summary.targetGap || "0") > 0 ? "#cf1322" : "#3f8600" }} /></Col>
              <Col xs={12} sm={6}><Statistic title="剩余天数" value={summary.remainingDays || 0} suffix="天" /></Col>
              <Col xs={12} sm={6}><Statistic title="按当前市值所需收益率" value={parseFloat(summary.requiredReturnRate || "0")} precision={2} suffix="%" valueStyle={{ color: parseFloat(summary.requiredReturnRate || "0") > 10 ? "#cf1322" : "#faad14" }} /></Col>
              <Col xs={12} sm={6}><Statistic title="目标完成度" value={Math.max(0, Math.min(100, (parseFloat(summary.yearProfit) / parseFloat(summary.annualTargetAmount)) * 100))} precision={1} suffix="%" /></Col>
            </Row>
            <div style={{ marginTop: 12, color: "#666", fontSize: 12 }}>
              该收益率只是基于当前市值的数学缺口，不代表收益承诺；实际投入字段表示持仓成本，不等同于可用现金。
            </div>
          </Card>
        )}

        {review && (
          <Link href="/household-review" style={{ display: "block", marginBottom: isMobile ? 12 : 16 }}>
            <Alert
              type={review.counts.alert > 0 ? "error" : review.counts.warn > 0 ? "warning" : "success"}
              showIcon
              message={
                <span>
                  家庭体检：{review.counts.alert > 0 && `${review.counts.alert} 项严重、`}{review.counts.warn} 项警告、{review.counts.info} 项提示
                  {review.yearRate !== null && <span style={{ color: "#8c8c8c" }}> · 基金方向今年 {review.yearRate >= 0 ? "+" : ""}{review.yearRate.toFixed(2)}%</span>}
                </span>
              }
              action={<span style={{ color: "#1677ff", whiteSpace: "nowrap" }}>查看</span>}
            />
          </Link>
        )}

        {investmentPlan && (
          <Card
            title="今日家庭投资计划"
            extra={<Tag color={investmentPlan.gate === "READY" ? "green" : investmentPlan.gate === "BLOCKED" ? "red" : "orange"}>{investmentPlan.gate === "READY" ? "可按计划执行" : investmentPlan.gate === "BLOCKED" ? "买入已暂停" : "需复核"}</Tag>}
            style={{ marginBottom: isMobile ? 16 : 24 }}
          >
            <Alert type={investmentPlan.gate === "BLOCKED" ? "warning" : investmentPlan.gate === "READY" ? "success" : "info"} showIcon message={investmentPlan.decision} />
            {investmentPlan.guardrails.length > 0 && <div style={{ marginTop: 10, color: "#ad6800", fontSize: 12 }}>{investmentPlan.guardrails.join("；")}</div>}
            {investmentPlan.actions.length === 0 ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无需要执行的动作" /> : <List size="small" itemLayout={isMobile ? "vertical" : "horizontal"} style={{ marginTop: 10 }} dataSource={investmentPlan.actions} renderItem={(action) => {
              const signal = action.fundId ? fundSignals.find((item) => item.fundId === action.fundId) : null;
              const execution = action.fundId ? signalExecutions[action.fundId] : null;
              return <List.Item actions={signal && !execution ? [<Button key="execute" size="small" onClick={() => confirmSignalExecution(signal)}>记录执行</Button>, <Button key="skip" size="small" onClick={() => void saveSignalExecution(signal, "SKIPPED", 0)}>跳过</Button>] : execution ? [<Tag key="status" color={execution.status === "SKIPPED" ? "default" : "blue"}>{execution.status === "SKIPPED" ? "已跳过" : `已记录 ¥${formatAmount(execution.executedAmount)}`}</Tag>] : []}>
                <List.Item.Meta title={<Space wrap><Tag color={action.kind === "BUY" ? "green" : action.kind === "SELL" ? "red" : "orange"}>{action.kind === "BUY" ? "买入" : action.kind === "SELL" ? "卖出" : "复核"}</Tag><span>{action.title}</span>{action.amount > 0 && <span>¥{formatAmount(action.amount)}</span>}</Space>} description={action.reason} />
              </List.Item>;
            }} />}
            <div style={{ color: "#999", fontSize: 12, marginTop: 8 }}>规则先于观点：先检查现金安全垫与数据完整性，再按优先级分批执行；这里是决策参考，不会自动下单。</div>
          </Card>
        )}

        {/* 盈亏统计卡片 */}
        {summary && (
          <Row gutter={[16, 16]} style={{ marginBottom: isMobile ? 16 : 24 }}>
            <Col xs={12} sm={12} lg={6}>
              <Card style={{ height: "100%" }}>
                <Statistic
                  title={
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: isMobile ? "flex-start" : "center",
                        flexDirection: isMobile ? "column" : "row",
                        gap: isMobile ? 2 : 0,
                        height: isMobile ? 34 : undefined,
                      }}
                    >
                      <span>昨日盈亏</span>
                      <span
                        style={{
                          fontSize: 11,
                          color: "#999",
                          fontWeight: "normal",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {displayLastTradeDate}
                      </span>
                    </div>
                  }
                  value={Math.abs(parseFloat(summary.todayProfit))}
                  precision={2}
                  prefix={
                    parseFloat(summary.todayProfit) >= 0 ? (
                      <RiseOutlined />
                    ) : (
                      <FallOutlined />
                    )
                  }
                  valueStyle={{
                    color:
                      parseFloat(summary.todayProfit) >= 0
                        ? "#cf1322"
                        : "#3f8600",
                    fontSize: isMobile ? 20 : 28,
                    fontWeight: "bold",
                  }}
                />
                <div
                  style={{
                    fontSize: isMobile ? 14 : 16,
                    color:
                      parseFloat(summary.todayProfit) >= 0
                        ? "#cf1322"
                        : "#3f8600",
                    marginTop: 8,
                  }}
                >
                  ({parseFloat(summary.todayProfitRate) >= 0 ? "+" : ""}
                  {parseFloat(summary.todayProfitRate).toFixed(2)}%)
                </div>
              </Card>
            </Col>
            <Col xs={12} sm={12} lg={6}>
              <Card style={{ height: "100%" }}>
                <Statistic
                  title={
                    <div style={{ height: isMobile ? 34 : undefined }}>
                      <div>本月盈亏</div>
                      {isMobile && <div style={{ height: 16 }} />}
                    </div>
                  }
                  value={Math.abs(parseFloat(summary.monthProfit))}
                  precision={2}
                  prefix={
                    parseFloat(summary.monthProfit) >= 0 ? (
                      <RiseOutlined />
                    ) : (
                      <FallOutlined />
                    )
                  }
                  valueStyle={{
                    color:
                      parseFloat(summary.monthProfit) >= 0
                        ? "#cf1322"
                        : "#3f8600",
                    fontSize: isMobile ? 20 : 28,
                    fontWeight: "bold",
                  }}
                />
                <div
                  style={{
                    fontSize: isMobile ? 14 : 16,
                    color:
                      parseFloat(summary.monthProfit) >= 0
                        ? "#cf1322"
                        : "#3f8600",
                    marginTop: 8,
                  }}
                >
                  ({parseFloat(summary.monthProfitRate) >= 0 ? "+" : ""}
                  {parseFloat(summary.monthProfitRate).toFixed(2)}%)
                </div>
              </Card>
            </Col>
            <Col xs={12} sm={12} lg={6}>
              <Card style={{ height: "100%" }}>
                <Statistic
                  title={
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: isMobile ? "flex-start" : "center",
                        flexDirection: isMobile ? "column" : "row",
                        gap: isMobile ? 2 : 0,
                        height: isMobile ? 34 : undefined,
                      }}
                    >
                      <span>今年盈亏</span>
                      {summary.annualTargetAmount &&
                        parseFloat(summary.annualTargetAmount) > 0 && (
                          <span
                            style={{
                              fontSize: 11,
                              color: "#999",
                              fontWeight: "normal",
                              display: isMobile ? "block" : "inline",
                              whiteSpace: isMobile ? "nowrap" : undefined,
                              lineHeight: isMobile ? "16px" : undefined,
                            }}
                          >
                            目标: ¥
                            {parseFloat(
                              summary.annualTargetAmount,
                            ).toLocaleString(undefined, {
                              maximumFractionDigits: 0,
                            })}
                            <span
                              style={{
                                marginLeft: 4,
                                ...(isMobile ? { marginLeft: 0 } : {}),
                                color:
                                  parseFloat(summary.yearProfit) >=
                                  parseFloat(summary.annualTargetAmount)
                                    ? "#cf1322"
                                    : "#faad14",
                              }}
                            >
                              (
                              {(
                                (parseFloat(summary.yearProfit) /
                                  parseFloat(summary.annualTargetAmount)) *
                                100
                              ).toFixed(1)}
                              %)
                            </span>
                          </span>
                        )}
                    </div>
                  }
                  value={Math.abs(parseFloat(summary.yearProfit))}
                  precision={2}
                  prefix={
                    parseFloat(summary.yearProfit) >= 0 ? (
                      <RiseOutlined />
                    ) : (
                      <FallOutlined />
                    )
                  }
                  valueStyle={{
                    color:
                      parseFloat(summary.yearProfit) >= 0
                        ? "#cf1322"
                        : "#3f8600",
                    fontSize: isMobile ? 20 : 28,
                    fontWeight: "bold",
                  }}
                />
                <div
                  style={{
                    fontSize: isMobile ? 14 : 16,
                    color:
                      parseFloat(summary.yearProfit) >= 0
                        ? "#cf1322"
                        : "#3f8600",
                    marginTop: 8,
                  }}
                >
                  ({parseFloat(summary.yearProfitRate) >= 0 ? "+" : ""}
                  {parseFloat(summary.yearProfitRate).toFixed(2)}%)
                </div>
              </Card>
            </Col>
            <Col xs={12} sm={12} lg={6}>
              <Card style={{ height: "100%" }}>
                <Statistic
                  title={
                    <div style={{ height: isMobile ? 34 : undefined }}>
                      <div>累计盈亏</div>
                      {isMobile && <div style={{ height: 16 }} />}
                    </div>
                  }
                  value={Math.abs(parseFloat(summary.totalProfit))}
                  precision={2}
                  prefix={
                    parseFloat(summary.totalProfit) >= 0 ? (
                      <RiseOutlined />
                    ) : (
                      <FallOutlined />
                    )
                  }
                  valueStyle={{
                    color:
                      parseFloat(summary.totalProfit) >= 0
                        ? "#cf1322"
                        : "#3f8600",
                    fontSize: isMobile ? 20 : 28,
                    fontWeight: "bold",
                  }}
                />
                <div
                  style={{
                    fontSize: isMobile ? 14 : 16,
                    color:
                      parseFloat(summary.totalProfit) >= 0
                        ? "#cf1322"
                        : "#3f8600",
                    marginTop: 8,
                  }}
                >
                  ({parseFloat(summary.totalProfitRate) >= 0 ? "+" : ""}
                  {parseFloat(summary.totalProfitRate).toFixed(2)}%)
                </div>
              </Card>
            </Col>
          </Row>
        )}

        {/* 投资方向列表 */}
        <Card
          title="投资方向列表"
          extra={
            <Link href="/investment-directions">
              <Button type="primary" icon={<PlusOutlined />}>
                管理投资方向
              </Button>
            </Link>
          }
        >
          {directions.length === 0 ? (
            <Empty
              description="暂无投资方向"
              image={Empty.PRESENTED_IMAGE_SIMPLE}
            >
              <Link href="/investment-directions">
                <Button type="primary" icon={<PlusOutlined />}>
                  创建第一个投资方向
                </Button>
              </Link>
            </Empty>
          ) : (
            <Row gutter={[16, 16]}>
              {directions.map((direction) => {
                const progress =
                  parseFloat(direction.expectedAmount) > 0
                    ? (parseFloat(direction.actualAmount) /
                        parseFloat(direction.expectedAmount)) *
                      100
                    : 0;

                const stats = summary?.directionStats?.[direction.id];

                return (
                  <Col xs={24} sm={12} lg={8} key={direction.id}>
                    <Link href={`/investment-directions/${direction.id}`}>
                      <Card
                        hoverable
                        style={{ height: "100%" }}
                        styles={{ body: { padding: 20 } }}
                      >
                        <Space
                          orientation="vertical"
                          style={{ width: "100%" }}
                          size="middle"
                        >
                          <div>
                            <h3
                              style={{
                                margin: 0,
                                fontSize: isMobile ? 16 : 18,
                                lineHeight: 1.4,
                                overflowWrap: "anywhere",
                              }}
                            >
                              <FundOutlined style={{ marginRight: 8 }} />
                              {direction.name}
                            </h3>
                          </div>
                          <Row gutter={[8, 12]}>
                            <Col xs={12} sm={6}>
                              <Statistic
                                title={
                                  <span style={{ fontSize: 12, whiteSpace: "nowrap" }}>持仓收益</span>
                                }
                                value={
                                  stats ? parseFloat(stats.holdingProfit) : 0
                                }
                                precision={2}
                                  valueStyle={{
                                  color:
                                    stats &&
                                    parseFloat(stats.holdingProfit) >= 0
                                      ? "#cf1322"
                                      : "#3f8600",
                                  fontSize: isMobile ? 14 : 15,
                                  fontWeight: 500,
                                  overflowWrap: "anywhere",
                                }}
                              />
                            </Col>
                            <Col xs={12} sm={6}>
                              <Statistic
                                title={
                                  <span style={{ fontSize: 12, whiteSpace: "nowrap" }}>
                                    累计收益率
                                  </span>
                                }
                                value={
                                  stats ? parseFloat(stats.totalProfitRate) : 0
                                }
                                precision={2}
                                suffix="%"
                                valueStyle={{
                                  color:
                                    stats &&
                                    parseFloat(stats.totalProfitRate) >= 0
                                      ? "#cf1322"
                                      : "#3f8600",
                                  fontSize: isMobile ? 14 : 15,
                                  fontWeight: 500,
                                  overflowWrap: "anywhere",
                                }}
                              />
                            </Col>
                            <Col xs={12} sm={6}>
                              <Statistic
                                title={
                                  <span style={{ fontSize: 12, whiteSpace: "nowrap" }}>本月盈亏</span>
                                }
                                value={
                                  stats ? parseFloat(stats.monthProfit) : 0
                                }
                                precision={2}
                                valueStyle={{
                                  color:
                                    stats && parseFloat(stats.monthProfit) >= 0
                                      ? "#cf1322"
                                      : "#3f8600",
                                  fontSize: isMobile ? 14 : 15,
                                  fontWeight: 500,
                                  overflowWrap: "anywhere",
                                }}
                              />
                            </Col>
                            <Col xs={12} sm={6}>
                              <Statistic
                                title={
                                  <span style={{ fontSize: 12, whiteSpace: "nowrap" }}>昨日盈亏</span>
                                }
                                value={
                                  stats && stats.yesterdayProfit
                                    ? parseFloat(stats.yesterdayProfit)
                                    : 0
                                }
                                precision={2}
                                valueStyle={{
                                  color:
                                    stats &&
                                    parseFloat(stats.yesterdayProfit || "0") >=
                                      0
                                      ? "#cf1322"
                                      : "#3f8600",
                                  fontSize: isMobile ? 14 : 15,
                                  fontWeight: 500,
                                  overflowWrap: "anywhere",
                                }}
                              />
                            </Col>
                          </Row>
                          <div>
                            <div
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                marginBottom: 4,
                              }}
                            >
                              <span style={{ fontSize: 12, color: "#666" }}>
                                投入进度
                              </span>
                              <span
                                style={{
                                  fontSize: 12,
                                  color:
                                    progress >= 100 ? "#52c41a" : "#faad14",
                                }}
                              >
                                {progress.toFixed(1)}%
                              </span>
                            </div>
                            <div
                              style={{
                                height: 8,
                                backgroundColor: "#f0f0f0",
                                borderRadius: 4,
                                overflow: "hidden",
                              }}
                            >
                              <div
                                style={{
                                  height: "100%",
                                  width: `${Math.min(progress, 100)}%`,
                                  backgroundColor:
                                    progress >= 100 ? "#52c41a" : "#1890ff",
                                  transition: "width 0.3s",
                                }}
                              />
                            </div>
                          </div>
                          <div
                            style={{
                              fontSize: 12,
                              color: "#999",
                              textAlign: "center",
                            }}
                          >
                            {direction._count?.funds || 0} 只
                            {direction.type === "STOCK" ? "股票" : "基金"}
                          </div>
                        </Space>
                      </Card>
                    </Link>
                  </Col>
                );
              })}
            </Row>
          )}
        </Card>

        {/* 快速开始指南 */}
        <Card title="快速开始" style={{ marginTop: 24 }}>
          <Row gutter={[16, 16]}>
            <Col xs={24} md={8}>
              <Card type="inner" title="1. 创建投资方向">
                <p>设置您的投资账户，如海外长钱、稳钱账户等</p>
                <Link href="/investment-directions">
                  <Button type="link" icon={<RiseOutlined />}>
                    去创建
                  </Button>
                </Link>
              </Card>
            </Col>
            <Col xs={24} md={8}>
              <Card type="inner" title="2. 添加资产">
                <p>在投资方向下添加具体的基金或股票产品</p>
                <Button type="link" icon={<FundOutlined />} disabled>
                  需先创建投资方向
                </Button>
              </Card>
            </Col>
            <Col xs={24} md={8}>
              <Card type="inner" title="3. 记录交易">
                <p>记录买入、卖出、分红等交易，系统自动计算收益</p>
                <Button type="link" icon={<LineChartOutlined />} disabled>
                  需先添加资产
                </Button>
              </Card>
            </Col>
          </Row>
        </Card>

      </div>

      {/* 更新结果 Modal */}
      <Modal
        title="批量更新结果"
        open={showResultModal}
        onCancel={() => setShowResultModal(false)}
        footer={[
          <Button
            key="close"
            type="primary"
            onClick={() => setShowResultModal(false)}
          >
            关闭
          </Button>,
        ]}
        width={isMobile ? "90%" : 600}
      >
        <div style={{ maxHeight: 400, overflowY: "auto" }}>
          {updateResults.map((result, index) => (
            <div
              key={index}
              style={{
                padding: "8px 0",
                borderBottom: "1px solid #f0f0f0",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                }}
              >
                <span style={{ fontSize: isMobile ? 12 : 14 }}>
                  {result.fundName} ({result.code})
                </span>
                <span
                  style={{
                    color: result.success ? "#52c41a" : "#ff4d4f",
                    fontSize: isMobile ? 12 : 14,
                  }}
                >
                  {result.success ? "✓ 成功" : "✗ 失败"}
                </span>
              </div>
              {result.success && result.netWorth && (
                <div style={{ fontSize: 12, color: "#999", marginTop: 4 }}>
                  净值: ¥{result.netWorth} ({result.netWorthDate})
                </div>
              )}
              {!result.success && result.error && (
                <div style={{ fontSize: 12, color: "#ff4d4f", marginTop: 4 }}>
                  {result.error}
                </div>
              )}
            </div>
          ))}
        </div>
      </Modal>
    </App>
  );
}
