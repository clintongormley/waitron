import type { Place } from "./find-bill-places.js";
import { inArray, eq } from "drizzle-orm";
import { floorZones, diningTables, readVenueClock, type Transaction } from "@waitron/db";
import { addDay, businessDayAt } from "@waitron/shared";
import type { BookingAdvanceServices, CustomerBookings } from "@waitron/module";
import { civilDateOf } from "@waitron/reporting";
import type { CustomerSearchHits } from "./customer-search-list.js";
import type { DateWindow, UpcomingBooking } from "./find-bill-types.js";
import { inScope, readZoneScope } from "./zone-access.js";

export async function readUpcoming(
  tx: Transaction,
  seat: CustomerBookings,
  { withoutAmount }: CustomerSearchHits,
  profileId: string,
  now: Date,
  { departmentId, zoneId }: Place,
  dates: DateWindow,
  core: Pick<BookingAdvanceServices, "describeAdvances">,
): Promise<UpcomingBooking[] | undefined> {
  const clock = await readVenueClock(tx);
  const today = civilDateOf(now, clock.timeZone);
  const businessDay = businessDayAt(clock, now);
  if (dates && dates.to < addDay(businessDay, -1)) return undefined;
  const past = dates !== null && Date.parse(dates.endAt) <= now.getTime();
  const coming = await seat.upcoming(tx, withoutAmount, businessDay);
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
  const visible = coming.filter(({ tableId }) => {
    const table = tableId ? zones.get(tableId) : undefined;
    return (
      inScope(scope, table?.zoneId) &&
      (!zoneId || table?.zoneId === zoneId) &&
      (!departmentId || table?.departmentId === departmentId)
    );
  });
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
    .map(({ id, bookingDate, bookingTime, partySize, contactName, tableName }) => ({
      id,
      ...(paid.has(id) && { past: true as const }),
      bookingDate,
      bookingTime,
      partySize,
      contactName,
      tableName,
    }));
}
