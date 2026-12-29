import { withCollectionNumber } from "./joined-receipt.js";
import "./errors.js";
import { skipFinished } from "./kitchen-ticket-claim.js";
import { randomUUID } from "node:crypto";
import { and, eq, exists, inArray, isNull, not, or, sql, type SQLWrapper } from "drizzle-orm";
import {
  invoiceDeliveries,
  isReceiptPrinter,
  printers,
  printJobs,
  receiptRollColumns,
  sales,
  type Transaction,
} from "@waitron/db";
import { AppError } from "@waitron/shared";
import {
  canResendPrintJob,
  claimPrintJobs,
  MAX_DELIVERY_ATTEMPTS,
  reportPrintJob,
  resendPrintJob,
  type ClaimedJob,
  type JobOutcome,
} from "@waitron/printing";
import { isPrintSendFailureCode, type InvoicePrintClaim } from "@waitron/print-agent";
import { deliversAsFullInvoice, deliversAsFullInvoiceSql } from "./invoice-selection.js";
import { optionalDocument } from "./optional-document.js";
import type { LayOutSaleReceipt } from "./receipt-print.js";
import { documentStands } from "./receipt-stands.js";
import {
  invoicePrintDue,
  expireInvoiceDeliveryClaims,
  latestNextAttempt,
  reportInvoiceDelivery,
  reserveInvoiceDelivery,
  takeOverReceiptDelivery,
  tokenHash,
} from "./invoice-delivery.js";

export type InvoicePrintJob = ClaimedJob & { invoiceClaim?: InvoicePrintClaim };

export function assertPrintPayload(
  job: Pick<typeof printJobs.$inferSelect, "id" | "kind" | "saleId" | "payload">,
): void {
  if (job.kind === "document" && job.payload?.byteLength === 0) {
    throw new AppError(
      job.saleId === null ? "print_job.payload_expired" : "print_job.sale_payload_expired",
      { id: job.id },
    );
  }
}

/**
 * A sale's receipt, original or copy, resent on its own printer: laid out again from the sale with
 * the job's marking, so it lists every payment taken since. Anything else keeps its bytes.
 */
async function laidOutAgain(
  tx: Transaction,
  layOut: LayOutSaleReceipt,
  jobId: string,
): Promise<{ printerId: string; payload: Uint8Array } | undefined> {
  // Read now: an expired invoice claim may have ended the job since the caller read it.
  const job = (await tx.select().from(printJobs).where(eq(printJobs.id, jobId)))[0]!;
  const { saleId, receiptCopy, printerId } = job;
  if (saleId === null || receiptCopy === null || !canResendPrintJob(job)) return undefined;
  return { printerId, payload: await laidOut(tx, layOut, job, saleId, receiptCopy) };
}

async function laidOut(
  tx: Transaction,
  layOut: LayOutSaleReceipt,
  job: typeof printJobs.$inferSelect,
  saleId: string,
  copy: boolean,
): Promise<Uint8Array> {
  const [printer] = await tx
    .select({ ...receiptRollColumns })
    .from(printers)
    .where(and(isReceiptPrinter(), eq(printers.id, job.printerId)));
  const receipt = await layOut(tx, saleId, copy, printer!, job.pageLanguage);
  return withCollectionNumber(job.reprintDocument, printer!, receipt);
}

/** An email of the sale that leaves no receipt original to print: one on its way, or an original
 * sent or, unless the sale is a full invoice, that may have arrived. */
export function emailBlockingOriginalReceipt(tx: Transaction, saleId: string | SQLWrapper) {
  return tx
    .select({ id: invoiceDeliveries.id })
    .from(invoiceDeliveries)
    .innerJoin(sales, eq(sales.id, invoiceDeliveries.saleId))
    .where(
      and(
        eq(invoiceDeliveries.saleId, saleId),
        eq(invoiceDeliveries.medium, "email"),
        or(
          inArray(invoiceDeliveries.status, ["queued", "sending"]),
          and(
            eq(invoiceDeliveries.designation, "original"),
            or(
              eq(invoiceDeliveries.status, "sent"),
              and(eq(invoiceDeliveries.status, "unknown"), not(deliversAsFullInvoiceSql())),
            ),
          ),
        ),
      ),
    )
    .limit(1);
}

