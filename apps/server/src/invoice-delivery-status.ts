import "./errors.js";
import { and, desc, eq, getTableColumns, inArray, sql } from "drizzle-orm";
import {
  invoiceDeliveries,
  isA4Printer,
  outgoingMail,
  printJobs,
  printers,
  sales,
  type A4HoldCode,
  type OutgoingMailFailureCode,
  type Transaction,
} from "@waitron/db";
import { MAX_DELIVERY_ATTEMPTS, PRINTER_DELETED } from "@waitron/printing";
import { AppError } from "@waitron/shared";
import { officePrintJobs, type InvoiceDelivery } from "./invoice-delivery.js";
import { type OriginalReceiptPrint, readOriginalReceiptPrints } from "./receipt-print.js";
import { deliversAsFullInvoice } from "./invoice-selection.js";
import { listableDocument, originalsEmailMayEnd } from "./owed-receipts.js";

export const invoiceDeliveryAttemptColumns = {
  ...getTableColumns(invoiceDeliveries),
  mailDueAt: outgoingMail.nextAttemptAt,
  mailFailureCode: outgoingMail.failureCode,
  queueClaimedAt: sql<string | null>`case when ${invoiceDeliveries.medium} = 'email'
    then ${outgoingMail.claimedAt} else ${printJobs.claimedAt} end`,
  queuePrinterHold: printJobs.printerHold,
};

export const invoiceDeliveryMailJoin = and(
  eq(invoiceDeliveries.medium, "email"),
  eq(outgoingMail.kind, "invoice"),
  eq(outgoingMail.dedupeKey, sql`'invoice:' || ${invoiceDeliveries.id}`),
);

type InvoiceDeliveryAttemptRow = InvoiceDelivery & {
  mailDueAt?: string | null;
  mailFailureCode?: OutgoingMailFailureCode | null;
  queueClaimedAt?: string | null;
  queuePrinterHold?: A4HoldCode | null;
  pagePrinterName?: string | null;
  pagePrinterActive?: boolean | null;
};

export type InvoiceDeliveryMedium = InvoiceDelivery["medium"];

export interface InvoiceDeliveryAttempt {
  /** The delivery's, or the print job's for a receipt original that no delivery row tracks. */
  id: string;
  medium: InvoiceDeliveryMedium;
  designation: InvoiceDelivery["designation"];
  status: InvoiceDelivery["status"];
  failureCode: NonNullable<InvoiceDelivery["failureCode"]> | typeof PRINTER_DELETED | null;
  requestedAt: string;
  /**
   * When the attempt reached its status: queued, the print request time or email due time;
   * sending, when it was claimed or
   * last renewed; sent, when it completed; failed, when the failure was reported; unknown, when
   * its claim ended, else when it was reported. Null where nothing records that time; an untracked receipt
   * original has one only once printed.
   */
  at: string | null;
  personId: string | null;
  /**
   * What the office printer is holding an A4 for while it is sending, or last held it for before
   * an unknown ended it; null otherwise. A held A4 may still print by itself.
   */
  printerHold: A4HoldCode | null;
  printerName?: string;
  invoiceRecipientEmail?: string;
  /**
   * The agent reported success but the attempt kept its status: a newer attempt had started, or
   * its receipt printer had been deleted.
   */
  lateSuccess: boolean;
}

/** A printer the caller offers to print the full invoice on. */
export interface OfferedPrinter {
  id: string;
  name: string;
  kind: "a4" | "receipt";
}

