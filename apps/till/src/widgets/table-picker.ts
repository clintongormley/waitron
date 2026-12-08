import { css, html, nothing, type TemplateResult } from "lit";
import { inNumberOrder } from "@waitron/ui";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { t } from "../i18n/t.js";
import { seatsGuests, shownName } from "../state/floor-today.js";
import { tableTarget } from "./table-targets.js";
import type { FloorZone, TableState } from "../api/floor-api.js";

/** The styles {@link tablePicker} needs. */
export const tablePickerStyles = [
  emptyReadMessageStyles,
  css`
    .table-picker {
      display: flex;
      flex-direction: column;
      gap: var(--wt-space-2);
    }
  `,
];

export interface TablePickerOptions {
  /** The one sentence shown when there is no table. */
  empty: string;
  /** The floor's zones: a table in a closed one reads "Free · Closed". */
  zones?: readonly FloorZone[] | undefined;
  /** The acting party, whose tables read as theirs. */
  ownPartyId?: string | undefined;
  /** The till's counter, drawn first by {@link counterTarget}. */
  counter?: { closed: boolean; pick: () => void } | undefined;
}

/** The counter as a place to take a bill: "The counter", hinted "Closed" while its zone is. */
export function counterTarget(closed: boolean, pick: () => void): TemplateResult {
  return html`<wt-choice-tile
    check-position="none"
    data-target="counter"
    .label=${t("table.to_counter")}
    .hint=${closed ? t("floor.closed") : ""}
    @click=${pick}
  ></wt-choice-tile>`;
}

/** The tables a person picks one of, as listed, each a {@link tableTarget} tile. A party with no
 * name of its own reads "Seated". */
export function tablePicker(
  tables: readonly TableState[],
  pick: (table: TableState) => void,
  { empty, zones, ownPartyId, counter }: TablePickerOptions,
): TemplateResult {
  if (tables.length === 0 && counter === undefined) return emptyReadMessage(empty);
  return html`<div class="table-picker">
    ${counter === undefined ? nothing : counterTarget(counter.closed, counter.pick)}
    ${tables.length === 0 ? emptyReadMessage(empty) : nothing}
    ${tables.map((table) =>
      tableTarget(
        table,
        ownPartyId,
        pick,
        zones?.some((zone) => zone.id === table.zoneId && zone.closed) ?? false,
        undefined,
        table.party !== null && table.party.name === null ? t("floor.status_seated") : undefined,
      ),
    )}
  </div>`;
}

/** The tables a bill may be taken to: every seated table, and a free one only in a zone that seats
 * guests, sorted by shown name. */
export function pickableTables(
  tables: readonly TableState[],
  zones: readonly FloorZone[],
): TableState[] {
  return tables
    .filter(
      (table) => table.party !== null || seatsGuests(zones.find((z) => z.id === table.zoneId)),
    )
    .sort((a, b) => inNumberOrder(shownName(a), shownName(b)));
}
