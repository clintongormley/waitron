import type { DashboardApi } from "../api/client.js";
import { css, html, nothing } from "lit";
import { compareDecimal, decimal, formatMoney, subtractDecimal } from "@waitron/shared";
import * as ui from "@waitron/ui";
import { billMoneyWords, fill } from "@waitron/ui/src/i18n/bill-money-strings.js";
import { currentLocale, t, fill as label } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import type { OrderMoney } from "../api/orders-api.js";

export function billLabel(name?: string | null, bill?: number | null, order?: number | null) {
  if (name) return name;
  if (bill != null) return t("sales.bill") + " " + bill;
  return label("orders.order_number", { number: String(order) });
}

export type Settlement = { id: string } & (
  | { submissionId: string; overpaid: string }
  | { refundId: string }
  | {
      overpaid: string;
      paymentId: string;
      refund: Parameters<DashboardApi["refundOrderOverpayment"]>[2];
    }
);

export interface CardDraft {
  terminal?: boolean;
  confirmed?: boolean;
  paymentId: string;
  amount: string;
}

export function cardFields(
  offers: readonly ui.RefundOffer[],
  payments: readonly Pick<OrderMoney["payments"][number], "id" | "entry" | "cardLast4">[],
  overpaid: string,
  draft: CardDraft | null,
  busy: boolean,
  change: (draft: CardDraft) => void,
) {
  const locale = currentLocale();
  const words = billMoneyWords(locale);
  const cards = offers.filter((o) => o.method === "card" && o.paymentId);
  const selected = draft
    ? cards.find((o) => o.paymentId === draft.paymentId)
    : cards.find((o) => o.available);
  const initial = (offer: ui.RefundOffer) => ({
    paymentId: offer.paymentId!,
    amount: ui.refundMaximum(offer.maximum, overpaid),
  });
  const value = draft ?? (selected ? initial(selected) : { paymentId: "", amount: "" });
  const amount = ui.typedMoney(value.amount) ?? decimal("0");
  const valid =
    !!selected?.available &&
    compareDecimal(amount, decimal("0")) > 0 &&
    compareDecimal(amount, decimal(ui.refundMaximum(selected.maximum, overpaid))) <= 0;
  const left = subtractDecimal(decimal(overpaid), amount);
  const remainder =
    valid && compareDecimal(left, decimal("0")) > 0
      ? fill(words["give_back.uw_left"], { amount: formatMoney(left, locale) })
      : "";
  const manual = payments.find((p) => p.id === value.paymentId)?.entry === "manual";
  const ways = ui.refundChoices(cards, payments, {
    locale,
    chosen: value.paymentId,
    requested: overpaid,
    busy,
    choose: (offer) => {
      if (offer !== selected) change(initial(offer));
    },
    detail: (_, payment) => (payment?.entry === "manual" ? words["give_back.way_terminal"] : ""),
    reason: codeMessage,
  });
  const { field } = ui.amountField({
    name: "refund",
    label: words["bill_refund.amount"],
    required: true,
    locale,
    value: value.amount,
    disabled: busy,
    error: valid ? "" : words["give_back.change_amount"],
    change: (event) => change({ ...value, amount: event.detail.value }),
  });
  return {
    value,
    valid,
    manual,
    appliedAmount: amount,
    remainder,
    body: html`${field}${ways}${manual && cards.length === 1 ? html`<span>${words["give_back.way_terminal"]}</span>` : nothing}
      <p>
        <span class="muted">${t("payments.bill.refund_reason")}:</span> ${t("sales.overpaid")}
      </p>`,
  };
}

export function changedRefund(message: string, close: () => void) {
  return html`<wt-dialog
    .open=${true}
    heading=${t("orders.detail.refund_payment")}
    @wt-close=${close}
  >
    <wt-form-actions slot="footer" .error=${message}>
      <wt-button slot="cancel" variant="secondary" @click=${close}>${t("action.close")}</wt-button>
    </wt-form-actions>
  </wt-dialog>`;
}

export const moneyStyles = [
  css`
    .read-kept > .first-read-notice.inline {
      margin-block-end: var(--wt-space-3);
    }
    .nutrition {
      font-size: var(--wt-font-size-sm);
      margin-block: var(--wt-space-1) var(--wt-space-3);
    }
    section {
      margin-block: var(--wt-space-4);
    }
    h3 {
      font-size: var(--wt-font-size-md);
      margin: 0 0 var(--wt-space-2);
    }
    ul {
      list-style: none;
      padding: 0;
      margin: 0;
    }
    li {
      margin-block: var(--wt-space-2);
    }
    a {
      color: var(--wt-color-primary-text);
    }
    [data-test="delivery-history"] {
      overflow-wrap: anywhere;
    }
  `,

  ui.wayLinesStyles,
  ui.refundStepStyles,
  ui.fieldFeedbackStyles,
  ui.billHistoryStyles,
  css`
    wt-dialog::part(dialog) {
      width: min(90vw, calc(var(--wt-space-6) * 15));
    }
    wt-dialog.details::part(dialog) {
      width: min(90vw, var(--wt-form-max-width));
    }
    .payments > wt-button {
      display: block;
      width: 100%;
      margin-top: var(--wt-space-2);
    }
  `,
];

export function settlementButtons(
  balance: OrderMoney,
  busy: boolean,
  refund: () => void,
  keep: () => void,
) {
  const available = balance.refundDestinations?.overpaid.some(
    (o) => o.method === "card" && o.paymentId && o.available,
  );
  const amount = formatMoney(balance.overpaid, currentLocale());
  return html`${available ? html`<wt-button data-refund-card variant="secondary" .disabled=${busy} @click=${refund}>${label("orders.detail.refund_card", { amount })}</wt-button>` : nothing}
    <wt-button data-keep-tip variant="secondary" .disabled=${busy} @click=${keep}
      >${label("orders.detail.keep_tip", { amount })}</wt-button
    >`;
}

export function history(balance: OrderMoney) {
  return html`${ui.billPayBalance(balance, currentLocale())}
    <h3>${t("orders.detail.payments")}</h3>
    <ul>
      ${ui.paymentHistory(balance, currentLocale(), balance.timeZone, {
        payment: (_, __, row) => html`<li>${row}</li>`,
        refund: (_, refund, row) => html`<li>${row}${refund.reason}</li>`,
      })}
    </ul>`;
}
