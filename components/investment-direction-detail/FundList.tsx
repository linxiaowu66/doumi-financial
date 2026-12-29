import React, { useEffect, useRef, useState } from "react";
import {
  Card,
  Space,
  Tag,
  Tooltip,
  Typography,
  Table,
  Button,
  Popconfirm,
  Badge,
  Row,
  Col,
  Flex,
} from "antd";
import {
  LineChartOutlined,
  EditOutlined,
  DeleteOutlined,
  QuestionCircleOutlined,
  ClockCircleOutlined,
  ExclamationCircleOutlined,
  FundOutlined,
  SwapOutlined,
  DownOutlined,
  RightOutlined,
} from "@ant-design/icons";
import { useRouter } from "next/navigation";
import {
  Fund,
  FundStats,
  FundAlert,
  CategoryPositionAlert,
  CategoryTarget,
  InvestmentDirection,
} from "@/types/investment-direction-detail";

import { useInvestmentConfig } from "@/hooks/use-investment-config";

const { Text } = Typography;

interface FundListProps {
  funds: Fund[];
  fundsStats: Map<number, FundStats>;
  categoryTargets: CategoryTarget[];
  direction: InvestmentDirection | null;
  categoryAlerts: Map<string, FundAlert[]>;
  categoryPositionAlerts: Map<string, CategoryPositionAlert>;
  loading: boolean;
  isMobile: boolean;
  onOpenModal: (fund?: Fund) => void;
  onDelete: (id: number) => void;
  onTransfer: (fund: Fund) => void;
  onOpenTargetModal: (
    categoryName: string,
    currentTarget?: CategoryTarget,
  ) => void;
  isFundLiquidated: (stats: FundStats | undefined) => boolean;
}

