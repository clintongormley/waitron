import { sql, type SQL } from "drizzle-orm";
import { check, foreignKey, unique, type SQLiteColumn } from "drizzle-orm/sqlite-core";
import { count, id, label, money, newId, nowIso, table, tsString } from "./columns.js";
import { devices } from "./devices.js";
import { persons } from "./identity/persons.js";
import { workingOrders } from "./orders.js";
import { originChecks, sourceColumn } from "./origin.js";
import { parties } from "./parties.js";
import { sales } from "./sales.js";

/**
 * A bill left without being paid: the invoice it is owed against and the amount that invoice still
 * owed when it was left. `party_id` is null for a bill with no table. Append-only.
 */
export const unpaidDepartures = table(
  "unpaid_departures",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    partyId: id("party_id"),
    workingOrderId: id("working_order_id").notNull(),
    saleId: id("sale_id").notNull(),
    amount: money("amount").notNull(),
    reason: label("reason").notNull(),
    /** Both null for a bill the day close left unpaid, and only then. */
    recordedBy: id("recorded_by"),
    authorizedBy: id("authorized_by"),
    source: sourceColumn("source").notNull(),
    deviceId: id("device_id").references(() => devices.id, { onDelete: "restrict" }),
    recordedAt: tsString("recorded_at").notNull().$defaultFn(nowIso),
    /** How many times a person had reopened the bill when it was left. */
    reopenings: count("reopenings").notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.partyId],
      foreignColumns: [parties.id],
      name: "unpaid_departures_party_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.workingOrderId],
      foreignColumns: [workingOrders.id],
      name: "unpaid_departures_working_order_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.saleId],
      foreignColumns: [sales.id],
      name: "unpaid_departures_sale_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.recordedBy],
      foreignColumns: [persons.id],
      name: "unpaid_departures_recorded_by_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.authorizedBy],
      foreignColumns: [persons.id],
      name: "unpaid_departures_authorized_by_fk",
    }).onDelete("restrict"),
    unique("unpaid_departures_working_order_key").on(t.workingOrderId, t.reopenings),
    check("unpaid_departures_amount_ck", sql`${t.amount} > 0`),
    check(
      "unpaid_departures_reopenings_ck",
      sql`typeof(${t.reopenings}) = 'integer' and ${t.reopenings} >= 0`,
    ),
    check(
      "unpaid_departures_person_ck",
      sql`(${t.recordedBy} is null) = (${t.source} = 'business_day_close')
        and (${t.authorizedBy} is null) = (${t.source} = 'business_day_close')`,
    ),
    ...originChecks("unpaid_departures", t.source, t.deviceId),
  ],
);

/** How many times a person has reopened the bill. The box's own reopening corrects a bill that stays
 * left unpaid, so it is not counted. */
export const reopeningsByPerson = (billId: SQL | SQLiteColumn | string): SQL<number> =>
  sql`(select count(*) from bill_reopenings br
    where br.working_order_id = ${billId} and br.reopened_by_close = 0)`;

/** Whether the row of `departure`, the table or its alias in raw SQL, still leaves the bill `billId`
 * unpaid: it is that bill's, and no person has reopened the bill since. At most one row of a bill
 * does. Counted, never compared by time: a clock can step back. */
export const standingDeparture = (
  departure: typeof unpaidDepartures | SQL,
  billId: SQL | SQLiteColumn | string,
): SQL =>
  sql`(${departure}.working_order_id = ${billId}
    and ${departure}.reopenings = ${reopeningsByPerson(billId)})`;
