"use client";

import { Alert, Card, Col, Empty, Flex, Row, Segmented, Statistic, Tag, Typography } from "antd";
import { useEffect, useState } from "react";
import { formatAmount } from "@/lib/format";

const { Text } = Typography;

type Contribution = { fundId: number; fundName: string; category: string; profit: number; held: boolean };
type ContributionBlock = { total: number; gainers: Contribution[]; losers: Contribution[]; unavailable: string[] };
type CategoryRow = { category: string; targetPercent: number | null; marketPercent: number; marketValue: number; deviation: number | null; status: "OVER" | "UNDER" | "OK" | "NO_TARGET" };
type Health = {
  year: number;
  totalValue: number;
  contributions: { year: ContributionBlock; total: ContributionBlock };
  categories: CategoryRow[];
  risk: { currentDrawdown: number; maxDrawdown: number; volatility: number; observations: number; coveredWeight: number; firstDate: string | null; lastDate: string | null } | null;
};

const money = (value: number) => `${value >= 0 ? "+" : "-"}¥${formatAmount(Math.abs(value))}`;
const profitColor = (value: number) => (value >= 0 ? "#cf1322" : "#3f8600");
const statusTag: Record<CategoryRow["status"], { color: string; label: string }> = {
  OVER: { color: "red", label: "超配" },
  UNDER: { color: "orange", label: "低配" },
  OK: { color: "green", label: "接近目标" },
  NO_TARGET: { color: "default", label: "未设目标" },
};

function ContributionList({ title, rows }: { title: string; rows: Contribution[] }) {
  return (
    <div>
      <Text type="secondary" style={{ fontSize: 12 }}>{title}</Text>
      {rows.length === 0 ? <div style={{ color: "#bbb", padding: "8px 0" }}>无</div> : rows.map((row) => (
        <Flex key={row.fundId} justify="space-between" align="baseline" gap={8} style={{ padding: "6px 0", borderBottom: "1px solid #f5f5f5" }}>
          <span style={{ minWidth: 0 }}>
            {row.fundName}
            {!row.held && <Tag style={{ marginLeft: 6, fontSize: 11 }}>已清仓</Tag>}
          </span>
          <span style={{ color: profitColor(row.profit), whiteSpace: "nowrap", fontWeight: 500 }}>{money(row.profit)}</span>
        </Flex>
      ))}
    </div>
  );
}

export default function PortfolioHealthCard({ directionId }: { directionId: number }) {
  const [data, setData] = useState<Health | null>(null);
  const [period, setPeriod] = useState<"year" | "total">("year");
  useEffect(() => {
    fetch(`/api/investment-directions/${directionId}/health`).then((res) => (res.ok ? res.json() : null)).then(setData).catch(() => undefined);
  }, [directionId]);
  if (!data) return null;
  const block = data.contributions[period];

  return (
    <Card title="组合体检" style={{ marginBottom: 24 }}>
      <div style={{ fontWeight: 500, marginBottom: 8 }}>风险（按当前持仓回看）</div>
      {data.risk ? (
        <>
          <Row gutter={[12, 12]}>
            <Col xs={8}><Statistic title="当前回撤" value={data.risk.currentDrawdown} precision={1} suffix="%" valueStyle={{ color: data.risk.currentDrawdown >= 10 ? "#cf1322" : undefined }} /></Col>
            <Col xs={8}><Statistic title="近一年最大回撤" value={data.risk.maxDrawdown} precision={1} suffix="%" /></Col>
            <Col xs={8}><Statistic title="年化波动" value={data.risk.volatility} precision={1} suffix="%" /></Col>
          </Row>
          <Text type="secondary" style={{ display: "block", fontSize: 12, marginTop: 6 }}>
            假设 {data.risk.firstDate} 起就按现在的仓位持有，用复权净值回看 {data.risk.observations} 个交易日；覆盖当前市值的 {data.risk.coveredWeight.toFixed(0)}%。这是对现有仓位的压力参考，不是账户实际曲线，也不预示未来。
          </Text>
        </>
      ) : <Text type="secondary">当前没有持仓或净值历史不足，暂不计算风险。</Text>}

      <Flex justify="space-between" align="center" wrap gap={8} style={{ marginTop: 20, marginBottom: 8 }}>
        <span style={{ fontWeight: 500 }}>收益来源</span>
        <Segmented size="small" value={period} onChange={(value) => setPeriod(value as "year" | "total")} options={[{ label: `${data.year} 年`, value: "year" }, { label: "累计", value: "total" }]} />
      </Flex>
      <div style={{ marginBottom: 8 }}>
        {period === "year" ? `${data.year} 年` : "累计"}合计 <span style={{ color: profitColor(block.total), fontWeight: 600 }}>{money(block.total)}</span>
      </div>
      <Row gutter={[24, 12]}>
        <Col xs={24} md={12}><ContributionList title="贡献最多" rows={block.gainers} /></Col>
        <Col xs={24} md={12}><ContributionList title="拖累最多" rows={block.losers} /></Col>
      </Row>
      {block.unavailable.length > 0 && <Alert type="info" showIcon style={{ marginTop: 10 }} message={`${block.unavailable.join("、")} 缺少年初净值，未计入合计`} />}
      <Text type="secondary" style={{ display: "block", fontSize: 12, marginTop: 6 }}>
        口径：期末市值 + 卖出到账 + 现金分红 − 期初市值 − 买入金额，已清仓基金的已实现盈亏也计入；分红再投资只增加份额，不重复计算。
      </Text>

      <div style={{ fontWeight: 500, marginTop: 20, marginBottom: 8 }}>分类配置</div>
      {data.categories.length === 0 ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无持仓" /> : data.categories.map((row) => (
        <Flex key={row.category} justify="space-between" align="center" gap={8} wrap style={{ padding: "6px 0", borderBottom: "1px solid #f5f5f5" }}>
          <Flex align="center" gap={6} style={{ minWidth: 0 }}>
            <Tag color="blue" style={{ margin: 0 }}>{row.category}</Tag>
            <Tag color={statusTag[row.status].color} style={{ margin: 0 }}>{statusTag[row.status].label}</Tag>
          </Flex>
          <Text style={{ whiteSpace: "nowrap" }}>
            当前 {row.marketPercent.toFixed(1)}%{row.targetPercent !== null && <Text type="secondary"> / 目标 {row.targetPercent.toFixed(0)}%</Text>}
          </Text>
        </Flex>
      ))}
      <Text type="secondary" style={{ display: "block", fontSize: 12, marginTop: 6 }}>按当前市值计算占比，偏离目标超过 5 个百分点标为超配或低配；买入预算仍按投入成本控制。</Text>
    </Card>
  );
}