/**
 * Resends a job, as {@link resendPrintJob} does, with a sale's receipt laid out again unless `to`
 * brings its bytes. A full invoice's resend takes over the delivery still waiting on the job, or
 * reserves a new one.
 */
export async function resendInvoicePrintJob(
  tx: Transaction,
  layOut: LayOutSaleReceipt,
  jobId: string,
  personId: string | null,
  now = new Date(),
  requestKey?: string,
  to?: { printerId: string; payload: Uint8Array },
): Promise<{ jobId: string }> {
  const [job] = await tx.select().from(printJobs).where(eq(printJobs.id, jobId));
  if (job === undefined || job.kind === "a4")
    throw new AppError("print_job.not_found", { id: jobId });
  assertPrintPayload(job);
  const resend = async () =>
    resendPrintJob(tx, jobId, to ?? (await laidOutAgain(tx, layOut, jobId)));
  const [invoice] = await tx
    .select({
      saleId: sales.id,
      counterpartyTaxId: sales.counterpartyTaxId,
      receiptCopy: printJobs.receiptCopy,
    })
    .from(printJobs)
    .innerJoin(sales, eq(sales.id, printJobs.saleId))
    .where(eq(printJobs.id, jobId));
  const full = invoice !== undefined && deliversAsFullInvoice(invoice);
  if (invoice === undefined || (!full && invoice.receiptCopy !== false)) return resend();
  await expireInvoiceDeliveryClaims(tx, now);
  if (!full) {
    const [email] = await emailBlockingOriginalReceipt(tx, invoice.saleId);
    if (email !== undefined || !(await documentStands(tx, invoice.saleId)))
      throw new AppError("print_job.not_resendable", { id: jobId });
    return resend();
  }
  const retry = await resend();
  if (await takeOverReceiptDelivery(tx, invoice.saleId, jobId, retry.jobId)) return retry;
  try {
    await reserveInvoiceDelivery(tx, invoice.saleId, {
      requestKey: requestKey ?? retry.jobId,
      personId,
      medium: "receipt",
      printJobId: retry.jobId,
    });
  } catch (error) {
    if (
      error instanceof AppError &&
      (error.code === "invoice_delivery.active" ||
        error.code === "invoice_delivery.receipt_invalid")
    ) {
      throw new AppError("print_job.not_resendable", { id: jobId });
    }
    throw error;
  }
  return retry;
}

export async function claimInvoiceReceipt(
  tx: Transaction,
  printJobId: string,
  agentId: string,
  now: Date,
): Promise<InvoicePrintClaim | undefined> {
  const claimedJob = tx
    .select({ id: printJobs.id })
    .from(printJobs)
    .innerJoin(printers, and(isReceiptPrinter(), eq(printers.id, printJobs.printerId)))
    .where(
      and(
        eq(printJobs.id, printJobId),
        eq(printJobs.status, "printing"),
        eq(printJobs.claimedBy, agentId),
        isNull(printers.deletedAt),
        invoicePrintDue(now),
      ),
    );
  const [delivery] = await tx
    .update(invoiceDeliveries)
    .set({ status: "sending" })
    .where(
      and(
        eq(invoiceDeliveries.printJobId, printJobId),
        eq(invoiceDeliveries.medium, "receipt"),
        eq(invoiceDeliveries.status, "queued"),
        exists(claimedJob),
      ),
    )
    .returning({ id: invoiceDeliveries.id });
  if (delivery === undefined) return undefined;
  const token = randomUUID();
  await tx
    .update(printJobs)
    .set({ claimTokenHash: tokenHash(token), claimedAt: now.toISOString() })
    .where(eq(printJobs.id, printJobId));
  return { token };
}

/** Marks as a copy an original whose paper may already be out; `false` when it cannot be laid out. */
async function markedIfMayBeOut(
  tx: Transaction,
  layOut: LayOutSaleReceipt,
  handed: InvoicePrintJob,
): Promise<boolean> {
  const marked = sql`json_extract(${printJobs.reprintDocument}, '$.mayHavePrinted') is not null`;
  const [job] = await tx
    .select()
    .from(printJobs)
    .where(and(eq(printJobs.id, handed.id), eq(printJobs.receiptCopy, false), marked));
  const saleId = job?.saleId;
  if (saleId == null) return true;
  const payload = await optionalDocument(tx, "markPossibleCopy", saleId, () =>
    laidOut(tx, layOut, job!, saleId, true),
  );
  if (payload === undefined) return false;
  handed.payload = Buffer.from(payload);
  await tx.update(printJobs).set({ payload }).where(eq(printJobs.id, handed.id));
  return true;
}

