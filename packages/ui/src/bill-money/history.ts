import { css, html, nothing, type TemplateResult } from "lit";
import {
  calendarDateKey,
  formatClockTime,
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

export const PAYMENT_METHODS = {
  cash: "tender.cash",
  card: "tender.card",
  booking_advance: "bill_pay.method_booking",
} as const;

interface HistoryRefund {
  drawer?: { name: string; opening: "waiting" | "failed" | "unknown" | "done" };
  dashboard?: true;
  reason?: string;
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
export interface HistoryPayment extends BillMoneyPayment {
  state: "pending" | "received" | "declined" | "failed";
  method: keyof typeof PAYMENT_METHODS;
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

function paymentLabel(payment: DisplayPayment, words: ReturnType<typeof billMoneyWords>) {
  return payment.cardLast4
    ? fill(words["bill_refund.card_digits"], { last4: payment.cardLast4 })
    : words[PAYMENT_METHODS[payment.method]];
}

export function refundHistory(
  payments: readonly DisplayPayment[],
  locale: string,
  timeZone?: string,
) {
  const words = billMoneyWords(locale);
  const now = new Date();
  return payments.map((payment) => {
    const completed = payment.refunds.filter((refund) => refund.state === "completed");
    if (!completed.length) return nothing;
    const label = paymentLabel(payment, words);
    const lines = completed.map((refund, index) => {
      const at = refund.completedAt ?? refund.createdAt;
      const today = calendarDateKey(at, timeZone) === calendarDateKey(now, timeZone);
      const text = fill(words[today ? "bill_refund.refunded_at" : "bill_refund.refunded_on"], {
        amount: formatMoney(moneyPlus(refund.appliedAmount, refund.tipAmount), locale),
        when: today
          ? formatClockTime(at, timeZone, locale)
          : formatRecentMinute(at, locale, { timeZone, now }),
      });
      return html`${index ? html`<br />` : nothing}<span data-refunded>${text}</span>`;
    });
    return html`<wt-menu-row
      data-refund-history
      .label=${label}
      .description=${html`${words["bill_pay.paid"]} ${formatMoney(paymentTotal(payment), locale)} · ${formatRecentMinute(payment.receivedAt ?? payment.createdAt, locale, { timeZone, now })}<br />${lines}`}
    ></wt-menu-row>`;
  });
}

export function paymentHistory<P extends DisplayPayment>(
  balance: Pick<BillMoneyBalance, "keeps"> & { payments: readonly P[] },
  locale: string,
  timeZone?: string,
  host?: {
    onlineStatus?: (payment: P) => string;
    payment: (payment: P, number: number, row: TemplateResult) => TemplateResult;
    paymentNote?: (payment: P) => string;
    refundNote?: (refund: P["refunds"][number], keptTipOnly: boolean) => string;
    refund: (payment: P, refund: P["refunds"][number], row: TemplateResult) => TemplateResult;
  },
  /** False on a page guests see, which never says who paid. */
  namesPayers = true,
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
    state?: "pending" | "failed" | "declined" | "drawer",
    message?: string,
  ) {
    const when = formatRecentMinute(at, locale, { timeZone });
    const description = [when, by && fill(t("find_page.history_by"), { name: by })]
      .filter(Boolean)
      .join(" · ");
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
    const at = payment.receivedAt ?? payment.createdAt;
    if (payment.state !== "received" && !host) continue;
    const label = paymentLabel(payment, words);
    const originalTip = subtractDecimal(decimal(payment.tip), decimal(payment.keptTip ?? "0.00"));
    const summary = entry(
      at,
      payment.by,
      payment.state === "pending"
        ? "clock"
        : payment.method === "booking_advance"
          ? "calendar"
          : payment.method,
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
      row: host ? host.payment(payment, index + 1, summary) : summary,
    });
  }
  for (const keep of balance.keeps ?? []) {
    const summary = entry(
      keep.at,
      keep.by,
      "check",
      fill(t("find_page.tip_kept"), { amount: money(keep.amount) }),
    );
    events.push({ at: keep.at, row: host ? html`<li>${summary}</li>` : summary });
  }
  for (const payment of balance.payments) {
    for (const refund of payment.refunds ?? []) {
      const amount = money(moneyPlus(refund.appliedAmount, refund.tipAmount));
      const at = refund.completedAt ?? refund.createdAt;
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
      const note = [
        namesPayers && bookingPayment(balance.payments, payment, locale),
        host?.refundNote?.(refund, Boolean(kept)),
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
            waiting ? "pending" : "failed",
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
  [data-history]:not([data-pay-payments] *) {
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
  }
  [data-history]:not([data-pay-payments] *) {
    margin-block-start: var(--wt-space-2);
  }
  [data-pay-payments] li {
    --history-inset: calc(
      var(--wt-menu-row-padding-start) + var(--wt-font-size-lg) + var(--wt-menu-row-leading-gap)
    );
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
