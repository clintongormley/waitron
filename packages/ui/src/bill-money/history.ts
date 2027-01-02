import type { RefundDecision } from "./refund-outcome.js";
import { css, html, nothing, type TemplateResult } from "lit";
import {
  formatMoney,
  formatRecentMinute,
  subtractDecimal,
  decimal,
  compareDecimal,
} from "@waitron/shared";
import "../components/wt-menu-row.js";
import { billMoneyWords, fill } from "../i18n/bill-money-strings.js";
import {
  paymentTotal,
  moneyPlus,
  type BillMoneyBalance,
  type BillMoneyPayment,
} from "./balance.js";
import { bookingPayment } from "./whose-money.js";

const PAYMENT_METHODS = {
  cash: "tender.cash",
  card: "tender.card",
  outside_waitron: "tender.outside_waitron",
  booking_advance: "bill_pay.method_booking",
} as const;

export interface PaymentWay {
  method: keyof typeof PAYMENT_METHODS;
  /** A booking's payment, however it was paid. */
  booking?: true;
  fromTip?: true;
}

export function paymentLabel({ method, booking, fromTip }: PaymentWay, locale: string) {
  const key = booking ? "bill_pay.method_booking" : PAYMENT_METHODS[method];
  return billMoneyWords(locale)[fromTip ? "bill_pay.tip" : key];
}

interface HistoryRefund extends RefundDecision {
  superseded?: boolean;
  forBill?: true;
  drawer?: { name: string; opening: "waiting" | "failed" | "unknown" | "done" };
  dashboard?: true;
  reason?: string;
  note?: string;
  refusalReason?: string;
  id: string;
  state: "pending" | "completed" | "failed";
  by?: string;
  method?: "cash" | "card" | "outside_waitron";
  keptTipAmount?: string;
  appliedAmount: string;
  tipAmount: string;
  createdAt: string;
  completedAt: string | null;
}
export interface HistoryPayment extends BillMoneyPayment, PaymentWay {
  state: "pending" | "received" | "declined" | "failed";
  submissionId?: string;
  entry?: string | null;
  by?: string;
  cardLast4?: string;
  keptTip?: string;
  createdAt: string;
  receivedAt: string | null;
  canChoose?: boolean;
  readerChoice?: string;
  refunds: readonly HistoryRefund[];
}

export type DisplayPayment = Omit<HistoryPayment, "refunds"> & {
  payer?: string;
  refunds: readonly Omit<HistoryRefund, "id">[];
};

export function historyAttribution(
  at: string,
  by: string | undefined,
  locale: string,
  timeZone?: string,
) {
  const when = formatRecentMinute(at, locale, { timeZone }).replaceAll(" ", "\u00a0");
  return [when, by && fill(billMoneyWords(locale)["find_page.history_by"], { name: by })]
    .filter(Boolean)
    .join(" · ");
}