export interface InvoiceDeliveryStatus {
  current: InvoiceDeliveryAttempt | null;
  originalCompleted: boolean;
  /** A receipt that stands, whose original has gone out no way: recorded as not delivered, or with
   * a print {@link originalsEmailMayEnd} names, and nothing else under way or of unknown outcome. */
  undelivered?: true;
  /** The printer an `undelivered` receipt's original print waits at; absent when none waits. */
  stuckPrinterId?: string;
  /**
   * The printer of the original that was sent, else of the newest original attempt; null when that
   * attempt was an email, or there is none.
   */
  originalPrinterId: string | null;
  actions: {
    retryOriginal: { medium: InvoiceDeliveryMedium } | null;
    retryA4?: OfferedPrinter;
    print: {
      printers: OfferedPrinter[];
      designation: InvoiceDelivery["designation"];
    } | null;
    /** A waiting A4 or email original, not yet claimed, that paper may replace. */
    receiptInstead: { deliveryId: string } | null;
    email: { designation: InvoiceDelivery["designation"] } | null;
  };
  /** Newest first, the current attempt included. */
  history: InvoiceDeliveryAttempt[];
}

/**
 * Whether an invoice email can be sent now; when not, no action offers email. The reader cannot
 * tell by itself: the mail transport lives outside the database.
 */
export type InvoiceDeliveryReadOptions = { emailAvailable: boolean };

export type InvoiceDeliverySale = { id: string };

/**
 * The printers a full invoice may be printed on, which depend on who asks; none when omitted, so
 * nothing is offered to print.
 */
export type PrinterOffer = (sale: InvoiceDeliverySale) => Promise<OfferedPrinter[]>;

export type InvoiceDeliverySaleReadOptions = {
  emailAvailable: boolean | ((sale: InvoiceDeliverySale) => Promise<boolean>);
  includeInvoiceRecipientEmail?: boolean;
  offerA4Retry?: boolean;
  printers?: PrinterOffer;
};

export function readSendingPagePrinters(tx: Transaction) {
  return tx
    .select({ printerId: printJobs.printerId, hold: printJobs.printerHold })
    .from(printJobs)
    .where(and(officePrintJobs(), eq(printJobs.status, "printing")));
}

/** The status, with what the reader read on the way that an action deciding on it needs again. */
export interface InvoiceDeliveryState {
  status: InvoiceDeliveryStatus;
  printers: OfferedPrinter[];
  receipt: OriginalReceiptPrint;
  /**
   * The receipt original went to a printer a print request chose, and that printer is not among
   * `printers`, so it may not be sent there again.
   */
  receiptPrinterWithdrawn: boolean;
  /** What {@link listableDocument} says of the sale. */
  stands: boolean;
  /** How the original went out (see {@link originalWent}). */
  original: OriginalWay | null;
}

/** The medium, address and printer of the attempt {@link originalWent} picks. */
export interface OriginalWay {
  medium: InvoiceDeliveryMedium;
  recipient: string | null;
  printerId: string | null;
}

/** Null for a sale that is not a full invoice. */
export async function readInvoiceDeliveries(
  tx: Transaction,
  saleId: string,
  options: InvoiceDeliverySaleReadOptions,
): Promise<InvoiceDeliveryStatus | null> {
  return (await readInvoiceDeliveryState(tx, saleId, options))?.status ?? null;
}

/** {@link readInvoiceDeliveries}, with what an action needs again. */
export async function readInvoiceDeliveryState(
  tx: Transaction,
  saleId: string,
  options: InvoiceDeliverySaleReadOptions & { includeSimplifiedEmail?: boolean },
): Promise<InvoiceDeliveryState | null> {
  const state = (await readStates(tx, [saleId], { ...options, includePageHolds: true })).get(
    saleId,
  );
  if (state === undefined) throw new AppError("invoice_delivery.not_found", {});
  return state;
}

/**
 * How `saleId`'s original went out ({@link originalWent}). Null when there is no such sale or no
 * attempt that counts.
 */
export async function readOriginalWay(
  tx: Transaction,
  saleId: string,
): Promise<OriginalWay | null> {
  return (await readOriginalWays(tx, [saleId])).get(saleId) ?? null;
}

/**
 * {@link readOriginalWay} for each of `saleIds`, in a fixed number of queries, leaving out the
 * attempts made under any of `exceptRequestKeys` and the receipt jobs they queued.
 */
