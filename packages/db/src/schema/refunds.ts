import { sql } from "drizzle-orm";
import { check, foreignKey, index, unique, uniqueIndex } from "drizzle-orm/sqlite-core";
import { billPayments } from "./bill-payments.js";
import {
  count,
  enumCheck,
  enumType,
  flag,
  id,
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
import { originChecks, refundSourceColumn } from "./origin.js";
import { sales, tenders } from "./sales.js";

export const refundState = enumType(["pending", "completed", "failed"]);
const refundReceiptBy = enumType(["print", "email"]);
const refundMethod = enumType(["cash", "card", "outside_waitron"]);

export const refunds = table(
  "refunds",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    billPaymentId: id("bill_payment_id"),
    saleId: id("sale_id"),
    tenderId: id("tender_id"),
    submissionId: id("submission_id").notNull(),
    lateRefundOf: id("late_refund_of"),
    fingerprint: label("fingerprint").notNull(),
    appliedAmount: money("applied_amount").notNull(),
    tipAmount: money("tip_amount").notNull().default(0),
    keptTipAmount: money("kept_tip_amount").notNull().default(0),
    note: label("note"),
    reason: label("reason").notNull(),
    authorizedBy: id("authorized_by"),
    requestedBy: id("requested_by"),
    attestedBy: id("attested_by"),
    reviewedBy: id("reviewed_by").references(() => persons.id, { onDelete: "restrict" }),
    reviewedAt: tsString("reviewed_at"),
    reviewNote: label("review_note"),
    attestationNote: label("attestation_note"),
    source: refundSourceColumn("source").notNull(),
    deviceId: id("device_id"),
    nodeId: id("node_id").notNull(),
    method: refundMethod("method").notNull(),
    manual: flag("manual").notNull().default(false),
    provider: label("provider"),
    providerPaymentRef: label("provider_payment_ref"),
    state: refundState("state").notNull(),
    createdAt: tsString("created_at").notNull().$defaultFn(nowIso),
    completedAt: tsString("completed_at"),
    failedAt: tsString("failed_at"),
    sentAt: tsString("sent_at"),
    sendCount: count("send_count").notNull().default(0),
    refsBeforeSend: labelList("refs_before_send"),
    providerRefundRef: label("provider_refund_ref"),
    providerStatus: refundState("provider_status"),
    lastLookupAnswer: enumType(["none", "pending", "ambiguous", "unreachable"])(
      "last_lookup_answer",
    ),
    counted: flag("counted").notNull().default(false),
    lastLookupAt: tsString("last_lookup_at"),
    nextRetryAt: tsString("next_retry_at"),
    drawerOpenedAt: tsString("drawer_opened_at"),
    /** How the corrected receipt goes to the guest; null when nobody chose. */
    receiptBy: refundReceiptBy("receipt_by"),
    receiptTo: label("receipt_to"),
  },
  (t) => [
    foreignKey({
      columns: [t.billPaymentId],
      foreignColumns: [billPayments.id],
      name: "refunds_bill_payment_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.saleId],
      foreignColumns: [sales.id],
      name: "refunds_sale_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.tenderId],
      foreignColumns: [tenders.id],
      name: "refunds_tender_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.deviceId],
      foreignColumns: [devices.id],
      name: "refunds_device_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.nodeId],
      foreignColumns: [nodes.id],
      name: "refunds_node_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.authorizedBy],
      foreignColumns: [persons.id],
      name: "refunds_authorized_by_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.requestedBy],
      foreignColumns: [persons.id],
      name: "refunds_requested_by_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.attestedBy],
      foreignColumns: [persons.id],
      name: "refunds_attested_by_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.lateRefundOf],
      foreignColumns: [t.id],
      name: "refunds_late_refund_fk",
    }).onDelete("restrict"),
    unique("refunds_late_refund_key").on(t.lateRefundOf),
    unique("refunds_bill_submission_key").on(t.billPaymentId, t.submissionId),
    unique("refunds_sale_submission_key").on(t.saleId, t.submissionId),
    uniqueIndex("refunds_pending_tender_key")
      .on(t.tenderId)
      .where(sql`${t.state} = 'pending'`),
    uniqueIndex("refunds_pending_capture_key")
      .on(t.provider, t.providerPaymentRef)
      .where(sql`${t.state} = 'pending' and ${t.provider} is not null`),
    uniqueIndex("refunds_provider_event_key")
      .on(t.provider, t.providerPaymentRef, t.providerRefundRef)
      .where(sql`${t.providerRefundRef} is not null`),
    index("refunds_recovery_idx").on(t.state, t.nextRetryAt, t.createdAt, t.id),
    index("refunds_created_at_idx").on(t.createdAt),
    index("refunds_completed_at_idx").on(t.completedAt),
    ...originChecks("refunds", t.source, t.deviceId),
    // A refund the payment check found at the provider: nobody here gave it.
    check(
      "refunds_actor_ck",
      sql`case when ${t.source} = 'customer' then
        ${t.requestedBy} is null and ${t.authorizedBy} is null and ${t.saleId} is not null and ${t.method} = 'card' and ${t.manual} = 0 and ${t.tipAmount} = 0
        when ${t.source} = 'payment_check' then
        ${t.requestedBy} is null and ${t.authorizedBy} is null and ${t.method} = 'card' and ${t.manual} = 0 and ${t.state} = 'completed' and coalesce(length(trim(${t.providerRefundRef})), 0) > 0
        else ${t.requestedBy} is not null and ${t.authorizedBy} is not null end`,
    ),
    check(
      "refunds_parent_ck",
      sql`(${t.billPaymentId} is not null and ${t.saleId} is null and ${t.tenderId} is null)
        or (${t.billPaymentId} is null and ${t.saleId} is not null and ${t.tenderId} is not null)`,
    ),
    check("refunds_state_ck", enumCheck(t.state)),
    check("refunds_method_ck", enumCheck(t.method)),
    check(
      "refunds_amounts_ck",
      sql`typeof(${t.appliedAmount}) = 'integer' and typeof(${t.tipAmount}) = 'integer' and ${t.appliedAmount} >= 0 and typeof(${t.keptTipAmount}) = 'integer' and ${t.keptTipAmount} between 0 and ${t.tipAmount} and ${t.appliedAmount} + ${t.tipAmount} between 1 and 99999999999999`,
    ),
    check("refunds_reason_ck", sql`length(trim(${t.reason})) > 0`),
    check(
      "refunds_completed_at_ck",
      sql`(${t.state} = 'completed') = (${t.completedAt} is not null)`,
    ),
    check(
      "refunds_failed_at_ck",
      sql`(${t.state} = 'failed' or
      (${t.state} = 'completed' and ${t.attestedBy} is not null and ${t.sentAt} is not null
       and ((${t.providerStatus} is 'completed' and ${t.providerRefundRef} is not null)
         or ${t.reviewedBy} is not null) and ${t.failedAt} is not null))
       = (${t.failedAt} is not null)`,
    ),
    check(
      "refunds_review_ck",
      sql`(${t.reviewedBy} is null and ${t.reviewedAt} is null and ${t.reviewNote} is null) or
        (${t.counted} = 1 and (${t.billPaymentId} is not null or (${t.method} = 'card' and ${t.manual} = 0)) and ${t.reviewedBy} is not null
         and ${t.reviewedAt} is not null and coalesce(length(trim(${t.reviewNote})),0) > 0)`,
    ),
    check(
      "refunds_counted_ck",
      sql`${t.counted} = 0 or (${t.counted} = 1 and ${t.attestedBy} is not null and ${t.failedAt} is not null and ${t.sentAt} is not null)`,
    ),
    check("refunds_lookup_answer_ck", enumCheck(t.lastLookupAnswer)),
    check(
      "refunds_sent_ck",
      sql`typeof(${t.sendCount}) = 'integer' and ${t.sendCount} >= 0 and (${t.sendCount} = 0) = (${t.sentAt} is null)`,
    ),
    check(
      "refunds_provider_ck",
      sql`(${t.manual} in (0, 1)) and (${t.method} = 'card' or ${t.manual} = 0) and ((${t.method} = 'card' and ${t.manual} = 0 and coalesce(length(trim(${t.provider})), 0) > 0 and coalesce(length(trim(${t.providerPaymentRef})), 0) > 0) or ((${t.method} <> 'card' or ${t.manual} = 1) and ${t.provider} is null and ${t.providerPaymentRef} is null))`,
    ),
    check("refunds_receipt_by_ck", enumCheck(t.receiptBy)),
    check(
      "refunds_receipt_to_ck",
      sql`(${t.receiptBy} is 'email') = (${t.receiptTo} is not null)
        and (${t.receiptTo} is null or length(trim(${t.receiptTo})) > 0)`,
    ),
    check("refunds_provider_status_ck", enumCheck(t.providerStatus)),
    check(
      "refunds_refs_ck",
      sql`case when ${t.refsBeforeSend} is null then 1 when json_valid(${t.refsBeforeSend}) then json_type(${t.refsBeforeSend}) = 'array' else 0 end`,
    ),
    check(
      "refunds_attestation_ck",
      sql`(${t.counted} = 1 and ${t.attestationNote} is null) or
        ((${t.attestedBy} is null) = (${t.attestationNote} is null)
         and (${t.attestedBy} is null or (${t.state} <> 'pending' and length(trim(${t.attestationNote})) > 0)))`,
    ),
  ],
);
