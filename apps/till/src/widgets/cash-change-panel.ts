import { css, html, nothing } from "lit";
import { formatMoney } from "@waitron/shared";
import { currentLocale, fill, t } from "../i18n/t.js";

export const cashChangePanelStyles = css`
  .cash-change {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin: calc(var(--wt-space-2) - var(--wt-space-1) / 2) var(--wt-space-3);
    padding: var(--wt-space-3) var(--wt-space-4);
    border-radius: calc(var(--wt-radius-md) + var(--wt-space-1) / 2);
    background: var(--wt-color-surface-lifted);
    font-size: var(--wt-text-control-font-size);
    line-height: 1.35;
  }

  .cash-change strong {
    font-size: calc(var(--wt-font-size-xl) + var(--wt-space-1));
    font-weight: bolder;
    font-variant-numeric: tabular-nums;
  }

  .cash-change strong.unknown {
    color: var(--wt-color-text-muted);
  }

  .cash-change small {
    display: block;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
`;

export function cashChangePanel(change: string | null, tendered?: string) {
  const money = (value: string) => formatMoney(value, currentLocale());
  return html`<div
    class="cash-change"
    data-cash-change
    ?data-paid-cash-change=${tendered !== undefined}
  >
    <span>
      ${t(tendered === undefined ? "bill_pay.change" : "paid.cash_give_back")}
      ${tendered === undefined ? nothing : html`<small>${fill(t("paid.cash_took"), { amount: money(tendered) })}</small>`}
    </span>
    ${change === null ? html`<strong class="unknown">–</strong>` : html`<strong>${money(change)}</strong>`}
  </div>`;
}
