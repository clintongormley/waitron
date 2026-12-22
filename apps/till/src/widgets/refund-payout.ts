import { centsToDecimal, stringToCents } from "@waitron/shared";
import type { BillPaymentView, RefundDestination } from "../api/payments-api.js";
import {
  refundableOf,
  refundSubmissionFor,
  type RefundAsk,
  type RefundSubmission,
} from "../state/bill-payment.js";
import { html } from "lit";
import { compareDecimal, decimal, formatMoney, type Decimal } from "@waitron/shared";
import type { GiveBackPurpose, GiveBackWay } from "../api/give-back-types.js";
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, fill, t } from "../i18n/t.js";

export function refundPayout(
  cashInstead: boolean,
  onChoice: (cash: boolean) => void,
  { disabled = false, cardAllowed = true, cashAllowed = true, legend = t("give_back.how") } = {},
) {
  const option = (cash: boolean, enabled: boolean) =>
    html`<label class="option">
      <input
        type="radio"
        name="refundPayout"
        value=${cash ? "cash" : "card"}
        .checked=${cashInstead === cash}
        .disabled=${!enabled}
        @change=${() => onChoice(cash)}
      />
      <span> ${t(cash ? "refund_payout.cash" : "refund_payout.card")} </span>
    </label>`;
  return html`<fieldset class="choice" ?disabled=${disabled}>
    <legend>${legend}</legend>
    <div class="options">${option(false, cardAllowed)}${option(true, cashAllowed)}</div>
  </fieldset>`;
}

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
  cashInstead: boolean,
  amount: Decimal | null,
): RefundPayout | undefined {
  if (purpose !== "extra" || way === undefined || amount === null) return undefined;
  return wholePayout(way.way !== "cash" && !cashInstead, way.extraLeft, amount);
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

// Each card offer names its share. Only the rest of the combined Cash offer comes from cash payments.
export function cashParts(
  payments: BillPaymentView[],
  offers: RefundDestination[],
  amount: string,
  keptCash?: (paymentId: string) => string,
) {
  const cards = new Map(
    offers.filter((o) => o.method === "card").map((o) => [o.paymentId, stringToCents(o.maximum)]),
  );
  let cash = stringToCents(offers[0]!.maximum);
  for (const share of cards.values()) cash -= share;
  let left = stringToCents(amount);
  return payments.flatMap((payment) => {
    const limit =
      payment.method === "cash"
        ? Math.min(
            cash,
            keptCash
              ? stringToCents(keptCash(payment.id))
              : stringToCents(payment.refundableWithoutOwing ?? refundableOf(payment).applied) -
                  stringToCents(payment.refundable?.tip ?? "0"),
          )
        : (cards.get(payment.id) ?? 0);
    const cents = Math.min(left, limit);
    if (cents <= 0) return [];
    if (payment.method === "cash") cash -= cents;
    left -= cents;
    return [{ payment, amount: centsToDecimal(cents) }];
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
