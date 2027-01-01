import {
  Modal,
  Form,
  Input,
  InputNumber,
  Select,
  Button,
  Flex,
  Radio,
  Row,
  Col,
  Checkbox,
} from "antd";
import { FormInstance } from "antd/es/form";
import { useEffect, useMemo, useState } from "react";
import { suggestValuationIndex } from "@/lib/index-valuation";
import { Fund } from "@/types/investment-direction-detail";
import { useInvestmentConfig } from "@/hooks/use-investment-config";

const { TextArea } = Input;

interface FundModalProps {
  open: boolean;
  editingFund: Fund | null;
  categoryOptions: { label: string; value: string }[];
  categorySearchValue: string;
  onCancel: () => void;
  onFinish: (values: any) => void;
  onSearchCategory: (value: string) => void;
  onCategorySelect: (value: string) => void;
  onCategoryClear: () => void;
  form: FormInstance;
  onKeyDown: (e: React.KeyboardEvent) => void;
  onBlur: () => void;
  directionType?: "FUND" | "STOCK";
}

export default function FundModal({
  open,
  editingFund,
  categoryOptions,
  categorySearchValue,
  onCancel,
  onFinish,
  onSearchCategory,
  onCategorySelect,
  onCategoryClear,
  form,
  onKeyDown,
  onBlur,
  directionType = "FUND",
}: FundModalProps) {
  const { assetLabel, codeLabel, nameLabel, confirmDaysDefault, isStock } =
    useInvestmentConfig(directionType);
  const [indices, setIndices] = useState<Array<{ indexCode: string; name: string; metric: string; percentile: number | null; date: string }>>([]);
  const fundName = Form.useWatch("name", form) as string | undefined;
  const valuationIndexCode = Form.useWatch("valuationIndexCode", form) as string | null | undefined;
  const valuationIndexAuto = Form.useWatch("valuationIndexAuto", form) as boolean | undefined;

  useEffect(() => {
    if (!open || isStock || indices.length > 0) return;
    fetch("/api/index-valuations", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => { if (data?.indices) setIndices(data.indices); })
      .catch(() => undefined);
  }, [open, isStock, indices.length]);

  const trackingIndexName = editingFund?.trackingIndexName ?? null;
  const suggestion = useMemo(() => {
    // 已有跟踪标的时以自动匹配为准，不再按名称猜
    if (!fundName || valuationIndexCode || editingFund?.trackingIndexName) return null;
    const code = suggestValuationIndex(fundName, indices);
    return indices.find((item) => item.indexCode === code) ?? null;
  }, [fundName, valuationIndexCode, indices, editingFund?.trackingIndexName]);

  return (
    <Modal
      title={editingFund ? `编辑${assetLabel}` : `新建${assetLabel}`}
      open={open}
      onCancel={onCancel}
      footer={null}
      width={600}
      style={{ maxWidth: "calc(100% - 32px)" }}
    >
      <Form
        form={form}
        layout="vertical"
        onFinish={onFinish}
        style={{ marginTop: 24 }}
      >
        <Row gutter={16}>
          <Col xs={24} sm={12}>
            <Form.Item
              label={codeLabel}
              name="code"
              rules={[{ required: true, message: `请输入${assetLabel}代码` }]}
            >
              <Input
                placeholder={
                  isStock
                    ? "如：sh600519 或 sz000001"
                    : "如：000001 或 sh600519"
                }
                size="large"
              />
            </Form.Item>
          </Col>
          <Col xs={24} sm={12}>
            <Form.Item
              label="分类标识"
              name="category"
              tooltip="用于分组展示，如：标普、纳指、沪深300等"
            >
              <Select
                placeholder="选择或输入分类"
                size="large"
                showSearch
                allowClear
                options={categoryOptions}
                onSearch={onSearchCategory}
                onBlur={onBlur}
                onKeyDown={onKeyDown}
                filterOption={(input, option) => {
                  if (!option?.value) return false;
                  return (option.value as string)
                    .toLowerCase()
                    .includes(input.toLowerCase());
                }}
                notFoundContent={
                  categorySearchValue ? (
                    <div style={{ padding: "8px 0", textAlign: "center" }}>
                      <span style={{ color: "#999", fontSize: 12 }}>
                        按回车创建新分类 &quot;{categorySearchValue}&quot;
                      </span>
                    </div>
                  ) : null
                }
                onSelect={onCategorySelect}
                onClear={onCategoryClear}
              />
            </Form.Item>
          </Col>
        </Row>

        {!isStock && (
          <Form.Item
            label="投资策略类型"
            name="strategyType"
            initialValue="CORE"
            tooltip="核心资产长期持有；高风险趋势资产启用均线、回撤和分批减仓信号。"
          >
            <Select size="large" options={[
              { value: "CORE", label: "长期核心资产" },
              { value: "TREND", label: "高风险趋势资产" },
            ]} />
          </Form.Item>
        )}

        {!isStock && (
          <Form.Item
            label="估值指数"
            name="valuationIndexCode"
            normalize={(value) => value ?? null}
            tooltip="关联后按该指数的 PE/PB 历史百分位调节买卖节奏：低估加码、高估暂停常规买入、极高时分批减仓。主动基金、债基等不跟踪指数的基金不用关联。"
            extra={valuationIndexAuto ? (
              <span>保存后按{trackingIndexName ? `跟踪标的「${trackingIndexName}」` : "跟踪标的"}重新自动匹配</span>
            ) : editingFund && (valuationIndexCode ?? null) !== (editingFund.valuationIndexCode ?? null) ? (
              <span>保存后记为手动设置，同步基金资料时不再自动更改</span>
            ) : editingFund?.valuationIndexSource === "AUTO" ? (
              <span>已按跟踪标的「{trackingIndexName}」自动关联</span>
            ) : editingFund?.valuationIndexSource === "MANUAL" ? (
              <span>
                手动设置{trackingIndexName ? `（跟踪标的：${trackingIndexName}）` : ""}{" "}
                <Button type="link" size="small" style={{ padding: 0 }} onClick={() => form.setFieldValue("valuationIndexAuto", true)}>恢复自动匹配</Button>
              </span>
            ) : trackingIndexName ? (
              <span>跟踪标的「{trackingIndexName}」暂无对应的估值数据，可手动选择或保持不关联</span>
            ) : suggestion ? (
              <span>
                按基金名称推荐：{suggestion.name}{" "}
                <Button type="link" size="small" style={{ padding: 0 }} onClick={() => form.setFieldValue("valuationIndexCode", suggestion.indexCode)}>使用</Button>
              </span>
            ) : indices.length === 0 ? "暂无估值数据，可先在策略中枢同步指数估值" : editingFund ? "基金资料中没有跟踪标的（多为主动或债券基金），一般不用关联" : "保存并同步基金资料后，指数基金会按跟踪标的自动关联"}
          >
            <Select
              onChange={() => form.setFieldValue("valuationIndexAuto", false)}
              size="large"
              allowClear
              showSearch
              placeholder="不关联"
              optionFilterProp="label"
              options={indices.map((item) => ({
                value: item.indexCode,
                label: `${item.name}${item.percentile === null ? "" : ` · ${item.metric} 百分位 ${item.percentile.toFixed(0)}%`}`,
              }))}
            />
          </Form.Item>
        )}
        {!isStock && (
          <Form.Item name="valuationIndexAuto" valuePropName="checked" hidden>
            <Checkbox />
          </Form.Item>
        )}

        {/* 对于新增股票（isStock && !editingFund）不显示确认天数与费率字段 */}
        {!(isStock && !editingFund) && (
          <Row gutter={16}>
            <Col xs={24} sm={8}>
              <Form.Item
                label="确认天数"
                name="confirmDays"
                initialValue={confirmDaysDefault}
                tooltip={
                  isStock
                    ? `${assetLabel}通常成交即确认，设为0`
                    : "交易确认所需工作日"
                }
              >
                <Select size="large">
                  {isStock && (
                    <Select.Option value={0}>T+0 (即时)</Select.Option>
                  )}
                  <Select.Option value={1}>T+1 (境内)</Select.Option>
                  <Select.Option value={2}>T+2 (QDII)</Select.Option>
                </Select>
              </Form.Item>
            </Col>
            <Col xs={24} sm={8}>
              <Form.Item label="止盈启动收益率 (%)" name="takeProfitTrigger" initialValue={8}>
                <InputNumber<number> min={0} max={100} precision={2} step={0.5} addonAfter="%" style={{ width: "100%" }} size="large" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={8}>
              <Form.Item label="高点回撤比例 (%)" name="takeProfitDrawdown" initialValue={3} tooltip="达到止盈启动收益率后，从历史高点回撤达到该比例时提醒">
                <InputNumber<number> min={0} max={100} precision={2} step={0.5} addonAfter="%" style={{ width: "100%" }} size="large" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={8}>
              <Form.Item label="建议卖出仓位 (%)" name="takeProfitSellPercent" initialValue={50}>
                <InputNumber<number> min={0} max={100} precision={2} step={5} addonAfter="%" style={{ width: "100%" }} size="large" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={8}>
              <Form.Item
                label="涨跌预警比例 (%)"
                name="alertThreshold"
                initialValue={5}
                tooltip="当前净值相对最近一次买入净值达到该比例时提醒"
              >
                <InputNumber<number>
                  min={0}
                  max={100}
                  precision={2}
                  step={0.5}
                  addonAfter="%"
                  style={{ width: "100%" }}
                  size="large"
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={8}>
              <Form.Item
                label="买入费率 (%)"
                name="defaultBuyFee"
                initialValue={isStock ? 0 : 0.15}
                tooltip={
                  isStock
                    ? `${assetLabel}交易将使用系统费率设置`
                    : "预估买入费率"
                }
              >
                <InputNumber<number>
                  min={0}
                  max={100}
                  precision={4}
                  step={0.01}
                  addonAfter="%"
                  style={{ width: "100%" }}
                  size="large"
                  disabled={isStock}
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={8}>
              <Form.Item
                label="卖出费率 (%)"
                name="defaultSellFee"
                initialValue={isStock ? 0 : 0.5}
                tooltip={
                  isStock
                    ? `${assetLabel}交易将使用系统费率设置`
                    : "预估卖出费率"
                }
              >
                <InputNumber<number>
                  min={0}
                  max={100}
                  precision={4}
                  step={0.01}
                  addonAfter="%"
                  style={{ width: "100%" }}
                  size="large"
                  disabled={isStock}
                />
              </Form.Item>
            </Col>
            {!isStock && (
              <Col xs={24} sm={16}>
                <Form.Item
                  label="分红方式"
                  name="dividendReinvest"
                  initialValue={false}
                  tooltip="自动识别分红后按此方式生成待确认记录"
                >
                  <Radio.Group
                    optionType="button"
                    buttonStyle="solid"
                    style={{ display: "flex", width: "100%" }}
                  >
                    <Radio.Button
                      value={false}
                      style={{ flex: 1, textAlign: "center" }}
                    >
                      现金分红
                    </Radio.Button>
                    <Radio.Button
                      value={true}
                      style={{ flex: 1, textAlign: "center" }}
                    >
                      红利再投
                    </Radio.Button>
                  </Radio.Group>
                </Form.Item>
              </Col>
            )}
          </Row>
        )}

        <Form.Item
          label={nameLabel}
          name="name"
          rules={[{ required: true, message: `请输入${assetLabel}名称` }]}
        >
          <Input
            placeholder={
              isStock
                ? "如：贵州茅台 或 腾讯控股"
                : "如：华夏上证50ETF 或 贵州茅台"
            }
            size="large"
          />
        </Form.Item>

        <Form.Item
          label="备注"
          name="remark"
          tooltip={
            isStock ? "记录投资理由、持仓策略等" : "记录限购、换购等特殊情况"
          }
        >
          <TextArea
            placeholder={
              isStock
                ? "如：该股属于XX板块，长期持有"
                : "如：该基金QDII限购，改买XXX基金"
            }
            rows={3}
          />
        </Form.Item>

        <Form.Item style={{ marginBottom: 0, marginTop: 24 }}>
          <Flex justify="flex-end" gap="small">
            <Button onClick={onCancel}>取消</Button>
            <Button type="primary" htmlType="submit">
              {editingFund ? "更新" : "创建"}
            </Button>
          </Flex>
        </Form.Item>
      </Form>
    </Modal>
  );
}
