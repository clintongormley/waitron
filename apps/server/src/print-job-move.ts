import { and, desc, eq, gte, inArray, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  isReceiptPrinter,
  printJobs,
  printers,
  withRecoverableWrite,
  type Transaction,
} from "@waitron/db";
import { KITCHEN_SKIPPED, MAX_DELIVERY_ATTEMPTS, PRINT_JOB_MOVED } from "@waitron/printing";
import { AppError } from "@waitron/shared";
import {
  isStuckJob,
  reprintJobOn,
  type PrinterSeen,
  type ReprintRule,
} from "./print-job-reprint.js";
import { givenUpJob, noLaterPrintedDocument, printJobInTrouble } from "./print-job-trouble.js";
import { RECEIPT_OUT_OF_DATE, type LayOutSaleReceipt } from "./receipt-print.js";

type ConnectionFailure = Exclude<
  NonNullable<(typeof printJobs.$inferSelect)["lastDeliveryFailure"]>,
  "print_job.delivery_failed"
>;

export async function readFailedConnections(
  tx: Transaction,
  printerIds: Iterable<string>,
): Promise<Map<string, ConnectionFailure>> {
  const ids = [...new Set(printerIds)];
  if (ids.length === 0) return new Map();
  const failures = await tx.execute<{ id: string; reason: ConnectionFailure }>(sql`
    select p.id, failed.last_delivery_failure as reason
    from printers p
    join print_jobs failed on failed.id = (
      select latest.id from print_jobs latest indexed by print_jobs_printer_kind_idx
      where latest.printer_id = p.id and latest.kind = 'document'
        and latest.last_delivery_failure_at is not null
      order by latest.last_delivery_failure_at desc, latest.id desc limit 1
    )
    where p.kind = 'receipt' and p.deleted_at is null and p.transport = 'network_tcp'
      and p.id in (select value from json_each(${JSON.stringify(ids)}))
      and failed.last_delivery_failure <> 'print_job.delivery_failed'
      and not exists (
        select 1 from print_jobs printed indexed by print_jobs_pull_idx
        where printed.printer_id = p.id and printed.kind = 'document' and printed.status = 'done'
          and (printed.delivered_at, printed.id) >= (failed.last_delivery_failure_at, failed.id)
      )`);
  return new Map(failures.rows.map(({ id, reason }) => [id, reason]));
}

export function seenForMove(
  seen: PrinterSeen,
  failedConnections: ReadonlyMap<string, ConnectionFailure>,
): PrinterSeen {
  return (printer) => !failedConnections.has(printer.id) && seen(printer);
}

export const RECENT_JOBS_LIMIT = 100;

export function recentFailedPrintJobs(tx: Transaction) {
  return tx
    .select({ id: printJobs.id })
    .from(printJobs)
    .where(
      and(
        eq(printJobs.status, "failed"),
        sql`${printJobs.lastError} is not ${KITCHEN_SKIPPED}`,
        or(ne(printJobs.kind, "document"), gte(printJobs.attempts, MAX_DELIVERY_ATTEMPTS)),
      ),
    )
    .orderBy(desc(printJobs.createdAt), desc(printJobs.id))
    .limit(RECENT_JOBS_LIMIT);
}

const replacement = alias(printJobs, "move_replacement");

export function exhaustedWithoutReplacement(now: Date) {
  return and(
    givenUpJob,
    noLaterPrintedDocument,
    printJobInTrouble(now),
    sql`
    ${printJobs.lastError} is not ${PRINT_JOB_MOVED}
      and ${printJobs.lastError} is not ${RECEIPT_OUT_OF_DATE}
    and not exists (select 1 from ${printJobs} as ${replacement}
      where ${replacement.resendOf} = coalesce(${printJobs.resendOf}, ${printJobs.id})
        and ${replacement}.rowid > ${printJobs}.rowid)`,
  )!;
}