export async function readOriginalWays(
  tx: Transaction,
  saleIds: readonly string[],
  exceptRequestKeys: ReadonlySet<string> = new Set(),
): Promise<Map<string, OriginalWay | null>> {
  const states = await readStates(tx, saleIds, {
    emailAvailable: false,
    includeSimplifiedEmail: true,
    exceptRequestKeys,
  });
  return new Map([...states].map(([id, state]) => [id, state?.original ?? null]));
}

/**
 * {@link readInvoiceDeliveries} for several sales in a fixed number of queries, whatever their
 * count, answering a sale that is not a full invoice too when `includeSimplifiedEmail`. A sale that
 * does not exist has no entry.
 */
export async function readInvoiceDeliveriesFor(
  tx: Transaction,
  saleIds: readonly string[],
  options: InvoiceDeliveryReadOptions & { includeSimplifiedEmail?: boolean },
): Promise<Map<string, InvoiceDeliveryStatus | null>> {
  const states = await readStates(tx, saleIds, options);
  return new Map([...states].map(([id, state]) => [id, state?.status ?? null]));
}

export async function readReceiptEmailDeliveries(
  tx: Transaction,
  saleId: string,
  options: InvoiceDeliveryReadOptions,
): Promise<InvoiceDeliveryStatus> {
  const state = (await readStates(tx, [saleId], { ...options, includeSimplifiedEmail: true })).get(
    saleId,
  );
  if (state == null) throw new AppError("invoice_delivery.not_found", {});
  return {
    ...state.status,
    actions: { ...state.status.actions, print: null, receiptInstead: null },
  };
}

async function readStates(
  tx: Transaction,
  saleIds: readonly string[],
  options: InvoiceDeliverySaleReadOptions & {
    includeSimplifiedEmail?: boolean;
    includePageHolds?: boolean;
    /** Request keys whose attempts, and the receipt jobs they queued,
     * {@link InvoiceDeliveryState.original} leaves out. */
    exceptRequestKeys?: ReadonlySet<string>;
  },
): Promise<Map<string, InvoiceDeliveryState | null>> {
  const {
    emailAvailable,
    printers: offer = async () => [],
    includeSimplifiedEmail,
    includePageHolds,
    exceptRequestKeys,
  } = options;
  const ids = [...saleIds];
  const found = await tx
    .select({
      id: sales.id,
      counterpartyTaxId: sales.counterpartyTaxId,
      stands: sql<number>`${listableDocument(tx, sales.id)}`,
    })
    .from(sales)
    .where(inArray(sales.id, ids));
  const rows = await tx
    .select({
      ...invoiceDeliveryAttemptColumns,
      pagePrinterName: printers.name,
      pagePrinterActive: printers.active,
    })
    .from(invoiceDeliveries)
    .leftJoin(printJobs, eq(printJobs.id, invoiceDeliveries.printJobId))
    .leftJoin(printers, and(isA4Printer(), eq(printers.id, invoiceDeliveries.printerId)))
    .leftJoin(outgoingMail, invoiceDeliveryMailJoin)
    .where(inArray(invoiceDeliveries.saleId, ids))
    .orderBy(desc(invoiceDeliveries.generation));
  const jobs = await tx
    .select({
      saleId: printJobs.saleId,
      id: printJobs.id,
      printerId: printJobs.printerId,
      resendOf: printJobs.resendOf,
      status: printJobs.status,
      attempts: printJobs.attempts,
      createdAt: printJobs.createdAt,
      deliveredAt: printJobs.deliveredAt,
    })
    .from(printJobs)
    .where(
      and(
        inArray(printJobs.saleId, ids),
        eq(printJobs.kind, "document"),
        eq(printJobs.receiptCopy, false),
      ),
    );
  const receipts = await readOriginalReceiptPrints(tx, ids);
  const waiting = new Set(await originalsEmailMayEnd(tx, ids));
  const rowsOf = bySale(rows);
  const jobsOf = bySale(jobs);
  const sendingHolds =
    includePageHolds && rows.some((row) => row.medium === "a4" && row.status === "queued")
      ? new Map((await readSendingPagePrinters(tx)).map((row) => [row.printerId, row.hold]))
      : new Map<string, A4HoldCode | null>();
  const states = new Map<string, InvoiceDeliveryState | null>();
  for (const sale of found) {
    const full = deliversAsFullInvoice(sale);
    if (!full && !includeSimplifiedEmail) {
      states.set(sale.id, null);
      continue;
    }
    const receipt = receipts.get(sale.id)!;
    const offeredSale = { id: sale.id };
    const printers = full ? await offer(offeredSale) : [];
    const emailable =
      typeof emailAvailable === "boolean" ? emailAvailable : await emailAvailable(offeredSale);
    const saleRows = rowsOf.get(sale.id) ?? [];
    const saleJobs = jobsOf.get(sale.id) ?? [];
    const withdrawn = receiptPrinterWithdrawn(saleRows, saleJobs, receipt, printers);
    const original = originalWent(
      exceptRequestKeys === undefined
        ? saleRows
        : saleRows.filter((row) => !exceptRequestKeys.has(row.requestKey)),
      saleJobs,
      untrackedReceiptOriginal(saleRows, saleJobs, receipt),
    );
    const status = deliveryStatus(
      saleRows,
      saleJobs,
      waiting,
      receipt,
      original,
      withdrawn,
      printers,
      emailable,
      { full, stands: sale.stands === 1 },
      options.includeInvoiceRecipientEmail === true,
      options.offerA4Retry === true,
    );
    const latest = saleRows[0];
    if (latest?.medium === "a4" && latest.status === "queued" && latest.printerId !== null) {
      status.history.find(({ id }) => id === latest.id)!.printerHold =
        sendingHolds.get(latest.printerId) ?? null;
    }
    states.set(sale.id, {
      status,
      printers,
      receipt,
      receiptPrinterWithdrawn: withdrawn,
      stands: sale.stands === 1,
      original,
    });
  }
  return states;
}

