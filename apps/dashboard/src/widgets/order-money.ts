import { html } from "lit";
import { compareDecimal, decimal, formatMoney, subtractDecimal } from "@waitron/shared";
import {
  amountField,
  typedMoney,
  refundChoices,
  refundMaximum,
  type RefundOffer,
} from "@waitron/ui";
import { billMoneyWords, fill } from "@waitron/ui/src/i18n/bill-money-strings.js";
import { currentLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import type { OrderMoney } from "../api/orders-api.js";

export interface CardDraft {
  terminal?: boolean;
  confirmed?: boolean;
  paymentId: string;
  amount: string;
}

export function cardFields(
  offers: readonly RefundOffer[],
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
  const initial = (offer: RefundOffer) => ({
    paymentId: offer.paymentId!,
    amount: refundMaximum(offer.maximum, overpaid),
  });
  const value = draft ?? (selected ? initial(selected) : { paymentId: "", amount: "" });
  const amount = typedMoney(value.amount) ?? decimal("0");
  const valid =
    !!selected?.available &&
    compareDecimal(amount, decimal("0")) > 0 &&
    compareDecimal(amount, decimal(refundMaximum(selected.maximum, overpaid))) <= 0;
  const left = subtractDecimal(decimal(overpaid), amount);
  const remainder =
    valid && compareDecimal(left, decimal("0")) > 0
      ? fill(words["give_back.uw_left"], { amount: formatMoney(left, locale) })
      : "";
  const manual = payments.find((p) => p.id === value.paymentId)?.entry === "manual";
  const ways = refundChoices(cards, payments, {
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
  const { field } = amountField({
    name: "refund",
    label: words["give_back.amount"],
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
    body: html`${field}${ways}
      <p>
        <span class="muted">${t("payments.bill.refund_reason")}:</span> ${t("sales.overpaid")}
      </p>`,
  };
}
