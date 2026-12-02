import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import {
  enqueueMail,
  outgoingMail,
  readMail,
  withTransaction,
  type Database,
  type OutgoingMail,
  type Transaction,
} from "@waitron/db";
import { normalizeEmail } from "@waitron/identity";
import { AppError } from "@waitron/shared";
import type { CloudConnection } from "./cloud-client.js";
import type { CloudEmail, PaidMailRetryOutcome } from "./cloud-email.js";
import "./errors.js";

const kinds = ["invoice", "daily_report", "box_alert"] as const;
export type PaidMailRetryKind = (typeof kinds)[number];
export const supportsPaidMailRetry = (kind: string): kind is PaidMailRetryKind =>
  kinds.some((known) => known === kind);
export const paidMailRetryKey = (sourceId: string) => `typed-retry:${sourceId}`;

export interface PaidMailRetryDeps {
  open: CloudConnection["openPaidMailRetry"];
  check: CloudConnection["checkPaidMailRetry"];
  assertPrimary(): Promise<void>;
  allowed(tx: Transaction): Promise<boolean>;
  now(): Date;
  prepare(db: Database, row: OutgoingMail): Promise<CloudEmail | null>;
}

const unavailable = () => new AppError("email.retry_unavailable", {});

export async function retryPaidMail(
  db: Database,
  deps: PaidMailRetryDeps,
  sourceId: string,
  recipient: string,
  actorId: string,
): Promise<PaidMailRetryOutcome> {
  await deps.assertPrimary();
  if (!(await deps.allowed(db))) throw unavailable();
  const [source] = await db
    .select()
    .from(outgoingMail)
    .where(eq(outgoingMail.claimToken, sourceId));
  if (!source?.recipient || !supportsPaidMailRetry(source.kind)) throw unavailable();
  if (normalizeEmail(source.recipient) !== normalizeEmail(recipient))
    throw new AppError("email.retry_address_mismatch", { field: "recipient" });
  const key = paidMailRetryKey(sourceId);
  const existing = await readMail(db, key);
  if (existing) return { status: existing.status === "sent" ? "queued" : "unknown" };
  const opened = await deps.open(sourceId);
  if (!opened || opened.entry.class !== source.kind) throw unavailable();
  const now = deps.now();
  const notAfter = new Date(now.getTime() + 86_400_000);
  const queuedAt =
    typeof source.params.originalQueuedAt === "string" &&
    source.dedupeKey.startsWith("typed-retry:")
      ? source.params.originalQueuedAt
      : source.queuedAt;
  const message = await deps.prepare(db, { ...source, queuedAt, notAfter: notAfter.toISOString() });
  if (!message || normalizeEmail(message.recipient) !== normalizeEmail(source.recipient))
    throw unavailable();
  const messageId = randomUUID();
  const reservation = await withTransaction(db, async (tx) => {
    await deps.assertPrimary();
    if (!(await deps.allowed(tx))) throw unavailable();
    const row = await enqueueMail(tx, {
      kind: source.kind,
      subjectId: source.subjectId,
      personId: source.personId,
      requestedBy: actorId,
      dedupeKey: key,
      notAfter,
      now,
      params: { ...source.params, originalQueuedAt: queuedAt },
    });
    if (row.queued) {
      // The worker never sees this row as pending, even if the request ends before Cloud answers.
      await tx
        .update(outgoingMail)
        .set({
          status: "unknown",
          failureCode: "mail.relay_unknown",
          attempts: 1,
          claimToken: messageId,
          recipient: source.recipient,
          claimedAt: now.toISOString(),
          finishedAt: now.toISOString(),
        })
        .where(eq(outgoingMail.id, row.id));
    }
    return row;
  });
  if (!reservation.queued) {
    return { status: (await readMail(db, key))?.status === "sent" ? "queued" : "unknown" };
  }
  const outcome = await opened.send(messageId, { ...message, recipient: source.recipient });
  return settleRetry(db, reservation.id, outcome);
}

export async function checkPaidMailRetry(db: Database, deps: PaidMailRetryDeps, sourceId: string) {
  await deps.assertPrimary();
  const row = await readMail(db, paidMailRetryKey(sourceId));
  if (!row?.claimToken) throw unavailable();
  if (row.status === "sent") return { status: "queued" as const };
  return settleRetry(db, row.id, await deps.check(row.claimToken));
}

async function settleRetry(
  db: Database,
  id: string,
  outcome: PaidMailRetryOutcome,
): Promise<PaidMailRetryOutcome> {
  if (outcome.status === "unknown") return outcome;
  return withTransaction(db, async (tx) => {
    const queued = outcome.status === "queued";
    const [updated] = await tx
      .update(outgoingMail)
      .set(
        queued
          ? { status: "sent", failureCode: null }
          : {
              status: "rejected",
              failureCode: "mail.relay_refused",
              dedupeKey: `typed-retry-refused:${id}`,
            },
      )
      .where(and(eq(outgoingMail.id, id), eq(outgoingMail.status, "unknown")))
      .returning({ id: outgoingMail.id });
    if (updated) return outcome;
    const [row] = await tx
      .select({ status: outgoingMail.status })
      .from(outgoingMail)
      .where(eq(outgoingMail.id, id));
    return { status: row?.status === "sent" ? "queued" : "refused" };
  });
}
