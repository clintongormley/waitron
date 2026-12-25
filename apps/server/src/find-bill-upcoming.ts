import { inArray } from "drizzle-orm";
import { diningTables, readVenueClock, type Transaction } from "@waitron/db";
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
): Promise<UpcomingBooking[]> {
  const { timeZone } = await readVenueClock(tx);
  const coming = await seat.upcoming(tx, withoutAmount, civilDateOf(now, timeZone));
  const scope = await readZoneScope(tx, profileId);
  const tableIds = coming.flatMap(({ tableId }) => tableId ?? []);
  const tables =
    scope === null
      ? []
      : await tx
          .select({ id: diningTables.id, zoneId: diningTables.zoneId })
          .from(diningTables)
          .where(inArray(diningTables.id, [...new Set(tableIds)]));
  const zones = new Map(tables.map(({ id, zoneId }) => [id, zoneId]));
  return coming
    .filter(({ tableId }) => tableId === null || inScope(scope, zones.get(tableId)))
    .map(({ id, bookingDate, bookingTime, partySize, contactName, tableName }) => ({
      id,
      bookingDate,
      bookingTime,
      partySize,
      contactName,
      tableName,
    }));
}