/** Keeps each sale's items in their order. */
function bySale<T extends { saleId: string | null }>(items: readonly T[]): Map<string | null, T[]> {
  const grouped = new Map<string | null, T[]>();
  for (const item of items) {
    const group = grouped.get(item.saleId);
    if (group === undefined) grouped.set(item.saleId, [item]);
    else group.push(item);
  }
  return grouped;
}

type OriginalJob = {
  id: string;
  printerId: string;
  resendOf: string | null;
  status: string;
  attempts: number;
  createdAt: string;
  deliveredAt: string | null;
};

/**
 * A print request, a give-back's corrective print unless staff kept the pressing device's own
 * receipt printer, and an R1 or R4 Reprint on any printer but the device's own receipt printer mark
 * the delivery row of each job they queue (`printerChosen`), and a resend's own row is unmarked, so
 * the chain's first row decides, wherever in the chain a resend that took it over moved it; any
 * other receipt print marks none, and its original is resent wherever it went.
 */
function receiptPrinterWithdrawn(
  rows: InvoiceDelivery[],
  jobs: OriginalJob[],
  receipt: OriginalReceiptPrint,
  printers: OfferedPrinter[],
): boolean {
  if (receipt.status === "not_queued") return false;
  const job = jobs.find((candidate) => candidate.id === receipt.jobId)!;
  const first = job.resendOf ?? job.id;
  const inChain = (jobId: string | null) =>
    jobs.some(
      (candidate) => candidate.id === jobId && (candidate.resendOf ?? candidate.id) === first,
    );
  return (
    rows.some((row) => row.printerChosen && inChain(row.printJobId)) &&
    !printers.some((printer) => printer.kind === "receipt" && printer.id === job.printerId)
  );
}

