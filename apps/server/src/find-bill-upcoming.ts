import type { Place } from "./find-bill-places.js";
import { inArray, eq } from "drizzle-orm";
import { floorZones, diningTables, readVenueClock, type Transaction } from "@waitron/db";
import type { CustomerBookings } from "@waitron/module";
import { civilDateOf } from "@waitron/reporting";
import type { CustomerSearchHits } from "./customer-search-list.js";
import type { UpcomingBooking } from "./find-bill-types.js";
import { inScope, readZoneScope } from "./zone-access.js";

/** The bookings of `hits` still to come at `now`, at a table of the profile's zones or at none. */
export async function readUpcoming(
  tx: Transaction,
  seat: CustomerBookings,
  { withoutAmount }: CustomerSearchHits,
  profileId: string,
  now: Date,
  { departmentId, zoneId }: Place = {},
): Promise<UpcomingBooking[]> {
  const { timeZone } = await readVenueClock(tx);
  const coming = await seat.upcoming(tx, withoutAmount, civilDateOf(now, timeZone));
  const scope = await readZoneScope(tx, profileId);
  const tableIds = coming.flatMap(({ tableId }) => tableId ?? []);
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
  return coming
    .filter(({ tableId }) => {
      const table = tableId ? zones.get(tableId) : undefined;
      return (
        inScope(scope, table?.zoneId) &&
        (!zoneId || table?.zoneId === zoneId) &&
        (!departmentId || table?.departmentId === departmentId)
      );
    })
    .map(({ id, bookingDate, bookingTime, partySize, contactName, tableName }) => ({
      id,
      bookingDate,
      bookingTime,
      partySize,
      contactName,
      tableName,
    }));
}
