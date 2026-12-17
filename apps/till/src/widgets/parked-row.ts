import { css, html, nothing } from "lit";
import type { HeldOrderSummary } from "../api/orders-api.js";
import { parkedTime } from "../state/counter-zone-summaries.js";
import { currentLocale } from "../i18n/t.js";
import "@waitron/ui/src/components/wt-choice-tile.js";
import { orderNumberWords } from "./order-number.js";
import { formatMoney, formatDayLength } from "@waitron/shared";
import { orderLabel } from "./order-label.js";
import { paidInPart } from "../state/bill-state.js";
import { counterBalance, counterDishSummary } from "./counter-floor-row.js";

export function parkedRow(o: HeldOrderSummary, now: number, open?: () => void) {
  const dishes = counterDishSummary(o);
  const { label, was } = orderNumberWords(o.orderNumber, o.formerNumbers, true);
  const number = was ? label + " " + was : label;
  const place = orderLabel({ ...o, label: null });
  const amount = formatMoney(o.total, currentLocale());
  const age = formatDayLength(Math.max(0, Math.floor((now - Date.parse(parkedTime(o))) / 60000)));
  return html`<wt-choice-tile
    size="row"
    check-position="none"
    chevron
    data-parked=${o.id}
    .label=${place ? number + " · " + place : number}
    .hint=${paidInPart(o) ? amount + "\n" + counterBalance(o.outstanding) : amount}
    ?disabled=${!open}
    @click=${() => open?.()}
  >
    <span slot="detail">
      ${dishes ? html`<span class="dishes">${dishes}</span> · ` : nothing}${o.parkedBy ? html`<span>${o.parkedBy}</span> · ` : nothing}${age}
    </span>
  </wt-choice-tile>`;
}

export const parkedRowStyles = css`
  [data-parked]::part(button) {
    min-height: calc(14 * var(--wt-space-1));
  }
  [data-parked]::part(label) {
    font-size: calc(var(--wt-font-size-md) * 17 / 14);
  }
  [data-parked]::part(detail) {
    contain: inline-size;
  }
  [data-parked] [slot="detail"] {
    display: flex;
    gap: var(--wt-space-1);
    white-space: nowrap;
    overflow: hidden;
  }
  [data-parked] [slot="detail"] > span {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  [data-parked] [slot="detail"] > .dishes {
    flex-shrink: 1000;
    min-inline-size: min(4ch, 25%);
  }
  wt-choice-tile[data-parked]::part(hint) {
    color: var(--wt-color-text-muted);
    font-weight: var(--wt-font-weight-normal);
    white-space: pre-line;
    font-variant-numeric: tabular-nums;
    font-size: var(--wt-font-size-sm);
  }
  wt-choice-tile[data-parked]::part(hint)::first-line {
    font-size: calc((var(--wt-font-size-sm) + var(--wt-font-size-md)) / 2);
    color: var(--wt-color-text);
    font-weight: var(--wt-font-weight-medium);
  }
`;
