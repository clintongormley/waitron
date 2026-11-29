import type { Transaction } from "@waitron/db";
import type { TableRemoval } from "@waitron/module";
import type { floorBookingWindow } from "@waitron/venue-service";
import type { LayoutTable } from "./floor-plan.js";

type BookingWindow = NonNullable<Awaited<ReturnType<typeof floorBookingWindow>>>;

export interface FloorBookingWarning {
  guestName: string;
  tableLabel: string;
  time: string;
  joined: boolean;
}

function placeOf(table: LayoutTable | undefined, layout: ReadonlyMap<string, LayoutTable>) {
  const group = table?.partOf == null ? undefined : layout.get(table.partOf);
  if (group?.placement != null) return group;
  return table?.placement == null ? undefined : table;
}

export async function floorBookingWarnings(
  tx: Transaction,
  removals: readonly TableRemoval[],
  window: BookingWindow,
  followers: ReadonlyMap<string, string>,
  before: readonly LayoutTable[],
  after: readonly LayoutTable[],
): Promise<FloorBookingWarning[]> {
  const previous = new Map(before.map((table) => [table.id, table]));
  const current = new Map(after.map((table) => [table.id, table]));
  const affected = new Map<string, { tableLabel: string; joined: boolean }>();
  for (const [masterId, liveId] of followers) {
    const oldPlace = placeOf(previous.get(masterId), previous);
    const newPlace = placeOf(current.get(masterId), current);
    if (
      oldPlace?.id === newPlace?.id &&
      oldPlace?.label === newPlace?.label &&
      JSON.stringify(oldPlace?.placement) === JSON.stringify(newPlace?.placement)
    )
      continue;
    const displayed = newPlace ?? oldPlace;
    if (displayed !== undefined)
      affected.set(liveId, { tableLabel: displayed.label, joined: displayed.id !== masterId });
  }
  if (affected.size === 0) return [];

  const warnings: FloorBookingWarning[] = [];
  const ids = [...affected.keys()];
  for (const removal of removals) {
    const bookings = await removal.bookingsOnTables?.(tx, ids, window.fromDate, window.throughDate);
    for (const booking of bookings ?? []) {
      const place = affected.get(booking.tableId);
      if (place !== undefined && window.includes(booking.date, booking.time)) {
        warnings.push({ guestName: booking.guestName, time: booking.time, ...place });
      }
    }
  }
  return warnings;
}
