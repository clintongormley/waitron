import type { Place } from "./find-bill-places.js";
import { inArray, eq } from "drizzle-orm";
import { floorZones, diningTables, readVenueClock, type Transaction } from "@waitron/db";
import type { CustomerBooking, CustomerBookings } from "@waitron/module";
import { civilDateOf } from "@waitron/reporting";
import type { CustomerSearchHits } from "./customer-search-list.js";
import type { UpcomingBooking } from "./find-bill-types.js";
import { VENUE_SERVICE } from "./modules.js";
import { inScope } from "./zone-access.js";

/** The bookings of `hits` still to come at `now`, within the profile’s department and zones. */
export async function readUpcoming(
  tx: Transaction,
  seat: CustomerBookings,
  { withoutAmount }: CustomerSearchHits,
  profileId: string,
  now: Date,
  place?: Place,
): Promise<UpcomingBooking[]> {
  const { timeZone } = await readVenueClock(tx);
  const coming = await seat.upcoming(tx, withoutAmount, civilDateOf(now, timeZone));
  return (await visibleBookings(tx, coming, profileId, place)).map(
    ({ id, bookingDate, bookingTime, partySize, contactName, tableName }) => ({
      id,
      bookingDate,
      bookingTime,
      partySize,
      contactName,
      tableName,
    }),
  );
}

/** Those of `bookings` at a table of the profile's zones, or, unless a place is chosen, at none in
 * the profile's department. */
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
  const tableIds = bookings.flatMap(({ tableId }) => tableId ?? []);
  const tables =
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
  const zones = new Map(tables.map((table) => [table.id, table]));
  return bookings.filter(({ tableId, departmentId: bookingDepartment }) => {
    if (!tableId && profileDepartment !== null && profileDepartment !== bookingDepartment)
      return false;
    const table = tableId ? zones.get(tableId) : undefined;
    return (
      inScope(scope, table?.zoneId) &&
      (!zoneId || table?.zoneId === zoneId) &&
      (!departmentId || table?.departmentId === departmentId)
    );
  });
}