interface MoveOffer {
  sourcePrinterId: string;
  printerName: string;
  jobIds: string[];
  targetPrinterIds: string[];
  ownOnlyCount: number;
}

export function printJobMoveOffers(
  jobs: {
    id: string;
    printerId: string;
    printerName: string;
    reprintRule: ReprintRule;
    reprintPrinterIds: string[];
  }[],
): MoveOffer[] {
  const bySource = new Map<string, MoveOffer>();
  for (const job of jobs) {
    let offer = bySource.get(job.printerId);
    if (!offer) {
      offer = {
        sourcePrinterId: job.printerId,
        printerName: job.printerName,
        jobIds: [],
        targetPrinterIds: [],
        ownOnlyCount: 0,
      };
      bySource.set(job.printerId, offer);
    }
    if (job.reprintRule === "own") {
      offer.ownOnlyCount++;
    } else {
      offer.targetPrinterIds =
        offer.jobIds.length === 0
          ? job.reprintPrinterIds
          : offer.targetPrinterIds.filter((id) => job.reprintPrinterIds.includes(id));
      offer.jobIds.push(job.id);
    }
  }
  return [...bySource.values()].filter((offer) => offer.jobIds.length > 0);
}

export async function moveStuckPrintJobs(
  tx: Transaction,
  layOut: LayOutSaleReceipt,
  sourcePrinterId: string,
  targetPrinterId: string,
  jobIds: string[],
  personId: string,
  seen: PrinterSeen,
  now: Date,
): Promise<{ moved: number; skipped: number }> {
  const [target] = await tx
    .select({ id: printers.id, transport: printers.transport, localKey: printers.localKey })
    .from(printers)
    .where(and(isReceiptPrinter(), eq(printers.id, targetPrinterId), eq(printers.active, true)));
  const failedConnections = await readFailedConnections(tx, [sourcePrinterId, targetPrinterId]);
  const reachable = seenForMove(seen, failedConnections);
  if (!target || targetPrinterId === sourcePrinterId || !reachable(target))
    throw new AppError("print_job.printer_unsuitable", {
      id: jobIds[0]!,
      printerId: targetPrinterId,
    });
  const [source] = await tx
    .select({
      id: printers.id,
      active: printers.active,
      deletedAt: printers.deletedAt,
      transport: printers.transport,
      localKey: printers.localKey,
    })
    .from(printers)
    .where(and(isReceiptPrinter(), eq(printers.id, sourcePrinterId)));
  if (!source || source.deletedAt !== null) return { moved: 0, skipped: jobIds.length };
  const jobs = await tx
    .select({
      id: printJobs.id,
      status: printJobs.status,
      kind: printJobs.kind,
      attempts: printJobs.attempts,
      exhausted: sql<number>`${and(
        exhaustedWithoutReplacement(now),
        inArray(printJobs.id, recentFailedPrintJobs(tx)),
      )}`,
    })
    .from(printJobs)
    .where(
      and(
        eq(printJobs.printerId, sourcePrinterId),
        eq(printJobs.kind, "document"),
        inArray(printJobs.id, sql`(select value from json_each(${JSON.stringify(jobIds)}))`),
      ),
    )
    .orderBy(sql`${printJobs}.rowid`);
  let moved = 0;
  for (const job of jobs) {
    if (!isStuckJob(job, source, reachable) && !(failedConnections.has(source.id) && job.exhausted))
      continue;
    const queued = await withRecoverableWrite(
      tx,
      () => reprintJobOn(tx, layOut, job.id, targetPrinterId, personId, now, { seen: reachable }),
      (error) => {
        if (
          error instanceof AppError &&
          (error.code === "print_job.not_resendable" ||
            error.code === "print_job.own_printer_only" ||
            error.code === "print_job.printer_unsuitable" ||
            error.code === "print_job.payload_expired" ||
            error.code === "print_job.sale_payload_expired")
        )
          return undefined;
        throw error;
      },
    );
    if (queued) moved++;
  }
  return { moved, skipped: jobIds.length - moved };
}
