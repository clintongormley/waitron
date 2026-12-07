import { html, nothing } from "lit";
import type { FloorSeatBooking } from "@waitron/module";
import type { TillApi } from "../api/client.js";
import type { FloorZone, TableState } from "../api/floor-api.js";
import { seatingCapacity } from "../state/floor-map.js";
import { groupName, shownName, withoutTodaysNames } from "../state/floor-today.js";
import type { SeatConfirmDetail } from "../widgets/seat-dialog.js";
import "../widgets/seat-dialog.js";

export interface FloorSeating {
  table: TableState;
  heading: string;
  named: boolean;
  withTableIds?: string[];
  /** The seating choices wait until the private read returns a booking or null. */
  booking: FloorSeatBooking | null | undefined;
}

export function seatHeading(table: TableState, members: readonly TableState[] | null) {
  const heading = members === null ? shownName(table) : groupName(members);
  const saved = members === null ? table.label : groupName(members.map(withoutTodaysNames));
  return { heading, named: heading !== saved };
}

export async function readSeatBooking(api: TillApi | undefined, tableId: string) {
  try {
    return (await api?.getSeatBooking(tableId)) ?? null;
  } catch {
    // A failed optional read still leaves the walk-in form available.
    return null;
  }
}

export function floorSeatDialog(
  seating: FloorSeating | null,
  tables: readonly TableState[],
  zones: readonly FloorZone[],
  confirm: (detail: SeatConfirmDetail, seating: FloorSeating) => void,
  cancel: () => void,
) {
  if (seating === null) return nothing;
  return html`<till-seat-dialog
    .tableLabel=${seating.heading}
    .named=${seating.named}
    .booking=${seating.booking}
    .room=${zones.find((zone) => zone.id === seating.table.zoneId)?.name ?? ""}
    .seats=${seatingCapacity(tables, seating.table.id, seating.withTableIds)}
    @seat-confirm=${(event: CustomEvent<SeatConfirmDetail>) => {
      event.stopPropagation();
      confirm(event.detail, seating);
    }}
    @seat-cancel=${(event: Event) => {
      event.stopPropagation();
      cancel();
    }}
  ></till-seat-dialog>`;
}
