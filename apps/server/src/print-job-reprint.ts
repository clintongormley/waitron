import "./errors.js";
import { randomUUID } from "node:crypto";
import { and, eq, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import {
  receiptRollColumns,
  isA4Printer,
  kitchenPrintJobs,
  printJobs,
  isReceiptPrinter,
  printers,
  receiptReprints,
  sales,
  type Transaction,
} from "@waitron/db";
import {
  canResendPrintJob,
  endMovedPrintJob,
  enqueuePrintJob,
  MAX_DELIVERY_ATTEMPTS,
  readPrintArea,
  textGrid,
  type EscSetting,
} from "@waitron/printing";
import { AppError } from "@waitron/shared";
import {
  assertPrintPayload,
  endInvoicePrintDeliveries,
  resendInvoicePrintJob,
} from "./invoice-print.js";
import { expireInvoiceDeliveryClaims, reserveInvoiceDelivery } from "./invoice-delivery.js";
import { readA4QueueInvoice } from "./print-job-a4.js";
import { deliversAsFullInvoiceSql } from "./invoice-selection.js";
import { enqueueInvoiceReceipt, type LayOutSaleReceipt } from "./receipt-print.js";

/** Whether an agent can reach `printer` now. */
export type PrinterSeen = (printer: {
  id: string;
  transport: string;
  localKey: string | null;
}) => boolean;

/** Queued, or a document whose failed delivery will be tried again. */
export function isWaiting(job: { kind: string; status: string; attempts: number }): boolean {
  return (
    job.status === "queued" ||
    (job.kind === "document" && job.status === "failed" && job.attempts < MAX_DELIVERY_ATTEMPTS)
  );
}

/**
 * A document waiting, not held by an agent, on a printer not deleted that is switched off or that
 * no agent sees: it may be reprinted elsewhere, and is ended where it was stuck.
 */
export function isStuckJob(
  job: { kind: string; status: string; attempts: number },
  printer: {
    id: string;
    active: boolean;
    deletedAt: string | null;
    transport: string;
    localKey: string | null;
  },
  seen: PrinterSeen,
): boolean {
  return (
    job.kind === "document" &&
    isWaiting(job) &&
    printer.deletedAt === null &&
    (!printer.active || !seen(printer))
  );
}

export type ReprintRule = "any" | "wide_enough" | "own";

/**
 * Which other printers a printout may go to: a sale's receipt or invoice, laid out again, any; a
 * kitchen ticket or refund receipt whose bytes name `widthDots`, one at least as wide; anything
 * else none.
 */
export function reprintRule(
  saleId: string | null,
  widthDots: number | null,
): { rule: ReprintRule; fits: (printerDots: number) => boolean } {
  if (saleId !== null) return { rule: "any", fits: () => true };
  if (widthDots === null) return { rule: "own", fits: () => false };
  return { rule: "wide_enough", fits: (printerDots) => printerDots >= widthDots };
}

/** Only tickets can be sent to a different printer using their recorded width. */
export function linkedKitchenPrintoutSql(head: SQLWrapper | string): SQL<number> {
  return sql<number>`exists (select 1 from ${kitchenPrintJobs}
    where ${kitchenPrintJobs.printJobId} = ${head}
    and ${kitchenPrintJobs.correctionSlip} = 0)`;
}

export function isCompletedReceiptOriginal(job: {
  kind: string;
  status: string;
  receiptCopy: boolean | null;
  saleId: string | null;
}): job is typeof job & { saleId: string } {
  return (
    job.kind === "document" &&
    job.status === "done" &&
    job.receiptCopy === false &&
    job.saleId !== null
  );
}

/**
 * Resend a job on `printerId`, as {@link reprintRule} allows: a receipt or full invoice laid out
 * again for it, as a marked copy if its original printed; a kitchen ticket or refund receipt
 * centred on it. A job {@link isStuckJob} says is stuck is ended there so it never prints twice.
 */
export async function reprintJobOn(
  tx: Transaction,
  layOut: LayOutSaleReceipt,
  jobId: string,
  printerId: string | undefined,
  personId: string,
  now = new Date(),
  { seen }: { seen: PrinterSeen },
): Promise<{ jobId: string }> {
  const [found] = await tx
    .select({
      job: printJobs,
      printer: {
        id: printers.id,
        active: printers.active,
        deletedAt: printers.deletedAt,
        transport: printers.transport,
        localKey: printers.localKey,
      },
    })
    .from(printJobs)
    .innerJoin(printers, and(isReceiptPrinter(), eq(printers.id, printJobs.printerId)))
    .where(eq(printJobs.id, jobId));
  if (found === undefined) return reprintA4Invoice(tx, layOut, jobId, printerId, personId, now);
  const { job } = found;
  assertPrintPayload(job);
  const completedOriginal = isCompletedReceiptOriginal(job);
  const targetId = printerId ?? job.printerId;
  if (!completedOriginal && targetId === job.printerId)
    return resendInvoicePrintJob(tx, layOut, jobId, personId, now);
  if (completedOriginal && found.printer.deletedAt !== null)
    throw new AppError("printer.not_found", { id: job.printerId });
  const resendable = completedOriginal || canResendPrintJob(job);
  const stuck = !resendable && isStuckJob(job, found.printer, seen);
  if (!resendable && !stuck) throw new AppError("print_job.not_resendable", { id: jobId });
  const [target] = await tx
    .select({ id: printers.id, ...receiptRollColumns })
    .from(printers)
    .where(and(isReceiptPrinter(), eq(printers.id, targetId), eq(printers.active, true)));
  if (target === undefined)
    throw new AppError("print_job.printer_unsuitable", { id: jobId, printerId: targetId });
  if (completedOriginal)
    return enqueueCompletedReceiptCopy(
      tx,
      layOut,
      job.saleId,
      job.pageLanguage,
      target,
      personId,
      now,
    );
  const printerDots = textGrid(target.paperWidth, target.resolution).widthDots;
  let payload: Uint8Array;
  if (job.saleId !== null) {
    payload = await layOut(tx, job.saleId, job.receiptCopy === true, target, job.pageLanguage);
  } else {
    const linked =
      job.tenderRefundId !== null ||
      (
        await tx.execute<{ linked: number }>(
          sql`select ${linkedKitchenPrintoutSql(job.resendOf ?? job.id)} as linked`,
        )
      ).rows[0]?.linked === 1;
    const area = linked && job.payload !== null ? readPrintArea(job.payload) : null;
    const { rule, fits } = reprintRule(null, area?.widthDots ?? null);
    if (rule === "own" || area === null)
      throw new AppError("print_job.own_printer_only", { id: jobId });
    if (!fits(printerDots))
      throw new AppError("print_job.printer_unsuitable", { id: jobId, printerId: targetId });
    payload = area.centredOn(printerDots);
  }
  if (stuck) {
    if (!(await endMovedPrintJob(tx, jobId)))
      throw new AppError("print_job.not_resendable", { id: jobId });
    await endInvoicePrintDeliveries(tx, [jobId], now);
  }
  return resendInvoicePrintJob(tx, layOut, jobId, personId, now, undefined, {
    printerId: targetId,
    payload,
  });
}

async function reprintA4Invoice(
  tx: Transaction,
  layOut: LayOutSaleReceipt,
  jobId: string,
  printerId: string | undefined,
  personId: string,
  now: Date,
): Promise<{ jobId: string }> {
  const source = await readA4QueueInvoice(tx, jobId);
  if (source === undefined) throw new AppError("print_job.not_found", { id: jobId });
  if (!source.printerActive) throw new AppError("printer.not_found", { id: source.printerId });
  if (source.jobStatus !== "done" || source.deliveryStatus !== "sent")
    throw new AppError("print_job.not_resendable", { id: jobId });

  const targetId = printerId ?? source.printerId;
  const [receipt] = await tx
    .select({ id: printers.id, ...receiptRollColumns })
    .from(printers)
    .where(and(isReceiptPrinter(), eq(printers.id, targetId), eq(printers.active, true)));
  if (receipt !== undefined)
    return enqueueCompletedReceiptCopy(tx, layOut, source.saleId, null, receipt, personId, now);

  const [office] = await tx
    .select({ id: printers.id })
    .from(printers)
    .where(and(isA4Printer(), eq(printers.id, targetId), eq(printers.active, true)));
  if (office === undefined)
    throw new AppError("print_job.printer_unsuitable", { id: jobId, printerId: targetId });
  await expireInvoiceDeliveryClaims(tx, now);
  const copy = await reserveInvoiceDelivery(tx, source.saleId, {
    medium: "a4",
    pagePrinterId: office.id,
    requestKey: randomUUID(),
    personId,
  });
  return { jobId: copy.printJobId! };
}

async function enqueueCompletedReceiptCopy(
  tx: Transaction,
  layOut: LayOutSaleReceipt,
  saleId: string,
  pageLanguage: string | null,
  printer: { id: string } & EscSetting,
  personId: string,
  now: Date,
): Promise<{ jobId: string }> {
  const bytes = await layOut(tx, saleId, true, printer, pageLanguage);
  const [full] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(and(eq(sales.id, saleId), deliversAsFullInvoiceSql()));
  let jobId: string;
  if (full === undefined) {
    ({ jobId } = await enqueuePrintJob(tx, printer.id, bytes, null, {
      saleId,
      receiptCopy: true,
      pageLanguage,
    }));
  } else {
    await expireInvoiceDeliveryClaims(tx, now);
    const delivery = await enqueueInvoiceReceipt(tx, saleId, printer.id, bytes, "duplicate", {
      personId,
      pageLanguage,
    });
    jobId = delivery.printJobId!;
  }
  await tx.insert(receiptReprints).values({ saleId, printJobId: jobId, personId });
  return { jobId };
}