/** The receipt original's job when no delivery row tracks it. */
function untrackedReceiptOriginal(
  rows: readonly InvoiceDelivery[],
  jobs: readonly OriginalJob[],
  receipt: OriginalReceiptPrint,
): OriginalJob | undefined {
  if (receipt.status === "not_queued" || rows.some((row) => row.printJobId === receipt.jobId))
    return undefined;
  return jobs.find((candidate) => candidate.id === receipt.jobId)!;
}

/**
 * Puts `print`, which has no generation, before the first of `attempts` asked for earlier than it,
 * leaving the attempts themselves in generation order.
 */
function placeByAge<T extends { requestedAt: string }>(attempts: T[], print: T): void {
  const older = attempts.findIndex((attempt) => attempt.requestedAt < print.requestedAt);
  attempts.splice(older === -1 ? attempts.length : older, 0, print);
}

/**
 * The original attempt that was sent, else the newest original attempt; the `untracked` receipt
 * original ({@link untrackedReceiptOriginal}) counts as sent once printed. A duplicate never
 * counts, nor does a receipt attempt naming no print job.
 */
function originalWent(
  rows: readonly InvoiceDelivery[],
  jobs: readonly OriginalJob[],
  untracked: OriginalJob | undefined,
): OriginalWay | null {
  const jobPrinter = (jobId: string | null) =>
    jobs.find((candidate) => candidate.id === jobId)?.printerId ?? null;
  const originals = rows
    .filter(
      (row) =>
        row.designation === "original" && !(row.medium === "receipt" && row.printJobId === null),
    )
    .map((row) => ({
      requestedAt: row.createdAt,
      sent: row.status === "sent",
      medium: row.medium,
      recipient: row.recipient,
      printerId:
        row.medium === "a4"
          ? row.printerId
          : row.medium === "receipt"
            ? jobPrinter(row.printJobId)
            : null,
    }));
  if (untracked !== undefined)
    placeByAge(originals, {
      requestedAt: untracked.createdAt,
      sent: untracked.status === "done",
      medium: "receipt",
      recipient: null,
      printerId: untracked.printerId,
    });
  const picked = originals.find((attempt) => attempt.sent) ?? originals[0];
  return picked === undefined
    ? null
    : { medium: picked.medium, recipient: picked.recipient, printerId: picked.printerId };
}

