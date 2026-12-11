import { toFloorTable, type FloorPulse, type FloorRing, type FloorTable } from "@waitron/ui";
import { decimal, isZeroDecimal } from "@waitron/shared";
import type { TableState } from "../api/floor-api.js";
import type { StringKey } from "../i18n/strings.js";
import { t } from "../i18n/t.js";
import type { MapKind } from "../state/floor-look.js";
import { seatsFor } from "../state/floor-map.js";
import { shownUnder } from "../state/floor-today.js";
import { reminderDueAt } from "../state/release-reminder.js";
import { byPrecedence, lateBand, type TableStateKind } from "../state/table-precedence.js";
import { chipState, heldChip, signalChips } from "../widgets/signal-chips.js";
import { unsentText } from "../widgets/table-details-sheet.js";
import { partyTitle } from "../widgets/table-targets.js";

export const WAITING = {
  clear: {
    state: "floor.needs_clearing",
    title: "floor.clear_title",
    body: "floor.clear_body",
    action: "floor.mark_cleared",
  },
  move: {
    state: "floor.needs_moving",
    title: "floor.move_title",
    body: "floor.move_body",
    action: "floor.mark_moved",
  },
} as const satisfies Record<string, Record<string, StringKey>>;

export type Waiting = keyof typeof WAITING;

export function needsClearing(table: TableState): boolean {
  return table.condition === "needs_clearing";
}

/** The party's name when it says more than the name the table is shown under: a name staff gave,
 * or a joined party's tables as one list. */
export function shownPartyName(
  table: TableState,
  tables: readonly TableState[],
): string | undefined {
  const name = table.party === null ? undefined : partyTitle(table.party, tables);
  return name === undefined || name === shownUnder(table) ? undefined : name;
}

export const PULSE_OF: Partial<Record<MapKind, FloorPulse>> = {
  forgotten: "forgotten",
  overdue: "overdue",
  fire: "fire",
};

export const RING_OF: Partial<Record<TableStateKind, FloorRing>> = {
  forgotten: "forgotten",
  overdue: "overdue",
  fire: "fire",
  waiting: "waiting",
};

/** The table's own Forgotten badge already says a forgotten wait. */
export function tableChips(table: TableState, now: number) {
  const chips = signalChips(table.signals, {
    forgottenShown: lateBand(table) === "forgotten",
    now,
  });
  const held = heldChip(table.signals, reminderDueAt(table.party?.reminder), now);
  return byPrecedence(held === null ? chips : [...chips, held], (chip) =>
    chipState(chip, table.signals),
  );
}

/**
 * A `TableState` carries both the placement half and the occupancy half, so it is passed as both. A
 * seated party's token shows what it still owes; a table needing clearing shows that in the status
 * chip.
 */
export function floorTableToken(
  table: TableState,
  now: number,
  fireDue: boolean,
  tables: readonly TableState[],
): FloorTable {
  const tabTotal =
    table.party === null
      ? table.tabTotal
      : isZeroDecimal(decimal(table.party.outstanding))
        ? null
        : table.party.outstanding;
  const status = needsClearing(table)
    ? {
        id: "needs-clearing",
        label: t("floor.needs_clearing"),
        color: "var(--wt-color-warning)",
      }
    : null;
  return toFloorTable(
    { id: table.id, label: shownUnder(table), seats: seatsFor(table) },
    {
      ...table,
      timingBand: lateBand(table),
      // The server reads a table no party holds as free; one needing clearing must not look ready to seat.
      state: needsClearing(table) ? "open-tab" : table.state,
      tabTotal,
      status,
      reservedTime: table.nextReservation?.time ?? null,
      unsentDrafts: table.party?.unsentDrafts.map((draft) => unsentText(draft)),
      partyName: shownPartyName(table, tables),
      fireDue,
      chips: tableChips(table, now),
    },
  );
}
