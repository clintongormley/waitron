import { sql } from "drizzle-orm";
import { check, index, uniqueIndex } from "drizzle-orm/sqlite-core";
import { id, json, label, newId, table, tsString } from "./columns.js";
import { devices } from "./devices.js";
import { incidentSourceColumn, originChecks } from "./origin.js";
import { workingOrders } from "./orders.js";
import { sales } from "./sales.js";
import { persons } from "./identity/persons.js";

export type IncidentSeverity = "warning" | "error";

/**
 * Incidents: problems recorded as they happen, shown as alerts on the management dashboard to anyone
 * holding the permission for their area, who can mark them handled there.
 *
 * Staff may mark an incident handled and add a note once. While open, a
 * `bill.closed_at_day_end` can count further bills closed that night, and a
 * `bill.returned_payment_conflict` without a sale can collect further missing payments and refunds.
 * An open `booking.no_table` tracks which affected bookings still need a table.
 * **Nothing in the database enforces that.** This engine has no roles and no grants, and
 * no trigger on this table guards it (its only triggers are the change feed's,
 * `packages/db/src/change-feed.ts`), so the rule is the code's to keep.
 *
 * `code` and `params` come from a structured code+params pair rather than from a message
 * string, so the dashboard can word each alert in its own languages
 * (`apps/dashboard/src/i18n/alert-messages.ts`). A prose column here would reach a screen
 * untranslatable.
 */
export const incidents = table(
  "incidents",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    source: incidentSourceColumn("source").notNull(),
    deviceId: id("device_id").references(() => devices.id, { onDelete: "restrict" }),
    saleId: id("sale_id").references(() => sales.id),
    /** The bill the alert is about, where it has no sale; of the bills in a `bill.closed_at_day_end`,
     * the one whose close raised it. */
    workingOrderId: id("working_order_id").references(() => workingOrders.id),
    code: label("code").notNull(),
    params: json<Record<string, unknown>>("params").notNull().default({}),
    severity: label("severity").$type<IncidentSeverity>().notNull(),
    // tsString: a JS Date takes on the host timezone as soon as something formats it in local time
    // (`toString()` moves with `TZ`; `toISOString()` does not), and nothing formatted is ever stored.
    detectedAt: tsString("detected_at").notNull(),
    releaseVersion: label("release_version"),
    acknowledgedAt: tsString("acknowledged_at"),
    acknowledgedBy: id("acknowledged_by").references(() => persons.id, { onDelete: "restrict" }),
    acknowledgedNote: label("acknowledged_note"),
  },
  (t) => [
    // `openIncidents` (packages/core): what is open for one source and device, newest first.
    index("incidents_origin_open_idx").on(t.source, t.deviceId, t.detectedAt),
    // The dashboard's Handled tab: incidents handled since a date, most recent first.
    index("incidents_handled_idx").on(t.acknowledgedAt),
    // Box status's wrongly dated sales reads (`apps/server/src/box-health.ts`): one code, by detection.
    index("incidents_code_detected_idx").on(t.code, t.detectedAt),
    // At most one OPEN incident per (source, device, code, sale, bill, found refund), so a repeat of the same
    // problem collides rather than stacking a second alert on the dashboard. Partial on
    // `acknowledged_at is null`, so handled rows accumulate freely.
    //
    // `foundRefundId` is the refund an alert of a refund found at the provider names, so each such
    // refund has its own. The older alerts name theirs `refundId`, which this index does not read.
    //
    // A NULL `device_id`, `sale_id` or `working_order_id` is indexed as the empty string. SQLite has
    // no `NULLS NOT DISTINCT`, and in a SQLite unique index every NULL differs from every other NULL,
    // so two open incidents from one job source with the same code and no sale or bill would both
    // be accepted. The empty string can stand in for NULL because `newId` never mints an empty ID. Written as a CASE rather than
    // `coalesce(x, '')` because drizzle-kit splits an index expression on its commas and emits each
    // piece as a quoted identifier.
    //
    // A drizzle-kit REBUILD of this table writes even the CASE form back as quoted column names,
    // which SQLite refuses with `no such column` (drizzle-kit 0.31.11's recreate path ignores which
    // index columns are expressions). A change that rebuilds `incidents` takes this index out of
    // the schema first and adds it back in a generation of its own, as core 0077 to 0079 do.
    uniqueIndex("incidents_open_dedup")
      .on(
        t.source,
        sql`case when ${t.deviceId} is null then '' else ${t.deviceId} end`,
        t.code,
        sql`case when ${t.saleId} is null then '' else ${t.saleId} end`,
        sql`case when ${t.workingOrderId} is null then '' else ${t.workingOrderId} end`,
        sql`case when ${t.params} ->> 'foundRefundId' is null then '' else ${t.params} ->> 'foundRefundId' end`,
      )
      .where(sql`${t.acknowledgedAt} is null`),
    check("incidents_severity_ck", sql`${t.severity} in ('warning', 'error')`),
    check("incidents_code_ck", sql`${t.code} <> ''`),
    ...originChecks("incidents", t.source, t.deviceId),
  ],
);
