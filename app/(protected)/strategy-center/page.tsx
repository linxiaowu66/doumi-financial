"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, App, Button, Card, Col, Empty, Flex, Form, Grid, Input, InputNumber, List, Modal, Row, Select, Space, Spin, Statistic, Table, Tag, Typography } from "antd";
import { ReloadOutlined, SaveOutlined } from "@ant-design/icons";
import dayjs from "dayjs";

const { Title, Text } = Typography;
const allocationFields = [
  ["EQUITY", "股票 / 权益"],
  ["FIXED_INCOME", "债券 / 固收"],
  ["GOLD", "黄金"],
  ["CASH_FLOW", "现金流"],
  ["OTHER", "其他"],
] as const;

const rebalanceFields = [
  ["EQUITY", "权益再平衡基金"],
  ["FIXED_INCOME", "固收再平衡基金"],
  ["GOLD", "黄金再平衡基金"],
] as const;

type Policy = { annualReturnTarget: number; emergencyCashAmount: number; rebalanceBandPercent: number; satelliteCapPercent?: number; valuationLowPercentile?: number; valuationHighPercentile?: number; valuationSellPercentile?: number; targetAllocation: Record<string, number>; rebalanceFunds?: Record<string, number | null> };
type BenchmarkData = {
  year: number;
  asOf: string;
  portfolio: { rate: number | null; profit: number; startValue: number; endValue: number; netFlow: number; missingStartNav: string[] };
  benchmark: { rate: number | null; coveredWeight: number; classes: Array<{ category: string; label: string; weight: number; fundName: string | null; return: number | null; assumed: boolean }> };
  note: string;
};
type FundValuation = { indexCode: string; name: string; metric: string; percentile: number; date: string; tier: "LOW" | "FAIR" | "HIGH"; stale: boolean; sellRun: { start: string; points: number } | null };
type FundOption = { fundId: number; fundName: string; directionName: string; assetClass: string; marketValue: number; purchaseBlocked: boolean; signal?: string; valuation?: FundValuation | null };
const TIER_TAG: Record<FundValuation["tier"], { label: string; color: string }> = { LOW: { label: "低估", color: "green" }, FAIR: { label: "正常", color: "blue" }, HIGH: { label: "高估", color: "orange" } };
type Holding = { id?: number; fundCode?: string | null; fundName: string; assetClass?: string | null; marketValue: number | null; weight?: number | null; confidence?: number | null; note?: string | null; asOfDate?: string };
type Account = { id: number; name: string; managerName: string | null; strategyName: string | null; platform: string; sourceType: string; qiemanUserPropertyId: string | null; qiemanUserPropertyIds: string | null; qiemanTokenConfigured: boolean; asOfDate: string | null; householdAsset: { balance: string; asOfDate: string } | null; holdings: Holding[]; imports: Array<{ id: number; asOfDate: string; sourceFileNames: string | null; createdAt: string }> };
type HouseholdAllocation = { category: string; value: number };
type PolicyForm = Policy & { targetAllocation: Record<string, number> };
type SyncRun = { id: number; kind: string; scope: string | null; status: string; asOfDate: string | null; itemCount: number; errorMessage: string | null; startedAt: string; completedAt: string | null };
type RebalanceRow = { category: string; currentValue: number; currentPercent: number; targetPercent: number; targetValue: number; gapAmount: number; recommendedAction: string; recommendedAmount: number; status: string };
type MemberAllocation = { name: string; total: number; byClass: Record<string, number>; liquidCash: number; lockedCash: number };
type RebalanceData = { total: number; band: number; emergencyCashAmount: number; cashReserveGap: number; liquidCashValue?: number; lockedCashValue?: number; rows: RebalanceRow[]; note: string };
type PortfolioBacktestData = { result: { enoughData: boolean; observations: number; funds: number; dataGrade?: string; strategy?: { totalReturn: number; annualizedReturn: number; annualizedVolatility: number; sharpe: number | null; maxDrawdown: number; trades: number; turnover: number }; firstDate?: string; lastDate?: string; rebalanceFrequency?: string; robustness?: { recommendedMinimumObservations: number; note: string; feeStress: Array<{ multiplier: number; enoughData: boolean; strategy?: { annualizedReturn: number; maxDrawdown: number } | null }>; rebalanceSensitivity: Array<{ frequency: string; enoughData: boolean; strategy?: { annualizedReturn: number; maxDrawdown: number } | null }>; walkForward: Array<{ name: string; enoughData: boolean; observations: number; dataGrade: string; strategy?: { annualizedReturn: number; maxDrawdown: number } | null }> } }; method: string; excludedFunds?: Array<{ id: number; name: string; directionName: string; assetClass: string; observations: number; reason: string }> };
type VirtualAccount = { id: number; name: string; initialCash: number; cash: number; asOfDate: string | null; positions: Array<{ fundId: number; shares: number }>; trades: Array<{ id: number; fundId: number; signalDate: string; action: string; amount: number; price: number; shares: number; fee: number; reason: string | null; fund: { name: string; code: string }; direction: { name: string } }> };

