"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Alert, Button, Card, Col, Empty, Flex, InputNumber, Row, Segmented, Select, Space, Spin, Tag, Typography } from "antd";
import { ReloadOutlined, RightOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { STRESS_PRESETS, stressTest } from "@/lib/stress-test";
import { formatAmount } from "@/lib/format";

const { Title, Text } = Typography;

type CheckStatus = "ok" | "info" | "warn" | "alert";
type Check = { key: string; title: string; status: CheckStatus; summary: string; details: string[]; suggestion?: string; link?: string };
type Period = { key: string; label: string; from: string | null; profit: number; rate: number | null; startValue: number; endValue: number; netFlow: number; excluded: number };
type Scope = { key: string; type: "household" | "member" | "direction"; label: string; periods: Period[] };
type Review = {
  generatedAt: string;
  today: string;
  lastTradeDay: string;
  returns: { scopes: Scope[]; note: string };
  checks: Check[];
  counts: Record<CheckStatus, number>;
  allocation: { rows: Array<{ assetClass: string; value: number }>; targets: Record<string, number>; liquidCash: number };
};

const CLASS_LABEL: Record<string, string> = { EQUITY: "权益", FIXED_INCOME: "固收", GOLD: "黄金", OTHER: "其他", CASH_FLOW: "现金流" };
const yuan = (value: number) => `¥${formatAmount(value)}`;

const STATUS: Record<CheckStatus, { label: string; color: string; border: string }> = {
  alert: { label: "严重", color: "red", border: "#ff4d4f" },
  warn: { label: "警告", color: "orange", border: "#fa8c16" },
  info: { label: "提示", color: "blue", border: "#1677ff" },
  ok: { label: "正常", color: "green", border: "#52c41a" },
};

const LINK_LABEL: Record<string, string> = { "/strategy-center": "去策略中枢", "/household-assets": "去家庭资产", "/dashboard": "去首页计划" };
const signed = (value: number) => `${value >= 0 ? "+" : "-"}¥${formatAmount(Math.abs(value))}`;
const profitColor = (value: number) => (value >= 0 ? "#cf1322" : "#3f8600");

export default function HouseholdReviewPage() {
  const [data, setData] = useState<Review | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [scopeType, setScopeType] = useState<Scope["type"]>("household");
  const [scopeKey, setScopeKey] = useState<string>("household");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [scenarioKey, setScenarioKey] = useState<string>(STRESS_PRESETS[0].key);
  const [shocks, setShocks] = useState<Record<string, number>>(STRESS_PRESETS[0].shocks);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/household-review", { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "加载家庭体检失败");
      setData(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载家庭体检失败");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const scopesOfType = useMemo(() => (data?.returns.scopes ?? []).filter((scope) => scope.type === scopeType), [data, scopeType]);
  const scope = scopesOfType.find((item) => item.key === scopeKey) ?? scopesOfType[0];

  const stress = useMemo(() => (data?.allocation ? stressTest(data.allocation.rows, data.allocation.targets, shocks, data.allocation.liquidCash) : null), [data, shocks]);
  const shockClasses = useMemo(() => {
    const present = new Set((data?.allocation?.rows ?? []).filter((row) => row.value > 0).map((row) => row.assetClass));
    return ["EQUITY", "FIXED_INCOME", "GOLD", "OTHER"].filter((key) => key === "EQUITY" || key === "FIXED_INCOME" || present.has(key));
  }, [data]);
  const pickScenario = (key: string) => {
    setScenarioKey(key);
    const preset = STRESS_PRESETS.find((item) => item.key === key);
    if (preset) setShocks(preset.shocks);
  };

  const changeType = (type: Scope["type"]) => {
    setScopeType(type);
    setScopeKey((data?.returns.scopes ?? []).find((item) => item.type === type)?.key ?? "household");
  };

  const toggle = (key: string) => setExpanded((current) => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  });

  return (
    <div className="page-shell" style={{ minHeight: "100vh", padding: 24, background: "#f5f5f5" }}>
      <div style={{ maxWidth: 1200, margin: "0 auto" }}>
        <Card style={{ marginBottom: 16 }}>
          <Flex justify="space-between" align="flex-start" wrap gap={12}>
            <div>
              <Title level={2} style={{ margin: 0 }}>家庭体检</Title>
              <Text type="secondary">收益和风险集中在一页：先看哪里需要处理，再看各区间赚了多少。</Text>
            </div>
            <Button icon={<ReloadOutlined />} onClick={() => void load()} loading={loading}>重新体检</Button>
          </Flex>
          {data && (
            <Space wrap size={[8, 8]} style={{ marginTop: 16 }}>
              {(["alert", "warn", "info", "ok"] as CheckStatus[]).map((status) => (
                <Tag key={status} color={STATUS[status].color} style={{ fontSize: 13, padding: "2px 10px" }}>
                  {STATUS[status].label} {data.counts[status]}
                </Tag>
              ))}
              <Text type="secondary" style={{ fontSize: 12 }}>生成于 {dayjs(data.generatedAt).format("MM-DD HH:mm")}</Text>
            </Space>
          )}
        </Card>

        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
        {loading && !data ? (
          <div style={{ padding: 48, textAlign: "center" }}><Spin /></div>
        ) : data && (
          <>
            <Card title="风险体检" style={{ marginBottom: 16 }}>
              <Flex vertical gap={10}>
                {data.checks.map((check) => {
                  const open = expanded.has(check.key);
                  const hasMore = check.details.length > 0 || !!check.suggestion;
                  return (
                    <div key={check.key} style={{ borderLeft: `3px solid ${STATUS[check.status].border}`, background: "#fafafa", borderRadius: 8, padding: "10px 12px" }}>
                      <Flex justify="space-between" align="flex-start" gap={8}>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <Space size={8} wrap>
                            <Tag color={STATUS[check.status].color} style={{ margin: 0 }}>{STATUS[check.status].label}</Tag>
                            <Text strong>{check.title}</Text>
                          </Space>
                          <div style={{ marginTop: 6, color: "#595959" }}>{check.summary}</div>
                        </div>
                        {hasMore && <Button type="link" size="small" onClick={() => toggle(check.key)} style={{ flexShrink: 0 }}>{open ? "收起" : "详情"}</Button>}
                      </Flex>
                      {open && (
                        <div style={{ marginTop: 8 }}>
                          {check.details.length > 0 && (
                            <ul style={{ margin: 0, paddingLeft: 18, color: "#8c8c8c", fontSize: 13, lineHeight: "22px" }}>
                              {check.details.map((detail) => <li key={detail}>{detail}</li>)}
                            </ul>
                          )}
                          {check.suggestion && <div style={{ marginTop: 6, fontSize: 13 }}><Text type="secondary">建议：</Text>{check.suggestion}</div>}
                          {check.link && <Link href={check.link} style={{ display: "inline-block", marginTop: 6, fontSize: 13 }}>{LINK_LABEL[check.link] ?? "去处理"} <RightOutlined /></Link>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </Flex>
            </Card>

            {stress && (
              <Card title="压力测试" style={{ marginBottom: 16 }}>
                <Segmented value={scenarioKey} onChange={(value) => pickScenario(String(value))} options={[...STRESS_PRESETS.map((item) => ({ label: item.name, value: item.key })), { label: "自定义", value: "custom" }]} style={{ marginBottom: 12, maxWidth: "100%", overflowX: "auto" }} />
                <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
                  {shockClasses.map((key) => (
                    <Col xs={12} sm={6} key={key}>
                      <Text type="secondary" style={{ fontSize: 12 }}>{CLASS_LABEL[key]}涨跌</Text>
                      <InputNumber value={shocks[key] ?? 0} min={-100} max={100} step={5} suffix="%" style={{ width: "100%" }} onChange={(value) => { setScenarioKey("custom"); setShocks((current) => ({ ...current, [key]: Number(value ?? 0) })); }} />
                    </Col>
                  ))}
                </Row>
                <Row gutter={[12, 12]}>
                  <Col xs={24} sm={8}>
                    <div style={{ border: "1px solid #f0f0f0", borderRadius: 10, padding: 12, height: "100%" }}>
                      <Text type="secondary" style={{ fontSize: 12 }}>家庭总资产变化</Text>
                      <div style={{ fontSize: 22, fontWeight: 600, color: profitColor(-stress.loss) }}>{signed(-stress.loss)}</div>
                      <div style={{ color: "#8c8c8c", fontSize: 13 }}>{stress.lossPercent > 0 ? "-" : "+"}{Math.abs(stress.lossPercent).toFixed(2)}% · 剩 {yuan(stress.after)}</div>
                    </div>
                  </Col>
                  <Col xs={24} sm={8}>
                    <div style={{ border: "1px solid #f0f0f0", borderRadius: 10, padding: 12, height: "100%" }}>
                      <Text type="secondary" style={{ fontSize: 12 }}>恢复目标配置需买入</Text>
                      <div style={{ fontSize: 22, fontWeight: 600 }}>{yuan(stress.buyNeeded)}</div>
                      <div style={{ color: "#8c8c8c", fontSize: 13 }}>低配大类的缺口合计</div>
                    </div>
                  </Col>
                  <Col xs={24} sm={8}>
                    <div style={{ border: "1px solid #f0f0f0", borderRadius: 10, padding: 12, height: "100%" }}>
                      <Text type="secondary" style={{ fontSize: 12 }}>可动用现金</Text>
                      <div style={{ fontSize: 22, fontWeight: 600, color: stress.liquidCash >= stress.buyNeeded ? "#389e0d" : "#d46b08" }}>{yuan(stress.liquidCash)}</div>
                      <div style={{ color: "#8c8c8c", fontSize: 13 }}>{stress.buyNeeded <= 0 ? "无需补仓" : stress.liquidCash >= stress.buyNeeded ? "足够覆盖补仓" : `覆盖 ${Math.round(stress.liquidCash / stress.buyNeeded * 100)}%，其余需从超配大类调出`}</div>
                    </div>
                  </Col>
                </Row>
                <div style={{ marginTop: 16 }}>
                  {stress.rows.filter((row) => row.before > 0 || row.targetPercent > 0).map((row) => (
                    <Flex key={row.assetClass} justify="space-between" align="center" wrap gap={8} style={{ padding: "8px 0", borderBottom: "1px solid #f5f5f5" }}>
                      <Text strong style={{ minWidth: 56 }}>{CLASS_LABEL[row.assetClass] ?? row.assetClass}</Text>
                      <Text type="secondary" style={{ fontSize: 13 }}>占比 {row.beforePercent.toFixed(1)}% → <Text strong>{row.afterPercent.toFixed(1)}%</Text>（目标 {row.targetPercent}%）</Text>
                      <Text style={{ fontSize: 13, color: row.gap > 1 ? "#d46b08" : "#8c8c8c" }}>{row.gap > 1 ? `需补 ${yuan(row.gap)}` : row.gap < -1 ? `超配 ${yuan(-row.gap)}` : "持平"}</Text>
                    </Flex>
                  ))}
                </div>
                <Text type="secondary" style={{ display: "block", fontSize: 12, marginTop: 12 }}>按当前家庭资产（含外部账户）各大类金额施加涨跌幅，现金流不受冲击；情景只在本页计算，不保存。实际下跌时各基金跌幅不同，结果用于评估承受能力。</Text>
              </Card>
            )}

            <Card title="多区间收益" style={{ marginBottom: 16 }}>
              <Flex wrap gap={12} align="center" style={{ marginBottom: 16 }}>
                <Segmented value={scopeType} onChange={(value) => changeType(value as Scope["type"])} options={[{ label: "全家", value: "household" }, { label: "按成员", value: "member" }, { label: "按方向", value: "direction" }]} />
                {scopeType !== "household" && scopesOfType.length > 0 && (
                  <Select value={scope?.key} onChange={setScopeKey} options={scopesOfType.map((item) => ({ value: item.key, label: item.label }))} style={{ minWidth: 200, maxWidth: "100%" }} />
                )}
              </Flex>
              {scope ? (
                <Row gutter={[12, 12]}>
                  {scope.periods.map((period) => (
                    <Col xs={12} sm={8} lg={6} key={period.key}>
                      <div style={{ border: "1px solid #f0f0f0", borderRadius: 10, padding: 12, height: "100%" }}>
                        <Text type="secondary" style={{ fontSize: 12 }}>{period.label}{period.from && period.key !== "all" ? ` · ${period.from.slice(0, 4) === data.today.slice(0, 4) ? period.from.slice(5) : period.from} 起` : ""}</Text>
                        <div style={{ fontSize: 22, fontWeight: 600, marginTop: 4, color: period.rate === null ? "#bfbfbf" : profitColor(period.rate) }}>
                          {period.rate === null ? "—" : `${period.rate >= 0 ? "+" : ""}${period.rate.toFixed(2)}%`}
                        </div>
                        <div style={{ color: profitColor(period.profit), fontSize: 13 }}>{signed(period.profit)}</div>
                        {period.excluded > 0 && <div style={{ color: "#bfbfbf", fontSize: 12, marginTop: 2 }}>{period.excluded} 只缺期初净值未计入</div>}
                      </div>
                    </Col>
                  ))}
                </Row>
              ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无基金交易记录" />}
              <Text type="secondary" style={{ display: "block", fontSize: 12, marginTop: 12 }}>{data.returns.note}最近交易日为 {data.lastTradeDay}。</Text>
            </Card>
            <Text type="secondary" style={{ fontSize: 12 }}>体检结果是规则检查与决策参考，不构成投资建议。</Text>
          </>
        )}
      </div>
    </div>
  );
}
