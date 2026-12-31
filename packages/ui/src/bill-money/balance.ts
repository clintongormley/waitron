import { html, nothing, type TemplateResult } from "lit";
import {
  decimal,
  formatMoney,
  compareDecimal,
  MONEY_SCALE,
  addDecimal,
  toScale,
  subtractDecimal,
  sumDecimals,
  type Decimal,
} from "@waitron/shared";
import { billMoneyWords } from "../i18n/bill-money-strings.js";
import type { RefundOffer } from "./way-lines.js";

type BillMoneyRefund = { forBill?: true; state: string; appliedAmount: string; tipAmount: string };

export interface BillMoneyPayment {
  state: string;
  applied: string;
  tip: string;
  held?: string;
  fromTip?: true;
  refunds?: readonly BillMoneyRefund[];
}

export interface BillMoneyBalance {
  total: string;
  received: string;
  tips: string;
  outstanding: string;
  reserved: string;
  overpaid?: string;
  /** The part of `overpaid` its advances hold, neither given back nor kept as a tip. */
  overpaidInAdvances?: string;
  keepAsTip?: string;
  refundDestinations?: { overpaid?: readonly RefundOffer[] };
  alreadyRefunded?: string;
  cancelled?: boolean;
  payments: readonly BillMoneyPayment[];
  tipToUse?: string;
  tipsUsed?: readonly { id: string; at: string; by: string; amount: string }[];
  keeps?: readonly { at: string; by: string; amount: string }[];
}

/** Two amounts added, at the money scale. */
export function moneyPlus(a: string, b: string): Decimal {
  return toScale(addDecimal(decimal(a), decimal(b)), MONEY_SCALE);
}

export function paymentTotal(payment: BillMoneyPayment): Decimal {
  return moneyPlus(moneyPlus(payment.applied, payment.tip), payment.held ?? "0.00");
}

export function receivedOnBill(balance: BillMoneyBalance): Decimal {
  const received = balance.payments.filter((p) => p.state === "received");
  return received.length
    ? sumDecimals(received.filter((p) => !p.fromTip).map(paymentTotal))
    : decimal(balance.received);
}

export function refundedOnBill(
  balance: BillMoneyBalance,
  state: "completed" | "pending",
  includeTips = true,
  shownSeparately: readonly BillMoneyRefund[] = [],
): Decimal {
  return sumDecimals(
    balance.payments
      .filter((p) => p.state === "received")
      .flatMap((p) =>
        (p.refunds ?? [])
          .filter((r) => !r.forBill && r.state === state && !shownSeparately.includes(r))
          .map((r) =>
            includeTips ? moneyPlus(r.appliedAmount, r.tipAmount) : decimal(r.appliedAmount),
          ),
      ),
  );
}

export function refundRows(
  balance: BillMoneyBalance,
  locale: string,
  shownSeparately?: readonly BillMoneyRefund[],
  separateLabel?: string,
) {
  const words = billMoneyWords(locale);
  const completed = refundedOnBill(balance, "completed");
  const pending = refundedOnBill(balance, "pending", true, shownSeparately);
  return html`${
    compareDecimal(completed, decimal("0")) > 0
      ? html`<div data-pay-refund-total>
          ${billTotalPair(words["bill_pay.refunded"], "-" + completed, locale)}
        </div>`
      : nothing
  }
  ${
    compareDecimal(pending, decimal("0")) > 0
      ? html`<div data-pay-refunding>
          ${billTotalPair(words["bill_pay.refunding"], "-" + pending, locale)}
        </div>`
      : nothing
  }
  ${
    separateLabel
      ? shownSeparately?.map(
          (r) =>
            html`<div data-waiting-refund>
              ${billTotalPair(separateLabel, "-" + moneyPlus(r.appliedAmount, r.tipAmount), locale)}
            </div>`,
        )
      : nothing
  }`;
}

export function remainingOverpaid(balance: BillMoneyBalance, amount: string | null | undefined) {
  return amount == null
    ? null
    : overpaidOf({
        overpaid: subtractDecimal(
          decimal(amount),
          refundedOnBill(balance, "pending", balance.cancelled === true),
        ),
      });
}

export function paidOnBill(balance: BillMoneyBalance): Decimal {
  const received = balance.payments.filter((payment) => payment.state === "received");
  if (!received.length) return decimal(balance.received);
  const returned = received.flatMap((payment) =>
    (payment.refunds ?? [])
      .filter((refund) => refund.state === "completed")
      .map((refund) => moneyPlus(refund.appliedAmount, refund.tipAmount)),
  );
  return subtractDecimal(sumDecimals(received.map(paymentTotal)), sumDecimals(returned));
}

export function cancelledRefundAmount(balance: BillMoneyBalance | null): Decimal | undefined {
  return balance?.cancelled ? moneyPlus(balance.received, balance.tips) : undefined;
}

