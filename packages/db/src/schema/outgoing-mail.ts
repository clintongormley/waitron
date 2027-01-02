import { sql, type AnyColumn } from "drizzle-orm";
import { check, index, uniqueIndex } from "drizzle-orm/sqlite-core";
import {
  bigCount,
  count,
  enumCheck,
  enumText,
  id,
  json,
  label,
  newId,
  nowIso,
  table,
  tsString,
} from "./columns.js";
import { persons } from "./identity/persons.js";

/** To a booking's guest, who has no `persons` row; `subjectId` is the booking. */
export const bookingMailKinds = [
  "booking_confirmed",
  "booking_changed",
  "booking_requested",
  "booking_declined",
  "booking_missed",
  "booking_cancelled",
  "booking_reminder",
] as const;
export const outgoingMailKinds = [
  "invoice",
  "collection_ready",
  "attendance_question",
  "shift_swap",
  "certificate_reminder",
  "box_alert",
  "account_action",
  "role_membership_changed",
  "email_changed",
  "security_change",
  "daily_report",
  "monthly_hours_reminder",
  ...bookingMailKinds,
] as const;
export const outgoingMailStatuses = [
  "pending",
  "sending",
  "sent",
  "rejected",
  "unknown",
  "expired",
  "cancelled",
] as const;
export const outgoingMailFailureCodes = [
  "email.test_host_not_found",
  "email.test_connection_refused",
  "email.test_starttls_refused",
  "email.test_tls_refused",
  "email.test_certificate_untrusted",
  "email.test_login_refused",
  "email.test_login_required",
  "email.test_timeout",
  "email.test_refused",
  "mail.compose_failed",
  "mail.claim_failed",
  "mail.claim_abandoned",
  "mail.relay_refused",
  "mail.relay_unknown",
  "mail.address_refused",
  "mail.relay_allowance_exhausted",
] as const;
export type BookingMailKind = (typeof bookingMailKinds)[number];
export type OutgoingMailKind = (typeof outgoingMailKinds)[number];
export type OutgoingMailStatus = (typeof outgoingMailStatuses)[number];
export type OutgoingMailFailureCode = (typeof outgoingMailFailureCodes)[number];

/**
 * The kinds as literals: SQLite uses `outgoing_mail_booking_idx` only for a read repeating the
 * index's own condition, which bound values do not.
 */
export const isBookingMail = (kind: AnyColumn) =>
  sql`${kind} in (${sql.join(
    bookingMailKinds.map((name) => sql`${name}`),
    sql`, `,
  )})`.inlineParams();

export const outgoingMail = table(
  "outgoing_mail",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    seq: bigCount("seq").notNull(),
    kind: enumText("kind", outgoingMailKinds).notNull(),
    dedupeKey: label("dedupe_key").notNull(),
    // A subject can belong to a switchable module, so core cannot declare its foreign key.
    subjectId: id("subject_id"),
    personId: id("person_id").references(() => persons.id, { onDelete: "restrict" }),
    requestedBy: id("requested_by").references(() => persons.id, { onDelete: "restrict" }),
    recipient: label("recipient"),
    params: json<Record<string, string | number | boolean | null>>("params").notNull().default({}),
    status: enumText("status", outgoingMailStatuses).notNull().default("pending"),
    attempts: count("attempts").notNull().default(0),
    nextAttemptAt: tsString("next_attempt_at").notNull(),
    notAfter: tsString("not_after").notNull(),
    queuedAt: tsString("queued_at").notNull().$defaultFn(nowIso),
    claimToken: id("claim_token"),
    claimedAt: tsString("claimed_at"),
    finishedAt: tsString("finished_at"),
    failureCode: enumText("failure_code", outgoingMailFailureCodes),
  },
  (t) => [
    uniqueIndex("outgoing_mail_key_uq").on(t.dedupeKey),
    uniqueIndex("outgoing_mail_seq_uq").on(t.seq),
    index("outgoing_mail_claim_token_idx").on(t.claimToken),
    index("outgoing_mail_due_idx").on(t.status, t.nextAttemptAt, t.queuedAt, t.seq),
    index("outgoing_mail_unfinished_idx")
      .on(t.subjectId)
      .where(sql`${t.finishedAt} is null`),
    index("outgoing_mail_booking_idx").on(t.subjectId).where(isBookingMail(t.kind)),
    check("outgoing_mail_kind_ck", enumCheck(t.kind)),
    check("outgoing_mail_status_ck", enumCheck(t.status)),
    check("outgoing_mail_failure_ck", enumCheck(t.failureCode)),
    check("outgoing_mail_attempts_ck", sql`${t.attempts} >= 0`),
    check("outgoing_mail_not_after_ck", sql`${t.notAfter} > ${t.queuedAt}`),
    check("outgoing_mail_claim_ck", sql`(${t.claimToken} is null) = (${t.claimedAt} is null)`),
    check(
      "outgoing_mail_sending_ck",
      sql`${t.status} <> 'sending' or (${t.claimToken} is not null and ${t.recipient} is not null)`,
    ),
    check(
      "outgoing_mail_finished_ck",
      sql`${t.status} = 'rejected' or (${t.status} in ('pending', 'sending') and ${t.finishedAt} is null) or (${t.status} in ('sent', 'unknown', 'expired', 'cancelled') and ${t.finishedAt} is not null)`,
    ),
    check(
      "outgoing_mail_person_ck",
      sql`${t.personId} is not null or ${t.kind} in (${sql.join(
        ["invoice", "collection_ready", ...bookingMailKinds].map((kind) => sql`${kind}`),
        sql`, `,
      )})`.inlineParams(),
    ),
  ],
);
export type OutgoingMail = typeof outgoingMail.$inferSelect;
