import { formatMoney } from "@waitron/shared";
import { currentLocale, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";

/** What a refund just did: the amount given back, how, and whether it was keyed on a separate card
 * terminal; a card refund may still be waiting for its provider, or have failed. */
export interface RefundNotice {
  refusalReason?: "provider_balance_unavailable";
  state: "completed" | "pending" | "failed";
  amount: string;
  method: "cash" | "card";
  terminal: boolean;
}

export function refundedText(refunded: RefundNotice): string {
  const key: StringKey =
    refunded.state === "failed"
      ? "bill_refund.failed"
      : refunded.state === "pending"
        ? "bill_refund.pending"
        : refunded.method === "cash"
          ? "bill_refund.done_cash"
          : refunded.terminal
            ? "bill_refund.done_terminal"
            : "bill_refund.done_card";
  const message = t(key).replace("{amount}", () => formatMoney(refunded.amount, currentLocale()));
  return refunded.state === "failed" && refunded.refusalReason === "provider_balance_unavailable"
    ? `${message} ${t("refund.provider_balance_unavailable")}`
    : message;
}