export default function FundList({
  funds,
  fundsStats,
  categoryTargets,
  direction,
  categoryAlerts,
  categoryPositionAlerts,
  loading,
  isMobile,
  onOpenModal,
  onDelete,
  onTransfer,
  onOpenTargetModal,
  isFundLiquidated,
}: FundListProps) {
  const router = useRouter();
  const config = useInvestmentConfig(direction?.type);

  const [yesterdayNetMap, setYesterdayNetMap] = useState<
    Record<number, number | null>
  >({});
  const [collapsedCategories, setCollapsedCategories] = useState<Set<string>>(
    new Set(),
  );
  const [expandedLiquidated, setExpandedLiquidated] = useState<Set<string>>(
    new Set(),
  );
  const initializedCategories = useRef(new Set<string>());

  useEffect(() => {
    // 昨日收益 = holdingShares * (latestNetWorth - prevTradingDayNetWorth)
    // 优先从本地净值历史表获取上一交易日净值，没有时回退外部 API
    const fetchYesterday = async () => {
      const map: Record<number, number | null> = {};

      await Promise.all(
        funds.map(async (f) => {
          try {
            if (!f.netWorthDate) {
              map[f.id] = null;
              return;
            }

            // 1. 先查本地历史表（取 netWorthDate 之前最近一条）
            const histRes = await fetch(`/api/funds/${f.id}/net-worth-history?days=14`);
            if (histRes.ok) {
              const history: { date: string; netWorth: number }[] = await histRes.json();
              const prev = [...history]
                .filter((h) => h.date < f.netWorthDate!)
                .slice(-1)[0];
              if (prev) {
                map[f.id] = prev.netWorth;
                return;
              }
            }

            // 2. 本地无数据时回退外部 API
            if (!f.code) {
              map[f.id] = null;
              return;
            }
            const base = new Date(f.netWorthDate + "T12:00:00Z");
            base.setUTCDate(base.getUTCDate() - 1);
            const prevDateStr = base.toISOString().slice(0, 10);
            const extRes = await fetch(
              `/api/fund-price-history?code=${f.code}&date=${prevDateStr}`,
            );
            if (!extRes.ok) {
              map[f.id] = null;
              return;
            }
            const data = await extRes.json();
            map[f.id] = data?.netWorth ?? null;
          } catch {
            map[f.id] = null;
          }
        }),
      );

      setYesterdayNetMap(map);
    };

    if (funds && funds.length > 0) {
      fetchYesterday();
    }
  }, [funds]);

  // 按分类分组
  const groupedFunds = funds.reduce(
    (groups, fund) => {
      const category = fund.category || "未分类";
      if (!groups[category]) {
        groups[category] = [];
      }
      groups[category].push(fund);
      return groups;
    },
    {} as Record<string, Fund[]>,
  );

  useEffect(() => {
    if (!fundsStats.size) return;
    setCollapsedCategories((current) => {
      const next = new Set(current);
      Object.entries(groupedFunds).forEach(([category, categoryFunds]) => {
        if (initializedCategories.current.has(category)) return;
        initializedCategories.current.add(category);
        if (categoryFunds.every((fund) => isFundLiquidated(fundsStats.get(fund.id)))) {
          next.add(category);
        }
      });
      return next;
    });
  }, [funds, fundsStats, isFundLiquidated]);

  // 先计算整个投资方向的总市值（所有基金的当前市值之和）
  const totalDirectionValue = funds.reduce((sum, fund) => {
    const stats = fundsStats.get(fund.id);
    if (stats) {
      const holdingProfit = (stats.holdingCost * stats.holdingProfitRate) / 100;
      return sum + stats.holdingCost + holdingProfit;
    }
    return sum;
  }, 0);

  const isStock = direction?.type === "STOCK";

  const columns = [
    {
      title: config.codeLabel,
      dataIndex: "code",
      key: "code",
      width: 90,
    },
    {
      title: config.nameLabel,
      dataIndex: "name",
      key: "name",
      width: 180,
      ellipsis: true,
      render: (text: string, record: Fund) => {
        const stats = fundsStats.get(record.id);
        const isLiquidated = isFundLiquidated(stats);
        return (
          <Flex align="center" gap="small" style={{ width: "100%" }}>
            <Text
              strong
              style={{
                maxWidth: record.remark || isLiquidated ? "120px" : "160px",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                display: "inline-block",
              }}
              title={text}
            >
              {text}
            </Text>
            {isLiquidated && (
              <Tag
                color="red"
                style={{
                  fontSize: 12,
                  flexShrink: 0,
                  fontWeight: 500,
                  margin: 0,
                }}
              >
                已清仓
              </Tag>
            )}
            {record.remark && (
              <Tooltip title={record.remark} placement="top">
                <Tag
                  color="blue"
                  style={{
                    fontSize: 12,
                    flexShrink: 0,
                    margin: 0,
                    cursor: "help",
                  }}
                >
                  有备注
                </Tag>
              </Tooltip>
            )}
          </Flex>
        );
      },
    },
    {
      title: (
        <Space>
          持仓收益率
          <Tooltip title="(当前市值 - 持仓成本) ÷ 持仓成本 × 100%，反映当前持仓的收益率">
            <QuestionCircleOutlined
              style={{ color: "#1890ff", cursor: "help", fontSize: 12 }}
            />
          </Tooltip>
        </Space>
      ),
      key: "holdingProfitRate",
      align: "right" as const,
      width: 110,
      render: (_: unknown, record: Fund) => {
        const stats = fundsStats.get(record.id);
        if (!stats?.holdingProfitRate && stats?.holdingProfitRate !== 0) {
          return "-";
        }
        const rate = stats.holdingProfitRate;
        const color = rate >= 0 ? "#cf1322" : "#3f8600"; // 正红负绿
        return (
          <span style={{ color }}>
            {rate >= 0 ? "+" : ""}
            {rate.toFixed(2)}%
          </span>
        );
      },
    },
    {
      title: (
        <Space>
          累计收益率
          <Tooltip title="累计总收益 ÷ 总投入 × 100%，包括持仓收益、卖出收益和分红">
            <QuestionCircleOutlined
              style={{ color: "#1890ff", cursor: "help", fontSize: 12 }}
            />
          </Tooltip>
        </Space>
      ),
      key: "totalProfitRate",
      align: "right" as const,
      width: 110,
      render: (_: unknown, record: Fund) => {
        const stats = fundsStats.get(record.id);
        if (!stats?.totalProfitRate && stats?.totalProfitRate !== 0) {
          return "-";
        }
        const rate = stats.totalProfitRate;
        const color = rate >= 0 ? "#cf1322" : "#3f8600"; // 正红负绿
        return (
          <span style={{ color }}>
            {rate >= 0 ? "+" : ""}
            {rate.toFixed(2)}%
          </span>
        );
      },
    },
    {
      title: (
        <Space>
          累计收益金额
          <Tooltip
            title={`持仓收益 + 卖出收益 + 分红的总和，反映该${config.assetLabel}的整体盈亏`}
          >
            <QuestionCircleOutlined
              style={{ color: "#1890ff", cursor: "help", fontSize: 12 }}
            />
          </Tooltip>
        </Space>
      ),
      key: "totalProfit",
      align: "right" as const,
      width: 120,
      render: (_: unknown, record: Fund) => {
        const stats = fundsStats.get(record.id);
        if (!stats?.totalProfit && stats?.totalProfit !== 0) {
          return "-";
        }
        const profit = stats.totalProfit;
        const color = profit >= 0 ? "#cf1322" : "#3f8600"; // 正红负绿
        return (
          <span style={{ color }}>
            {profit >= 0 ? "+" : ""}¥{profit.toLocaleString()}
          </span>
        );
      },
    },
    {
      title: "昨日收益",
      key: "yesterdayProfit",
      align: "right" as const,
      width: 130,
      render: (_: unknown, record: Fund) => {
        const stats = fundsStats.get(record.id);
        const yesterdayNet = yesterdayNetMap[record.id];
        const latest = record.latestNetWorth
          ? Number(record.latestNetWorth)
          : null;
        if (
          !stats ||
          stats.holdingShares === undefined ||
          stats.holdingShares === null
        )
          return "-";
        if (
          latest === null ||
          latest === undefined ||
          yesterdayNet === null ||
          yesterdayNet === undefined
        )
          return "-";
        const profit = stats.holdingShares * (latest - yesterdayNet);
        const color = profit >= 0 ? "#cf1322" : "#3f8600";
        return (
          <span style={{ color }}>
            {profit >= 0 ? "+" : ""}¥{profit.toLocaleString()}
          </span>
        );
      },
    },
    {
      title: "年化收益",
      key: "annualYield",
      align: "right" as const,
      width: 120,
      render: (_: unknown, record: Fund) => {
        const stats = fundsStats.get(record.id);
        if (
          !stats ||
          stats.totalProfitRate === undefined ||
          stats.totalProfitRate === null
        )
          return "-";
        const rate = stats.totalProfitRate; // % cumulative

        // prefer first BUY transaction as holding start, fallback to fund createdAt
        const firstBuy = record.transactions
          ?.filter((t: any) => t.type === "BUY")
          .sort(
            (a: any, b: any) =>
              new Date(a.date).getTime() - new Date(b.date).getTime(),
          )[0];

        const startDate = firstBuy
          ? new Date(firstBuy.date)
          : record.createdAt
            ? new Date(record.createdAt)
            : null;
        const now = new Date();
        const years = startDate
          ? Math.max(
              (now.getTime() - startDate.getTime()) /
                (1000 * 60 * 60 * 24 * 365),
              1 / 12,
            )
          : 1 / 12;

        const factor = 1 + rate / 100;
        if (factor <= 0) return "-"; // cannot compute CAGR when cumulative factor <= 0

        const annualized = (Math.pow(factor, 1 / years) - 1) * 100;
        const color = annualized >= 0 ? "#cf1322" : "#3f8600";
        return (
          <span style={{ color }}>
            {annualized >= 0 ? "+" : ""}
            {annualized.toFixed(2)}%
          </span>
        );
      },
    },
    {
      title: "待确认",
      key: "pending",
      align: "center" as const,
      width: 80,
      render: (_: unknown, record: Fund) => {
        const count = record._count?.pendingTransactions || 0;
        return count > 0 ? (
          <Tooltip
            title={`${count} 笔交易等待${isStock ? "成交" : "确认净值"}`}
          >
            <Badge count={count} size="small" offset={[5, 0]}>
              <ClockCircleOutlined style={{ color: "#faad14", fontSize: 16 }} />
            </Badge>
          </Tooltip>
        ) : (
          0
        );
      },
    },
    {
      title: "操作",
      key: "action",
      align: "center" as const,
      width: 140,
      fixed: "right" as const,
      render: (_: unknown, record: Fund) => (
        <Space>
          <Button
            type="link"
            icon={<LineChartOutlined />}
            onClick={() => {
              // 保存滚动位置
              const scrollKey = `scroll-position-${direction?.id}`;
              sessionStorage.setItem(scrollKey, window.scrollY.toString());
              router.push(`/funds/${record.id}`);
            }}
            size="small"
            title="详情"
          />
          <Button
            type="link"
            icon={<EditOutlined />}
            onClick={() => onOpenModal(record)}
            size="small"
            title="编辑"
          />
          <Button
            type="link"
            icon={<SwapOutlined />}
            onClick={() => onTransfer(record)}
            size="small"
            title="转移"
          />
          <Popconfirm
            title="确定要删除吗？"
            description={`删除后该${config.assetLabel}的所有交易记录也会被删除`}
            onConfirm={() => onDelete(record.id)}
            okText="确定"
            cancelText="取消"
          >
            <Button
              type="link"
              danger
              icon={<DeleteOutlined />}
              size="small"
              title="删除"
            />
          </Popconfirm>
        </Space>
      ),
    },
  ];

  const renderMobileFundCard = (fund: Fund) => {
    const stats = fundsStats.get(fund.id);
    return (
      <Card
        key={fund.id}
        size="small"
        style={{ marginBottom: 12 }}
        onClick={() => {
          // 保存滚动位置
          const scrollKey = `scroll-position-${direction?.id}`;
          sessionStorage.setItem(scrollKey, window.scrollY.toString());
          router.push(`/funds/${fund.id}`);
        }}
      >
        <div style={{ marginBottom: 8 }}>
          <Flex justify="space-between" align="flex-start">
            <div style={{ flex: 1 }}>
              <Flex align="center" gap="small" wrap="wrap">
                <Text strong style={{ fontSize: 14 }}>
                  {fund.name}
                </Text>
                {isFundLiquidated(stats) && (
                  <Tag
                    color="red"
                    style={{
                      fontSize: 11,
                      fontWeight: 500,
                      margin: 0,
                    }}
                  >
                    已清仓
                  </Tag>
                )}
                {fund.remark && (
                  <Tooltip title={fund.remark} placement="top">
                    <Tag
                      color="blue"
                      style={{
                        fontSize: 11,
                        margin: 0,
                        cursor: "help",
                      }}
                    >
                      有备注
                    </Tag>
                  </Tooltip>
                )}
              </Flex>
              <br />
              <Text type="secondary" style={{ fontSize: 12 }}>
                {fund.code}
              </Text>
            </div>
            <Space size="small">
              <Button
                type="text"
                size="small"
                icon={<EditOutlined />}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenModal(fund);
                }}
              />
              <Button
                type="text"
                size="small"
                icon={<SwapOutlined />}
                onClick={(e) => {
                  e.stopPropagation();
                  onTransfer(fund);
                }}
              />
              <Popconfirm
                title="确定要删除吗？"
                onConfirm={(e) => {
                  e?.stopPropagation();
                  onDelete(fund.id);
                }}
                onCancel={(e) => e?.stopPropagation()}
                okText="确定"
                cancelText="取消"
              >
                <Button
                  type="text"
                  size="small"
                  danger
                  icon={<DeleteOutlined />}
                  onClick={(e) => e.stopPropagation()}
                />
              </Popconfirm>
            </Space>
          </Flex>
        </div>
        <Row gutter={[8, 8]}>
          <Col span={12}>
            <div style={{ fontSize: 12, color: "#999" }}>持仓成本</div>
            <div style={{ fontSize: 14, fontWeight: 500, color: "#1890ff" }}>
              ¥{stats?.holdingCost?.toLocaleString() || "-"}
            </div>
          </Col>
          <Col span={12}>
            <div style={{ fontSize: 12, color: "#999" }}>
              {isStock ? "持仓股数" : "持仓份额"}
            </div>
            <div style={{ fontSize: 14, fontWeight: 500 }}>
              {stats?.holdingShares?.toLocaleString() || "-"}
            </div>
          </Col>
          <Col span={12}>
            <div style={{ fontSize: 12, color: "#999" }}>昨日收益</div>
            <div style={{ fontSize: 14 }}>
              {(() => {
                const yesterdayNet = yesterdayNetMap[fund.id];
                const latest = fund.latestNetWorth
                  ? Number(fund.latestNetWorth)
                  : null;
                if (
                  !stats ||
                  stats.holdingShares === undefined ||
                  stats.holdingShares === null
                )
                  return "-";
                if (
                  latest === null ||
                  latest === undefined ||
                  yesterdayNet === null ||
                  yesterdayNet === undefined
                )
                  return "-";
                const raw = stats.holdingShares * (latest - yesterdayNet);
                // 已清仓或份额极小时避免显示 "+¥-0"
                const p = Math.abs(raw) < 0.005 ? 0 : raw;
                return (
                  <span style={{ color: p >= 0 ? "#cf1322" : "#3f8600" }}>
                    {p >= 0 ? "+" : ""}¥{p.toLocaleString()}
                  </span>
                );
              })()}
            </div>
          </Col>
          <Col span={12}>
            <div style={{ fontSize: 12, color: "#999" }}>待确认</div>
            <div style={{ fontSize: 14 }}>
              {fund._count?.pendingTransactions ? (
                <Space>
                  <ClockCircleOutlined style={{ color: "#faad14" }} />
                  <Text type="warning">{fund._count.pendingTransactions}</Text>
                </Space>
              ) : (
                "0"
              )}
            </div>
          </Col>
          <Col span={12}>
            <div style={{ fontSize: 12, color: "#999" }}>年化收益</div>
            <div style={{ fontSize: 14 }}>
              {(() => {
                if (
                  !stats ||
                  stats.totalProfitRate === undefined ||
                  stats.totalProfitRate === null
                )
                  return "-";
                const rate = stats.totalProfitRate;
                // prefer first BUY transaction as holding start, fallback to fund createdAt
                const firstBuy = fund.transactions
                  ?.filter((t: any) => t.type === "BUY")
                  .sort(
                    (a: any, b: any) =>
                      new Date(a.date).getTime() - new Date(b.date).getTime(),
                  )[0];

                const startDate = firstBuy
                  ? new Date(firstBuy.date)
                  : fund.createdAt
                    ? new Date(fund.createdAt)
                    : null;
                const now = new Date();
                const years = startDate
                  ? Math.max(
                      (now.getTime() - startDate.getTime()) /
                        (1000 * 60 * 60 * 24 * 365),
                      1 / 12,
                    )
                  : 1 / 12;

                const factor = 1 + rate / 100;
                if (factor <= 0) return "-";
                const annualized = (Math.pow(factor, 1 / years) - 1) * 100;
                return (
                  <span
                    style={{ color: annualized >= 0 ? "#cf1322" : "#3f8600" }}
                  >
                    {annualized >= 0 ? "+" : ""}
                    {annualized.toFixed(2)}%
                  </span>
                );
              })()}
            </div>
          </Col>
          <Col span={12}>
            <div style={{ fontSize: 12, color: "#999" }}>累计收益</div>
            <div
              style={{
                fontSize: 14,
                fontWeight: 600,
                color: stats?.totalProfit >= 0 ? "#cf1322" : "#3f8600",
              }}
            >
              {stats?.totalProfit !== undefined && stats?.totalProfit !== null
                ? `${stats.totalProfit >= 0 ? "+" : ""}¥${stats.totalProfit.toLocaleString()}`
                : "-"}
            </div>
          </Col>
        </Row>
      </Card>
    );
  };

  return (
    <>
      {Object.entries(groupedFunds)
        .sort(([catA], [catB]) => {
          const targetA =
            categoryTargets.find((t) => t.categoryName === catA)
              ?.targetPercent || 0;
          const targetB =
            categoryTargets.find((t) => t.categoryName === catB)
              ?.targetPercent || 0;
          return targetB - targetA;
        })
        .map(([category, fundsInCategory]) => {
          // 按照基金的投入成本从高到低排序
          const categoryFunds = [...fundsInCategory].sort((a, b) => {
            const costA = fundsStats.get(a.id)?.holdingCost || 0;
            const costB = fundsStats.get(b.id)?.holdingCost || 0;
            return costB - costA;
          });

          // 计算该分类下所有基金的持仓成本总和（已投入）
          const categoryHoldingCost = categoryFunds.reduce((sum, fund) => {
            const stats = fundsStats.get(fund.id);
            return sum + (stats?.holdingCost || 0);
          }, 0);

          // 计算该分类下所有基金的当前市值总和（持仓成本 + 持仓收益）
          const categoryCurrentValue = categoryFunds.reduce((sum, fund) => {
            const stats = fundsStats.get(fund.id);
            if (stats) {
              const holdingProfit =
                (stats.holdingCost * stats.holdingProfitRate) / 100;
              return sum + stats.holdingCost + holdingProfit;
            }
            return sum;
          }, 0);

          const categoryTarget = categoryTargets.find(
            (t) => t.categoryName === category,
          );
          const isStopInvesting = categoryTarget != null && Number(categoryTarget.targetPercent) === 0;
          const targetPercent = categoryTarget?.targetPercent || 0;
          const targetAmount =
            targetPercent > 0 && direction?.expectedAmount
              ? (Number(direction.expectedAmount) * targetPercent) / 100
              : 0;
          const progress =
            targetAmount > 0
              ? (categoryHoldingCost / Number(targetAmount)) * 100
              : 0;

          const actualPositionPercent =
            totalDirectionValue > 0
              ? (categoryCurrentValue / totalDirectionValue) * 100
              : 0;
          const isCollapsed = collapsedCategories.has(category);

          return (
            <Card
              key={category}
              id={`category-${encodeURIComponent(category)}`}
              title={
                <Flex
                  justify="space-between"
                  align={isMobile ? "flex-start" : "center"}
                  vertical={isMobile}
                  gap={isMobile ? 8 : 0}
                >
                  <Space wrap>
                    <Tag color="blue">{category}</Tag>
                    <Text type="secondary">
                      {categoryFunds.length} 只{config.assetLabel}
                    </Text>
                    <Button
                      type="text"
                      size="small"
                      icon={isCollapsed ? <RightOutlined /> : <DownOutlined />}
                      aria-label={isCollapsed ? "展开分类" : "折叠分类"}
                      onClick={(event) => {
                        event.stopPropagation();
                        setCollapsedCategories((current) => {
                          const next = new Set(current);
                          if (next.has(category)) next.delete(category);
                          else next.add(category);
                          return next;
                        });
                      }}
                    />
                    {categoryAlerts.has(category) && (
                      <Tooltip
                        title={
                          <div>
                            {Array.from(
                              new Map(
                                // filter out "days" alerts for stock directions
                                (categoryAlerts.get(category) || [])
                                  .filter(
                                    (a) => !(isStock && a.reason === "days"),
                                  )
                                  .map((alert) => [alert.fundId, alert]),
                              ).values(),
                            ).map((alert) => (
                              <div
                                key={`${alert.fundId}-${alert.reason}`}
                                style={{ marginBottom: 4 }}
                              >
                                {alert.reason === "days" &&
                                alert.fundId === 0 ? (
                                  <div>
                                    <strong>{alert.fundName}</strong>{" "}
                                    分类距离上次买入已超过
                                    {alert.daysSinceLastBuy}天
                                  </div>
                                ) : (
                                  <>
                                    <strong>{alert.fundName}</strong>:
                                    {alert.reason === "days" && (
                                      <span>
                                        {" "}
                                        距离上次买入已超过
                                        {alert.daysSinceLastBuy}天
                                      </span>
                                    )}
                                    {alert.reason === "price" && (
                                      <span>
                                        {" "}
                                        {config.priceLabel}相比上次买入下跌
                                        {alert.priceDropPercent?.toFixed(2)}%
                                      </span>
                                    )}
                                  </>
                                )}
                              </div>
                            ))}
                          </div>
                        }
                      >
                        <Tag
                          color="orange"
                          icon={<ExclamationCircleOutlined />}
                          style={{ cursor: "help" }}
                        >
                          {(() => {
                            const visibleAlerts = (
                              categoryAlerts.get(category) || []
                            ).filter((a) => !(isStock && a.reason === "days"));
                            const fundAlerts = visibleAlerts.filter(
                              (a) => a.fundId !== 0,
                            );
                            const categoryAlert = visibleAlerts.find(
                              (a) => a.fundId === 0 && a.reason === "days",
                            );

                            if (fundAlerts.length > 0 && categoryAlert) {
                              return `有${fundAlerts.length}只${config.assetLabel}需要关注，分类超过30天未买入`;
                            } else if (fundAlerts.length > 0) {
                              return `有${fundAlerts.length}只${config.assetLabel}需要关注`;
                            } else if (categoryAlert) {
                              return "分类超过30天未买入";
                            }
                            return "需要关注";
                          })()}
                        </Tag>
                      </Tooltip>
                    )}
                    {categoryPositionAlerts.has(category) && (
                      <Tooltip
                        title={
                          <div>
                            <div style={{ marginBottom: 4 }}>
                              <strong>仓位超标提醒</strong>
                            </div>
                            <div>
                              当前投入: ¥
                              {categoryPositionAlerts
                                .get(category)!
                                .currentValue.toLocaleString()}
                            </div>
                            <div>
                              目标仓位: ¥
                              {categoryPositionAlerts
                                .get(category)!
                                .targetAmount.toLocaleString()}
                            </div>
                            <div>
                              超标:{" "}
                              {categoryPositionAlerts
                                .get(category)!
                                .excessPercent.toFixed(2)}
                              %
                            </div>
                            <div
                              style={{
                                marginTop: 8,
                                fontSize: 12,
                                color: "#999",
                              }}
                            >
                              建议进行仓位平衡，避免仓位过大
                            </div>
                          </div>
                        }
                      >
                        <Tag
                          color="red"
                          icon={<ExclamationCircleOutlined />}
                          style={{ cursor: "help" }}
                        >
                          仓位超标
                        </Tag>
                      </Tooltip>
                    )}
                    {isStopInvesting && (
                      <Tooltip title="目标比例为 0%，停止继续投入；历史持仓仍保留并继续统计">
                        <Tag color="default">停止投入</Tag>
                      </Tooltip>
                    )}
                  </Space>
                  <Space wrap>
                    {targetAmount > 0 ? (
                      <>
                        <Text
                          type="secondary"
                          style={{ fontSize: isMobile ? 12 : 14 }}
                        >
                          {isMobile ? "已投入" : "已投入"}: ¥
                          {categoryHoldingCost.toLocaleString()}
                          {!isMobile &&
                            ` / 目标: ¥${Number(
                              targetAmount,
                            ).toLocaleString()}${
                              targetPercent > 0
                                ? ` (${Number(targetPercent).toFixed(1)}%)`
                                : ""
                            }`}
                        </Text>
                        <Tag color={progress >= 100 ? "success" : "processing"}>
                          {progress.toFixed(1)}%
                        </Tag>
                        <Text
                          type="secondary"
                          style={{ fontSize: isMobile ? 12 : 14 }}
                        >
                          {isMobile ? "当前市值" : "当前市值"}: ¥
                          {categoryCurrentValue.toLocaleString()}
                          {!isMobile &&
                            `（占当前方向市值 ${actualPositionPercent.toFixed(1)}%，仅供参考）`}
                        </Text>
                        {isMobile && (
                          <Text type="secondary" style={{ fontSize: 12 }}>
                            占当前方向市值: {actualPositionPercent.toFixed(1)}%
                          </Text>
                        )}
                      </>
                    ) : (
                      <>
                        {isStopInvesting && (
                          <Text type="secondary" style={{ fontSize: isMobile ? 12 : 14 }}>
                            目标 0% · 停止投入，保留历史持仓
                          </Text>
                        )}
                        <Text type="secondary">
                          已投入: ¥{categoryHoldingCost.toLocaleString()}
                        </Text>
                        <Text type="secondary">
                          当前市值: ¥{categoryCurrentValue.toLocaleString()}
                        </Text>
                        <Text type="secondary">
                          占当前方向市值: {actualPositionPercent.toFixed(1)}%
                        </Text>
                      </>
                    )}
                    <Button
                      size="small"
                      type="link"
                      onClick={() => onOpenTargetModal(category, categoryTarget)}
                    >
                      设置目标
                    </Button>
                  </Space>
                </Flex>
              }
              headStyle={{
                paddingTop: isMobile ? 18 : 12,
                paddingBottom: 12,
                paddingLeft: isMobile ? 16 : 20,
                paddingRight: isMobile ? 16 : 20,
              }}
              bodyStyle={{
                paddingTop: isMobile ? 14 : 12,
                paddingLeft: isMobile ? 16 : 20,
                paddingRight: isMobile ? 16 : 20,
              }}
              style={{ marginBottom: isMobile ? 12 : 16 }}
            >
              {!isCollapsed && (isMobile ? (
                // 移动端：卡片列表
                (() => {
                  // 已清仓基金默认收起，避免手机上长列表都是 0 持仓卡片
                  const activeFunds = categoryFunds.filter((fund) => !isFundLiquidated(fundsStats.get(fund.id)));
                  const liquidatedFunds = categoryFunds.filter((fund) => isFundLiquidated(fundsStats.get(fund.id)));
                  const showLiquidated = expandedLiquidated.has(category) || activeFunds.length === 0;
                  return (
                    <div>
                      {activeFunds.map((fund) => renderMobileFundCard(fund))}
                      {liquidatedFunds.length > 0 && activeFunds.length > 0 && (
                        <Button
                          block
                          type="dashed"
                          onClick={() => setExpandedLiquidated((current) => {
                            const next = new Set(current);
                            if (next.has(category)) next.delete(category);
                            else next.add(category);
                            return next;
                          })}
                          style={{ marginBottom: showLiquidated ? 12 : 0 }}
                        >
                          {showLiquidated ? "收起" : "展开"}已清仓 {liquidatedFunds.length} 只
                        </Button>
                      )}
                      {showLiquidated && liquidatedFunds.map((fund) => renderMobileFundCard(fund))}
                    </div>
                  );
                })()
              ) : (
                // 桌面端：表格
                <Table
                  columns={columns}
                  dataSource={categoryFunds}
                  loading={loading}
                  rowKey="id"
                  pagination={false}
                  scroll={{ x: 886 }}
                  size="small"
                />
              ))}
            </Card>
          );
        })}

      {funds.length === 0 && !loading && (
        <Card>
          <Flex
            vertical
            align="center"
            justify="center"
            style={{ padding: "40px 0" }}
          >
            <FundOutlined style={{ fontSize: 64, color: "#d9d9d9" }} />
            <Text type="secondary" style={{ marginTop: 16 }}>
              还没有添加{config.assetLabel}，点击&ldquo;新建{config.assetLabel}
              &rdquo;开始
            </Text>
          </Flex>
        </Card>
      )}
    </>
  );
}
