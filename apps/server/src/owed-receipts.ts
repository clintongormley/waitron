import {
  and,
  eq,
  gte,
  inArray,
  isNotNull,
  exists,
  isNull,
  lt,
  not,
  notExists,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import {
  billAdvances,
  invoiceDeliveries,
  invoiceSeries,
  isReceiptPrinter,
  printers,
  printJobs,
  saleReissues,
  sales,
  saleVoids,
  unpaidDepartures,
  withTransaction,
  workingOrders,
} from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import {
  MAX_DELIVERY_ATTEMPTS,
  NEVER_CONNECTED,
  originalPrintDoneOrTrying,
  PRINT_JOB_MOVED,
  PRINTER_DELETED,
} from "@waitron/printing";
import { codeOf } from "@waitron/server-kit";
import { deviceOrigin } from "@waitron/shared";
import { resendInvoicePrintJob } from "./invoice-print.js";
import { deliversAsFullInvoiceSql } from "./invoice-selection.js";
import type { JobDefinition } from "./job-runner.js";
import type { Logger } from "./logger.js";
import {
  deviceMayPrintReceipts,
  printerLookup,
  resolveInvoicePrinter,
  joinSaleDelivery,
  SALE_DELIVERY,
} from "./receipt-print.js";
import { RECEIPT_OUT_OF_DATE, type LayOutSaleReceipt } from "./receipt-print.js";
import type { FiscalBackend } from "@waitron/fiscal";
import { queueOriginal, savedElsewhere, usedInvoiceDelivery } from "./staged-invoice-printer.js";
import { queueOwedOriginal } from "./till-sale.js";
import { recordReceiptUndelivered } from "./receipt-undelivered.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import type { OriginConfig, TradingContext } from "./trading-context.js";

const ownOriginal = alias(printJobs, "owed_own_original");
const laterOriginal = alias(printJobs, "owed_later_original");
const undeliveredRecord = alias(invoiceDeliveries, "owed_undelivered_record");
const completedPrint = alias(printJobs, "owed_completed_print");
const completedPrinter = alias(printers, "owed_completed_printer");
const reissuedReplacement = alias(sales, "owed_reissued_replacement");
const reissueCredit = alias(sales, "owed_reissue_credit");
const waitingPrint = alias(printJobs, "owed_waiting_print");
const waitingPrinter = alias(printers, "owed_waiting_printer");

/** With the sale's id, the request key of the delivery recording that its receipt went out no way. */
export const UNDELIVERED_KEY = "undelivered:";

/**
 * Neither voided nor made a full invoice, whose customer gets the full invoice instead: a receipt
 * made one, or that receipt's replacement filed before it was, which the full invoice's credit
 * cancelled. A replacement filed afterwards is a document of its own, still owed. A void of the
 * receipt does not count for its replacement. `saleId` names `sales.id` or a column equal to it.
 */
export function neitherVoidedNorReissued(q: Transaction, saleId: SQLiteColumn): SQL {
  return and(
    notExists(
      q
        .select({ one: sql`1` })
        .from(saleVoids)
        .where(eq(saleVoids.saleId, saleId)),
    ),
    notExists(
      q
        .select({ one: sql`1` })
        .from(saleReissues)
        .where(eq(saleReissues.originalSaleId, saleId)),
    ),
    notExists(
      q
        .select({ one: sql`1` })
        .from(reissuedReplacement)
        .innerJoin(
          saleReissues,
          eq(saleReissues.originalSaleId, reissuedReplacement.correctsSaleId),
        )
        .innerJoin(reissueCredit, eq(reissueCredit.id, saleReissues.creditSaleId))
        .where(
          and(
            eq(reissuedReplacement.id, saleId),
            eq(reissuedReplacement.replacesOriginal, true),
            // Filing order, which the box's clock does not reorder.
            sql`${reissuedReplacement}.rowid < ${reissueCredit}.rowid`,
          ),
        ),
    ),
  )!;
}

/**
 * A full invoice, or any other document {@link neitherVoidedNorReissued} keeps. `saleId` names
 * `sales.id` or a column equal to it, and the caller's query has `sales` in its FROM.
 */
export function listableDocument(q: Transaction, saleId: SQLiteColumn): SQL {
  return or(deliversAsFullInvoiceSql(), neitherVoidedNorReissued(q, saleId))!;
}

/**
 * Whether a person's unpaid departure left the sale's bill owing, which delivered its receipt then.
 * The day close's, naming nobody, may not have. `saleId` names `sales.id` or a column equal to it,
 * and the caller's query has `sales` in its FROM.
 */
export function leftUnpaidByStaff(q: Transaction, saleId: SQLiteColumn): SQL {
  // Found through the bill's unique key, as `unpaid_departures.sale_id` has no index; its one
  // writer, `insertDeparture`, names the bill's own sale.
  return exists(
    q
      .select({ one: sql`1` })
      .from(unpaidDepartures)
      .where(
        and(
          eq(unpaidDepartures.workingOrderId, sales.workingOrderId),
          eq(unpaidDepartures.saleId, saleId),
          isNotNull(unpaidDepartures.recordedBy),
        ),
      ),
  );
}

/**
 * No receipt printer has printed the sale in the caller's FROM. A printed copy counts too for a
 * sale naming no customer: Reprint can queue a copy where no original exists.
 */
export function noCompletedPrint(q: Transaction): SQL {
  return notExists(
    q
      .select({ one: sql`1` })
      .from(completedPrint)
      .innerJoin(
        completedPrinter,
        and(
          eq(completedPrinter.id, completedPrint.printerId),
          eq(completedPrinter.kind, "receipt"),
        ),
      )
      .where(
        and(
          eq(completedPrint.saleId, sales.id),
          eq(completedPrint.kind, "document"),
          or(eq(completedPrint.receiptCopy, false), not(deliversAsFullInvoiceSql())),
          eq(completedPrint.status, "done"),
        ),
      ),
  );
}

// `saleId` names `sales.id` or a column equal to it, and the caller's query has `sales` in its
// FROM: the check reads its `corrects_sale_id` and `working_order_id`.
function stillOwed(q: Transaction, saleId: SQLiteColumn): SQL {
  return and(
    isNull(sales.correctsSaleId),
    neitherVoidedNorReissued(q, saleId),
    not(leftUnpaidByStaff(q, saleId)),
    noDeliveryDoneOrUnderway(q, saleId),
  )!;
}

/** No original print of the sale printed or still trying, and no delivery of it that may have
 * arrived: a print that gave up, and an email that failed, still owe the ticket; a delivery that
 * may have arrived (`unknown`), on any medium, does not. `saleId` names `sales.id` or a column
 * equal to it. */
export function noDeliveryDoneOrUnderway(q: Transaction, saleId: SQLiteColumn): SQL {
  return and(
    notExists(
      q
        .select({ one: sql`1` })
        .from(ownOriginal)
        .where(originalPrintDoneOrTrying(saleId, ownOriginal)),
    ),
    notExists(
      q
        .select({ one: sql`1` })
        .from(invoiceDeliveries)
        .where(
          and(
            eq(invoiceDeliveries.saleId, saleId),
            eq(invoiceDeliveries.designation, "original"),
            inArray(invoiceDeliveries.status, ["queued", "sending", "sent", "unknown"]),
          ),
        ),
    ),
  )!;
}

/** A receipt or A4 job queued or printing, or a receipt job that failed with an attempt left, which
 * the print worker tries again. */
function mayStillPrint(jobs: typeof waitingPrint): SQL {
  return and(
    inArray(jobs.kind, ["document", "a4"]),
    or(
      inArray(jobs.status, ["queued", "printing"]),
      and(
        eq(jobs.kind, "document"),
        eq(jobs.status, "failed"),
        lt(jobs.attempts, MAX_DELIVERY_ATTEMPTS),
      ),
    ),
  )!;
}

/** A receipt job no agent holds, waiting on a printer switched off and not deleted: a reprint may
 * end it there, as `isStuckJob` allows. */
function movable(q: Transaction, jobs: typeof waitingPrint): SQL {
  return and(
    eq(jobs.kind, "document"),
    inArray(jobs.status, ["queued", "failed"]),
    exists(
      q
        .select({ one: sql`1` })
        .from(waitingPrinter)
        .where(
          and(
            eq(waitingPrinter.id, jobs.printerId),
            eq(waitingPrinter.active, false),
            isNull(waitingPrinter.deletedAt),
          ),
        ),
    ),
  )!;
}

/**
 * Whether a receipt print of the sale, original or copy, or an A4 page of it, may still come out,
 * not counting a job {@link movablePrintsOf} reads. `saleId` names `sales.id` or a column equal
 * to it.
 */
export function printMayStillCome(q: Transaction, saleId: SQLiteColumn): SQL {
  return exists(
    q
      .select({ one: sql`1` })
      .from(waitingPrint)
      .where(
        and(
          eq(waitingPrint.saleId, saleId),
          mayStillPrint(waitingPrint),
          not(movable(q, waitingPrint)),
        ),
      ),
  );
}

/** The sale's receipt jobs that may still print but wait on a printer switched off and not
 * deleted. */
export async function movablePrintsOf(tx: Transaction, saleId: string): Promise<string[]> {
  const rows = await tx
    .select({ id: waitingPrint.id })
    .from(waitingPrint)
    .where(
      and(eq(waitingPrint.saleId, saleId), mayStillPrint(waitingPrint), movable(tx, waitingPrint)),
    );
  return rows.map(({ id }) => id);
}

const STUCK_AFTER_MS = 60_000;

/** No try of the receipt job, or of the print it resends, may have left paper: `claimPrintJobs` and
 * `resendPrintJob` mark an earlier one. */
const noPaperOut = (jobs: typeof waitingPrint): SQL =>
  and(
    or(isNull(jobs.lastDeliveryFailure), inArray(jobs.lastDeliveryFailure, NEVER_CONNECTED)),
    sql`json_extract(${jobs.reprintDocument}, '$.mayHavePrinted') is null`,
  )!;

/** The original receipt prints of `saleIds` that an email may end, no agent holding them: each waits
 * on a printer switched off, or was asked for a while ago and never handed out or could not connect.
 * Print again on another printer ends one too, for a receipt that stands. */
export async function originalsEmailMayEnd(
  tx: Transaction,
  saleIds: readonly string[],
): Promise<string[]> {
  const rows = await tx
    .select({ id: waitingPrint.id })
    .from(waitingPrint)
    .where(
      and(
        inArray(waitingPrint.saleId, [...saleIds]),
        eq(waitingPrint.kind, "document"),
        eq(waitingPrint.receiptCopy, false),
        mayStillPrint(waitingPrint),
        noPaperOut(waitingPrint),
        or(
          movable(tx, waitingPrint),
          and(
            lt(waitingPrint.createdAt, new Date(Date.now() - STUCK_AFTER_MS).toISOString()),
            or(
              and(eq(waitingPrint.status, "queued"), isNull(waitingPrint.claimedAt)),
              and(eq(waitingPrint.status, "failed"), isNotNull(waitingPrint.lastDeliveryFailure)),
            ),
          ),
        ),
      ),
    );
  return rows.map(({ id }) => id);
}

export async function owesOriginal(tx: Transaction, saleId: string): Promise<boolean> {
  const [owed] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(and(eq(sales.id, saleId), stillOwed(tx, sales.id)));
  return owed !== undefined;
}

/**
 * A sale this box's installation recorded: under its node and a series still live. A restore under
 * a fiscal regime retires the old series; a promoted spare sells under its own node.
 */
export function thisInstallation(nodeId: string): SQL {
  return and(
    eq(sales.nodeId, nodeId),
    sql`exists (select 1 from ${invoiceSeries} where ${invoiceSeries.id} = ${sales.seriesId} and ${invoiceSeries.retiredAt} is null)`,
  )!;
}

const ROUND_AFTER_MS = 10 * 60_000;
const OWED_FOR_MS = 24 * 60 * 60_000;
const MISSED_LOOK_BACK_MS = 31 * 24 * 60 * 60_000;
const ROUND_EVERY_MS = 60_000;
const LOOK_AGAIN_MS = 60 * 60_000;
// Delete can end a job that already reached the printer. A fresh round for a deleted or moved job
// could print a second original.
const ENDED_NOT_FAILED = [PRINTER_DELETED, PRINT_JOB_MOVED];

const originalSent = alias(invoiceDeliveries, "undelivered_original_sent");

/** The `completed original` rule of `readInvoiceDeliveries` (and of `readOriginalReceiptPrint`,
 * whose receipt jobs are read with their printer), as a filter on `sales`, where a printed copy can
 * count too ({@link noCompletedPrint}). */
export function noCompletedOriginal(tx: Transaction) {
  return and(
    notExists(
      tx
        .select({ one: sql`1` })
        .from(originalSent)
        .where(
          and(
            eq(originalSent.saleId, sales.id),
            eq(originalSent.designation, "original"),
            eq(originalSent.status, "sent"),
          ),
        ),
    ),
    noCompletedPrint(tx),
  );
}

function newestOriginal(q: Transaction) {
  // Newest by insert order, since `created_at` follows the clock, which can step back.
  return notExists(
    q
      .select({ one: sql`1` })
      .from(laterOriginal)
      .where(
        and(
          eq(laterOriginal.saleId, printJobs.saleId),
          eq(laterOriginal.kind, "document"),
          eq(laterOriginal.receiptCopy, false),
          sql`${laterOriginal}.rowid > ${printJobs}.rowid`,
        ),
      ),
  );
}

function automaticRound(q: Transaction, now: Date) {
  return and(
    gte(sales.issuedAt, new Date(now.getTime() - OWED_FOR_MS).toISOString()),
    stillOwed(q, printJobs.saleId),
    or(isNull(printJobs.lastError), notInArray(printJobs.lastError, ENDED_NOT_FAILED)),
    isNotNull(printJobs.claimedAt),
    eq(printers.active, true),
  )!;
}

export function exhaustedReceipt(q: Transaction, now: Date) {
  return and(
    eq(printJobs.status, "failed"),
    gte(printJobs.attempts, MAX_DELIVERY_ATTEMPTS),
    newestOriginal(q),
    or(
      inArray(printJobs.lastError, [PRINTER_DELETED, RECEIPT_OUT_OF_DATE]),
      and(
        isNotNull(printJobs.claimedAt),
        or(isNull(printJobs.lastError), not(eq(printJobs.lastError, PRINT_JOB_MOVED))),
        not(automaticRound(q, now)),
      ),
    ),
  );
}

/** The newest original of each owed sale issued in the last day, given up on an active printer. */
export function givenUpOriginals(q: Transaction, nodeId: string, now: Date, jobId?: string) {
  return (
    q
      .select({ id: printJobs.id, claimedAt: printJobs.claimedAt })
      // A one-job read goes by the job's id. The box collects no planner statistics; unnamed, the
      // day's read took `sales_corrects_idx` on SQLite 3.54.1.
      .from(jobId === undefined ? sql`${sales} indexed by sales_issued_idx` : sales)
      .innerJoin(printJobs, eq(printJobs.saleId, sales.id))
      .innerJoin(printers, and(isReceiptPrinter(), eq(printers.id, printJobs.printerId)))
      .where(
        and(
          thisInstallation(nodeId),
          jobId === undefined ? undefined : eq(printJobs.id, jobId),
          eq(printJobs.kind, "document"),
          eq(printJobs.receiptCopy, false),
          eq(printJobs.status, "failed"),
          gte(printJobs.attempts, MAX_DELIVERY_ATTEMPTS),
          newestOriginal(q),
          automaticRound(q, now),
        ),
      )
  );
}

const dueAt = (claimedAt: string) => Date.parse(claimedAt) + ROUND_AFTER_MS;

/**
 * Resends, as the till's Retry original does, each owed original that gave up a while ago, and says
 * when the next one that has not waited long enough will be due.
 */
export async function startFreshRounds(
  db: Database,
  layOut: LayOutSaleReceipt,
  nodeId: string,
  now: Date,
  log: Logger,
  signal?: AbortSignal,
): Promise<{ resent: string[]; nextDueAt: Date | null }> {
  const candidates = await givenUpOriginals(db, nodeId, now);
  const resent: string[] = [];
  let next: number | null = null;
  for (const { id, claimedAt } of candidates) {
    if (signal?.aborted) return { resent, nextDueAt: null };
    if (dueAt(claimedAt!) > now.getTime()) {
      next = Math.min(next ?? Infinity, dueAt(claimedAt!));
      continue;
    }
    try {
      // The candidate and the stop are read again under the write lock: either may have changed
      // while this round waited for it.
      const retry = await withTransaction(db, async (tx) => {
        if (signal?.aborted) return undefined;
        const [still] = await givenUpOriginals(tx, nodeId, now, id);
        if (still === undefined || dueAt(still.claimedAt!) > now.getTime()) return undefined;
        return resendInvoicePrintJob(tx, layOut, id, null, now);
      });
      if (retry !== undefined) resent.push(retry.jobId);
    } catch (error) {
      log("warn", "receipt.fresh_round_failed", { jobId: id, errorCode: codeOf(error) });
      next = now.getTime();
    }
  }
  return { resent, nextDueAt: next === null ? null : new Date(next) };
}

function recordedUndelivered(q: Transaction, saleId: SQLiteColumn): SQL {
  return exists(
    q
      .select({ one: sql`1` })
      .from(undeliveredRecord)
      .where(
        and(
          eq(undeliveredRecord.saleId, saleId),
          eq(undeliveredRecord.requestKey, sql`${UNDELIVERED_KEY} || ${saleId}`),
        ),
      ),
  );
}

function receiptEmailFailed(q: Transaction, saleId: SQLiteColumn): SQL {
  return and(
    not(deliversAsFullInvoiceSql()),
    exists(
      q
        .select({ one: sql`1` })
        .from(undeliveredRecord)
        .where(
          and(
            eq(undeliveredRecord.saleId, saleId),
            eq(undeliveredRecord.medium, "email"),
            eq(undeliveredRecord.designation, "original"),
            eq(undeliveredRecord.status, "failed"),
          ),
        ),
    ),
  )!;
}

/** Whether a sale recorded as not delivered or whose original print gave up, or a receipt whose
 * original's email failed, which {@link neitherVoidedNorReissued} keeps, has no original, on paper
 * or by email, that came, may have or may yet, and no copy that may yet print, but for one held at
 * a switched-off printer. Without an original print job, a receipt's printed copy settles it too. */
export async function owesFirstPaper(tx: Transaction, saleId: string): Promise<boolean> {
  const [owed] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(
      and(
        eq(sales.id, saleId),
        or(
          recordedUndelivered(tx, sales.id),
          receiptEmailFailed(tx, sales.id),
          hasOriginalJob(tx, sales.id),
        ),
        neitherVoidedNorReissued(tx, sales.id),
        noDeliveryDoneOrUnderway(tx, sales.id),
        or(hasOriginalJob(tx, sales.id), noCompletedPrint(tx)),
        not(printMayStillCome(tx, sales.id)),
      ),
    );
  return owed !== undefined;
}

/** {@link owesFirstPaper}, but not for a full invoice, whose copies are refused until its original
 * goes out, nor for an unpaid bill, whose original prints when it is paid, unless a print of it gave
 * up and no staff recorded it as left unpaid. */
export async function reprintsAsOriginal(tx: Transaction, saleId: string): Promise<boolean> {
  const [due] = await tx
    .select({ id: sales.id })
    .from(sales)
    .leftJoin(workingOrders, eq(workingOrders.id, sales.workingOrderId))
    .where(
      and(
        eq(sales.id, saleId),
        not(deliversAsFullInvoiceSql()),
        or(
          isNull(workingOrders.id),
          eq(workingOrders.status, "settled"),
          and(hasOriginalJob(tx, sales.id), not(leftUnpaidByStaff(tx, sales.id))),
        ),
      ),
    );
  return due !== undefined && (await owesFirstPaper(tx, saleId));
}

const originalJob = alias(printJobs, "owed_original_job");

/** Whether the sale has an original receipt job, on any printer, in any state. */
function hasOriginalJob(q: Transaction, saleId: SQLiteColumn): SQL {
  return exists(
    q
      .select({ one: sql`1` })
      .from(originalJob)
      .where(and(eq(originalJob.saleId, saleId), eq(originalJob.receiptCopy, false))),
  );
}

/**
 * Whether a sale about to be recorded as left unpaid still owes its receipt and has no original
 * job, whatever its age. A printed copy settles it, except for a full invoice.
 */
export async function departureOwesReceipt(tx: Transaction, saleId: string): Promise<boolean> {
  const [owed] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(
      and(
        eq(sales.id, saleId),
        not(hasOriginalJob(tx, sales.id)),
        stillOwed(tx, sales.id),
        noCompletedPrint(tx),
      ),
    );
  return owed !== undefined;
}

/**
 * This installation's sales made by a device, issued in the last day, that still owe their receipt
 * and have no original job: a bill's invoice, or an advance's own receipt or invoice. `workingOrderId` is null
 * for an advance.
 */
export function owedSales(q: Transaction, nodeId: string, now: Date, saleId?: string) {
  return joinSaleDelivery(
    q
      .select({
        saleId: sql<string>`${sales.id}`,
        deviceId: sql<string>`${sales.deviceId}`,
        workingOrderId: sql<string | null>`${sales.workingOrderId}`,
        issuedAt: sql<string>`${sales.issuedAt}`,
        recipient: sql<string | null>`${sales.counterpartyTaxId}`,
        delivery: SALE_DELIVERY,
      })
      // A one-sale read goes by its id; the day's read names its index as `givenUpOriginals` does.
      .from(saleId === undefined ? sql`${sales} indexed by sales_issued_idx` : sales)
      .$dynamic(),
  ).where(
    and(
      gte(sales.issuedAt, new Date(now.getTime() - OWED_FOR_MS).toISOString()),
      saleId === undefined ? undefined : eq(sales.id, saleId),
      eq(sales.source, "device"),
      or(isNotNull(sales.workingOrderId), isNotNull(billAdvances.advanceSaleId)),
      thisInstallation(nodeId),
      not(hasOriginalJob(q, sales.id)),
      stillOwed(q, sales.id),
      // A printed copy settles only a receipt recorded as not delivered, whose alert it clears; any
      // other may have been printed for somebody else.
      or(not(recordedUndelivered(q, sales.id)), noCompletedPrint(q)),
    ),
  );
}

/** Of any installation: a restored box lists the receipts its old one left. */
export function missedReceipts(q: Transaction, now: Date) {
  const before = (ms: number) => new Date(now.getTime() - ms).toISOString();
  return q
    .select({ id: sql<string>`${sales.id}` })
    .from(sql`${sales} indexed by sales_issued_idx`)
    .leftJoin(billAdvances, eq(billAdvances.advanceSaleId, sales.id))
    .where(
      and(
        gte(sales.issuedAt, before(MISSED_LOOK_BACK_MS)),
        lt(sales.issuedAt, before(OWED_FOR_MS)),
        eq(sales.source, "device"),
        or(isNotNull(sales.workingOrderId), isNotNull(billAdvances.advanceSaleId)),
        not(hasOriginalJob(q, sales.id)),
        notExists(
          q
            .select({ one: sql`1` })
            .from(undeliveredRecord)
            .where(eq(undeliveredRecord.saleId, sales.id)),
        ),
        stillOwed(q, sales.id),
        noCompletedPrint(q),
      ),
    );
}

async function listMissedReceipts(db: Database, now: Date, signal: AbortSignal): Promise<string[]> {
  if ((await missedReceipts(db, now)).length === 0) return [];
  return withTransaction(db, async (tx) => {
    if (signal.aborted) return [];
    const listed: string[] = [];
    for (const { id } of await missedReceipts(tx, now))
      if (await recordReceiptUndelivered(tx, id, null)) listed.push(id);
    return listed;
  });
}

/**
 * What a device that may print receipts can print an original on: its receipt printer, switched off
 * or not, else a switched-on receipt printer as its invoice printer, which takes only a full
 * invoice another device saved (`savedElsewhere`).
 */
async function originalsPrinter(
  q: Transaction,
  deviceId: string,
): Promise<"receipt" | "invoice" | null> {
  if (!(await deviceMayPrintReceipts(q, deviceId))) return null;
  const origin = deviceOrigin(deviceId);
  if ((await printerLookup(q, origin, { whileSwitchedOff: true })("receipt")) !== undefined)
    return "receipt";
  return (await resolveInvoicePrinter(q, origin))?.kind === "receipt" ? "invoice" : null;
}

/**
 * Queues the original of each owed till sale (a bill's invoice as the till's close request does, an
 * advance's own receipt or invoice as `issueAdvance` does) issued at least 10 minutes ago on its
 * device's receipt printer, or, for a full invoice another device saved, on the device's
 * receipt-style invoice printer, or, for one the device saved on a receipt printer, there while it
 * can take it, and says when the next sale will be due. A sale its device cannot print is left until
 * the device changes or {@link listMissedReceipts} lists it.
 */
export async function printOwedTickets(
  deps: { db: Database; backend: FiscalBackend; cfg: TradingContext; log: Logger },
  now: Date,
  signal?: AbortSignal,
): Promise<{ queued: string[]; nextDueAt: Date | null }> {
  const { db, backend, cfg, log } = deps;
  const candidates = await owedSales(db, cfg.nodeId, now);
  const queued: string[] = [];
  let next: number | null = null;
  const printing = new Map<string, "receipt" | "invoice" | null>();
  const chosenOn = new Map<string, boolean>();
  for (const { saleId, deviceId, workingOrderId, issuedAt, recipient, delivery } of candidates) {
    if (signal?.aborted) return { queued, nextDueAt: null };
    const due = Date.parse(issuedAt) + ROUND_AFTER_MS;
    if (due > now.getTime()) {
      next = Math.min(next ?? Infinity, due);
      continue;
    }
    try {
      // Resolved once per device and pass, outside the write lock: a handheld with no printer can
      // owe every sale of the day.
      if (!printing.has(deviceId)) printing.set(deviceId, await originalsPrinter(db, deviceId));
      const printer = printing.get(deviceId);
      const skip =
        printer === null ||
        (printer === "invoice" &&
          (recipient === null || delivery === null || !savedElsewhere(delivery, deviceId)));
      if (skip) {
        if (
          recipient === null ||
          delivery?.medium !== "receipt" ||
          delivery.printerId === undefined ||
          savedElsewhere(delivery, deviceId)
        )
          continue;
        const key = `${deviceId}\n${delivery.printerId}`;
        if (!chosenOn.has(key)) {
          const used = await usedInvoiceDelivery(db, delivery, deviceId);
          chosenOn.set(key, used.medium === "receipt" && used.printer !== undefined);
        }
        if (!chosenOn.get(key)) continue;
      }
      // The candidate and the device's profile are read again under the write lock: either may have
      // changed while this pass waited for it.
      const made = await withTransaction(db, async (tx) => {
        if (signal?.aborted) return false;
        const [still] = await owedSales(tx, cfg.nodeId, now, saleId);
        if (still === undefined || !(await deviceMayPrintReceipts(tx, deviceId))) return false;
        const origin = { ...cfg, origin: deviceOrigin(deviceId) };
        if (workingOrderId === null) return queueOwedAdvance(tx, backend, origin, saleId);
        return queueOwedOriginal(tx, backend, origin, workingOrderId, null);
      });
      if (made) queued.push(saleId);
    } catch (error) {
      log("warn", "receipt.owed_ticket_failed", { saleId, errorCode: codeOf(error) });
      next = now.getTime();
    }
  }
  return { queued, nextDueAt: next === null ? null : new Date(next) };
}

/** Queues advance `saleId`'s original, built as `issueAdvance` builds it. The caller has read the
 * sale as owed in this transaction. */
async function queueOwedAdvance(
  tx: Transaction,
  backend: FiscalBackend,
  cfg: OriginConfig,
  saleId: string,
): Promise<boolean> {
  const ticket = await readTransactionReceipt(backend, tx, cfg, saleId);
  return queueOriginal(tx, cfg, ticket, saleId, null);
}

const earlier = (a: Date | null, b: Date | null) => (a === null ? b : b === null || a <= b ? a : b);

export function owedReceiptJob(deps: {
  db: Database;
  layOutSaleReceipt: LayOutSaleReceipt;
  backend: FiscalBackend;
  cfg: TradingContext;
  isPrimary: () => boolean;
  log: Logger;
}): JobDefinition {
  return {
    name: "receipt.owed",
    applies: deps.isPrimary,
    // A print giving up, a printer switched on and a failed email can each make a receipt owed; a
    // sale, a device given a printer and a profile allowed to print can each make one printable.
    wakeOn: ["print_jobs", "printers", "invoice_deliveries", "sales", "devices", "device_profiles"],
    minSleepMs: ROUND_EVERY_MS,
    maxSleepMs: LOOK_AGAIN_MS,
    backoff: { firstMs: ROUND_EVERY_MS, maxMs: ROUND_EVERY_MS },
    async pass({ now, signal }) {
      const { resent, nextDueAt } = await startFreshRounds(
        deps.db,
        deps.layOutSaleReceipt,
        deps.cfg.nodeId,
        now,
        deps.log,
        signal,
      );
      for (const jobId of resent) deps.log("info", "receipt.fresh_round", { jobId });
      const owed = await printOwedTickets(deps, now, signal);
      for (const saleId of owed.queued) deps.log("info", "receipt.owed_ticket", { saleId });
      for (const saleId of await listMissedReceipts(deps.db, now, signal))
        deps.log("info", "receipt.missed", { saleId });
      return { nextDueAt: earlier(nextDueAt, owed.nextDueAt) };
    },
  };
}
