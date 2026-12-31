import type { Place } from "./find-bill-places.js";
import { inArray, eq } from "drizzle-orm";
import { floorZones, diningTables, readVenueClock, type Transaction } from "@waitron/db";
import { addDay, businessDayAt } from "@waitron/shared";
import type { BookingAdvanceServices, CustomerBooking, CustomerBookings } from "@waitron/module";
import { civilDateOf } from "@waitron/reporting";
import type { CustomerSearchHits } from "./customer-search-list.js";
import type { DateWindow, UpcomingBooking } from "./find-bill-types.js";
import { VENUE_SERVICE } from "./modules.js";
import { inScope } from "./zone-access.js";

export async function readUpcoming(
  tx: Transaction,
  seat: CustomerBookings,
  { withoutAmount }: CustomerSearchHits,
  profileId: string,
  now: Date,
  place: Place,
  dates: DateWindow,
  core: Pick<BookingAdvanceServices, "describeAdvances">,
): Promise<UpcomingBooking[] | undefined> {
  const clock = await readVenueClock(tx);
  const today = civilDateOf(now, clock.timeZone);
  const businessDay = businessDayAt(clock, now);
  if (dates && dates.to < addDay(businessDay, -1)) return undefined;
  const past = dates !== null && Date.parse(dates.endAt) <= now.getTime();
  const coming = await seat.upcoming(tx, withoutAmount, businessDay);
  const visible = await visibleBookings(tx, coming, profileId, place);
  const upcoming = (row: (typeof visible)[number]) =>
    row.status === "booked" && row.bookingDate >= today;
  const recent = visible.filter(
    (row) =>
      !upcoming(row) && (!dates || (row.bookingDate >= dates.from && row.bookingDate <= dates.to)),
  );
  const paid = new Set(
    (await seat.withPayments(tx, recent, core))
      .filter((row) => row.payments.some((payment) => payment.waiting || payment.usedOn))
      .map((row) => row.id),
  );
  if (past && !paid.size) return undefined;
  return visible
    .filter((row) => (!past && upcoming(row)) || paid.has(row.id))
    .map(({ id, bookingDate, bookingTime, partySize, contactName, tables }) => ({
      id,
      ...(paid.has(id) && { past: true as const }),
      bookingDate,
      bookingTime,
      partySize,
      contactName,
      tables,
    }));
}

/** Every assigned table must be within the profile, but only one needs to match a place filter.
 * Without a table, the profile's department decides visibility. */
export async function visibleBookings(
  tx: Transaction,
  bookings: readonly (CustomerBooking & { departmentId: string })[],
  profileId: string,
  { departmentId, zoneId }: Place = {},
): Promise<CustomerBooking[]> {
  const { allowedZoneIds, departmentId: profileDepartment } = await VENUE_SERVICE.readProfileZones(
    tx,
    profileId,
  );
  const scope = allowedZoneIds === null ? null : new Set(allowedZoneIds);
  const tableIds = bookings.flatMap(({ tables }) => tables.flatMap(({ id }) => id ?? []));
  const places =
    scope === null && !departmentId && !zoneId
      ? []
      : await tx
          .select({
            id: diningTables.id,
            zoneId: diningTables.zoneId,
            departmentId: floorZones.departmentId,
          })
          .from(diningTables)
          .leftJoin(floorZones, eq(floorZones.id, diningTables.zoneId))
          .where(inArray(diningTables.id, [...new Set(tableIds)]));
  const zones = new Map(places.map((table) => [table.id, table]));
  return bookings.filter(({ tables, departmentId: bookingDepartment }) => {
    if (
      !tables.some(({ id }) => id !== null) &&
      profileDepartment !== null &&
      profileDepartment !== bookingDepartment
    )
      return false;
    const held = tables.map(({ id }) => (id ? zones.get(id) : undefined));
    if (!held.every((table) => inScope(scope, table?.zoneId))) return false;
    if (!zoneId && !departmentId) return true;
    return held.some(
      (table) =>
        (!zoneId || table?.zoneId === zoneId) &&
        (!departmentId || table?.departmentId === departmentId),
    );
  });
}
