import type { Transaction } from "@waitron/db";
import type { FloorAnnotator } from "@waitron/module";
import { seatBookingWindow } from "@waitron/venue-service";
import { bookingRoomFor } from "./booking-room.js";
import { bookingsForDay } from "./floor-booking-warnings.js";
import type { TillApiDeps } from "./till-api-deps.js";

/**
 * The bookings on `tableIds` that Seat names. `walkIn` is given only where the guests to be seated
 * may be a walk-in: one its stay reaches 2 hours from now or later is left out if it moves.
 */
export async function bookingsToWarnOf(
  tx: Transaction,
  deps: Pick<TillApiDeps, "tableRemovals" | "customerBookings">,
  ask: { departmentId: string; now: Date; tableIds: readonly string[] },
  walkIn: FloorAnnotator["seating"] | null,
) {
  const window = await seatBookingWindow(tx, ask.departmentId, ask.now);
  if (!window) return [];
  const room = bookingRoomFor(() => ask.now, deps.customerBookings);
  const reach = await walkIn?.walkInReach(tx, room, ask);
  const rows = await bookingsForDay(tx, deps.tableRemovals ?? [], ask.tableIds, window);
  return rows.filter(({ id, date, time }) => {
    const reached = reach?.get(id);
    return reached ? reached === "stays" : window.includes(date, time);
  });
}
