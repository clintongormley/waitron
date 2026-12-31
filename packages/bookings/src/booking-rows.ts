import { diningTables, type Transaction } from "@waitron/db";
import type { CustomerBooking } from "@waitron/module";
import { AppError } from "@waitron/shared";
import { asc, inArray, getTableColumns, sql, type SQL } from "drizzle-orm";
import { bookings, bookingTables } from "./schema/bookings.js";

// Qualify bookings.id explicitly: inside this subquery a bare id belongs to a table assignment.
export const heldTables = sql`(
  select json_group_array(json_object('id', bt.table_id, 'name', coalesce(d.label, bt.table_label))
    order by bt.position)
  from booking_tables bt left join dining_tables d on d.id = bt.table_id
  where bt.booking_id = bookings.id
)`.mapWith((value: string) => JSON.parse(value) as CustomerBooking["tables"]);

export function bookingsWhere(tx: Transaction, which: SQL) {
  return tx
    .select({ ...getTableColumns(bookings), tables: heldTables })
    .from(bookings)
    .where(which)
    .orderBy(asc(bookings.arrivesAt), asc(bookings.id));
}

export async function requireOneZone(tx: Transaction, ids: readonly string[]) {
  if (ids.length > 1) {
    const rows = await tx
      .select({ id: diningTables.id, zone: diningTables.zoneId, label: diningTables.label })
      .from(diningTables)
      .where(inArray(diningTables.id, ids));
    const byId = new Map(rows.map((row) => [row.id, row]));
    const first = byId.get(ids[0]!)!;
    for (const id of ids.slice(1)) {
      const other = byId.get(id)!;
      if (other.zone !== first.zone)
        throw new AppError("booking.tables_in_different_zones", {
          field: "tableId",
          firstTable: first.label,
          secondTable: other.label,
        });
    }
  }
}

export async function insertTables(tx: Transaction, bookingId: string, ids: readonly string[]) {
  await requireOneZone(tx, ids);
  if (ids.length)
    await tx
      .insert(bookingTables)
      .values(ids.map((tableId, position) => ({ bookingId, tableId, position })));
}
