import { html, nothing } from "lit";
import { formatMoney } from "@waitron/shared";
import "../components/wt-choice-tile.js";
import { billMoneyWords } from "../i18n/bill-money-strings.js";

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
            .hint=${billMoneyWords(locale)["give_back.method_limit"].replace("{amount}", formatMoney(row.most, locale))}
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
