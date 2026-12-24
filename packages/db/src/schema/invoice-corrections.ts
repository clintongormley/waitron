import { sql } from "drizzle-orm";
import { check, foreignKey, unique, uniqueIndex } from "drizzle-orm/sqlite-core";
import {
  enumCheck,
  enumType,
  flag,
  id,
  json,
  label,
  labelList,
  money,
  newId,
  nowIso,
  table,
  tsString,
} from "./columns.js";
import { devices } from "./devices.js";
import { persons } from "./identity/persons.js";
import { nodes } from "./nodes.js";
import { originChecks, customerSaleSourceColumn } from "./origin.js";
import { sales } from "./sales.js";

/** Where the corrective full invoice goes: the way staff chose, or, with `byDefault`, the way the
 * give-back window showed when they kept it, or the way the box worked out at the press when the
 * till named none. `ownReceiptPrinter` and `previousWayA4` are set by the box, never taken from
 * the till: the kept printer was the pressing device's own receipt printer at the press, and, with
 * `previousWayA4`, the previous way the window's default came from went on A4 then. */
export type InvoiceCorrectionDelivery = (
  | { medium: "print"; printerId: string; ownReceiptPrinter?: true; previousWayA4?: true }
  | { medium: "email"; recipient: string }
) & { byDefault?: true };

export type InvoiceCorrectionCustomer = {
  taxId: string;
  legalName: string;
  countryCode: string;
  identifierType?: string;
  identifierCountryCode?: string;
};

export type InvoiceCorrectionAllocation = Record<string, { count: number; cents: number }>;

export const invoiceCorrectionState = enumType(["open", "filed", "discarded", "closed"]);

export const invoiceCorrections = table(
  "invoice_corrections",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    originalSaleId: id("original_sale_id").notNull(),
    submissionId: id("submission_id").notNull(),
    fingerprint: label("fingerprint").notNull(),
    gross: money("gross").notNull(),
    // Null when the correction names no lines.
    lineIds: labelList("line_ids"),
    // Keyed by filed line id. A zero count allocates money without returning a portion.
    allocation: json<InvoiceCorrectionAllocation>("allocation"),
    reason: label("reason").notNull(),
    requestedBy: id("requested_by"),
    authorizedBy: id("authorized_by"),
    viaOverride: flag("via_override").notNull(),
    source: customerSaleSourceColumn("source").notNull(),
    deviceId: id("device_id"),
    nodeId: id("node_id").notNull(),
    state: invoiceCorrectionState("state").notNull(),
    correctiveSaleId: id("corrective_sale_id"),
    createdAt: tsString("created_at").notNull().$defaultFn(nowIso),
    endedAt: tsString("ended_at"),
    endedBy: id("ended_by"),
    // Null: no way was there at the press, so nothing is sent.
    // The printer id has no foreign key: filing records a failed delivery when that printer is gone.
    delivery: json<InvoiceCorrectionDelivery>("delivery"),
    customer: json<InvoiceCorrectionCustomer>("customer"),
  },
  (t) => [
    foreignKey({
      columns: [t.requestedBy],
      foreignColumns: [persons.id],
      name: "invoice_corrections_requested_by_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.authorizedBy],
      foreignColumns: [persons.id],
      name: "invoice_corrections_authorized_by_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.endedBy],
      foreignColumns: [persons.id],
      name: "invoice_corrections_ended_by_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.originalSaleId],
      foreignColumns: [sales.id],
      name: "invoice_corrections_original_sale_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.correctiveSaleId],
      foreignColumns: [sales.id],
      name: "invoice_corrections_corrective_sale_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.deviceId],
      foreignColumns: [devices.id],
      name: "invoice_corrections_device_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.nodeId],
      foreignColumns: [nodes.id],
      name: "invoice_corrections_node_fk",
    }).onDelete("restrict"),
    unique("invoice_corrections_submission_key").on(t.originalSaleId, t.submissionId),
    uniqueIndex("invoice_corrections_open_key")
      .on(t.originalSaleId)
      .where(sql`${t.state} = 'open'`),
    ...originChecks("invoice_corrections", t.source, t.deviceId),
    check(
      "invoice_corrections_actor_ck",
      sql`case when ${t.source} = 'customer' then
        ${t.requestedBy} is null and ${t.authorizedBy} is null and ${t.viaOverride} = 0 and ${t.lineIds} is null
        and ${t.allocation} is null and ${t.customer} is null
        else ${t.requestedBy} is not null and ${t.authorizedBy} is not null end`,
    ),
    check("invoice_corrections_state_ck", enumCheck(t.state)),
    check("invoice_corrections_gross_ck", sql`typeof(${t.gross}) = 'integer' and ${t.gross} > 0`),
    check(
      "invoice_corrections_filed_ck",
      sql`(${t.state} = 'filed') = (${t.correctiveSaleId} is not null)`,
    ),
    check("invoice_corrections_ended_ck", sql`(${t.state} = 'open') = (${t.endedAt} is null)`),
    check(
      "invoice_corrections_ended_by_ck",
      sql`(${t.state} <> 'open' or ${t.endedBy} is null) and (${t.state} not in ('discarded', 'closed') or ${t.endedBy} is not null)`,
    ),
  ],
);
