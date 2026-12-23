import type { RefundRight } from "../state/bill-state.js";
import { centsToDecimal, stringToCents } from "@waitron/shared";
import type { BillPaymentView, RefundDestination } from "../api/payments-api.js";
import {
  refundSubmissionFor,
  type RefundAsk,
  type RefundSubmission,
} from "../state/bill-payment.js";
import { compareDecimal, decimal, formatMoney, type Decimal } from "@waitron/shared";
import type { GiveBackPurpose, GiveBackWay } from "../api/give-back-types.js";
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, fill, t } from "../i18n/t.js";

export function cashPayoutAmountText(amount: string) {
  return fill(t("refund_payout.amount"), { amount: formatMoney(amount, currentLocale()) });
}

export function cashPayoutRefusal(code: string): string | undefined {
  return code === "drawer.no_printer" ? t("refund_payout.no_drawer") : undefined;
}

export type RefundPayout = "card" | "cash";

/** Where a refund of `amount` goes, named only when the one payment it takes from holds all of
 * it: a refund takes no more than its one payment holds. */
function wholePayout(card: boolean, held: string, amount: Decimal): RefundPayout | undefined {
  if (compareDecimal(decimal(held), amount) < 0) return undefined;
  return card ? "card" : "cash";
}

export function extraPayout(
  purpose: GiveBackPurpose | null,
  way: GiveBackWay | undefined,
  amount: Decimal | null,
): RefundPayout | undefined {
  if (purpose !== "extra" || way === undefined || amount === null) return undefined;
  return wholePayout(way.way !== "cash", way.extraLeft, amount);
}

/** `plain` when where the money goes is not known. */
export function refundText(amount: string, payout: RefundPayout | undefined, plain: StringKey) {
  const key =
    payout === undefined
      ? plain
      : payout === "card"
        ? "give_back.uw_card_any"
        : "give_back.uw_cash";
  return fill(t(key), { amount });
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