export async function claimInvoicePrintJobs(
  tx: Transaction,
  agentId: string,
  ctx: { visibleKeys: string[]; printerId?: string; layOut?: LayOutSaleReceipt },
  now = new Date(),
): Promise<InvoicePrintJob[]> {
  await expireInvoiceDeliveryClaims(tx, now);
  const jobs = await claimPrintJobs(tx, agentId, {
    skipFinished,
    ...ctx,
    invoiceReceiptsAt: now.toISOString(),
    invoiceReceiptsAheadAt: latestNextAttempt(now),
  });
  if (jobs.length === 0) return [];
  const deliveries = await tx
    .select({ printJobId: invoiceDeliveries.printJobId })
    .from(invoiceDeliveries)
    .where(
      inArray(
        invoiceDeliveries.printJobId,
        jobs.map((job) => job.id),
      ),
    );
  const out: InvoicePrintJob[] = [];
  for (const job of jobs) {
    const delivery = deliveries.find((row) => row.printJobId === job.id);
    if (delivery === undefined) {
      out.push(job);
      continue;
    }
    const claim = await claimInvoiceReceipt(tx, job.id, agentId, now);
    // The print claim and its token must commit together; a refused token rolls the batch back.
    if (claim === undefined) throw new AppError("invoice_delivery.receipt_invalid", {});
    out.push({ ...job, invoiceClaim: claim });
  }
  // `claimPrintJobs` hands out one job at a time.
  const handed = out[0]!;
  if (ctx.layOut === undefined || (await markedIfMayBeOut(tx, ctx.layOut, handed))) return out;
  const { id: jobId, invoiceClaim } = handed;
  const outcome = { status: "failed", error: "print_job.delivery_failed" } as const;
  await reportInvoicePrintJob(tx, { agentId, jobId, outcome, invoiceClaim }, now);
  // Given up at once: a print waiting for its next try holds back its printer's later ones.
  const givenUp = { attempts: MAX_DELIVERY_ATTEMPTS, nextAttemptAt: null };
  await tx.update(printJobs).set(givenUp).where(eq(printJobs.id, jobId));
  return claimInvoicePrintJobs(tx, agentId, ctx, now);
}

export async function reportInvoicePrintJob(
  tx: Transaction,
  input: { agentId: string; jobId: string; outcome: JobOutcome; invoiceClaim?: InvoicePrintClaim },
  now = new Date(),
): Promise<boolean> {
  const [delivery] = await tx
    .select({ id: invoiceDeliveries.id })
    .from(invoiceDeliveries)
    .where(eq(invoiceDeliveries.printJobId, input.jobId));
  if (delivery === undefined) {
    return input.invoiceClaim === undefined && (await reportPrintJob(tx, input)).updated;
  }
  if (input.invoiceClaim === undefined) return false;
  await expireInvoiceDeliveryClaims(tx, now);
  const result = await reportInvoiceDelivery(
    tx,
    { printJobId: input.jobId, token: input.invoiceClaim.token, holder: input.agentId },
    input.outcome.status === "done"
      ? { status: "sent" }
      : {
          status: "failed",
          failureCode: "transport_failed",
          printFailure: isPrintSendFailureCode(input.outcome.error)
            ? input.outcome.error
            : "print_job.delivery_failed",
        },
    now,
  );
  return result.updated;
}

export async function endInvoicePrintDeliveries(
  tx: Transaction,
  jobIds: string[],
  now = new Date(),
): Promise<void> {
  if (jobIds.length === 0) return;
  // A handed-out payload may already have reached the printer.
  await tx
    .update(invoiceDeliveries)
    .set({
      status: sql`case when ${invoiceDeliveries.status} = 'sending' then 'unknown' else 'failed' end`,
      failureCode: "transport_failed",
      expiredAt: sql`case when ${invoiceDeliveries.status} = 'sending' then ${now.toISOString()} else ${invoiceDeliveries.expiredAt} end`,
    })
    .where(
      and(
        eq(invoiceDeliveries.medium, "receipt"),
        inArray(invoiceDeliveries.printJobId, jobIds),
        inArray(invoiceDeliveries.status, ["queued", "sending"]),
      ),
    );
}
