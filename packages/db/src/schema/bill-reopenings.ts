import { sql } from "drizzle-orm";
import { check, foreignKey, index, unique, uniqueIndex } from "drizzle-orm/sqlite-core";
import {
  enumCheck,
  enumType,
  flag,
  id,
  json,
  jsonShapeCheck,
  newId,
  table,
  tsString,
} from "./columns.js";
import { devices } from "./devices.js";
import { persons } from "./identity/persons.js";
import { workingOrders } from "./orders.js";
import { parties } from "./parties.js";
import { sales } from "./sales.js";

export const reopeningStatusBefore = enumType(["placed", "settled"] as const);
export const reopeningClosedHow = enumType([
  "unchanged",
  "printed",
  "emailed",
  "day_close",
  "split",
] as const);

/**
 * One reopening of a closed bill: the bill goes back to `open` under it, and closing it files at
 * most one corrective and puts the bill back to `status_before` and `settled_at_before`. Triggers in
 * `packages/db/triggers/core.sql` check the row against its bill when it is written, hold the bill
 * until it is back, and let only the `closed_*` columns, `corrective_sale_id` and `printed_lines` be
 * set, once, from null.
 */
export const billReopenings = table(
  "bill_reopenings",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    workingOrderId: id("working_order_id").notNull(),
    reopenedAt: tsString("reopened_at").notNull(),
    /** Null for a reopening the day close made, and only then. */
    reopenedBy: id("reopened_by"),
    reopenedByClose: flag("reopened_by_close").notNull().default(false),
    authorizedBy: id("authorized_by"),
    /** Where the PIN of `authorized_by` was typed. The session has no key: sessions are deleted. */
    approvedOnDeviceId: id("approved_on_device_id"),
    approvedInSessionId: id("approved_in_session_id"),
    /** The bill's party when it was reopened; null for a bill of no table. */
    partyAtReopening: id("party_at_reopening"),
    statusBefore: reopeningStatusBefore("status_before").notNull(),
    settledAtBefore: tsString("settled_at_before"),
    /** The document that stood for the bill at reopen. */
    reopenedVersionId: id("reopened_version_id").notNull(),
    closedAt: tsString("closed_at"),
    /** Null for a close nobody made: the day close. */
    closedBy: id("closed_by"),
    closedHow: reopeningClosedHow("closed_how"),
    /** Null when the close filed nothing, or filed against another invoice than the reopened one. */
    correctiveSaleId: id("corrective_sale_id"),
    /** Lines kept for the correction's paper; null when none were. Presentation only: the amounts
     * filed are the correction's own. */
    printedLines: json<unknown>("printed_lines"),
  },
  (t) => [
    foreignKey({
      columns: [t.workingOrderId],
      foreignColumns: [workingOrders.id],
      name: "bill_reopenings_working_order_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.reopenedBy],
      foreignColumns: [persons.id],
      name: "bill_reopenings_reopened_by_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.authorizedBy],
      foreignColumns: [persons.id],
      name: "bill_reopenings_authorized_by_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.closedBy],
      foreignColumns: [persons.id],
      name: "bill_reopenings_closed_by_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.reopenedVersionId],
      foreignColumns: [sales.id],
      name: "bill_reopenings_reopened_version_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.correctiveSaleId],
      foreignColumns: [sales.id],
      name: "bill_reopenings_corrective_sale_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.approvedOnDeviceId],
      foreignColumns: [devices.id],
      name: "bill_reopenings_approved_on_device_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.partyAtReopening],
      foreignColumns: [parties.id],
      name: "bill_reopenings_party_at_reopening_fk",
    }).onDelete("restrict"),
    unique("bill_reopenings_corrective_sale_key").on(t.correctiveSaleId),
    index("bill_reopenings_working_order_idx").on(t.workingOrderId),
    uniqueIndex("bill_reopenings_open_bill_key")
      .on(t.workingOrderId)
      .where(sql`${t.closedAt} is null`),
    check("bill_reopenings_status_before_ck", enumCheck(t.statusBefore)),
    check("bill_reopenings_closed_how_ck", enumCheck(t.closedHow)),
    check(
      "bill_reopenings_closed_ck",
      sql`(${t.closedAt} is null and ${t.closedBy} is null and ${t.closedHow} is null
          and ${t.correctiveSaleId} is null)
        or (${t.closedAt} is not null and ${t.closedHow} is not null)`,
    ),
    check(
      "bill_reopenings_reopener_ck",
      sql`(${t.reopenedBy} is null) = ${t.reopenedByClose}
        and (${t.reopenedBy} is not null or (${t.authorizedBy} is null and ${t.closedBy} is null
          and coalesce(${t.closedHow}, 'day_close') = 'day_close'))`,
    ),
    check(
      "bill_reopenings_approved_where_ck",
      sql`(${t.approvedOnDeviceId} is null) = (${t.approvedInSessionId} is null)
        and (${t.approvedOnDeviceId} is null or ${t.authorizedBy} is not null)`,
    ),
    check(
      "bill_reopenings_printed_lines_ck",
      sql`${t.printedLines} is null
        or (${t.correctiveSaleId} is not null and ${jsonShapeCheck(t.printedLines, "object")})`,
    ),
    check(
      "bill_reopenings_unchanged_ck",
      sql`${t.closedHow} <> 'unchanged' or ${t.correctiveSaleId} is null`,
    ),
  ],
);
