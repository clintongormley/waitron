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
import type { ClaimedMail, MailKindOwner } from "./mail-sender.js";
import type { AttendanceInbox } from "@waitron/workforce";
import "./errors.js";

export const paidMailRetryKey = (sourceId: string) => `typed-retry:${sourceId}`;

export interface PaidMailRetryDeps {
  open: CloudConnection["openPaidMailRetry"];
  check: CloudConnection["checkPaidMailRetry"];
  assertPrimary(): Promise<void>;
  allowed(tx: Transaction): Promise<boolean>;
  now(): Date;
  available(): (tx: Transaction, row: OutgoingMail) => Promise<boolean>;
  prepare(db: Database, row: OutgoingMail): Promise<CloudEmail | null>;
}

export interface RetryCache {
  inboxes: Map<string, AttendanceInbox>;
  counts: Map<string, number>;
}

export type RetryRead<T> = (
  tx: Transaction,
  mail: ClaimedMail,
  now: Date,
  cache?: RetryCache,
) => ReturnType<MailKindOwner<T>["claim"]>;
type RetryOwner = MailKindOwner & {
  readRetry: RetryRead<unknown>;
  readRecipient?(tx: Transaction, mail: OutgoingMail): Promise<{ email: string } | null>;
};

export function paidMailReaders(
  owners: readonly RetryOwner[],
  now: () => Date,
): Pick<PaidMailRetryDeps, "available" | "prepare"> {
  const ownerFor = (row: OutgoingMail) => owners.find(({ kind }) => kind === row.kind);
  return {
    available() {
      const cache: RetryCache = { inboxes: new Map(), counts: new Map() };
      return async (tx, row) => {
        const owner = ownerFor(row);
        if (!owner || !row.recipient) return false;
        const matches = (address: string) =>
          normalizeEmail(address) === normalizeEmail(row.recipient!);
        if (owner.readRecipient) {
          const recipient = await owner.readRecipient(tx, row);
          return !!recipient && matches(recipient.email);
        }
        const read = await owner.readRetry(tx, row, now(), cache);
        if (!read || "later" in read || !matches(read.recipient)) return false;
        return row.kind !== "box_alert" || !!(await owner.compose(read.prepared, row)).staffNotice;
      };
    },
    async prepare(db, row) {
      const owner = ownerFor(row);
      if (!owner) return null;
      const read = await withTransaction(db, (tx) => owner.readRetry(tx, row, now()));
      if (!read || "later" in read) return null;
      const { staffNotice } = await owner.compose(read.prepared, row);
      return staffNotice ? { ...staffNotice, recipient: read.recipient } : null;
    },
  };
}

const unavailable = () => new AppError("email.retry_unavailable", {});

/** Asks Cloud through `resume` to carry on sending the paid email it paused, only on the primary and
 * while this box may send paid email. */
export const paidMailResume =
  (
    db: Database,
    deps: Pick<PaidMailRetryDeps, "assertPrimary" | "allowed">,
    resume: CloudConnection["resumePaidMail"],
  ): CloudConnection["resumePaidMail"] =>
  async (pauseId) => {
    await deps.assertPrimary();
    if (!(await deps.allowed(db))) throw new AppError("cloud.unavailable", {});
    return resume(pauseId);
  };

export async function retryPaidMail(
  db: Database,
  deps: PaidMailRetryDeps,
  sourceId: string,
  recipient: string,
  actorId: string,
): Promise<PaidMailRetryOutcome | { status: "already_queued" }> {
  await deps.assertPrimary();
  if (!(await deps.allowed(db))) throw unavailable();
  const [source] = await db
    .select()
    .from(outgoingMail)
    .where(eq(outgoingMail.claimToken, sourceId));
  if (!source?.recipient) throw unavailable();
  if (normalizeEmail(source.recipient) !== normalizeEmail(recipient))
    throw new AppError("email.retry_address_mismatch", { field: "recipient" });
  const key = paidMailRetryKey(sourceId);
  const existing = await readMail(db, key);
  if (existing?.status === "sent") return { status: "already_queued" };
  if (existing?.claimToken) {
    const checked = await deps.check(existing.claimToken);
    if (checked.status === "unknown" && Date.parse(existing.notAfter) > deps.now().getTime())
      return checked;
    const outcome = await settleRetry(db, existing.id, checked, true);
    if (outcome.status === "queued") return { status: "already_queued" };
    if (outcome.status === "paused") return outcome;
  }
  const opened = await deps.open(sourceId);
  if (!opened || opened.entry.class !== source.kind) throw unavailable();
  const now = deps.now();
  const notAfter = new Date(now.getTime() + 86_400_000);
  const message = await deps.prepare(db, { ...source, notAfter: notAfter.toISOString() });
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
      notAfter: new Date(message.expiresAt),
      now,
      params: source.params,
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
  if (!reservation.queued)
    return { status: (await readMail(db, key))?.status === "sent" ? "already_queued" : "unknown" };
  const outcome = await opened.send(messageId, { ...message, recipient: source.recipient });
  return settleRetry(db, reservation.id, outcome);
}

async function settleRetry(
  db: Database,
  id: string,
  outcome: PaidMailRetryOutcome,
  releaseUnknown = false,
): Promise<PaidMailRetryOutcome> {
  if (outcome.status === "unknown" && !releaseUnknown) return outcome;
  return withTransaction(db, async (tx) => {
    const queued = outcome.status === "queued";
    const [updated] = await tx
      .update(outgoingMail)
      .set(
        queued
          ? { status: "sent", failureCode: null }
          : outcome.status === "unknown"
            ? { dedupeKey: `typed-retry-expired:${id}` }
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