export function paymentHistory<P extends DisplayPayment>(
  balance: Pick<BillMoneyBalance, "keeps" | "tipsUsed"> & { payments: readonly P[] },
  locale: string,
  timeZone?: string,
  host?: {
    onlineStatus?: (payment: P) => string;
    payment?: (payment: P, number: number, row: TemplateResult) => TemplateResult;
    paymentNote?: (payment: P) => string;
    refundNote?: (
      refund: P["refunds"][number],
      keptTipOnly: boolean,
    ) => string | { note: string; message?: string; counted?: boolean; at?: string };
    refund: (payment: P, refund: P["refunds"][number], row: TemplateResult) => TemplateResult;
  },
  /** False on a page guests see, which never says who paid. */
  namesPayers = true,
  refundNote = host?.refundNote,
) {
  const words = billMoneyWords(locale);
  const t = (key: keyof typeof words) => words[key];
  const money = (amount: string) => formatMoney(amount, locale);
  const events: { at: string; row: TemplateResult }[] = [];
  function entry(
    at: string,
    by: string | undefined,
    icon: string,
    label: string,
    value = "",
    note = "",
    state?: "counted" | "pending" | "failed" | "declined" | "drawer",
    message?: string,
  ) {
    const description = historyAttribution(at, by, locale, timeZone);
    return html`<wt-menu-row
      data-history
      .label=${label}
      .description=${state ? html`<slot name="state"></slot>${note ? note + "\n" : ""}${description}` : note ? note + "\n" + description : description}
      .value=${value}
    >
      <wt-icon slot="leading" name=${icon} size="lg"></wt-icon>
      ${state ? html`<span role="status" tabindex="-1" slot="state" data-refund-state=${state}>${message ?? t(state === "pending" ? "bill_pay.refund_waiting" : "bill_pay.refund_failed_row")}</span>` : nothing}
    </wt-menu-row>`;
  }
  for (const [index, payment] of balance.payments.entries()) {
    if (payment.fromTip) continue;
    const at = payment.receivedAt ?? payment.createdAt;
    if (payment.state !== "received" && !host?.payment) continue;
    const label = payment.cardLast4
      ? fill(t("bill_refund.card_digits"), { last4: payment.cardLast4 })
      : paymentLabel(payment, locale);
    const originalTip = subtractDecimal(decimal(payment.tip), decimal(payment.keptTip ?? "0.00"));
    const summary = entry(
      at,
      payment.by,
      payment.state === "pending" ? "clock" : payment.booking ? "calendar" : payment.method,
      payment.state === "received" ? label : label + " · " + money(paymentTotal(payment)),
      payment.state === "received" ? money(paymentTotal(payment)) : "",
      [
        payment.state === "received" && compareDecimal(originalTip, decimal("0")) > 0
          ? fill(t("find_page.includes_tip"), { amount: money(originalTip) })
          : "",
        host?.paymentNote?.(payment),
      ]
        .filter(Boolean)
        .join("\n"),
      payment.state === "received" || payment.canChoose || payment.readerChoice === "count-paid"
        ? undefined
        : payment.state,
      payment.state === "pending" && payment.entry === "online"
        ? (host?.onlineStatus?.(payment) ?? t("bill_pay.online_pending"))
        : payment.state === "declined" || payment.state === "failed"
          ? t(payment.state === "declined" ? "bill_pay.state_declined" : "bill_pay.state_failed")
          : undefined,
    );
    events.push({
      at,
      row: host?.payment ? host.payment(payment, index + 1, summary) : summary,
    });
  }
  for (const use of balance.tipsUsed ?? []) {
    const summary = entry(
      use.at,
      use.by,
      "check",
      fill(t("find_page.tip_used"), { amount: money(use.amount) }),
    );
    const index = balance.payments.findIndex((p) => p.fromTip && p.submissionId === use.id);
    const row =
      host?.payment && index >= 0
        ? host.payment(balance.payments[index], index + 1, summary)
        : host?.payment
          ? html`<li>${summary}</li>`
          : summary;
    events.push({ at: use.at, row });
  }
  for (const keep of balance.keeps ?? []) {
    const summary = entry(
      keep.at,
      keep.by,
      "check",
      fill(t("find_page.tip_kept"), { amount: money(keep.amount) }),
    );
    events.push({ at: keep.at, row: host?.payment ? html`<li>${summary}</li>` : summary });
  }
  for (const payment of balance.payments) {
    for (const refund of payment.refunds ?? []) {
      if (refund.superseded) continue;
      if (refund.forBill) continue;
      const amount = money(moneyPlus(refund.appliedAmount, refund.tipAmount));
      const cash = (refund.method ?? payment.method) === "cash";
      const kept =
        refund.keptTipAmount &&
        refund.keptTipAmount === refund.tipAmount &&
        refund.appliedAmount === "0.00";
      const destination = cash
        ? t(kept ? "find_page.tip_cash" : "find_page.history_cash")
        : refund.method === "outside_waitron"
          ? t(kept ? "find_page.tip_outside" : "find_page.history_outside")
          : payment.cardLast4
            ? fill(t(kept ? "find_page.tip_digits" : "find_page.history_digits"), {
                card: payment.cardLast4,
              })
            : t(kept ? "find_page.tip_card" : "find_page.history_card");
      const completed = refund.state === "completed";
      const waiting = refund.state === "pending";
      const detail = refundNote?.(refund, Boolean(kept));
      const info = typeof detail === "object" ? detail : undefined;
      const at = info?.at ?? refund.completedAt ?? refund.createdAt;
      const note = [
        namesPayers && bookingPayment(balance.payments, payment, locale),
        typeof detail === "object" ? detail.note : detail,
      ]
        .filter(Boolean)
        .join("\n");
      const summary = completed
        ? entry(
            at,
            refund.by,
            "undo",
            destination,
            "−" + amount,
            note,
            refund.drawer?.opening === "failed" ? "drawer" : undefined,
            t("bill_pay.drawer_failed"),
          )
        : entry(
            at,
            refund.by,
            waiting ? "clock" : "undo",
            fill(
              t(
                cash
                  ? "bill_pay.return_cash"
                  : payment.cardLast4
                    ? "bill_pay.return_digits"
                    : "bill_pay.return_card",
              ),
              { amount, card: payment.cardLast4 ?? "" },
            ),
            "",
            note,
            waiting ? "pending" : info?.counted ? "counted" : "failed",
            info?.message,
          );
      events.push({
        at,
        row: host ? host.refund(payment, refund, summary) : summary,
      });
    }
  }
  return events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).map((event) => event.row);
}