/** What a bill's own payments hold over its total, or null when they hold nothing over. */
export function overpaidOf(balance: { overpaid?: string; overpaidInAdvances?: string } | null) {
  const over = balance?.overpaidInAdvances
    ? subtractDecimal(decimal(balance.overpaid!), decimal(balance.overpaidInAdvances))
    : balance?.overpaid;
  return over === undefined || compareDecimal(decimal(over), decimal("0")) <= 0 ? null : over;
}

/** An advance may be available for Keep even when the box cannot refund it. */
export function keepableOverpaid(balance: Partial<BillMoneyBalance> | null) {
  return balance?.keepAsTip === undefined
    ? overpaidOf(balance)
    : overpaidOf({ overpaid: balance.keepAsTip });
}

/** What Refund can give back of a bill's extra, or null when there is nothing. Once its advances hold
 * some, that is what the box offers in cash: it can offer less than all of it. */
export function refundableOverpaid(balance: Partial<BillMoneyBalance> | null) {
  const offers = balance?.overpaidInAdvances && balance.refundDestinations?.overpaid;
  const cash = offers && offers.find(({ method }) => method === "cash");
  return cash ? cash.maximum : overpaidOf(balance);
}

/** What cards still in progress hold of the bill, or null when they hold nothing. */
export function reservedOf(
  balance: Partial<Pick<BillMoneyBalance, "reserved">> | null,
): string | null {
  const reserved = balance?.reserved;
  return reserved === undefined || compareDecimal(decimal(reserved), decimal("0")) === 0
    ? null
    : reserved;
}

export function billTotalPair(label: string, value: string | null, locale: string): TemplateResult {
  return html`<dt>${label}</dt>
    <dd>${value === null ? "—" : formatMoney(decimal(value), locale)}</dd>`;
}
function hasTipHistory(balance: BillMoneyBalance) {
  return Boolean(
    balance.keeps?.length ||
    (balance.tips && balance.tips !== "0.00") ||
    balance.payments.some(
      (p) => p.state === "received" && compareDecimal(decimal(p.tip), decimal("0")) > 0,
    ),
  );
}

export function alreadyRefundedRow(balance: BillMoneyBalance, locale: string) {
  const words = billMoneyWords(locale);
  return balance.alreadyRefunded
    ? html`<div data-already-refunded>
        ${billTotalPair(words["give_back.discount"], "-" + balance.alreadyRefunded, locale)}
      </div>`
    : nothing;
}

export function tipRow(balance: BillMoneyBalance, locale: string) {
  const words = billMoneyWords(locale);
  return !balance.cancelled && hasTipHistory(balance)
    ? html`<div data-pay-tip-total>
        ${billTotalPair(words["bill_pay.tip"], balance.tips, locale)}
      </div>`
    : nothing;
}

export function billPayBalance(
  balance: BillMoneyBalance | null,
  locale: string,
  overpaidLabel?: string,
  shownSeparately?: readonly BillMoneyRefund[],
  separateLabel?: string,
): TemplateResult {
  const words = billMoneyWords(locale);
  if (balance === null)
    return html`<p class="muted" data-pay-balance>${words["bill_pay.reading"]}</p>`;
  const over = remainingOverpaid(balance, cancelledRefundAmount(balance) ?? balance.overpaid);
  return html`<dl class="balance" data-pay-balance aria-label=${words["bill_pay.balance"]}>
    <div data-pay-total>${billTotalPair(words["bill_pay.total"], balance.total, locale)}</div>
    ${alreadyRefundedRow(balance, locale)} ${tipRow(balance, locale)}
    <div data-pay-received>
      ${billTotalPair(words["bill_pay.paid"], receivedOnBill(balance), locale)}
    </div>
    ${refundRows(balance, locale, shownSeparately, separateLabel)}
    ${
      reservedOf(balance) === null
        ? nothing
        : html`<div data-pay-reserved>
            ${billTotalPair(words["bill_pay.reserved"], balance.reserved, locale)}
          </div>`
    }
    ${
      over === null
        ? compareDecimal(decimal(balance.outstanding), decimal("0")) <= 0
          ? nothing
          : html`<div data-last data-pay-outstanding>
              ${billTotalPair(words["bill_pay.outstanding"], balance.outstanding, locale)}
            </div>`
        : html`<div data-last data-pay-overpaid>
            ${billTotalPair(overpaidLabel ?? words["bill_pay.overpaid"], over, locale)}
          </div>`
    }
  </dl>`;
}

export function amountRemainder(
  label: string,
  remainder: Decimal | null,
  money: (value: string) => string,
) {
  return html`<div class="amount-pay-remainder" data-amount-remainder>
    <span>${label}</span>
    <strong
      >${remainder === null ? "–" : money(compareDecimal(remainder, decimal("0")) > 0 ? remainder : "0")}</strong
    >
  </div>`;
}

export interface TipUseRequest {
  submissionId: string;
  amount: string;
  outstanding: string;
}
