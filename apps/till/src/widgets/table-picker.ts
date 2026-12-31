import { css, html, nothing, type TemplateResult } from "lit";
import { searchBy } from "@waitron/shared";
import { inNumberOrder } from "@waitron/ui";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { t } from "../i18n/t.js";
import { withJoinedBookings } from "../state/floor-look.js";
import { needsMovingToday, seatsGuests, shownName } from "../state/floor-today.js";
import { tableChoice, tableTarget } from "./table-targets.js";
import type { FloorZone, TableState } from "../api/floor-api.js";

/** The styles {@link tablePicker} needs. */
export const tablePickerStyles = [
  emptyReadMessageStyles,
  css`
    .order-tables {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: var(--wt-space-2);
    }
    .order-tables h3 {
      grid-column: 1 / -1;
      margin: var(--wt-space-2) 0 0;
      color: var(--wt-color-text-muted);
      font-size: var(--wt-font-size-sm);
      text-transform: uppercase;
    }
    .order-tables wt-choice-tile::part(button) {
      justify-content: center;
      text-align: center;
      padding-inline: var(--wt-space-1);
    }
    .table-picker {
      display: flex;
      flex-direction: column;
      gap: var(--wt-space-2);
    }
  `,
];

export interface TablePickerOptions {
  newOrder?: { ownZoneId: string; query: string } | undefined;
  /** The one sentence shown when there is no table. */
  empty: string;
  /** The floor's zones: a table in a closed one has "Closed" after its state. */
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

/** The tables a person picks one of, as listed, each a {@link tableTarget} tile. */
export function tablePicker(
  tables: readonly TableState[],
  pick: (table: TableState) => void,
  { empty, zones, ownPartyId, counter, newOrder }: TablePickerOptions,
): TemplateResult {
  if (newOrder) {
    const found = pickableTables(tables, zones ?? [], newOrder);
    if (!found.length) return emptyReadMessage(empty);
    return html`<div class="order-tables">
      ${found.map((table, i) => {
        const zone = zones?.find((z) => z.id === table.zoneId);
        return html`${
          zone && found[i - 1]?.zoneId !== table.zoneId
            ? html`<h3>${zone.closed ? `${zone.name} · ${t("floor.closed")}` : zone.name}</h3>`
            : nothing
        }${tableChoice(table, "", () => pick(table))}`;
      })}
    </div>`;
  }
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
      ),
    )}
  </div>`;
}

/** The tables a bill may be taken to: every seated table, and a free one only in a zone that seats
 * guests; the rooms in `zones`' order, which is the floor's, each room's tables in number order,
 * and a table in no known room last; each with its joined tables' soonest booking. */
export function pickableTables(
  tables: readonly TableState[],
  zones: readonly FloorZone[],
  newOrder?: TablePickerOptions["newOrder"],
): TableState[] {
  tables = withJoinedBookings(tables);
  if (newOrder) {
    const free = tables.filter(
      (table) =>
        table.party === null &&
        table.condition === "free" &&
        table.state === "free" &&
        !table.today?.takenOff &&
        !needsMovingToday(table),
    );
    tables = searchBy(newOrder.query, free, shownName);
  }
  const room = (table: TableState) => {
    if (newOrder && table.zoneId === newOrder.ownZoneId) return -1;
    const at = zones.findIndex((zone) => zone.id === table.zoneId);
    return at === -1 ? zones.length : at;
  };
  return tables
    .filter(
      (table) => table.party !== null || seatsGuests(zones.find((z) => z.id === table.zoneId)),
    )
    .sort((a, b) => room(a) - room(b) || inNumberOrder(shownName(a), shownName(b)));
}