export const billHistoryStyles = css`
  [data-history] {
    --wt-menu-row-label-size: var(--wt-menu-row-default-label-size);
  }
  [data-history]::part(label) {
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
  [data-history]::part(trailing) {
    white-space: nowrap;
  }

  [data-pay-payments] li,
  [data-refund-id]:not([data-pay-payments] *),
  [data-history]:not([data-pay-payments] *, [data-refund-id] *) {
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
  }
  [data-refund-id]:not([data-pay-payments] *),
  [data-history]:not([data-pay-payments] *, [data-refund-id] *) {
    margin-block-start: var(--wt-space-2);
  }
  [data-refund-id] [data-history] {
    border-block-end: none;
  }
  [data-refund-id]:focus,
  [data-refund-state]:focus {
    outline: none;
  }
  [data-refund-id],
  [data-pay-payments] li {
    --history-inset: calc(
      var(--wt-menu-row-padding-start) + var(--wt-font-size-lg) + var(--wt-menu-row-leading-gap)
    );
  }
  [data-pay-payments] li {
    display: block;
    padding: 0;
  }
  [data-pay-payments] li:has([data-count-paid]) {
    padding-block-end: var(--wt-space-2);
  }
  [data-pay-payments] li:has([data-count-paid]) > [data-check-pending] {
    margin-inline-start: var(--wt-space-2);
  }
  [data-pay-payments] li > [data-count-paid] {
    margin-inline-end: var(--wt-space-2);
  }
  [data-pay-payments] li:not(:has([data-count-paid])) > wt-button,
  [data-pay-payments] .payment-text > :not([data-history]) {
    margin-inline: var(--history-inset) var(--wt-space-3);
    margin-block-end: var(--wt-space-2);
  }
  [data-refund-state] {
    display: block;
    color: var(--wt-color-danger);
  }
  [data-refund-state="counted"],
  [data-refund-state="pending"],
  [data-refund-state="drawer"] {
    color: var(--wt-color-warning);
  }

  :is(.payments, [data-tip]) dl.balance {
    display: grid;
    grid-template-columns: 1fr;
    margin: 0;
    padding: 0;
    border: none;
    gap: 0;
    font-size: var(--wt-font-size-md);
  }
  [data-tip] .bill-order-totals > p:first-child {
    margin-block-end: var(--wt-space-4);
  }
  :is(.payments, [data-tip]) .balance dd {
    margin: 0;
    white-space: nowrap;
  }
  :is(.payments, [data-tip]) .balance div {
    gap: var(--wt-space-2);
    display: flex;
    flex-direction: row;
    justify-content: space-between;
    padding-block: var(--wt-space-1);
    font-weight: var(--wt-font-weight-bold);
  }
  :is(.payments, [data-tip]) .balance dt {
    font-size: inherit;
    color: var(--wt-color-text-muted);
  }
  .balance [data-waiting-refund] dt {
    color: var(--wt-color-warning);
  }
  :is(.payments, [data-tip]) .balance [data-last] {
    margin-block-start: var(--wt-space-1);
    padding-block-start: var(--wt-space-2);
    border-block-start: 1px solid var(--wt-color-border);
    font-size: var(--wt-font-size-xl);
  }
  :is(.payments, [data-tip]) .balance [data-last] dt {
    color: inherit;
  }
`;
