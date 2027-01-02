import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Transaction } from "./client.js";
import {
  outgoingMail,
  type BookingMailKind,
  type OutgoingMail,
  type OutgoingMailKind,
} from "./schema/outgoing-mail.js";

export const MAIL_LIFETIME_MS: Readonly<
  Record<
    Exclude<OutgoingMailKind, "account_action" | "monthly_hours_reminder" | BookingMailKind>,
    number
  >
> = {
  invoice: 604800000,
  collection_ready: 3600000,
  attendance_question: 604800000,
  shift_swap: 604800000,
  certificate_reminder: 604800000,
  box_alert: 86400000,
  role_membership_changed: 86400000,
  email_changed: 86400000,
  security_change: 86400000,
  daily_report: 86400000,
};
export interface MailRequest {
  kind: OutgoingMailKind;
  dedupeKey: string;
  subjectId?: string | null;
  personId?: string | null;
  requestedBy?: string | null;
  params?: Record<string, string | number | boolean | null>;
  notAfter: Date;
  nextAttemptAt?: Date;
  now?: Date;
}
export async function enqueueMail(
  tx: Transaction,
  request: MailRequest,
): Promise<{ id: string; queued: boolean }> {
  const now = request.now ?? new Date();
  const [row] = await tx
    .insert(outgoingMail)
    .values({
      kind: request.kind,
      dedupeKey: request.dedupeKey,
      subjectId: request.subjectId,
      personId: request.personId,
      requestedBy: request.requestedBy,
      params: request.params,
      queuedAt: now.toISOString(),
      notAfter: request.notAfter.toISOString(),
      nextAttemptAt: (request.nextAttemptAt ?? now).toISOString(),
      seq: sql`(select coalesce(max(seq), 0) + 1 from outgoing_mail)`,
    })
    .onConflictDoNothing({ target: outgoingMail.dedupeKey })
    .returning({ id: outgoingMail.id });
  if (row !== undefined) return { ...row, queued: true };
  return { id: (await readMail(tx, request.dedupeKey))!.id, queued: false };
}
export async function cancelMail(
  tx: Transaction,
  dedupeKey: string,
  now = new Date(),
): Promise<boolean> {
  const rows = await tx
    .update(outgoingMail)
    .set({ status: "cancelled", finishedAt: now.toISOString() })
    .where(
      and(
        eq(outgoingMail.dedupeKey, dedupeKey),
        inArray(outgoingMail.status, ["pending", "rejected"]),
        isNull(outgoingMail.finishedAt),
      ),
    )
    .returning({ id: outgoingMail.id });
  return rows.length !== 0;
}
export async function reopenMail(
  tx: Transaction,
  dedupeKey: string,
  times: { notAfter: Date; nextAttemptAt: Date },
): Promise<boolean> {
  const rows = await tx
    .update(outgoingMail)
    .set({
      status: sql`case when ${outgoingMail.attempts} = 0 then 'pending' else 'rejected' end`,
      finishedAt: null,
      nextAttemptAt: sql`case when ${outgoingMail.attempts} = 0 then ${times.nextAttemptAt.toISOString()} else ${outgoingMail.nextAttemptAt} end`,
      notAfter: times.notAfter.toISOString(),
    })
    .where(and(eq(outgoingMail.dedupeKey, dedupeKey), eq(outgoingMail.status, "cancelled")))
    .returning({ id: outgoingMail.id });
  return rows.length !== 0;
}
export async function readMail(
  tx: Transaction,
  dedupeKey: string,
): Promise<OutgoingMail | undefined> {
  return (await tx.select().from(outgoingMail).where(eq(outgoingMail.dedupeKey, dedupeKey)))[0];
}