export default function StrategyCenterPage() {
  const { message } = App.useApp();
  const isMobile = !Grid.useBreakpoint().md;
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncingAccountId, setSyncingAccountId] = useState<number | null>(null);
  const [accountIdDrafts, setAccountIdDrafts] = useState<Record<string, string>>({});
  const [tokenDrafts, setTokenDrafts] = useState<Record<string, string>>({});
  const [householdAllocation, setHouseholdAllocation] = useState<HouseholdAllocation[]>([]);
  const [latestRuns, setLatestRuns] = useState<Record<string, SyncRun | null>>({});
  const [syncingMetadata, setSyncingMetadata] = useState(false);
  const [syncingValuation, setSyncingValuation] = useState(false);
  const [rebalanceData, setRebalanceData] = useState<RebalanceData | null>(null);
  const [backtestData, setBacktestData] = useState<PortfolioBacktestData | null>(null);
  const [backtesting, setBacktesting] = useState(false);
  const [virtualAccount, setVirtualAccount] = useState<VirtualAccount | null>(null);
  const [virtualInitialCash, setVirtualInitialCash] = useState<number>(0);
  const [initializingVirtualAccount, setInitializingVirtualAccount] = useState(false);
  const [policyForm] = Form.useForm<PolicyForm>();
  const [selectedAccountId, setSelectedAccountId] = useState<number | null>(null);
  const [fundOptions, setFundOptions] = useState<FundOption[]>([]);
  const [backfilling, setBackfilling] = useState(false);
  const [benchmark, setBenchmark] = useState<BenchmarkData | null>(null);
  const [memberAllocation, setMemberAllocation] = useState<MemberAllocation[]>([]);

  const selectedAccount = accounts.find((account) => account.id === selectedAccountId) || accounts[0] || null;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [policyResponse, accountsResponse, householdResponse, syncResponse, rebalanceResponse, virtualResponse, signalResponse] = await Promise.all([fetch("/api/household-policy"), fetch("/api/strategy-accounts"), fetch("/api/household-assets"), fetch("/api/data-sync/status"), fetch("/api/household-policy/rebalance"), fetch("/api/fund-signals/virtual-account"), fetch("/api/fund-signals")]);
      const policyData = await policyResponse.json();
      const accountData = await accountsResponse.json();
      const householdData = await householdResponse.json();
      const syncData = await syncResponse.json();
      const rebalance = await rebalanceResponse.json();
      const virtualData = await virtualResponse.json();
      if (!policyResponse.ok) throw new Error(policyData.error || "加载家庭资产政策失败");
      if (!accountsResponse.ok) throw new Error(accountData.error || "加载策略账户失败");
      if (!householdResponse.ok) throw new Error(householdData.error || "加载家庭资产总账失败");
      if (!syncResponse.ok) throw new Error(syncData.error || "加载同步状态失败");
      if (!rebalanceResponse.ok) throw new Error(rebalance.error || "加载再平衡建议失败");
      if (!virtualResponse.ok) throw new Error(virtualData.error || "加载虚拟信号账户失败");
      fetch("/api/household-policy/benchmark").then((response) => (response.ok ? response.json() : null)).then(setBenchmark).catch(() => setBenchmark(null));
      if (signalResponse.ok) {
        const signalData = await signalResponse.json() as { signals?: FundOption[]; household?: { members?: MemberAllocation[] } };
        setMemberAllocation(signalData.household?.members ?? []);
        const unique = new Map((signalData.signals ?? []).map((item) => [item.fundId, item]));
        setFundOptions([...unique.values()]);
      }
      setAccounts(accountData);
      setHouseholdAllocation(householdData.allocationCurrent ?? []);
      setLatestRuns(syncData.latest);
      setRebalanceData(rebalance);
      setVirtualAccount(virtualData.account ?? null);
      setVirtualInitialCash((current) => current || Number(virtualData.account?.initialCash || 0));
      setAccountIdDrafts((current) => Object.fromEntries(accountData.map((account: Account) => {
        let ids = account.qiemanUserPropertyId || "";
        try {
          const parsed = account.qiemanUserPropertyIds ? JSON.parse(account.qiemanUserPropertyIds) : [];
          if (Array.isArray(parsed)) ids = parsed.join(", ");
        } catch {
          // Keep the legacy single-id value.
        }
        return [account.id, current[account.id] ?? ids];
      })));
      setTokenDrafts((current) => Object.fromEntries(accountData.map((account: Account) => [account.id, current[account.id] ?? ""])))
      setSelectedAccountId((current) => current ?? accountData[0]?.id ?? null);
      policyForm.setFieldsValue({ ...policyData, targetAllocation: policyData.targetAllocation });
    } catch (error) {
      message.error(error instanceof Error ? error.message : "加载策略中枢失败");
    } finally {
      setLoading(false);
    }
  }, [message, policyForm]);

  useEffect(() => { void load(); }, [load]);

  const refreshMetadata = async () => {
    setSyncingMetadata(true);
    try {
      const response = await fetch("/api/funds/sync-metadata", { method: "POST" });
      if (!response.ok) throw new Error("基金资料同步请求失败");
      const { total, success, valuation } = await response.json();
      const linkNote = valuation ? `；按跟踪标的自动关联估值 ${valuation.auto} 只${valuation.unmatched.length ? `，${valuation.unmatched.length} 只跟踪标的暂无估值数据` : ""}` : "";
      if (success === total) message.success(`基金资料已更新 ${success} 条${linkNote}`);
      else message.warning(`${total} 条基金资料中 ${total - success} 条同步失败，可重试${linkNote}`);
    } catch (error) {
      message.error(error instanceof Error ? error.message : "基金资料同步失败");
    } finally {
      try {
        const response = await fetch("/api/data-sync/status", { cache: "no-store" });
        if (!response.ok) throw new Error();
        setLatestRuns((await response.json()).latest);
      } catch {
        message.warning("同步状态读取失败，请刷新页面查看");
      }
      setSyncingMetadata(false);
    }
  };

  const refreshValuation = async () => {
    setSyncingValuation(true);
    try {
      const response = await fetch("/api/index-valuations", { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "指数估值同步失败");
      message.success(`指数估值已更新 ${data.count} 条（${data.asOfDate ?? "日期未知"}）`);
      await load();
    } catch (error) {
      message.error(error instanceof Error ? error.message : "指数估值同步失败");
    } finally {
      setSyncingValuation(false);
    }
  };

  const valuationRows = useMemo(() => fundOptions.filter((item) => item.valuation), [fundOptions]);

  const backfillNavHistory = () => Modal.confirm({
    title: "补齐历史净值",
    content: "将从东方财富拉取全部基金约 5 年的历史净值，并按日增长率计算复权净值，用于信号和回测。每只基金间隔 0.3 秒，预计需要 1-2 分钟。",
    okText: "开始补齐",
    cancelText: "取消",
    onOk: async () => {
      setBackfilling(true);
      try {
        const response = await fetch("/api/funds/sync-nav-history", { method: "POST" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "历史净值补齐失败");
        if (data.errors?.length) message.warning(`已补齐 ${data.success} 只基金、${data.rows} 条净值；${data.errors.length} 个代码失败，可重试`);
        else message.success(`已补齐 ${data.success} 只基金、${data.rows} 条净值（${data.firstDate} 至 ${data.lastDate}）`);
        await load();
      } catch (error) {
        message.error(error instanceof Error ? error.message : "历史净值补齐失败");
      } finally {
        setBackfilling(false);
      }
    },
  });

  const targetAllocation = Form.useWatch("targetAllocation", policyForm);
  const rebalanceBandPercent = Form.useWatch("rebalanceBandPercent", policyForm);
  const allocationTotal = useMemo(() => allocationFields.reduce((sum, [key]) => sum + Number(targetAllocation?.[key] || 0), 0), [targetAllocation]);
  const householdAllocationTotal = useMemo(() => householdAllocation.reduce((sum, item) => sum + Number(item.value || 0), 0), [householdAllocation]);
  const householdAllocationRows = useMemo(() => allocationFields.map(([key, label]) => {
    const value = Number(householdAllocation.find((item) => item.category === key)?.value || 0);
    const targetPercent = Number(targetAllocation?.[key] || 0);
    const actualPercent = householdAllocationTotal > 0 ? value / householdAllocationTotal * 100 : 0;
    const gapAmount = householdAllocationTotal * targetPercent / 100 - value;
    const withinBand = Math.abs(actualPercent - targetPercent) <= Number(rebalanceBandPercent || 0);
    return {
      key,
      label,
      value,
      actualPercent,
      targetPercent,
      gapAmount,
      status: withinBand ? "在允许范围" : gapAmount > 0 ? "低配，可增加" : "高配，可减少",
      statusColor: withinBand ? "green" : gapAmount > 0 ? "orange" : "red",
    };
  }), [householdAllocation, householdAllocationTotal, rebalanceBandPercent, targetAllocation]);
  const formatMoney = (value: number) => `¥${Number(value).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const savePolicy = async (values: PolicyForm) => {
    setSaving(true);
    try {
      const response = await fetch("/api/household-policy", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(values) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "保存失败");
      message.success("家庭资产政策已保存");
    } catch (error) {
      message.error(error instanceof Error ? error.message : "保存家庭资产政策失败");
    } finally {
      setSaving(false);
    }
  };

  const saveQiemanConfig = async (accountId: number) => {
    const qiemanUserPropertyIds = (accountIdDrafts[accountId] || "").trim();
    const qiemanBearerToken = (tokenDrafts[accountId] || "").trim();
    if (qiemanUserPropertyIds && /[^\d\s,，、;；/?:#._-]/.test(qiemanUserPropertyIds)) return message.warning("请输入有效的且慢 userPropertyId 或资产页 URL");
    if (qiemanBearerToken.length > 4096) return message.warning("且慢 Token 长度异常");
    try {
      const response = await fetch("/api/strategy-accounts", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accountId, qiemanUserPropertyIds, ...(qiemanBearerToken ? { qiemanBearerToken } : {}) }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "保存且慢账户配置失败");
      setTokenDrafts((current) => ({ ...current, [accountId]: "" }));
      message.success("且慢账户配置已保存");
      await load();
    } catch (error) {
      message.error(error instanceof Error ? error.message : "保存且慢账户配置失败");
    }
  };

  const clearQiemanToken = async (accountId: number) => {
    try {
      const response = await fetch("/api/strategy-accounts", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accountId, qiemanBearerTokenClear: true }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "清除且慢 Token 失败");
      setTokenDrafts((current) => ({ ...current, [accountId]: "" }));
      message.success("且慢 Token 已清除");
      await load();
    } catch (error) {
      message.error(error instanceof Error ? error.message : "清除且慢 Token 失败");
    }
  };

  const syncQieman = async (accountId: number) => {
    setSyncingAccountId(accountId);
    try {
      const response = await fetch("/api/strategy-accounts/sync-qieman", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accountId }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "同步且慢资产失败");
      message.success(`已同步 ${data.count} 条且慢持仓（${data.asOfDate}）`);
      await load();
    } catch (error) {
      message.error(error instanceof Error ? error.message : "同步且慢资产失败");
    } finally {
      setSyncingAccountId(null);
    }
  };

  const runPortfolioBacktest = async () => {
    setBacktesting(true);
    try {
      const response = await fetch("/api/fund-signals/portfolio-backtest");
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "组合回测失败");
      setBacktestData(data);
      message.success(data.result?.enoughData ? "组合回测完成" : "历史数据不足，已返回数据检查结果");
    } catch (error) {
      message.error(error instanceof Error ? error.message : "组合回测失败");
    } finally {
      setBacktesting(false);
    }
  };

  const initializeVirtualAccount = async () => {
    if (!Number.isFinite(virtualInitialCash) || virtualInitialCash < 0) return message.warning("请输入非负的初始现金");
    setInitializingVirtualAccount(true);
    try {
      const response = await fetch("/api/fund-signals/virtual-account", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ initialize: true, initialCash: virtualInitialCash, seedFromCurrentHoldings: true }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "初始化虚拟信号账户失败");
      setVirtualAccount(data.account);
      message.success("虚拟信号账户已初始化，并已按当前基金份额建立起始仓位");
    } catch (error) {
      message.error(error instanceof Error ? error.message : "初始化虚拟信号账户失败");
    } finally {
      setInitializingVirtualAccount(false);
    }
  };

  if (loading) return <div style={{ padding: 32, textAlign: "center" }}><Spin /></div>;

  return (
    <div className="page-shell" style={{ minHeight: "100vh", padding: "24px", background: "#f5f5f5" }}>
      <div style={{ maxWidth: 1400, margin: "0 auto" }}>
        <Card style={{ marginBottom: 16 }}>
          <Title level={2} style={{ margin: 0 }}>策略中枢</Title>
          <Text type="secondary">先确定家庭资产边界，再同步外部策略组合，最后用回测验证规则。</Text>
        </Card>

        <Card title="家庭资产政策" extra={<Tag color="blue">生成建议，不自动下单</Tag>} style={{ marginBottom: 16 }}>
          <Form form={policyForm} layout="vertical" onFinish={savePolicy}>
            <Row gutter={[16, 8]}>
              <Col xs={24} sm={12} md={6}><Form.Item name="annualReturnTarget" label="长期目标年化（%）"><InputNumber min={0} max={100} precision={2} style={{ width: "100%" }} /></Form.Item></Col>
              <Col xs={24} sm={12} md={6}><Form.Item name="emergencyCashAmount" label="现金安全垫（元）"><InputNumber min={0} precision={2} style={{ width: "100%" }} /></Form.Item></Col>
              <Col xs={24} sm={12} md={6}><Form.Item name="rebalanceBandPercent" label="再平衡允许偏离（百分点）"><InputNumber min={0} max={50} precision={2} style={{ width: "100%" }} /></Form.Item></Col>
              <Col xs={24} sm={12} md={6}><Form.Item name="satelliteCapPercent" label="卫星仓位上限（%）" tooltip="趋势策略基金（主题、行业等）合计市值占家庭总资产的上限，超过后暂停它们的买入"><InputNumber min={0} max={100} precision={2} style={{ width: "100%" }} /></Form.Item></Col>
            </Row>
            <Text strong>估值节奏</Text>
            <Row gutter={[16, 8]} style={{ marginTop: 8 }}>
              <Col xs={24} sm={8}><Form.Item name="valuationLowPercentile" label="低估：百分位低于（%）" tooltip="关联指数的估值百分位低于该值时，常规分批买入金额 ×1.5"><InputNumber min={0} max={100} precision={0} style={{ width: "100%" }} /></Form.Item></Col>
              <Col xs={24} sm={8}><Form.Item name="valuationHighPercentile" label="高估：百分位不低于（%）" tooltip="达到该值时暂停常规分批买入；再平衡买入不受影响"><InputNumber min={0} max={100} precision={0} style={{ width: "100%" }} /></Form.Item></Col>
              <Col xs={24} sm={8}><Form.Item name="valuationSellPercentile" label="高位减仓：百分位不低于（%）" tooltip="首次进入该区间时建议卖出该基金市值的 20%，每个区间只提醒一次，跳过即继续持有"><InputNumber min={0} max={100} precision={0} style={{ width: "100%" }} /></Form.Item></Col>
            </Row>
            <Text strong>家庭目标配置</Text>
            <Row gutter={[16, 8]} style={{ marginTop: 8 }}>
              {allocationFields.map(([key, label]) => <Col xs={24} sm={12} md={8} key={key}><Form.Item name={["targetAllocation", key]} label={label}><InputNumber min={0} max={100} precision={2} suffix="%" style={{ width: "100%" }} /></Form.Item></Col>)}
            </Row>
            <Text strong>再平衡基金</Text>
            <Row gutter={[16, 8]} style={{ marginTop: 8 }}>
              {rebalanceFields.map(([key, label]) => {
                const matching = fundOptions.filter((item) => item.assetClass === key);
                const options = (matching.length > 0 ? matching : fundOptions).map((item) => ({ value: item.fundId, label: `${item.fundName} · ${item.directionName}${item.purchaseBlocked ? "（暂不可有效申购）" : ""}` }));
                return <Col xs={24} md={8} key={key}><Form.Item name={["rebalanceFunds", key]} label={label}><Select allowClear showSearch optionFilterProp="label" placeholder="不指定则只提示复核" options={options} optionRender={(option) => <div style={{ whiteSpace: "normal", wordBreak: "break-all" }}>{option.label}</div>} style={{ width: "100%" }} /></Form.Item></Col>;
              })}
            </Row>
            <Text type="secondary" style={{ display: "block", marginBottom: 12 }}>大类偏离超过允许范围时，首页会在指定基金上按市值缺口的 25% 分批买入或卖出，同一基金 30 天一次；买入只使用现金安全垫以外的现金，安全垫为 0 时不买入。建议选择费率低、可正常申购的宽基指数、债券指数或黄金 ETF 联接基金。</Text>
            <Space wrap><Button type="primary" icon={<SaveOutlined />} htmlType="submit" loading={saving}>保存资产政策</Button><Text type={allocationTotal === 100 ? "success" : "danger"}>当前目标合计：{allocationTotal.toFixed(2)}%</Text></Space>
          </Form>
          <Text type="secondary" style={{ display: "block", marginTop: 12 }}>配置缺口以后按当前市值计算；成本价只用于收益和盈亏，不再用成本价代表当前家庭仓位。</Text>
        </Card>

        <Card title="家庭资产政策执行情况" extra={<Tag color="blue">决策参考</Tag>} style={{ marginBottom: 16 }}>
          <Space direction="vertical" size={8} style={{ width: "100%" }}>
            <Text type="secondary">当前可识别家庭资产：{formatMoney(householdAllocationTotal)}。金额缺口按当前总市值 × 目标比例计算。</Text>
            {householdAllocationTotal > 0 ? <Table
              rowKey="key"
              size="small"
              pagination={false}
              scroll={{ x: 720 }}
              dataSource={householdAllocationRows}
              columns={[
                { title: "资产类别", dataIndex: "label" },
                { title: "当前市值", dataIndex: "value", render: (value: number) => formatMoney(value) },
                { title: "当前比例", dataIndex: "actualPercent", render: (value: number) => `${value.toFixed(1)}%` },
                { title: "目标比例", dataIndex: "targetPercent", render: (value: number) => `${value.toFixed(1)}%` },
                { title: "理论缺口", dataIndex: "gapAmount", render: (value: number) => `${value >= 0 ? "需增加" : "可减少"} ${formatMoney(Math.abs(value))}` },
                { title: "状态", dataIndex: "status", render: (value: string, row: (typeof householdAllocationRows)[number]) => <Tag color={row.statusColor}>{value}</Tag> },
              ]}
            /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无可识别的家庭资产数据" />}
            {memberAllocation.length > 0 && <>
              <Text strong style={{ marginTop: 8 }}>按成员拆分</Text>
              <Row gutter={[12, 12]}>
                {memberAllocation.map((member) => (
                  <Col xs={24} md={12} key={member.name}>
                    <Card size="small" title={<Flex justify="space-between" wrap gap={8}><span>{member.name}</span><Text type="secondary">{formatMoney(member.total)}</Text></Flex>} style={{ height: "100%" }}>
                      {allocationFields.filter(([key]) => (member.byClass[key] ?? 0) > 0.5).map(([key, label]) => {
                        const value = member.byClass[key] ?? 0;
                        return <Flex key={key} justify="space-between" gap={8} wrap style={{ padding: "3px 0" }}>
                          <Text>{label}</Text>
                          <Text style={{ whiteSpace: "nowrap" }}>{formatMoney(value)}<Text type="secondary">（{member.total > 0 ? (value / member.total * 100).toFixed(1) : "0.0"}%）</Text></Text>
                        </Flex>;
                      })}
                      {(member.byClass.CASH_FLOW ?? 0) > 0.5 && <Text type="secondary" style={{ display: "block", fontSize: 12, marginTop: 4 }}>其中可动用现金 {formatMoney(member.liquidCash)}{member.lockedCash > 0.5 ? `，个人养老金 ${formatMoney(member.lockedCash)}（退休前不可支取）` : ""}</Text>}
                    </Card>
                  </Col>
                ))}
              </Row>
              <Text type="secondary">两个人的账户各自独立，家庭配置看合计即可，不要求每个人都达到目标比例；补仓时优先在有闲置现金的成员账户里操作。</Text>
            </>}
            <Text type="secondary">口径：已包含家庭资产总账和且慢账户的最新底层持仓；盈米宝计入现金流，且慢账户不会与底层持仓重复计算。正数缺口表示相对目标低配，负数表示高配。状态会使用上方设置的再平衡允许偏离百分点。</Text>
          </Space>
        </Card>

        <Card title="指数估值" style={{ marginBottom: 16 }} extra={<Button size="small" icon={<ReloadOutlined />} onClick={() => void refreshValuation()} loading={syncingValuation}>同步估值</Button>}>
          {valuationRows.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有基金关联估值指数。在投资方向里编辑基金，选择“估值指数”后，这里会显示估值档位。" />
          ) : (
            <List
              dataSource={valuationRows}
              renderItem={(item) => {
                const valuation = item.valuation!;
                return (
                  <List.Item style={{ paddingInline: 0 }}>
                    <Flex justify="space-between" align="center" wrap gap={8} style={{ width: "100%" }}>
                      <div style={{ minWidth: 0, flex: "1 1 220px" }}>
                        <Text strong style={{ wordBreak: "break-all" }}>{item.fundName}</Text>
                        <div><Text type="secondary" style={{ fontSize: 12 }}>{item.directionName} · {valuation.name} · {valuation.date}</Text></div>
                      </div>
                      <Space size={8} wrap>
                        <Text>{valuation.metric} 百分位 <Text strong>{valuation.percentile.toFixed(1)}%</Text></Text>
                        {valuation.stale ? <Tag>数据过期</Tag> : <Tag color={TIER_TAG[valuation.tier].color} style={{ margin: 0 }}>{TIER_TAG[valuation.tier].label}</Tag>}
                        {item.signal && ["估值偏高暂缓", "估值高位减仓"].includes(item.signal) && <Tag color="red" style={{ margin: 0 }}>{item.signal}</Tag>}
                      </Space>
                    </Flex>
                  </List.Item>
                );
              }}
            />
          )}
          <Text type="secondary" style={{ display: "block", marginTop: 8, fontSize: 12 }}>估值数据来自蛋卷基金公开的指数估值，每日任务自动同步。低估时常规买入加码，高估时暂停常规买入，首次进入高位减仓区间时建议卖出 20%。百分位只反映相对历史的贵贱，不预测短期涨跌。</Text>
        </Card>

        <Card title="数据同步状态" style={{ marginBottom: 16 }}>
          <Row gutter={[16, 12]}>
            {["NET_WORTH", "QIEMAN", "METADATA", "VALUATION"].map((kind) => {
              const run = latestRuns[kind];
              const label = kind === "NET_WORTH" ? "基金净值" : kind === "QIEMAN" ? "且慢资产" : kind === "VALUATION" ? "指数估值" : "基金资料";
              const running = run?.status === "RUNNING" || (kind === "METADATA" && syncingMetadata) || (kind === "VALUATION" && syncingValuation);
              const status = running ? "同步中" : run?.status === "SUCCESS" ? "最近成功" : run?.status === "FAILED" ? (run.itemCount ? "部分失败" : "最近失败") : "暂无记录";
              return <Col xs={24} sm={12} lg={6} key={kind}>
                <Card size="small" style={{ height: "100%" }}>
                  <Space direction="vertical" size={4}>
                    <Text strong>{label}</Text>
                    <Tag color={running ? "processing" : run?.status === "SUCCESS" ? "green" : run?.status === "FAILED" ? "red" : "default"}>{status}</Tag>
                    {run && !(kind === "METADATA" && syncingMetadata) && <Text type="secondary">{dayjs(run.completedAt || run.startedAt).format("YYYY-MM-DD HH:mm")}{run.completedAt ? ` · ${run.itemCount} 条` : " 开始"}</Text>}
                    {!running && run?.errorMessage && <Text type="danger">{run.errorMessage}</Text>}
                    {kind === "METADATA" && <Button size="small" onClick={refreshMetadata} loading={syncingMetadata}>同步基金资料</Button>}
                    {kind === "NET_WORTH" && <Button size="small" onClick={backfillNavHistory} loading={backfilling}>补齐 5 年历史净值</Button>}
                    {kind === "VALUATION" && <Button size="small" onClick={() => void refreshValuation()} loading={syncingValuation}>同步指数估值</Button>}
                  </Space>
                </Card>
              </Col>;
            })}
          </Row>
          <Text type="secondary" style={{ display: "block", marginTop: 12 }}>每日任务会更新净值和基金资料，再生成当日信号。同步基金资料会按当前账户的基金代码向东方财富查询申购状态和单日限额。且慢资产可在账户卡片中同步。</Text>
        </Card>

        <Card title="家庭再平衡建议" extra={<Tag color="orange">首页计划</Tag>} style={{ marginBottom: 16 }}>
          {rebalanceData ? <Space direction="vertical" size={10} style={{ width: "100%" }}>
            <Text type="secondary">当前可识别资产 {formatMoney(rebalanceData.total)}，允许偏离 {rebalanceData.band} 个百分点。可动用现金 {formatMoney(rebalanceData.liquidCashValue ?? 0)}{(rebalanceData.lockedCashValue ?? 0) > 0 ? `（不含个人养老金 ${formatMoney(rebalanceData.lockedCashValue ?? 0)}）` : ""}，现金安全垫 {formatMoney(rebalanceData.emergencyCashAmount)}{rebalanceData.cashReserveGap > 0 ? `，还差 ${formatMoney(rebalanceData.cashReserveGap)}` : ""}。</Text>
            <Table rowKey="category" size="small" pagination={false} scroll={{ x: 820 }} dataSource={rebalanceData.rows} columns={[{ title: "资产类别", dataIndex: "category", render: (value: string) => allocationFields.find(([key]) => key === value)?.[1] || value }, { title: "当前比例", dataIndex: "currentPercent", render: (value: number) => `${value.toFixed(1)}%` }, { title: "目标比例", dataIndex: "targetPercent", render: (value: number) => `${value.toFixed(1)}%` }, { title: "缺口金额", dataIndex: "gapAmount", render: (value: number) => `${value >= 0 ? "需增加" : "可减少"} ${formatMoney(Math.abs(value))}` }, { title: "建议", dataIndex: "recommendedAction", render: (value: string, row: RebalanceRow) => <Tag color={value === "BUY" ? "green" : value === "SELL" ? "red" : "default"}>{value === "BUY" ? `增加 ${formatMoney(row.recommendedAmount)}` : value === "SELL" ? `减少 ${formatMoney(row.recommendedAmount)}` : "保持"}</Tag> }]} />
            <Text type="secondary">{rebalanceData.note}</Text>
          </Space> : <Empty description="暂无再平衡数据" />}
        </Card>

        <Card title={benchmark ? `${benchmark.year} 年收益 vs 政策基准` : "今年收益 vs 政策基准"} extra={<Tag color="blue">年度复盘</Tag>} style={{ marginBottom: 16 }}>
          {benchmark ? <Space direction="vertical" size={10} style={{ width: "100%" }}>
            <Row gutter={[12, 12]}>
              <Col xs={8}><Statistic title="基金方向" value={benchmark.portfolio.rate ?? 0} precision={2} suffix="%" valueStyle={{ color: (benchmark.portfolio.rate ?? 0) >= 0 ? "#cf1322" : "#3f8600" }} /></Col>
              <Col xs={8}><Statistic title="政策基准" value={benchmark.benchmark.rate ?? 0} precision={2} suffix="%" valueStyle={{ color: (benchmark.benchmark.rate ?? 0) >= 0 ? "#cf1322" : "#3f8600" }} /></Col>
              <Col xs={8}><Statistic title="差额" value={benchmark.portfolio.rate !== null && benchmark.benchmark.rate !== null ? benchmark.portfolio.rate - benchmark.benchmark.rate : 0} precision={2} suffix="pp" prefix={benchmark.portfolio.rate !== null && benchmark.benchmark.rate !== null && benchmark.portfolio.rate - benchmark.benchmark.rate > 0 ? "+" : ""} /></Col>
            </Row>
            <Text type="secondary">基金方向今年收益 {benchmark.portfolio.profit < 0 ? "-" : ""}{formatMoney(Math.abs(benchmark.portfolio.profit))}，年初市值 {formatMoney(benchmark.portfolio.startValue)}，今年净投入 {benchmark.portfolio.netFlow < 0 ? "-" : ""}{formatMoney(Math.abs(benchmark.portfolio.netFlow))}。数据截至 {benchmark.asOf}。</Text>
            <div>
              {benchmark.benchmark.classes.map((item) => <Flex key={item.category} justify="space-between" align="center" gap={8} wrap style={{ padding: "6px 0", borderBottom: "1px solid #f5f5f5" }}>
                <Space size={6} wrap><Tag color="blue" style={{ margin: 0 }}>{item.label} {item.weight}%</Tag><Text type="secondary">{item.assumed ? "按 0% 计" : item.fundName || "未指定再平衡基金，不计入"}</Text></Space>
                <Text style={{ whiteSpace: "nowrap" }}>{item.return === null ? "—" : `${item.return >= 0 ? "+" : ""}${item.return.toFixed(2)}%`}</Text>
              </Flex>)}
            </div>
            {benchmark.portfolio.missingStartNav.length > 0 && <Alert type="info" showIcon message={`${benchmark.portfolio.missingStartNav.join("、")} 缺少年初净值，年初市值未计入`} />}
            <Text type="secondary" style={{ fontSize: 12 }}>{benchmark.note}差额为负说明今年的选基和择时不如“按目标比例持有指数基金并定期再平衡”。</Text>
          </Space> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无对比数据" />}
        </Card>

        <Row gutter={[16, 16]}>
          <Col xs={24} lg={10}>
            <Card title="且慢策略账户" extra={<Tag color="purple">官方接口同步</Tag>}>
              {accounts.length === 0 ? <Empty description="还没有绑定策略账户" /> : <List itemLayout={isMobile ? "vertical" : "horizontal"} dataSource={accounts} renderItem={(account) => <List.Item actions={[...(account.qiemanTokenConfigured && (account.qiemanUserPropertyIds || account.qiemanUserPropertyId) ? [<Button key="sync" loading={syncingAccountId === account.id} onClick={() => syncQieman(account.id)}>同步且慢</Button>] : []), <Button key="select" type={selectedAccount?.id === account.id ? "primary" : "link"} onClick={() => setSelectedAccountId(account.id)}>查看</Button>]}>
                <List.Item.Meta title={account.name} description={<Space direction="vertical" size={8} style={{ width: "100%" }}><span>{account.managerName ? `${account.managerName} · ` : ""}{account.strategyName || "未填写策略"}</span><span>账户余额：{formatMoney(Number(account.householdAsset?.balance || 0))}</span><Input value={accountIdDrafts[account.id] || ""} placeholder="多个且慢 userPropertyId 或资产页 URL，用逗号分隔" onChange={(event) => setAccountIdDrafts((current) => ({ ...current, [account.id]: event.target.value }))} /><Input.Password value={tokenDrafts[account.id] || ""} placeholder={account.qiemanTokenConfigured ? "已配置 Token，输入新 Token 可替换" : "该账户的且慢 Token"} onChange={(event) => setTokenDrafts((current) => ({ ...current, [account.id]: event.target.value }))} /><Space wrap><Button type="primary" onClick={() => saveQiemanConfig(account.id)}>保存账户配置</Button><Button danger disabled={!account.qiemanTokenConfigured} onClick={() => clearQiemanToken(account.id)}>清除 Token</Button><Tag color={account.qiemanTokenConfigured ? "green" : "default"}>{account.qiemanTokenConfigured ? "Token 已配置" : "Token 未配置"}</Tag></Space></Space>} />
              </List.Item>} />}
              <Text type="secondary" style={{ display: "block", marginTop: 12 }}>每个策略账户分别绑定自己的且慢 Token 和一个或多个资产标识；多个标识会先分别读取，再合并为该账户的持仓快照。接口同步不会覆盖合并家庭资产余额。</Text>
            </Card>
          </Col>
          <Col xs={24} lg={14}>
            <Card title={selectedAccount ? `${selectedAccount.name} · 官方持仓快照` : "官方持仓快照"}>
              {selectedAccount && <Space direction="vertical" style={{ width: "100%" }} size="middle">
                {selectedAccount.holdings.length > 0 ? <Table rowKey="id" size="small" pagination={{ pageSize: 5 }} scroll={{ x: 620 }} dataSource={selectedAccount.holdings} columns={[{ title: "基金", dataIndex: "fundName" }, { title: "大类", dataIndex: "assetClass" }, { title: "市值", dataIndex: "marketValue", render: (value: number) => formatMoney(value) }, { title: "日期", dataIndex: "asOfDate", render: (value: string) => dayjs(value).format("YYYY-MM-DD") }]} /> : <Empty description="还没有同步且慢持仓" />}
              </Space>}
            </Card>
          </Col>
        </Row>

        <Card title="虚拟信号账户" style={{ marginTop: 16 }} extra={<Tag color="purple">只模拟，不下单</Tag>}>
          <Row gutter={[12, 12]} align="bottom">
            <Col xs={24} sm={8}><Text type="secondary">初始现金（用于模拟后续买入）</Text><InputNumber min={0} precision={2} value={virtualInitialCash} onChange={(value) => setVirtualInitialCash(Number(value || 0))} addonAfter="元" style={{ width: "100%" }} /></Col>
            <Col xs={24} sm={8}><Button type="primary" loading={initializingVirtualAccount} onClick={() => void initializeVirtualAccount()}>初始化起始账户</Button></Col>
            <Col xs={24} sm={8}>{virtualAccount ? <Space direction="vertical" size={2}><Text>现金余额：¥{virtualAccount.cash.toLocaleString("zh-CN", { minimumFractionDigits: 2 })}</Text><Text type="secondary">起始仓位 {virtualAccount.positions.length} 只 · 最近更新 {virtualAccount.asOfDate || "暂无交易"}</Text></Space> : <Text type="secondary">尚未初始化；首页的买卖信号可记入此账户。</Text>}</Col>
          </Row>
          {virtualAccount && virtualAccount.trades.length > 0 && <Table rowKey="id" size="small" pagination={{ pageSize: 5 }} scroll={{ x: 720 }} style={{ marginTop: 12 }} dataSource={virtualAccount.trades} columns={[{ title: "日期", dataIndex: "signalDate" }, { title: "基金", render: (_: unknown, row: VirtualAccount["trades"][number]) => row.fund.name }, { title: "动作", dataIndex: "action", render: (value: string) => <Tag color={value === "BUY" ? "green" : "red"}>{value === "BUY" ? "买入" : "卖出"}</Tag> }, { title: "金额", dataIndex: "amount", render: (value: number) => `¥${value.toLocaleString("zh-CN", { minimumFractionDigits: 2 })}` }, { title: "原因", dataIndex: "reason", render: (value: string | null) => value || "—" }]} />}
          <Text type="secondary" style={{ display: "block", marginTop: 8 }}>它把首页明确的买入 / 卖出信号按假设成交价记账，用来检查规则是否持续有效；不会改动真实交易记录。初始仓位来自当前已登记基金份额，盈米宝等现金流资产不参与。</Text>
        </Card>

        <Card title="组合级回测验证" style={{ marginTop: 16 }} extra={<Button icon={<ReloadOutlined />} loading={backtesting} onClick={() => void runPortfolioBacktest()}>运行回测</Button>}>
          <Text>按家庭目标大类把目标权重平均分配到有足够历史数据的基金，每月再平衡；使用 T-1 决策、下一净值点执行并扣除买卖费，不包含且慢缺少历史成分快照的持仓。</Text>
          {backtestData?.result && <div style={{ marginTop: 12 }}>{backtestData.result.enoughData && backtestData.result.strategy ? <><Space wrap><Tag color={backtestData.result.dataGrade === "ROBUST" ? "green" : "blue"}>数据等级：{backtestData.result.dataGrade}</Tag><Text type="secondary">样本 {backtestData.result.observations} 个观察日 · {backtestData.result.firstDate} 至 {backtestData.result.lastDate}</Text></Space><Row gutter={[12, 12]} style={{ marginTop: 10 }}><Col xs={12} sm={6}><Text type="secondary">总收益</Text><div>{backtestData.result.strategy.totalReturn}%</div></Col><Col xs={12} sm={6}><Text type="secondary">年化收益</Text><div>{backtestData.result.strategy.annualizedReturn}%</div></Col><Col xs={12} sm={6}><Text type="secondary">最大回撤</Text><div>{backtestData.result.strategy.maxDrawdown}%</div></Col><Col xs={12} sm={6}><Text type="secondary">夏普 / 交易</Text><div>{backtestData.result.strategy.sharpe ?? "不足"} / {backtestData.result.strategy.trades}</div></Col></Row>{backtestData.result.robustness && <Text type="secondary" style={{ display: "block", marginTop: 10 }}>费率压力：{backtestData.result.robustness.feeStress.map((item) => `${item.multiplier}× ${item.strategy ? `年化 ${item.strategy.annualizedReturn}% / 回撤 ${item.strategy.maxDrawdown}%` : "数据不足"}`).join("；")}。再平衡敏感性：{backtestData.result.robustness.rebalanceSensitivity.map((item) => `${item.frequency === "MONTHLY" ? "月度" : "季度"} ${item.strategy ? `年化 ${item.strategy.annualizedReturn}%` : "数据不足"}`).join("；")}。</Text>}</> : <Alert type="warning" showIcon message="历史数据不足，无法完成组合回测" description={`当前可用 ${backtestData.result.funds} 只基金、${backtestData.result.observations} 个观察日；最低需要 126 个观察日，建议至少 756 个观察日（约 3 年）。${backtestData.excludedFunds?.length ? `另有 ${backtestData.excludedFunds.length} 只基金因历史不足或分类未纳入而排除。` : ""}`} />}</div>}
          <Text type="secondary" style={{ display: "block", marginTop: 12 }}>回测结果用于比较规则，不是未来收益承诺；实际执行仍需考虑申购限制、确认天数和现金流。</Text>
        </Card>
      </div>
    </div>
  );
}
