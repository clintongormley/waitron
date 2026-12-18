import { html, nothing } from "lit";
import type { TillApi } from "../api/client.js";
import type { FloorZone, SeatBookings, TableState } from "../api/floor-api.js";
import { seatingCapacity } from "../state/floor-map.js";
import { groupName, shownName } from "../state/floor-today.js";
import type { SeatConfirmDetail } from "../widgets/seat-dialog.js";
import "../widgets/seat-dialog.js";

export interface FloorSeating {
  table: TableState;
  heading: string;
  withTableIds?: string[];
  booking: SeatBookings["booking"] | undefined;
  warnings?: SeatBookings["warnings"];
  failed?: boolean;
}

export function seatHeading(table: TableState, members: readonly TableState[] | null) {
  const heading = members === null ? shownName(table) : groupName(members);
  return { heading };
}

export async function readSeatBooking(
  api: TillApi | undefined,
  { table: { id }, withTableIds }: FloorSeating,
) {
  try {
    const data = withTableIds
      ? await api?.getSeatBooking(id, withTableIds)
      : await api?.getSeatBooking(id);
    return data ?? { booking: null, warnings: [] };
  } catch {
    return { booking: null, failed: true };
  }
}

export function floorSeatDialog(
  seating: FloorSeating | null,
  tables: readonly TableState[],
  zones: readonly FloorZone[],
  confirm: (detail: SeatConfirmDetail, seating: FloorSeating) => void,
  retry: (seat: FloorSeating) => void,
  cancel: () => void,
) {
  if (seating === null) return nothing;
  return html`<till-seat-dialog
    .tableLabel=${seating.heading}
    .booking=${seating.booking}
    .warnings=${seating.warnings ?? []}
    .retryBookings=${seating.failed ? () => retry(seating) : undefined}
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
