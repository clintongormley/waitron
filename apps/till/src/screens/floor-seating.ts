import type { FloorBookingChoice } from "@waitron/module";
import { html, nothing } from "lit";
import type { TillApi } from "../api/client.js";
import type { SeatBookings, TableState } from "../api/floor-api.js";
import { seatingCapacity } from "../state/floor-map.js";
import { seatGroupName, seatTableNames } from "../state/floor-today.js";
import type { SeatConfirmDetail } from "../widgets/seat-dialog.js";
import "../widgets/seat-dialog.js";

export interface FloorSeating {
  table: TableState;
  heading: string;
  withTableIds?: string[];
  booking: SeatBookings["booking"] | undefined;
  warnings?: SeatBookings["warnings"];
  failed?: boolean;
  bookingChanged?: boolean;
  choices?: FloorBookingChoice[];
}

export function seatHeading(table: TableState, members: readonly TableState[] | null) {
  const heading = members === null ? table.label : seatGroupName(members);
  return { heading };
}

export async function readSeatBooking(
  api: TillApi | undefined,
  { table: { id }, withTableIds }: FloorSeating,
) {
  try {
    const data = await api?.getSeatBooking(id, withTableIds ?? []);
    return data ?? { booking: null, warnings: [] };
  } catch {
    return { booking: null, failed: true };
  }
}

export function floorSeatDialog(
  seating: FloorSeating | null,
  host: import("./till-floor-screen.js").TillFloorScreen,
  confirm: (detail: SeatConfirmDetail, seating: FloorSeating) => void,
  retry: (seat: FloorSeating) => Promise<void>,
  cancel: () => void,
) {
  if (seating === null) return nothing;
  const { tables, zones, live, billOrders: orders, refreshCounterOrders: refresh } = host;
  return html`<till-seat-dialog
    .api=${host.api}
    .floor=${{ tables, zones, live, orders, refresh }}
    .tableLabel=${seating.heading}
    .bookingChanged=${!!seating.bookingChanged}
    .choices=${seating.choices ?? []}
    .tableId=${seating.table.id}
    .booking=${seating.booking?.tableLabels ? { ...seating.booking, tableLabel: seatTableNames(seating.booking.tableLabels) } : seating.booking}
    .warnings=${seating.warnings ?? []}
    .retryBookings=${seating.failed ? () => retry(seating) : undefined}
    .room=${zones.find((zone) => zone.id === seating.table.zoneId)?.name ?? ""}
    .seats=${seatingCapacity(tables, seating.table.id, seating.withTableIds)}
    @booking-payments-changed=${() => retry(seating)}
    @open-table=${cancel}
    @open-parked=${cancel}
    @open-reopened-bill=${cancel}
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
