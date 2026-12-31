import { markIncidentHandled, recordIncident } from "@waitron/core";
import { AppError, businessDayAt, jobOrigin } from "@waitron/shared";
import { and, eq, gte, inArray, isNull, isNotNull, notExists } from "drizzle-orm";
import { HOLDS_TABLES, bookings, bookingTables } from "@waitron/bookings";
import { incidents, readVenueClock, type Transaction } from "@waitron/db";

declare module "@waitron/shared" {
  interface ErrorParams {
    "booking.no_table": { count: number; businessDay: string; bookingIds: string[] };
  }
}

export async function refreshBookingWarning(tx: Transaction, losses: Set<string>, now: Date) {
  const code = "booking.no_table";
  const [open] = await tx
    .select({ id: incidents.id, params: incidents.params })
    .from(incidents)
    .where(and(eq(incidents.code, code), isNull(incidents.acknowledgedAt)));
  const ids = [...losses, ...((open?.params.bookingIds as string[]) ?? [])];
  if (!ids.length) return;
  const today = businessDayAt(await readVenueClock(tx), now);
  const rows = await tx
    .select({ id: bookings.id, day: bookings.businessDay })
    .from(bookings)
    .where(
      and(
        inArray(bookings.id, ids),
        inArray(bookings.status, HOLDS_TABLES),
        gte(bookings.businessDay, today),
        notExists(
          tx
            .select()
            .from(bookingTables)
            .where(and(eq(bookingTables.bookingId, bookings.id), isNotNull(bookingTables.tableId))),
        ),
      ),
    )
    .orderBy(bookings.businessDay, bookings.id);
  if (!rows.length) {
    if (open) await markIncidentHandled(tx, { id: open.id, personId: null, handledAt: now });
    return;
  }
  const params = {
    count: rows.length,
    businessDay: rows[0]!.day,
    bookingIds: rows.map((r) => r.id),
  };
  if (!open)
    await recordIncident(tx, {
      origin: jobOrigin("dashboard"),
      error: new AppError(code, params),
      severity: "warning",
      detectedAt: now,
    });
  else if (JSON.stringify(open.params) !== JSON.stringify(params))
    await tx.update(incidents).set({ params }).where(eq(incidents.id, open.id));
}
