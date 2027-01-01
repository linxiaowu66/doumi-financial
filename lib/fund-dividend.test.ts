import assert from "node:assert/strict";
import test from "node:test";
import { Decimal } from "@prisma/client/runtime/library";
import {
  calculateDividendAmount,
  parseFundDividendPage,
  planDividendPending,
} from "./fund-dividend";

test("parses per-ten-share dividends and estimates record-date entitlement", () => {
  const html = `<table class="w782 comm cfxq"><tbody><tr>
    <td>2026年</td><td>2026-01-19</td><td>2026-01-19</td>
    <td>每10份派现金0.0500元</td><td>2026-01-21</td>
  </tr></tbody></table>`;
  const [dividend] = parseFundDividendPage(html);

  assert.deepEqual(dividend, {
    recordDate: "2026-01-19",
    exDate: "2026-01-19",
    perShare: "0.005",
    paymentDate: "2026-01-21",
  });

  const base = { amount: new Decimal(0), price: new Decimal(0), fee: new Decimal(0) };
  const amount = calculateDividendAmount(
    [
      { ...base, type: "BUY", shares: new Decimal(1000), date: new Date("2026-01-01T00:00:00+08:00"), dividendReinvest: false },
      { ...base, type: "SELL", shares: new Decimal(-200), date: new Date("2026-01-10T00:00:00+08:00"), dividendReinvest: false },
      { ...base, type: "SELL", shares: new Decimal(-800), date: new Date("2026-01-20T00:00:00+08:00"), dividendReinvest: false },
    ],
    dividend.recordDate,
    dividend.perShare,
  );

  assert.equal(amount.toString(), "4");
});


test("plans recent dividends with ex-date NAV shares and skips recorded or out-of-window ones", () => {
  const base = { price: new Decimal(1), fee: new Decimal(0), dividendReinvest: false };
  const buy = { ...base, type: "BUY", amount: new Decimal(1000), shares: new Decimal(1000), date: new Date("2026-08-01T10:00:00+08:00") };
  const dividends = [
    { recordDate: "2026-08-19", exDate: "2026-08-19", perShare: "0.0057", paymentDate: "2026-08-20" },
    { recordDate: "2026-09-16", exDate: "2026-09-16", perShare: "0.0057", paymentDate: "2026-09-17" },
    { recordDate: "2026-10-19", exDate: "2026-10-19", perShare: "0.0057", paymentDate: "2026-10-20" },
  ];
  const plans = planDividendPending({
    transactions: [
      buy,
      // 8 月已登记为再投资（日期为发放日），不应重复生成
      { ...base, type: "DIVIDEND", amount: new Decimal(5.7), shares: new Decimal(4.88), date: new Date("2026-08-20T00:00:00+08:00"), dividendReinvest: true },
    ],
    dividends,
    fromPaymentDate: "2026-08-01",
    toPaymentDate: "2026-09-30",
    reinvest: true,
    exNav: (exDate) => (exDate === "2026-09-16" ? 1.1737 : null),
  });

  assert.equal(plans.length, 1);
  assert.equal(plans[0].exDate, "2026-09-16");
  // 登记日持仓 1004.88 × 0.0057 = 5.727816 → 5.73；5.73 ÷ 1.1737 = 4.882 → 4.88
  assert.equal(plans[0].amount.toString(), "5.73");
  assert.equal(plans[0].shares?.toString(), "4.88");
});


test("record-date buys are not entitled and record-date sells still are", () => {
  const base = { amount: new Decimal(0), price: new Decimal(1), fee: new Decimal(0), dividendReinvest: false };
  const amount = calculateDividendAmount(
    [
      { ...base, type: "BUY", shares: new Decimal(1000), date: new Date("2026-04-01T00:00:00+08:00") },
      { ...base, type: "SELL", shares: new Decimal(-400), date: new Date("2026-04-08T00:00:00+08:00") },
      { ...base, type: "BUY", shares: new Decimal(500), date: new Date("2026-04-08T00:00:00+08:00") },
    ],
    "2026-04-08",
    "0.01",
  );
  assert.equal(amount.toString(), "10");
});
