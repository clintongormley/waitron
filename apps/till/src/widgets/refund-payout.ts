import { css, html, nothing } from "lit";
import { compareDecimal, decimal, formatMoney, type Decimal } from "@waitron/shared";
import type { GiveBackPurpose, GiveBackWay } from "../api/give-back-types.js";
import type { BillPaymentView } from "../api/payments-api.js";
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { refundableOf } from "../state/bill-payment.js";

export const cashPayoutStyles = css`
  .payout-hint {
    display: block;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
`;

export function refundPayout(
  cashInstead: boolean,
  onChoice: (cash: boolean) => void,
  {
    disabled = false,
    cardAllowed = true,
    cashAllowed = true,
    legend = t("give_back.how"),
    cashHint = "",
  } = {},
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
      <span>
        ${t(cash ? "refund_payout.cash" : "refund_payout.card")}
        ${cash && cashHint ? html`<span class="payout-hint">${cashHint}</span>` : nothing}
      </span>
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

export function overpaidPayout(
  payment: BillPaymentView | undefined,
  excess: string,
): RefundPayout | undefined {
  if (payment === undefined || payment.method === "booking_advance") return undefined;
  return wholePayout(payment.method === "card", refundableOf(payment).applied, decimal(excess));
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
