import type { RefundRight } from "../state/bill-state.js";
import { centsToDecimal, stringToCents } from "@waitron/shared";
import type { BillPaymentView, RefundDestination } from "../api/payments-api.js";
import {
  refundSubmissionFor,
  type RefundAsk,
  type RefundSubmission,
} from "../state/bill-payment.js";
import { formatMoney } from "@waitron/shared";
import { currentLocale, fill, t } from "../i18n/t.js";

export function cashPayoutAmountText(amount: string) {
  return fill(t("refund_payout.amount"), { amount: formatMoney(amount, currentLocale()) });
}

export function cashPayoutRefusal(code: string): string | undefined {
  return code === "drawer.no_printer" ? t("refund_payout.no_drawer") : undefined;
}

export function refundText(amount: string) {
  return fill(t("give_back.submit"), { amount });
}

export function missingRefundRight(
  rights: (RefundRight | undefined)[],
  permissions: readonly string[],
) {
  return (["sale.refund", "payment.take"] as const).find(
    (right) => rights.includes(right) && !permissions.includes(right),
  );
}

export function payoutParts(
  payments: BillPaymentView[],
  offer: RefundDestination,
  amount = offer.maximum,
) {
  const shares = offer.shares ?? [{ paymentId: offer.paymentId!, amount: offer.maximum }];
  let left = stringToCents(amount);
  return shares
    .map((share) => ({
      payment: payments.find((p) => p.id === share.paymentId)!,
      amount: share.amount,
    }))
    .sort((a, b) => Number(a.payment.method === "card") - Number(b.payment.method === "card"))
    .flatMap(({ payment, amount }) => {
      const cents = Math.min(left, stringToCents(amount));
      left -= cents;
      return cents ? [{ payment, amount: centsToDecimal(cents) }] : [];
    });
}

// Returning from the loop on refusal or uncertainty leaves that payment first for a retry.
export function* refundSubmissions<T extends { paymentId: string }>(
  bill: string,
  parts: T[],
  ask: (part: T) => RefundAsk,
  previous: RefundSubmission | null,
) {
  while (parts.length) {
    const part = parts[0]!;
    yield { part, submission: refundSubmissionFor(bill, part.paymentId, ask(part), previous) };
    parts.shift();
    previous = null;
  }
}
