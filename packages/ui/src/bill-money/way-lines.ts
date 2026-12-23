import { css, html, nothing } from "lit";
import { formatMoney } from "@waitron/shared";
import "../components/wt-choice-tile.js";
import { billMoneyWords, fill } from "../i18n/bill-money-strings.js";

export interface RefundWayRow {
  id: string;
  name: string;
  detail: string;
  most: string;
  reason?: string;
  choose: () => void;
}

export function wayLines(
  rows: readonly RefundWayRow[],
  chosen: string,
  locale: string,
  {
    label = billMoneyWords(locale)["give_back.how"],
    busy = false,
  }: { label?: string; busy?: boolean } = {},
) {
  if (rows.length === 1 && !rows[0]!.reason)
    return html`<p data-way=${rows[0]!.id}>${rows[0]!.name}</p>`;
  return html`<fieldset class="choice" data-how aria-label=${label}>
    ${rows.map(
      (row) =>
        html`<wt-choice-tile
            check-position="hidden"
            data-way=${row.id}
            .label=${row.name}
            .hint=${fill(billMoneyWords(locale)["give_back.method_limit"], { amount: formatMoney(row.most, locale) })}
            .selected=${row.id === chosen}
            ?disabled=${busy || !!row.reason}
            @click=${() => {
              if (!busy && !row.reason) row.choose();
            }}
            ><span slot="detail">${row.detail}</span></wt-choice-tile
          >
          ${row.reason ? html`<p class="reason" data-way-reason=${row.id}>${row.reason}</p>` : nothing}`,
    )}
  </fieldset>`;
}

export const wayLinesStyles = css`
  p[data-way],
  [data-way-reason] {
    overflow-wrap: anywhere;
    margin: 0;
  }
  [data-way-reason] {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  fieldset[data-how] {
    margin: 0;
    padding: 0;
    border: none;
    min-width: 0;
  }
  .choice {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-1);
  }

  wt-choice-tile {
    display: block;
    margin-block-end: var(--wt-space-2);
  }

  wt-choice-tile[data-choice]:last-child {
    margin-block-end: 0;
  }

  wt-choice-tile::part(button) {
    padding-block: var(--wt-space-2);
  }

  [data-how] wt-choice-tile::part(hint) {
    color: var(--wt-color-text);
    font-weight: var(--wt-font-weight-bold);
    font-variant-numeric: tabular-nums;
  }
`;
