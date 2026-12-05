import { and, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  isReceiptPrinter,
  printJobs,
  printers,
  withRecoverableWrite,
  type Transaction,
} from "@waitron/db";
import { PRINT_JOB_MOVED } from "@waitron/printing";
import { AppError } from "@waitron/shared";
import {
  isStuckJob,
  reprintJobOn,
  type PrinterSeen,
  type ReprintRule,
} from "./print-job-reprint.js";
import { givenUpJob, printJobInTrouble } from "./print-job-trouble.js";
import { readPrinterJobSummaries } from "./printer-job-summaries.js";
import { RECEIPT_OUT_OF_DATE, type LayOutSaleReceipt } from "./receipt-print.js";

export async function readFailedConnections(tx: Transaction): Promise<Set<string>> {
  const summaries = await readPrinterJobSummaries(tx, "receipt");
  return new Set(
    [...summaries]
      .filter(
        ([, { lastDeliveryFailure }]) =>
          lastDeliveryFailure !== null && lastDeliveryFailure !== "print_job.delivery_failed",
      )
      .map(([id]) => id),
  );
}

export function seenForMove(
  seen: PrinterSeen,
  failedConnections: ReadonlySet<string>,
): PrinterSeen {
  return (printer) =>
    !(printer.transport === "network_tcp" && failedConnections.has(printer.id)) && seen(printer);
}

const replacement = alias(printJobs, "move_replacement");

export function exhaustedWithoutReplacement(now: Date) {
  return and(
    givenUpJob,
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
    .select({ id: printers.id })
    .from(printers)
    .where(and(isReceiptPrinter(), eq(printers.id, targetPrinterId), eq(printers.active, true)));
  if (!target || targetPrinterId === sourcePrinterId)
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
  const failedConnections = await readFailedConnections(tx);
  const reachable = seenForMove(seen, failedConnections);
  const jobs = await tx
    .select({
      id: printJobs.id,
      status: printJobs.status,
      kind: printJobs.kind,
      attempts: printJobs.attempts,
      exhausted: sql<number>`${exhaustedWithoutReplacement(now)}`,
    })
    .from(printJobs)
    .where(
      and(
        eq(printJobs.printerId, sourcePrinterId),
        eq(printJobs.kind, "document"),
        inArray(printJobs.id, jobIds),
      ),
    )
    .orderBy(sql`${printJobs}.rowid`);
  let moved = 0;
  for (const job of jobs) {
    if (
      !isStuckJob(job, source, reachable) &&
      !(source.transport === "network_tcp" && failedConnections.has(source.id) && job.exhausted)
    )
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
