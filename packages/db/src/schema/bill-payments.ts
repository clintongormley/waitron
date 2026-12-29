import { sql, type SQL } from "drizzle-orm";
import { check, foreignKey, index, unique } from "drizzle-orm/sqlite-core";
import {
  bigCount,
  count,
  enumCheck,
  enumType,
  flag,
  id,
  json,
  label,
  money,
  newId,
  nowIso,
  table,
  tsString,
} from "./columns.js";
import { devices } from "./devices.js";
import { persons } from "./identity/persons.js";
import { invoiceCorrections } from "./invoice-corrections.js";
import { type StagedInvoiceDelivery, workingOrders } from "./orders.js";
import { originChecks, customerSaleSourceColumn } from "./origin.js";
import { waiterFloats } from "./waiter-floats.js";

export const billPaymentKind = enumType(["contribution", "share"]);
export const billPaymentMethod = enumType(["cash", "card", "booking_advance"]);
export const billPaymentState = enumType(["pending", "received", "failed", "declined"]);

/**
 * Held money belongs to the original payment but covers neither the meal nor a tip.
 * Cash change excludes all three shares, including money awaiting a decision after close.
 */
export const billPayments = table(
  "bill_payments",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    workingOrderId: id("working_order_id").notNull(),
    submissionId: label("submission_id").notNull(),
    phoneId: id("phone_id"),
    fingerprint: label("fingerprint").notNull(),
    kind: billPaymentKind("kind").notNull(),
    shareOf: count("share_of"),
    method: billPaymentMethod("method").notNull(),
    applied: money("applied").notNull(),
    tip: money("tip").notNull().default(0),
    held: money("held").notNull().default(0),
    tendered: money("tendered"),
    remainingAfter: money("remaining_after"),
    state: billPaymentState("state").notNull(),
    requestedBy: id("requested_by"),
    waiterFloatId: id("waiter_float_id").references(() => waiterFloats.id, {
      onDelete: "restrict",
    }),
    source: customerSaleSourceColumn("source").notNull(),
    deviceId: id("device_id").references(() => devices.id, { onDelete: "restrict" }),
    createdAt: tsString("created_at").notNull().$defaultFn(nowIso),
    receivedAt: tsString("received_at"),
    failedAt: tsString("failed_at"),
    readerChoice: label("reader_choice").$type<"count-paid" | "replace">(),
    readerChosenBy: id("reader_chosen_by").references(() => persons.id, { onDelete: "restrict" }),
    readerChosenAt: tsString("reader_chosen_at"),
    readerCheckedAt: tsString("reader_checked_at"),
    /** A manager who recorded the outcome from the provider's confirmation, with their note: set
     * together, with a non-blank note, never on a pending row (`bill_payments_attestation_ck`), and
     * only with the move out of `pending` (the guard trigger). */
    attestedBy: id("attested_by"),
    attestationNote: label("attestation_note"),
    receiptEmail: label("receipt_email"),
    /** The payer asked for their own receipt for this payment. */
    ownReceipt: flag("own_receipt").notNull().default(false),
    /** The payer's own invoice choice, as `working_orders` stages one. Set only with `own_receipt`,
     * which requires the type: `F1` with the whole customer, `F2` with none. Never changed
     * (`bill_payments_invoice_choice_insert` and the guard trigger). */
    invoiceType: label("invoice_type").$type<"F1" | "F2">(),
    recipientTaxId: label("recipient_tax_id"),
    recipientLegalName: label("recipient_legal_name"),
    recipientAddress: label("recipient_address"),
    recipientCountryCode: label("recipient_country_code"),
    recipientIdentifierType: label("recipient_identifier_type"),
    recipientIdentifierCountryCode: label("recipient_identifier_country_code"),
    invoiceDelivery: json<StagedInvoiceDelivery>("invoice_delivery"),
    /** The highest `rowid` of this table when a pending payment moved to received, written by
     * `completeBillPayment` in that move; `bill_payments_guard_update` refuses any other change to
     * it. Rows are never deleted, so a payment whose row was written later has a higher `rowid`:
     * this one was received before that row was written exactly when this value is lower. Null for
     * a payment received as its row was written. */
    receivedAfterRow: bigCount("received_after_row"),
  },
  (t) => [
    foreignKey({
      columns: [t.workingOrderId],
      foreignColumns: [workingOrders.id],
      name: "bill_payments_working_order_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.requestedBy],
      foreignColumns: [persons.id],
      name: "bill_payments_requested_by_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.attestedBy],
      foreignColumns: [persons.id],
      name: "bill_payments_attested_by_fk",
    }).onDelete("restrict"),
    index("bill_payments_held_idx")
      .on(t.workingOrderId)
      .where(sql`${t.held} > 0`),
    unique("bill_payments_submission_key").on(t.workingOrderId, t.submissionId),
    check("bill_payments_kind_ck", enumCheck(t.kind)),
    ...originChecks("bill_payments", t.source, t.deviceId),
    check(
      "bill_payments_requester_ck",
      sql`(${t.source} = 'customer') = (${t.requestedBy} is null)`,
    ),
    check(
      "bill_payments_receipt_email_ck",
      sql`${t.receiptEmail} is null or (${t.source} = 'customer' and ${t.state} in ('pending', 'received'))`,
    ),
    check("bill_payments_method_ck", enumCheck(t.method)),
    check("bill_payments_waiter_float_ck", sql`${t.waiterFloatId} is null or ${t.method} = 'cash'`),
    check("bill_payments_state_ck", enumCheck(t.state)),
    check(
      "bill_payments_share_of_ck",
      sql`(${t.kind} = 'share') = (${t.shareOf} is not null) and (${t.shareOf} is null or ${t.shareOf} >= 1)`,
    ),
    check(
      "bill_payments_amounts_ck",
      sql`${t.applied} >= 0 and ${t.tip} >= 0 and typeof(${t.held}) = 'integer' and ${t.held} >= 0 and ${t.applied} + ${t.tip} + ${t.held} > 0`,
    ),
    check(
      "bill_payments_tendered_ck",
      sql`(${t.method} = 'cash') = (${t.tendered} is not null) and (${t.tendered} is null or ${t.tendered} >= ${t.applied} + ${t.tip} + ${t.held})`,
    ),
    check(
      "bill_payments_received_at_ck",
      sql`(${t.state} in ('received', 'declined')) = (${t.receivedAt} is not null)`,
    ),
    check("bill_payments_failed_at_ck", sql`(${t.state} = 'failed') = (${t.failedAt} is not null)`),
    check(
      "bill_payments_attestation_ck",
      sql`(${t.attestedBy} is null) = (${t.attestationNote} is null) and (${t.attestedBy} is null or (${t.state} <> 'pending' and coalesce(length(trim(${t.attestationNote})), 0) > 0))`,
    ),
  ],
);