function deliveryStatus(
  rows: InvoiceDeliveryAttemptRow[],
  jobs: OriginalJob[],
  waiting: ReadonlySet<string>,
  receipt: OriginalReceiptPrint,
  original: OriginalWay | null,
  receiptWithdrawn: boolean,
  printers: OfferedPrinter[],
  emailable: boolean,
  document: { full: boolean; stands: boolean },
  includeInvoiceRecipientEmail: boolean,
  offerA4Retry: boolean,
): InvoiceDeliveryStatus {
  const history: InvoiceDeliveryAttempt[] = rows.map((row) => ({
    ...rowAttempt(row),
    ...(includeInvoiceRecipientEmail && row.recipient !== null
      ? { invoiceRecipientEmail: row.recipient }
      : {}),
  }));
  const job = untrackedReceiptOriginal(rows, jobs, receipt);
  if (job !== undefined) {
    placeByAge(history, {
      id: job.id,
      medium: "receipt",
      designation: "original",
      status: inFlight(job) ? (job.status === "printing" ? "sending" : "queued") : receiptSent(job),
      failureCode: receipt.status === "not_queued" ? null : (receipt.failureCode ?? null),
      requestedAt: job.createdAt,
      at: job.deliveredAt,
      personId: null,
      printerHold: null,
      lateSuccess: false,
    });
  }
  const current = history[0] ?? null;
  const originalCompleted =
    receipt.status === "done" ||
    rows.some((row) => row.designation === "original" && row.status === "sent");
  const emailAvailable = emailable && (document.stands || originalCompleted);
  // The same rule `reserveInvoiceDelivery` refuses a new attempt by; an email first ends `waiting`.
  const underWay = [
    ...rows.filter((row) => row.status === "queued" || row.status === "sending"),
    ...jobs.filter(inFlight).map(({ id }) => ({ printJobId: id })),
  ];
  const busy = underWay.length > 0;
  const emailBusy = underWay.some(({ printJobId }) => !waiting.has(printJobId ?? ""));
  const undelivered =
    !document.full &&
    document.stands &&
    !originalCompleted &&
    !emailBusy &&
    !rows.some((row) => row.designation === "original" && row.status === "unknown") &&
    (busy || rows.some((row) => row.medium === "receipt" && row.printJobId === null));
  const stuckPrinterId = undelivered ? jobs.find(inFlight)?.printerId : undefined;
  const receiptRetryable = receipt.status !== "not_queued" && receipt.canRetry && !receiptWithdrawn;
  const latest = rows[0];
  const canRetryOriginal =
    !originalCompleted && !busy && (current?.status === "failed" || current?.status === "unknown");
  const retryA4: OfferedPrinter | undefined =
    offerA4Retry &&
    canRetryOriginal &&
    !history.some((attempt) => attempt.designation === "original" && attempt.lateSuccess) &&
    latest?.medium === "a4" &&
    latest.designation === "original" &&
    latest.failureCode !== "switched" &&
    latest.pagePrinterActive &&
    latest.printerId != null &&
    latest.pagePrinterName != null
      ? { id: latest.printerId, name: latest.pagePrinterName, kind: "a4" }
      : undefined;
  const retryMedium = !canRetryOriginal
    ? null
    : (
          current.medium === "email"
            ? emailAvailable && latest?.mailFailureCode !== "mail.address_refused"
            : current.medium === "a4"
              ? retryA4 !== undefined || printers.some((printer) => printer.kind === "a4")
              : receiptRetryable
        )
      ? current.medium
      : receiptRetryable
        ? "receipt"
        : null;
  const designation = originalCompleted ? "duplicate" : "original";
  return {
    current,
    originalCompleted,
    ...(undelivered ? { undelivered } : {}),
    ...(stuckPrinterId === undefined ? {} : { stuckPrinterId }),
    originalPrinterId: original?.printerId ?? null,
    actions: {
      retryOriginal: retryMedium === null ? null : { medium: retryMedium },
      ...(retryA4 === undefined ? {} : { retryA4 }),
      print: printers.length === 0 || busy ? null : { printers, designation },
      receiptInstead:
        latest !== undefined &&
        (latest.medium === "a4" || latest.medium === "email") &&
        latest.status === "queued" &&
        latest.designation === "original" &&
        (receipt.status === "not_queued" || receiptRetryable)
          ? { deliveryId: latest.id }
          : null,
      email: emailAvailable && !emailBusy ? { designation } : null,
    },
    history,
  };
}

export function rowAttempt(row: InvoiceDeliveryAttemptRow): InvoiceDeliveryAttempt {
  const at = {
    queued: row.medium === "email" ? (row.mailDueAt ?? row.createdAt) : row.createdAt,
    sending: row.queueClaimedAt ?? null,
    sent: row.completedAt,
    failed: row.reportedAt,
    unknown: row.expiredAt ?? row.reportedAt,
  }[row.status];
  return {
    id: row.id,
    medium: row.medium,
    designation: row.designation,
    status: row.status,
    failureCode: row.failureCode,
    requestedAt: row.createdAt,
    at,
    personId: row.personId,
    printerHold:
      row.medium === "a4" && (row.status === "sending" || row.status === "unknown")
        ? (row.queuePrinterHold ?? null)
        : null,
    lateSuccess: row.reportedOutcome === "sent" && row.status !== "sent",
    ...(row.pagePrinterName == null ? {} : { printerName: row.pagePrinterName }),
  };
}

function inFlight(job: { status: string; attempts: number }): boolean {
  return (
    job.status === "queued" ||
    job.status === "printing" ||
    (job.status === "failed" && job.attempts < MAX_DELIVERY_ATTEMPTS)
  );
}

function receiptSent(job: { status: string }): "sent" | "failed" {
  return job.status === "done" ? "sent" : "failed";
}
