import {
  Modal,
  Form,
  Input,
  InputNumber,
  DatePicker,
  Radio,
  Checkbox,
  Tooltip,
  Row,
  Col,
  Flex,
  Button,
  Typography,
} from "antd";
import { ClockCircleOutlined } from "@ant-design/icons";
import { FormInstance } from "antd/es/form";
import { useEffect, useRef } from "react";
import { getInvestmentConfig } from "@/lib/investment-type-config";
import { getCalculator } from "@/lib/fee-calculator";

const { TextArea } = Input;
const { Text } = Typography;

interface TransactionModalProps {
  open: boolean;
  onCancel: () => void;
  onFinish: (values: any) => void;
  transactionType: string;
  form: FormInstance;
  isPending: boolean;
  afterThreePM: boolean;
  dividendReinvest: boolean;
  isMobile: boolean;
  isEditing?: boolean;
  fund?: any;
  systemSettings?: Record<string, string>;
}

export default function TransactionModal({
  open,
  onCancel,
  onFinish,
  transactionType,
  form,
  isPending,
  dividendReinvest,
  isMobile,
  isEditing,
  fund,
  systemSettings,
}: TransactionModalProps) {
  const amountValue = Form.useWatch('amount', form);
  const sharesValue = Form.useWatch('shares', form);
  const priceValue = Form.useWatch('price', form);
  const feeValue = Form.useWatch('fee', form);
  const dividendSharesValue = Form.useWatch('dividendShares', form);

  const config = getInvestmentConfig(fund?.direction?.type);
  const isStock = config.type === 'STOCK';

  // 记录上一次自动计算出的手续费，用于区分"系统写入"和"用户手动修改"
  const autoCalcFeeRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    // 分红不收手续费，也不自动改金额
    if (isEditing || !fund || transactionType === 'DIVIDEND') return;

    // 股票模式下，股数和价格都必须有值才能计算
    if (isStock && (transactionType === 'BUY' || transactionType === 'SELL')) {
      if (!sharesValue || !priceValue) {
        autoCalcFeeRef.current = undefined;
        form.setFieldValue('fee', undefined);
        form.setFieldValue('amount', undefined);
        return;
      }
    }

    // 只有 feeValue 与上次自动计算值不同时，才视为用户手动修改
    const isManualFee = feeValue !== undefined && feeValue !== null && feeValue !== autoCalcFeeRef.current;

    const calculator = getCalculator(config.type);
    const result = calculator.calculate({
      type: transactionType as any,
      amount: Number(amountValue) || 0,
      shares: Number(sharesValue) || 0,
      price: Number(priceValue) || 0,
      fee: isManualFee ? Number(feeValue) : undefined,
      code: fund.code,
      config: isStock ? systemSettings : { defaultBuyFee: fund.defaultBuyFee, defaultSellFee: fund.defaultSellFee }
    });

    if (!isManualFee && result.fee !== undefined && result.fee !== feeValue) {
      autoCalcFeeRef.current = result.fee;
      form.setFieldValue('fee', result.fee);
    }

    if (isStock) {
      if (result.amount !== undefined && result.amount !== amountValue) {
        form.setFieldValue('amount', result.amount);
      }
    }
  }, [amountValue, sharesValue, priceValue, feeValue, transactionType, fund, systemSettings, isEditing, form, config.type, isStock]);

  const getTitle = () => {
    if (isEditing) return "编辑交易";
    if (transactionType === 'DIVIDEND') return '分红';
    return transactionType === 'BUY' ? config.buyLabel : config.sellLabel;
  };

  return (
    <Modal
      title={getTitle()}
      open={open}
      onCancel={onCancel}
      footer={null}
      width={isMobile ? "90%" : 600}
    >
      <Form
        form={form}
        layout="vertical"
        onFinish={onFinish}
        style={{ marginTop: 24 }}
      >
        <Form.Item name="type" hidden>
          <Input />
        </Form.Item>

        <Form.Item
          label="交易日期"
          name="date"
          rules={[{ required: true, message: "请选择交易日期" }]}
        >
          <DatePicker
            style={{ width: "100%" }}
            format="YYYY-MM-DD"
            placeholder="选择日期"
          />
        </Form.Item>

        {transactionType !== "DIVIDEND" && !isEditing && config.allowPending && (
          <Form.Item style={{ marginBottom: 12 }}>
            <Flex gap="small">
              <Form.Item name="isPending" valuePropName="checked" noStyle>
                <Checkbox>
                  <Tooltip title="勾选后只需输入金额/份额，系统会在确认日自动匹配净值转为正式交易">
                    待确认交易 (等待净值) <ClockCircleOutlined />
                  </Tooltip>
                </Checkbox>
              </Form.Item>
              {isPending && (
                <Form.Item name="afterThreePM" valuePropName="checked" noStyle>
                  <Checkbox>
                    <Tooltip title="如果是在交易日15:00之后的操作，请勾选此项，系统会自动顺延到下一个交易日处理">
                      15:00后交易 <ClockCircleOutlined />
                    </Tooltip>
                  </Checkbox>
                </Form.Item>
              )}
            </Flex>
          </Form.Item>
        )}

        {transactionType === "BUY" && (
          <>
            <Row gutter={16}>
              <Col span={isPending ? 24 : 12}>
                <Form.Item
                  label={isStock ? `买入${config.unit}数` : "买入金额"}
                  name={isStock ? "shares" : "amount"}
                  rules={[{ required: true, message: `请输入买入${isStock ? config.unit + '数' : '金额'}` }]}
                >
                  <InputNumber
                    style={{ width: "100%" }}
                    min={0}
                    precision={isStock ? 0 : 2}
                    placeholder={`输入${isStock ? config.unit + '数' : '金额'}`}
                    prefix={isStock ? "" : "¥"}
                  />
                </Form.Item>
              </Col>
              {isStock ? (
                <Col span={12}>
                  <Form.Item
                    label={`买入${config.priceLabel}`}
                    name="price"
                    rules={[{ required: true, message: `请输入买入${config.priceLabel}` }]}
                  >
                    <InputNumber
                      style={{ width: "100%" }}
                      min={0}
                      precision={4}
                      placeholder={`输入${config.priceLabel}`}
                    />
                  </Form.Item>
                </Col>
              ) : (
                !isPending && (
                  <Col span={12}>
                    <Form.Item
                      label="手续费"
                      name="fee"
                      tooltip="手续费将从买入金额中扣除"
                    >
                      <InputNumber
                        style={{ width: "100%" }}
                        min={0}
                        precision={2}
                        placeholder="输入手续费"
                        prefix="¥"
                      />
                    </Form.Item>
                  </Col>
                )
              )}
            </Row>
            {isStock && (
              <Row gutter={16}>
                <Col span={12}>
                  <Form.Item
                    label="买入金额"
                    name="amount"
                    tooltip="包含手续费的总支出"
                  >
                    <InputNumber
                      style={{ width: "100%" }}
                      min={0}
                      precision={2}
                      disabled
                      prefix="¥"
                    />
                  </Form.Item>
                </Col>
                <Col span={12}>
                  <Form.Item
                    label="手续费"
                    name="fee"
                    tooltip="包含佣金、过户费等"
                  >
                    <InputNumber
                      style={{ width: "100%" }}
                      min={0}
                      precision={2}
                      prefix="¥"
                    />
                  </Form.Item>
                </Col>
              </Row>
            )}
            {!isPending && !isStock && (
              <Form.Item
                label={`买入${config.priceLabel}`}
                name="price"
                rules={[{ required: true, message: `请输入买入${config.priceLabel}` }]}
              >
                <InputNumber
                  style={{ width: "100%" }}
                  min={0}
                  precision={4}
                  placeholder={`输入${config.priceLabel}`}
                />
              </Form.Item>
            )}
          </>
        )}

        {transactionType === "SELL" && (
          <>
            <Row gutter={16}>
              <Col span={isPending ? 24 : 12}>
                <Form.Item
                  label={`卖出${isStock ? config.unit + '数' : config.unit}`}
                  name="shares"
                  rules={[{ required: true, message: `请输入卖出${isStock ? config.unit + '数' : config.unit}` }]}
                >
                  <InputNumber
                    style={{ width: "100%" }}
                    min={0}
                    precision={isStock ? 0 : 2}
                    placeholder={`输入${isStock ? config.unit + '数' : config.unit}`}
                  />
                </Form.Item>
              </Col>
              {isStock ? (
                <Col span={12}>
                  <Form.Item
                    label={`卖出${config.priceLabel}`}
                    name="price"
                    rules={[{ required: true, message: `请输入卖出${config.priceLabel}` }]}
                  >
                    <InputNumber
                      style={{ width: "100%" }}
                      min={0}
                      precision={4}
                      placeholder={`输入${config.priceLabel}`}
                    />
                  </Form.Item>
                </Col>
              ) : (
                !isPending && (
                  <Col span={12}>
                    <Form.Item
                      label="手续费"
                      name="fee"
                      tooltip="手续费将从卖出金额中扣除"
                    >
                      <InputNumber
                        style={{ width: "100%" }}
                        min={0}
                        precision={2}
                        placeholder="输入手续费"
                        prefix="¥"
                      />
                    </Form.Item>
                  </Col>
                )
              )}
            </Row>
            {isStock && (
              <Row gutter={16}>
                <Col span={12}>
                  <Form.Item
                    label="卖出金额"
                    name="amount"
                    tooltip="扣除手续费后的净收入"
                  >
                    <InputNumber
                      style={{ width: "100%" }}
                      min={0}
                      precision={2}
                      disabled
                      prefix="¥"
                    />
                  </Form.Item>
                </Col>
                <Col span={12}>
                  <Form.Item
                    label="手续费"
                    name="fee"
                    tooltip="包含佣金、过户费、印花税等"
                  >
                    <InputNumber
                      style={{ width: "100%" }}
                      min={0}
                      precision={2}
                      prefix="¥"
                    />
                  </Form.Item>
                </Col>
              </Row>
            )}
            {!isPending && !isStock && (
              <Form.Item
                label={`卖出${config.priceLabel}`}
                name="price"
                rules={[{ required: true, message: `请输入卖出${config.priceLabel}` }]}
              >
                <InputNumber
                  style={{ width: "100%" }}
                  min={0}
                  precision={4}
                  placeholder={`输入${config.priceLabel}`}
                />
              </Form.Item>
            )}
          </>
        )}

        {transactionType === "DIVIDEND" && (
          <>
            <Form.Item
              label="分红类型"
              name="dividendReinvest"
              rules={[{ required: true, message: "请选择分红类型" }]}
            >
              <Radio.Group
                onChange={(e) => {
                  // 两种分红都保留分红金额；现金分红没有份额和净值
                  if (e.target.value === false) {
                    form.setFieldValue("price", undefined);
                    form.setFieldValue("dividendShares", undefined);
                  }
                }}
              >
                <Radio value={false}>现金分红</Radio>
                <Radio value={true}>分红再投资</Radio>
              </Radio.Group>
            </Form.Item>

            {dividendReinvest ? (
              <>
                <Row gutter={16}>
                  <Col xs={24} sm={12}>
                    <Form.Item
                      label="分红金额"
                      name="amount"
                      rules={isStock ? [] : [{ required: true, message: "请输入分红金额" }]}
                      tooltip="权益登记日持仓 × 每份分红，以到账记录为准"
                    >
                      <InputNumber
                        style={{ width: "100%" }}
                        min={0}
                        precision={2}
                        placeholder="输入分红金额"
                        prefix="¥"
                      />
                    </Form.Item>
                  </Col>
                  <Col xs={24} sm={12}>
                    <Form.Item
                      label={`到账${isStock ? config.unit + '数' : config.unit + '额'}`}
                      name="dividendShares"
                      rules={[{ required: true, message: `请输入到账${isStock ? config.unit + '数' : config.unit + '额'}` }]}
                      tooltip={isStock ? `分红后增加的${config.unit}数` : `从支付宝等平台查看红利再投资到账的${config.unit}`}
                    >
                      <InputNumber
                        style={{ width: "100%" }}
                        min={0}
                        precision={2}
                        placeholder={`输入到账${isStock ? config.unit + '数' : config.unit + '额'}`}
                      />
                    </Form.Item>
                  </Col>
                </Row>
                <Form.Item
                  label={`折算${config.priceLabel}`}
                  tooltip="分红金额 ÷ 到账份额，仅用于展示；基金一般按除息日净值折算，日期建议填除息日"
                >
                  <Text type="secondary">
                    {Number(amountValue) > 0 && Number(dividendSharesValue) > 0
                      ? (Number(amountValue) / Number(dividendSharesValue)).toFixed(4)
                      : "填写金额和份额后自动计算"}
                  </Text>
                </Form.Item>
              </>
            ) : (
              <Form.Item
                label="分红金额"
                name="amount"
                rules={[{ required: true, message: "请输入分红金额" }]}
              >
                <InputNumber
                  style={{ width: "100%" }}
                  min={0}
                  precision={2}
                  placeholder="输入金额"
                  prefix="¥"
                />
              </Form.Item>
            )}
          </>
        )}

        <Form.Item label="备注" name="remark">
          <TextArea rows={2} placeholder="输入备注（可选）" />
        </Form.Item>

        <Form.Item style={{ marginBottom: 0, marginTop: 24 }}>
          <Flex justify="flex-end" gap="small">
            <Button onClick={onCancel}>取消</Button>
            <Button type="primary" htmlType="submit">
              确定
            </Button>
          </Flex>
        </Form.Item>
      </Form>
    </Modal>
  );
}