// A reopened bill can yield another tip from the same payment on a different business day.
export const billKeptTips = table(
  "bill_kept_tips",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    billPaymentId: id("bill_payment_id").notNull(),
    amount: money("amount").notNull(),
    keptBy: id("kept_by").notNull(),
    keptAt: tsString("kept_at").notNull(),
    invoiceCorrectionId: id("invoice_correction_id"),
  },
  (t) => [
    foreignKey({
      columns: [t.billPaymentId],
      foreignColumns: [billPayments.id],
      name: "bill_kept_tips_payment_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.keptBy],
      foreignColumns: [persons.id],
      name: "bill_kept_tips_keeper_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.invoiceCorrectionId],
      foreignColumns: [invoiceCorrections.id],
      name: "bill_kept_tips_correction_fk",
    }).onDelete("restrict"),
    check("bill_kept_tips_amount_ck", sql`${t.amount} > 0`),
    index("bill_kept_tips_payment_idx").on(t.billPaymentId),
    index("bill_kept_tips_at_idx").on(t.keptAt),
    index("bill_kept_tips_correction_idx")
      .on(t.invoiceCorrectionId)
      .where(sql`${t.invoiceCorrectionId} is not null`),
  ],
);

type PaymentParts = Pick<typeof billPayments.$inferSelect, "applied" | "held">;

/** What the payment brought in before tips and refunds. Only applied paid for the meal. */
export function receivedBeforeTip(payment: PaymentParts): number;
export function receivedBeforeTip(payment: SQL): SQL<number>;
export function receivedBeforeTip(payment: PaymentParts | SQL) {
  return "applied" in payment
    ? payment.applied + payment.held
    : sql<number>`(${payment}.applied + ${payment}.held)`;
}

const TIP_USED = "tip-used:";

/** The fingerprint a tip used for the bill is stored under, on the refund that takes `cents` off the
 * tip and on the payment that puts them on the bill. No money moved for either row. */
export const tipUsedPrint = (requestId: string, cents: number) =>
  `${TIP_USED}${requestId}:${cents}`;

/** The press a {@link tipUsedPrint} names, or undefined for any other fingerprint. */
export function tipUsedOf(fingerprint: string): { requestId: string; cents: number } | undefined {
  if (!fingerprint.startsWith(TIP_USED)) return undefined;
  const [requestId, cents] = fingerprint.slice(TIP_USED.length).split(":");
  return { requestId: requestId!, cents: Number(cents) };
}

/** Whether `row`, a refund or a bill payment, carries a {@link tipUsedPrint}. */
export const tipUsedSql = (row: SQL): SQL<boolean> =>
  sql<boolean>`(${row}.fingerprint like ${`${TIP_USED}%`})`;
