import { and, count, eq, gte, inArray, lt, max, min, not, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import type { SQL } from "drizzle-orm";
import {
  kitchenPrintJobs,
  kitchenStations,
  printJobs,
  isReceiptPrinter,
  printers,
  stationPrinterPairs,
  type Transaction,
} from "@waitron/db";
import { KITCHEN_SKIPPED, MAX_DELIVERY_ATTEMPTS } from "@waitron/printing";
import { kitchenJobsNotWaiting } from "./kitchen-ticket-problems.js";

/** A document job older than this that has not printed counts as in trouble. */
export const JOBS_WAITING_MS = 2 * 60 * 1000;

/** {@link JOBS_WAITING_MS} for a QR label, which waits for all other jobs and for the labels before it. */
const LABELS_WAITING_MS = 10 * 60 * 1000;

/** The statuses of a job that has not printed. */
export const UNPRINTED_STATUSES = ["queued", "printing", "failed"] as const;

/** Failed with no delivery attempts left: nothing prints it unless it is sent again. */
export const givenUpJob = and(
  eq(printJobs.status, "failed"),
  gte(printJobs.attempts, MAX_DELIVERY_ATTEMPTS),
)!;

const copy = alias(printJobs, "resend_copy");
const link = alias(kitchenPrintJobs, "trouble_link");
const reprintLink = alias(kitchenPrintJobs, "trouble_reprint_link");
const reprintJob = alias(printJobs, "trouble_reprint_job");
const saleCopy = alias(printJobs, "trouble_sale_copy");
const printedResend = alias(printJobs, "trouble_printed_resend");
const laterPrinted = alias(printJobs, "trouble_later_printed");

/** `job` has printed, itself or through a printed Printers-screen resend of it. */
export function printedOrResent(job: typeof printJobs | typeof reprintJob): SQL {
  return sql`(${job.status} = 'done' or exists (select 1 from ${printJobs} as ${printedResend}
    where ${printedResend.status} = 'done'
    and ${printedResend.resendOf} = ${job.id}))`;
}

/**
 * A document job not printed after {@link JOBS_WAITING_MS} ({@link LABELS_WAITING_MS} for a QR
 * label), or given up on (failed with no delivery attempts left) however recent,
 * until a later job standing in for it has printed: a resend of
 * the same job; for a linked kitchen printout, a Reprint on the same printer for every bill and station it
 * is linked to, printed itself or through a resend ({@link printedOrResent}); for a receipt, another
 * receipt of the same sale on the same printer. A drawer pulse never counts. The printer's alert
 * ({@link printersInTrouble}) and a table's printing problem both read this.
 * "After" is `rowid` (for a linked printout, its link row's), not `created_at`, which two jobs can
 * share to the millisecond: SQLite gives a new row one more than the table's largest `rowid`.
 * `VACUUM` and `VACUUM INTO` kept that order in `print_jobs` and `kitchen_print_jobs`, with rows
 * deleted first to leave gaps, when measured (node:sqlite, Node v26.7.0, 2026-10-01).
 */
export function printJobInTrouble(now: Date): SQL {
  const before = (ms: number) => new Date(now.getTime() - ms).toISOString();
  const stuckBefore = sql`case when ${printJobs.printoutKind} is 'equipment_label'
    then ${before(LABELS_WAITING_MS)} else ${before(JOBS_WAITING_MS)} end`;
  return and(
    eq(printJobs.kind, "document"),
    sql`${printJobs.lastError} is not ${KITCHEN_SKIPPED}`,
    or(
      and(inArray(printJobs.status, UNPRINTED_STATUSES), lt(printJobs.createdAt, stuckBefore)),
      givenUpJob,
    ),
    not(
      sql`exists (select 1 from ${printJobs} as ${copy} where ${copy.status} = 'done'
        and ${copy.resendOf} = coalesce(${printJobs.resendOf}, ${printJobs.id})
        and ${copy}.rowid > ${printJobs}.rowid)`,
    ),
    not(
      and(
        sql`exists (select 1 from ${kitchenPrintJobs} as ${link}
          where ${link.printJobId} = ${printJobs.id})`,
        sql`not exists (select 1 from ${kitchenPrintJobs} as ${link}
          where ${link.printJobId} = ${printJobs.id}
          and not exists (select 1 from ${kitchenPrintJobs} as ${reprintLink}
            join ${printJobs} as ${reprintJob} on ${reprintJob.id} = ${reprintLink.printJobId}
            where ${eq(reprintLink.reprint, true)}
            and ${reprintLink.workingOrderId} = ${link.workingOrderId}
            and ${reprintLink.stationId} = ${link.stationId}
            and ${reprintJob.printerId} = ${printJobs.printerId}
            and ${printedOrResent(reprintJob)}
            and ${reprintLink}.rowid > ${link}.rowid))`,
      )!,
    ),
    not(
      sql`exists (select 1 from ${printJobs} as ${saleCopy}
        where ${saleCopy.saleId} = ${printJobs.saleId}
        and ${saleCopy.printerId} = ${printJobs.printerId}
        and ${saleCopy.status} = 'done'
        and ${saleCopy}.rowid > ${printJobs}.rowid)`,
    ),
  )!;
}

// Unnamed, the planner took `print_jobs_printer_kind_idx` (node:26-slim, SQLite 3.54.0), reading
// each troubled job's later documents until a printed one: quadratic while none has printed.
export const noLaterPrintedDocument = sql`not exists (select 1 from ${printJobs} as ${laterPrinted} indexed by print_jobs_pull_idx
  where ${laterPrinted.printerId} = ${printJobs.printerId}
  and ${laterPrinted.kind} = 'document'
  and ${laterPrinted.status} = 'done'
  and ${laterPrinted}.rowid > ${printJobs}.rowid)`;

const standInSource = alias(printJobs, "trouble_stand_in_source");
const standInLink = alias(kitchenPrintJobs, "trouble_stand_in_link");

/**
 * A till Reprint covers a linked printout and any Printers-screen resend still on its printer.
 * Resends use the first job's links.
 */
const reprintCanStandIn = sql`exists (select 1 from ${printJobs} as ${standInSource}
  join ${kitchenPrintJobs} as ${standInLink} on ${standInLink.printJobId} = ${standInSource.id}
  where ${standInSource.id} = coalesce(${printJobs.resendOf}, ${printJobs.id})
  and ${standInSource.printerId} = ${printJobs.printerId})`;

export interface PrinterInTrouble {
  readonly id: string;
  readonly name: string;
  /** How many of its document jobs are in trouble. */
  readonly count: number;
  /** The oldest of them, as stored. */
  readonly oldest: string;
  /** The oldest of them with no later document printed on this printer, as stored; null when a
   * later document has printed after every one of them. */
  readonly stuckSince: string | null;
  /** One of them was given up ({@link givenUpJob}). */
  readonly givenUp: boolean;
  /** An active kitchen station prints to it. */
  readonly kitchen: boolean;
}

const ticketId = sql<string | null>`case when ${reprintCanStandIn} then ${printJobs.id} end`;

/**
 * The troubled jobs of every active printer ({@link printJobInTrouble}), in one pass: per printer,
 * one row with a null `ticketId` totalling the jobs no Reprint can
 * stand in for ({@link reprintCanStandIn}), and one row for each job one can, named by `ticketId`.
 */
export function printersInTroubleQuery(tx: Transaction, now: Date) {
  return (
    tx
      .select({
        printerId: printers.id,
        printer: printers.name,
        ticketId,
        resendOf: max(printJobs.resendOf),
        n: count(),
        oldest: min(printJobs.createdAt),
        stuckSince: sql<
          string | null
        >`min(case when ${noLaterPrintedDocument} then ${printJobs.createdAt} end)`,
        givenUp: sql<number>`max(case when ${givenUpJob} then 1 else 0 end)`,
      })
      .from(printers)
      // As an inner join the planner scanned the whole index with `printers` inside (node:26-slim,
      // SQLite 3.54.0); a cross join keeps `printers` outside, so each printer's jobs are searched.
      .crossJoin(sql`${printJobs} indexed by print_jobs_pull_idx`)
      .where(
        and(
          isReceiptPrinter(),
          eq(printJobs.printerId, printers.id),
          eq(printers.active, true),
          // Lets the index search skip printed jobs.
          inArray(printJobs.status, UNPRINTED_STATUSES),
          printJobInTrouble(now),
        ),
      )
      .groupBy(printers.id, printers.name, ticketId)
  );
}

/** Every printer {@link printersInTroubleQuery} names, leaving out each job a Reprint can stand in
 * for that leaves nothing waiting there ({@link kitchenJobsNotWaiting}). */
export async function printersInTrouble(tx: Transaction, now: Date): Promise<PrinterInTrouble[]> {
  const groups = await printersInTroubleQuery(tx, now);
  const notWaiting = await kitchenJobsNotWaiting(
    tx,
    groups.flatMap(({ ticketId, printerId, resendOf }) =>
      ticketId === null ? [] : [{ id: ticketId, printerId, sourceId: resendOf ?? ticketId }],
    ),
  );
  const byPrinter = new Map<
    string,
    {
      id: string;
      printer: string;
      n: number;
      oldest: string;
      stuckSince: string | null;
      givenUp: boolean;
    }
  >();
  for (const group of groups) {
    if (group.ticketId !== null && notWaiting.has(group.ticketId)) continue;
    // A group only forms when a job matched, and `created_at` is notNull, so `oldest` is present.
    const oldest = group.oldest!;
    const row = byPrinter.get(group.printerId);
    if (row === undefined) {
      byPrinter.set(group.printerId, {
        id: group.printerId,
        printer: group.printer,
        n: Number(group.n),
        oldest,
        stuckSince: group.stuckSince,
        givenUp: Number(group.givenUp) === 1,
      });
      continue;
    }
    row.n += Number(group.n);
    if (Number(group.givenUp) === 1) row.givenUp = true;
    if (oldest < row.oldest) row.oldest = oldest;
    if (
      group.stuckSince !== null &&
      (row.stuckSince === null || group.stuckSince < row.stuckSince)
    ) {
      row.stuckSince = group.stuckSince;
    }
  }
  const rows = [...byPrinter.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (rows.length === 0) return [];

  const kitchen = await tx
    .select({ printerId: stationPrinterPairs.printerId })
    .from(stationPrinterPairs)
    .innerJoin(kitchenStations, eq(kitchenStations.id, stationPrinterPairs.stationId))
    .where(
      and(
        eq(kitchenStations.active, true),
        inArray(
          stationPrinterPairs.printerId,
          rows.map((r) => r.id),
        ),
      ),
    );
  const kitchenIds = new Set(kitchen.map((k) => k.printerId));
  return rows.map((r) => ({
    id: r.id,
    name: r.printer,
    count: r.n,
    oldest: r.oldest,
    stuckSince: r.stuckSince,
    givenUp: r.givenUp,
    kitchen: kitchenIds.has(r.id),
  }));
}
