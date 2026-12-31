"use client";

import { useState, useEffect } from "react";
import {
  Card,
  Calendar,
  message,
  Typography,
  Tag,
  Badge,
  Space,
  Table,
  Button,
  Modal,
  Form,
  InputNumber,
  Input,
  Select,
  Row,
  Col,
} from "antd";
import type { Dayjs } from "dayjs";
import dayjs from "dayjs";
import { VALUATION_PROVIDERS } from "@/lib/index-valuation";
import {
  CalendarOutlined,
  InfoCircleOutlined,
  AimOutlined,
  PlusOutlined,
  EditOutlined,
} from "@ant-design/icons";

const { Title, Text } = Typography;

interface Holiday {
  id: number;
  date: string;
  type: "HOLIDAY" | "WORKDAY";
  remark: string | null;
}

interface AnnualProfitTarget {
  id: number;
  year: number;
  targetAmount: number;
  actualAmount: number | null;
}

export default function SettingsPage() {
  const [holidays, setHolidays] = useState<Map<string, Holiday>>(new Map());
  const [currentYear, setCurrentYear] = useState(dayjs().year());
  const [isMobile, setIsMobile] = useState(false);

  // Annual Targets State
  const [annualTargets, setAnnualTargets] = useState<AnnualProfitTarget[]>([]);
  const [isModalVisible, setIsModalVisible] = useState(false);
  const [form] = Form.useForm();
  const [editingTarget, setEditingTarget] = useState<AnnualProfitTarget | null>(
    null,
  );

  const [systemSettings, setSystemSettings] = useState({
    stock_commission_rate: "0.1154",
    fund_commission_rate: "0.1",
    transfer_fee_rate: "0.01",
    stamp_duty_rate: "0.5",
    ai_provider: "gemini",
    ai_chatgpt_key: "",
    ai_chatgpt_base_url: "https://api.openai.com/v1",
    ai_chatgpt_model: "gpt-4o-mini",
    ai_claude_key: "",
    ai_claude_base_url: "https://api.anthropic.com",
    ai_claude_model: "claude-3-5-haiku-latest",
    ai_gemini_key: "",
    ai_gemini_base_url: "https://generativelanguage.googleapis.com",
    ai_gemini_model: "gemini-2.0-flash",
    valuation_provider: "DANJUAN",
  });

  // 加载节假日配置
  const loadHolidays = async (year: number) => {
    try {
      const response = await fetch(`/api/holidays?year=${year}`);
      const data = await response.json();

      const map = new Map<string, Holiday>();
      if (Array.isArray(data)) {
        data.forEach((h: any) => {
          // 接口返回北京时间日期 day，避免浏览器时区不同导致错位
          const dateStr = h.day ?? dayjs(h.date).format("YYYY-MM-DD");
          map.set(dateStr, { ...h, date: dateStr });
        });
      }
      setHolidays(map);
    } catch (error) {
      console.error("加载节假日配置失败:", error);
      message.error("加载节假日配置失败");
    }
  };

  const loadSystemSettings = async () => {
    try {
      const response = await fetch("/api/settings/system");
      const data = await response.json();
      setSystemSettings((prev) => ({ ...prev, ...data }));
    } catch (e) {
      console.error("加载系统设置失败:", e);
    }
  };

  // 加载年度目标
  const loadAnnualTargets = async () => {
    try {
      const response = await fetch("/api/settings/annual-targets");
      const data = await response.json();
      if (Array.isArray(data)) {
        setAnnualTargets(data);
      }
    } catch (error) {
      console.error("加载年度目标失败:", error);
      message.error("加载年度目标失败");
    }
  };

  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < 768);
    checkMobile();
    window.addEventListener("resize", checkMobile);
    return () => window.removeEventListener("resize", checkMobile);
  }, []);

  useEffect(() => {
    loadHolidays(currentYear);
    loadAnnualTargets();
    loadSystemSettings();
  }, [currentYear]);

  // 处理日期点击
  const onSelect = async (date: Dayjs, info?: { source: string }) => {
    // 切换月份/年份时 Calendar 也会触发 onSelect，只有真正点击日期才修改配置
    if (info && info.source !== "date") return;
    const dateStr = date.format("YYYY-MM-DD");
    const currentConfig = holidays.get(dateStr);
    // 判断是否为周末（周六=6, 周日=0）
    const isWeekend = date.day() === 0 || date.day() === 6;

    let nextType: "HOLIDAY" | null = null;
    let method = "POST";

    if (currentConfig) {
      // 如果当前已有配置，点击则是取消配置（恢复默认）
      method = "DELETE";
    } else if (isWeekend) {
      // 交易所周末不开市，调休上班日也不开市，周末无需设置
      message.info("周末本来就不是交易日；调休上班日交易所也不开市，无需设置");
      return;
    } else {
      // 工作日默认开市 -> 设置为休市日
      nextType = "HOLIDAY";
    }

    try {
      if (method === "POST" && nextType) {
        const res = await fetch("/api/holidays", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            date: dateStr,
            type: nextType,
            remark: "节假日",
          }),
        });
        if (res.ok) {
          message.success("已设置为休市日");
          loadHolidays(date.year());
        } else {
          message.error("设置失败");
        }
      } else {
        const res = await fetch(`/api/holidays?date=${dateStr}`, {
          method: "DELETE",
        });
        if (res.ok) {
          message.success("已恢复默认设置");
          loadHolidays(date.year());
        } else {
          message.error("恢复默认失败");
        }
      }
    } catch (error) {
      console.error("操作失败:", error);
      message.error("操作失败");
    }
  };

  // 自定义日期单元格内容
  const dateCellRender = (value: Dayjs) => {
    const dateStr = value.format("YYYY-MM-DD");
    const config = holidays.get(dateStr);

    // 如果有配置，显示标签
    if (config) {
      if (config.type === "HOLIDAY") {
        return <Tag color="error">休</Tag>;
      } else if (config.type === "WORKDAY") {
        return <Tag color="processing">班</Tag>;
      }
    }

    return null;
  };

  // 年度目标操作
  const showModal = (target?: AnnualProfitTarget) => {
    setEditingTarget(target || null);
    if (target) {
      form.setFieldsValue({
        year: target.year,
        targetAmount: target.targetAmount,
      });
    } else {
      form.setFieldsValue({
        year: dayjs().year(),
        targetAmount: 0,
      });
    }
    setIsModalVisible(true);
  };

  const handleCancel = () => {
    setIsModalVisible(false);
    form.resetFields();
    setEditingTarget(null);
  };

  const handleSaveSettings = async () => {
    try {
      const res = await fetch("/api/settings/system", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(systemSettings),
      });
      if (res.ok) message.success("系统设置已保存");
    } catch {
      message.error("保存失败");
    }
  };


  const handleSaveTarget = async () => {
    try {
      const values = await form.validateFields();
      const res = await fetch("/api/settings/annual-targets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });

      if (res.ok) {
        message.success("保存成功");
        setIsModalVisible(false);
        form.resetFields();
        loadAnnualTargets();
      } else {
        message.error("保存失败");
      }
    } catch (error) {
      console.error("保存失败:", error);
    }
  };

  const targetColumns = [
    {
      title: "年份",
      dataIndex: "year",
      key: "year",
      render: (text: number) => <Tag color="blue">{text}年</Tag>,
    },
    {
      title: "目标盈利金额",
      dataIndex: "targetAmount",
      key: "targetAmount",
      render: (amount: string | number) => (
        <Text strong>
          ¥{" "}
          {Number(amount).toLocaleString(undefined, {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}
        </Text>
      ),
    },
    {
      title: "实际盈利金额",
      dataIndex: "actualAmount",
      key: "actualAmount",
      render: (amount: string | number | null) => (
        <Text type={amount && Number(amount) < 0 ? "danger" : "success"} strong>
          {amount !== null
            ? `¥ ${Number(amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
            : "-"}
        </Text>
      ),
    },
    {
      title: "操作",
      key: "action",
      render: (_: any, record: AnnualProfitTarget) => (
        <Button
          type="link"
          icon={<EditOutlined />}
          onClick={() => showModal(record)}
        >
          编辑
        </Button>
      ),
    },
  ];

  return (
    <div className="page-shell" style={{ padding: "24px", minHeight: "100vh", background: "#f5f5f5" }}>
      <div style={{ maxWidth: 1200, margin: "0 auto" }}>
        <Title level={2} style={{ marginBottom: 24 }}>
          系统设置
        </Title>

        <Row gutter={[24, 24]}>
          <Col xs={24} lg={12}>
            <Card
              title={
                <>
                  <CalendarOutlined /> 节假日配置
                </>
              }
              extra={
                <Space>
                  <InfoCircleOutlined style={{ color: "#1890ff" }} />
                  <Text type="secondary">点击工作日标记休市</Text>
                </Space>
              }
            >
              <div
                style={{
                  marginBottom: 16,
                  display: "flex",
                  justifyContent: "center",
                }}
              >
                <Space size="middle" wrap>
                  <Badge color="red" text="休市（法定节假日的工作日）" />
                  <Badge status="default" text="周末默认休市，调休上班日交易所也不开市" />
                </Space>
              </div>

              <Calendar
                onPanelChange={(value) => setCurrentYear(value.year())}
                dateCellRender={dateCellRender}
                onSelect={onSelect}
                fullscreen={false}
              />
            </Card>
          </Col>

          <Col xs={24} lg={12}>
            <Card
              title={
                <>
                  <InfoCircleOutlined /> 交易费率设置 (千分之)
                </>
              }
              extra={
                <Button type="primary" onClick={handleSaveSettings}>
                  保存
                </Button>
              }
              style={{ marginBottom: 16 }}
            >
              <Form layout="vertical">
                <Row gutter={16}>
                  <Col span={12}>
                    <Form.Item label="股票基础佣金率 (‰)">
                      <InputNumber
                        value={Number(systemSettings.stock_commission_rate)}
                        onChange={(val) =>
                          setSystemSettings((p) => ({
                            ...p,
                            stock_commission_rate: String(val),
                          }))
                        }
                        step={0.01}
                        precision={4}
                        style={{ width: "100%" }}
                      />
                    </Form.Item>
                  </Col>
                  <Col span={12}>
                    <Form.Item label="场内基金佣金率 (‰)">
                      <InputNumber
                        value={Number(systemSettings.fund_commission_rate)}
                        onChange={(val) =>
                          setSystemSettings((p) => ({
                            ...p,
                            fund_commission_rate: String(val),
                          }))
                        }
                        step={0.01}
                        precision={4}
                        style={{ width: "100%" }}
                      />
                    </Form.Item>
                  </Col>
                  <Col span={12}>
                    <Form.Item label="过户费率 (‰)">
                      <InputNumber
                        value={Number(systemSettings.transfer_fee_rate)}
                        onChange={(val) =>
                          setSystemSettings((p) => ({
                            ...p,
                            transfer_fee_rate: String(val),
                          }))
                        }
                        step={0.01}
                        precision={4}
                        style={{ width: "100%" }}
                      />
                    </Form.Item>
                  </Col>
                  <Col span={12}>
                    <Form.Item label="印花税率 (‰) - 仅卖出">
                      <InputNumber
                        value={Number(systemSettings.stamp_duty_rate)}
                        onChange={(val) =>
                          setSystemSettings((p) => ({
                            ...p,
                            stamp_duty_rate: String(val),
                          }))
                        }
                        step={0.01}
                        precision={4}
                        style={{ width: "100%" }}
                      />
                    </Form.Item>
                  </Col>
                </Row>
              </Form>
            </Card>

            <Card
              title={<><InfoCircleOutlined /> AI 分析设置</>}
              extra={<Button type="primary" onClick={handleSaveSettings}>保存</Button>}
              style={{ marginBottom: 16 }}
            >
              <Form layout="vertical">
                <Form.Item label="默认 AI 厂商">
                  <Select
                    value={systemSettings.ai_provider}
                    onChange={(value) => setSystemSettings((p) => ({ ...p, ai_provider: value }))}
                    options={[
                      { label: "ChatGPT", value: "chatgpt" },
                      { label: "Claude", value: "claude" },
                      { label: "Gemini", value: "gemini" },
                    ]}
                  />
                </Form.Item>
                {(["chatgpt", "claude", "gemini"] as const).map((provider) => (
                  <Row gutter={16} key={provider}>
                    <Col xs={24} sm={14}>
                      <Form.Item label={`${provider === "chatgpt" ? "ChatGPT" : provider === "claude" ? "Claude" : "Gemini"} API Key`}>
                        <Input.Password
                          value={systemSettings[`ai_${provider}_key`]}
                          placeholder="输入后保存"
                          onChange={(e) => setSystemSettings((p) => ({ ...p, [`ai_${provider}_key`]: e.target.value }))}
                        />
                      </Form.Item>
                    </Col>
                    <Col xs={24} sm={5}>
                      <Form.Item label="模型名">
                        <Input
                          value={systemSettings[`ai_${provider}_model`]}
                          onChange={(e) => setSystemSettings((p) => ({ ...p, [`ai_${provider}_model`]: e.target.value }))}
                        />
                      </Form.Item>
                    </Col>
                    <Col xs={24} sm={5}>
                      <Form.Item label="Base URL">
                        <Input
                          value={systemSettings[`ai_${provider}_base_url`]}
                          placeholder="自定义接口地址"
                          onChange={(e) => setSystemSettings((p) => ({ ...p, [`ai_${provider}_base_url`]: e.target.value }))}
                        />
                      </Form.Item>
                    </Col>
                  </Row>
                ))}
                <Text type="secondary">分析时由浏览器直接请求厂商接口，Key 会发送到浏览器。</Text>
              </Form>
            </Card>

            <Card
              title="指数估值数据源"
              extra={<Button type="primary" onClick={handleSaveSettings}>保存</Button>}
              style={{ marginBottom: 16 }}
            >
              <Form layout="vertical">
                <Form.Item label="数据源" extra="用于估值驱动的买卖节奏。切换数据源后需要在策略中枢重新同步估值，并检查基金关联的指数。">
                  <Select
                    value={systemSettings.valuation_provider}
                    onChange={(value) => setSystemSettings((p) => ({ ...p, valuation_provider: value }))}
                    options={VALUATION_PROVIDERS}
                  />
                </Form.Item>
              </Form>
            </Card>

            <Card
              title={
                <>
                  <AimOutlined /> 年度盈利目标
                </>
              }
              extra={
                <Button
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={() => showModal()}
                >
                  添加目标
                </Button>
              }
            >
              {isMobile ? (
                <Space direction="vertical" style={{ width: "100%" }}>
                  {annualTargets.map((target) => (
                    <Card key={target.id} size="small">
                      <Row gutter={[12, 12]} align="middle">
                        <Col span={24}>
                          <Text type="secondary">年份</Text>
                          <div><Tag color="blue">{target.year}年</Tag></div>
                        </Col>
                        <Col span={12}>
                          <Text type="secondary">目标盈利</Text>
                          <div>
                            <Text strong style={{ whiteSpace: "nowrap" }}>¥{Number(target.targetAmount).toLocaleString(undefined, { maximumFractionDigits: 2 })}</Text>
                          </div>
                        </Col>
                        <Col span={12}>
                          <Text type="secondary">实际盈利</Text>
                          <div>
                            <Text type={target.actualAmount !== null && Number(target.actualAmount) < 0 ? "danger" : "success"} strong style={{ whiteSpace: "nowrap" }}>
                              {target.actualAmount !== null
                                ? `¥${Number(target.actualAmount).toLocaleString(undefined, { maximumFractionDigits: 2 })}`
                                : "-"}
                            </Text>
                          </div>
                        </Col>
                        <Col span={24} style={{ textAlign: "right" }}>
                          <Button type="link" icon={<EditOutlined />} onClick={() => showModal(target)}>
                            编辑
                          </Button>
                        </Col>
                      </Row>
                    </Card>
                  ))}
                </Space>
              ) : (
                <Table
                  dataSource={annualTargets}
                  columns={targetColumns}
                  rowKey="id"
                  pagination={false}
                />
              )}
            </Card>
          </Col>
        </Row>
      </div>

      <Modal
        title={editingTarget ? "编辑年度盈利目标" : "添加年度盈利目标"}
        open={isModalVisible}
        onOk={handleSaveTarget}
        onCancel={handleCancel}
        okText="保存"
        cancelText="取消"
        destroyOnClose
      >
        <Form form={form} layout="vertical">
          <Form.Item
            name="year"
            label="年份"
            rules={[{ required: true, message: "请输入年份" }]}
          >
            <InputNumber
              style={{ width: "100%" }}
              placeholder="如：2025"
              min={2000}
              max={2100}
              disabled={!!editingTarget} // 编辑时不可修改年份
            />
          </Form.Item>
          <Form.Item
            name="targetAmount"
            label="目标盈利金额 (¥)"
            rules={[{ required: true, message: "请输入目标盈利金额" }]}
          >
            <InputNumber
              style={{ width: "100%" }}
              placeholder="输入目标金额"
              precision={2}
              step={1000}
            />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
