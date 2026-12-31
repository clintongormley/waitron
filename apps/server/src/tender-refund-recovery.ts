import { fileLate, waitingLate } from "./late-deposit-refund.js";
import { awaitingNumber, countedOpen, countedLookup, countedSql, week } from "./counted-refunds.js";
import { and, eq, or, sql } from "drizzle-orm";
import { requireEconomicWrite } from "./trading-admission.js";
import { refunds, withTransaction } from "@waitron/db";
import { codeOf } from "@waitron/server-kit";
import {
  closeCollectionReturned,
  closeReturnedRefundCorrected,
  raiseCorrectedTwice,
  raiseExcessRefunds,
  raisePendingRefundUnresolved,
} from "./bill-refund-alerts.js";
import { sweepInvoiceCorrections } from "./invoice-correction-alerts.js";
import { recoverCardRefund, refundsPaused, tenderRefundIsLive } from "./tender-refund-sends.js";
import type { TenderRefundDeps } from "./tender-refunds.js";

const RECHECK_MS = 60_000;
const UNRESOLVED_MS = 3_600_000;
const FAILED = "Card refund recovery failed";

function refundLookupGapMs(sentAgeMs: number): number {
  if (sentAgeMs < 5 * 60_000) return 0;
  return Math.min(sentAgeMs / 4, 30 * 60_000);
}
export async function recoverTenderRefunds(
  deps: TenderRefundDeps,
): Promise<{ pending: number; nextDueAt: Date | null }> {
  deps.admission.require();
  const reading = deps.clock.now();
  const now = reading.instant;
  const instant = now.toISOString();
  const pendingConnected = and(
    or(
      eq(refunds.state, "pending"),
      and(
        or(
          countedSql,
          and(
            countedLookup,
            sql`exists (select 1 from refunds l where l.late_refund_of = ${refunds.id} and l.attested_by is not null)`,
          ),
          sql`${refunds.state} = 'completed' and ${refunds.reviewedBy} is not null
          and coalesce(${refunds.providerStatus},'pending') = 'pending'`,
        ),
        or(
          sql`${refunds.sentAt} > ${new Date(now.getTime() - week).toISOString()}`,
          sql`${refunds.providerStatus} = 'pending' and ${refunds.providerRefundRef} is not null`,
        ),
      ),
    ),
    eq(refunds.method, "card"),
    eq(refunds.manual, false),
  );

  // A paused pass still sweeps for alerts, but files nothing: the clock or the seat that paused the
  // refunds would refuse the filing too.
  const sweep = async (fileSettled: boolean): Promise<unknown[]> => {
    const failures: unknown[] = [];
    const failed = (error: unknown) => void failures.push(error);
    await closeCollectionReturned(deps.db, now).catch(failed);
    await closeReturnedRefundCorrected(deps.db, now).catch(failed);
    await raiseCorrectedTwice(deps.db, now).catch(failed);
    await raiseExcessRefunds(deps.db, now).catch(failed);
    await sweepInvoiceCorrections(deps, now, { fileSettled }).catch(failed);
    return failures;
  };
  if (await refundsPaused(deps, reading)) {
    const failed = await sweep(false);
    if (failed.length > 0) throw new AggregateError(failed, FAILED);
    const [summary] = await deps.db
      .select({ pending: sql<number>`count(*)` })
      .from(refunds)
      .where(pendingConnected);
    return { pending: summary!.pending, nextDueAt: new Date(now.getTime() + RECHECK_MS) };
  }
  const errors: unknown[] = [];
  const late = await deps.db.select().from(refunds).where(waitingLate);
  const batch = await deps.db
    .select({ id: refunds.id })
    .from(refunds)
    .where(
      and(
        pendingConnected,
        or(
          sql`${refunds.nextRetryAt} is null`,
          sql`${refunds.nextRetryAt} <= ${instant}`,
          sql`${refunds.lastLookupAt} > ${instant}`,
        ),
      ),
    )
    .orderBy(
      sql`coalesce(${refunds.nextRetryAt}, ${refunds.createdAt})`,
      refunds.createdAt,
      sql`case when ${refunds.billPaymentId} is not null then ${refunds}.rowid end`,
      refunds.id,
    )
    .limit(50);
  const results = await Promise.allSettled(
    batch.map(async ({ id }) => {
      const work = await withTransaction(deps.db, async (tx) => {
        await requireEconomicWrite(tx, deps.cfg, deps.admission);
        const [row] = await tx.select().from(refunds).where(eq(refunds.id, id));
        if (!row || (row.state !== "pending" && !countedOpen(row) && !awaitingNumber(row)))
          return false;
        const live = tenderRefundIsLive(deps.db, id);
        const daily =
          (countedOpen(row) || awaitingNumber(row)) &&
          row.sentAt !== null &&
          now.getTime() - Date.parse(row.sentAt) >= week;
        const gap = daily
          ? 86400000
          : row.sentAt === null
            ? 0
            : refundLookupGapMs(now.getTime() - Date.parse(row.sentAt));
        const last = row.lastLookupAt === null ? null : Date.parse(row.lastLookupAt);
        const lastGap = daily
          ? gap
          : row.sentAt === null || last === null
            ? 0
            : refundLookupGapMs(last - Date.parse(row.sentAt));
        const lookupDue = last === null || last > now.getTime() || now.getTime() - last >= lastGap;
        let next = Math.max(
          now.getTime() + RECHECK_MS,
          live || lookupDue || last === null ? now.getTime() + gap : last + lastGap,
        );
        const alertAt = Date.parse(row.createdAt) + UNRESOLVED_MS + 1;
        if (alertAt > now.getTime()) next = Math.min(next, alertAt);
        // Moving live rows to a later pass lets the next bounded batch reach other captures.
        await tx
          .update(refunds)
          .set({ nextRetryAt: new Date(next).toISOString() })
          .where(eq(refunds.id, id));
        return !live && (row.sentAt === null || lookupDue);
      });
      const failures: unknown[] = [];
      if (work)
        await recoverCardRefund(deps, id).catch((error: unknown) => {
          failures.push(error);
        });
      await withTransaction(deps.db, async (tx) => {
        await requireEconomicWrite(tx, deps.cfg, deps.admission);
        const [row] = await tx.select().from(refunds).where(eq(refunds.id, id));
        if (row?.state === "pending" && now.getTime() - Date.parse(row.createdAt) > UNRESOLVED_MS)
          await raisePendingRefundUnresolved(tx, row, now);
      }).catch((error: unknown) => {
        failures.push(error);
      });
      return failures;
    }),
  );
  for (const [index, result] of results.entries()) {
    if (result.status === "rejected") {
      errors.push(result.reason as unknown);
      continue;
    }
    for (const error of result.value) {
      deps.log?.("error", "tender_refund.recovery_failed", {
        refundId: batch[index]!.id,
        errorCode: codeOf(error),
      });
    }
  }
  for (const row of late)
    await fileLate(deps, row).catch((error: unknown) => void errors.push(error));
  errors.push(...(await sweep(true)));
  if (errors.length > 0) throw new AggregateError(errors, FAILED);
  const [summary] = await deps.db
    .select({
      pending: sql<number>`count(*)`,
      next: sql<
        string | null
      >`min(case when ${refunds.lastLookupAt} > ${instant} then ${instant} else coalesce(${refunds.nextRetryAt}, ${instant}) end)`,
    })
    .from(refunds)
    .where(pendingConnected);
  return {
    pending: summary!.pending,
    nextDueAt: summary!.next === null ? null : new Date(summary!.next),
  };
}
