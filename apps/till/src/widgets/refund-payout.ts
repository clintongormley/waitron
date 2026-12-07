import { css, html, nothing } from "lit";
import { formatMoney } from "@waitron/shared";
import { currentLocale, fill, t } from "../i18n/t.js";

export const cashPayoutStyles = css`
  [data-cash-payout-note] {
    background: var(--wt-color-notice-info-tint);
    color: var(--wt-color-notice-text);
    padding: var(--wt-space-3);
    border-radius: var(--wt-radius-md);
  }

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

export function cashPayoutNote(amount: string | null, forCard = true) {
  return amount === null
    ? nothing
    : html`<p data-cash-payout-note>
        <strong>${cashPayoutAmountText(amount)}</strong>
        ${t(forCard ? "refund_payout.drawer" : "refund_payout.cash_drawer")}
      </p>`;
}

export function cashPayoutRefusal(code: string): string | undefined {
  return code === "drawer.no_printer" ? t("refund_payout.no_drawer") : undefined;
}
