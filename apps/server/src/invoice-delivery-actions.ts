import "./errors.js";
import { and, eq, exists, isNull } from "drizzle-orm";
import {
  cancelMail,
  receiptRollColumns,
  invoiceDeliveries,
  outgoingMail,
  printJobs,
  isReceiptPrinter,
  printers,
  sales,
  type Transaction,
} from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import { AppError } from "@waitron/shared";
import {
  endA4PrintJobs,
  expireInvoiceDeliveryClaims,
  reserveInvoiceDelivery,
  type InvoiceDelivery,
} from "./invoice-delivery.js";
import {
  invoiceDeliveryAttemptColumns,
  invoiceDeliveryMailJoin,
  readInvoiceDeliveryState,
  readReceiptEmailDeliveries,
  rowAttempt,
  type InvoiceDeliveryAttempt,
  type PrinterOffer,
} from "./invoice-delivery-status.js";
import { VENUE_SERVICE } from "./modules.js";
import { canEmailInvoice, resolveInvoiceEmailContact } from "./invoice-email-contact.js";
import { resendInvoicePrintJob } from "./invoice-print.js";
import {
  enqueueInvoiceReceipt,
  enqueueOriginalReceipt,
  requireReceiptBytes,
  resolveReceiptPrinter,
  saleReceiptLayout,
} from "./receipt-print.js";
import { endPrintsForEmail } from "./owed-earlier-documents.js";
import { emailOwedCredit, printOwedCredit } from "./reissue-credit-delivery.js";
import type { OriginConfig, TradingContext } from "./trading-context.js";
import { readSettledTicket } from "./till-sale.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import type { ReceiptCopy } from "./receipt-version.js";

type Request = { requestKey: string; personId: string };

/** The row an earlier request with this key made; one `sameRequest` does not accept was another. */
async function replayed(
  tx: Transaction,
  saleId: string,
  requestKey: string,
  sameRequest: (row: InvoiceDelivery) => boolean | Promise<boolean>,
) {
  const [row] = await tx
    .select(invoiceDeliveryAttemptColumns)
    .from(invoiceDeliveries)
    .leftJoin(printJobs, eq(printJobs.id, invoiceDeliveries.printJobId))
    .leftJoin(outgoingMail, invoiceDeliveryMailJoin)
    .where(and(eq(invoiceDeliveries.saleId, saleId), eq(invoiceDeliveries.requestKey, requestKey)));
  if (row !== undefined && !(await sameRequest(row))) {
    throw new AppError("submission.id_reused", { submissionId: requestKey });
  }
  return row;
}

const isReceipt = (row: InvoiceDelivery) => row.medium === "receipt";

/**
 * Prints a full invoice on `request.printerId`, which must be one of the printers `offer` gives for
 * the sale, or the explicit A4 retry the delivery status offers. A receipt printer gets a document job;
 * `onReceiptCopy` hears of a new duplicate one. A credit owed with an original prints on the same
 * receipt printer, or, when the original goes on A4, on the asking device's.
 */
export async function requestPrintDelivery(
  tx: Transaction,
  deps: {
    backend: FiscalBackend;
    cfg: TradingContext & Partial<Pick<OriginConfig, "origin">>;
    onReceiptCopy?: (copy: { saleId: string; printJobId: string }) => Promise<void>;
  },
  sale: { id: string } & ({ workingOrderId: string | null } | Pick<ReceiptCopy, "readTicket">),
  offer: PrinterOffer,
  request: Request & { printerId: string; offerA4Retry?: boolean },
): Promise<InvoiceDeliveryAttempt> {
  const { printerId, offerA4Retry, ...reserved } = request;
  await expireInvoiceDeliveryClaims(tx);
  const replay = await replayed(tx, sale.id, request.requestKey, async (row) => {
    if (row.medium === "a4") return row.printerId === printerId;
    if (row.medium !== "receipt") return false;
    const [job] = await tx
      .select({ printerId: printJobs.printerId })
      .from(printJobs)
      .where(eq(printJobs.id, row.printJobId!));
    return job?.printerId === printerId;
  });
  if (replay !== undefined) return rowAttempt(replay);
  const state = await readInvoiceDeliveryState(tx, sale.id, {
    emailAvailable: false,
    printers: offer,
    offerA4Retry,
  });
  if (state === null) throw new AppError("invoice_delivery.full_invoice_required", {});
  const retry = state.status.actions.retryA4;
  const printer =
    retry?.id === printerId
      ? retry
      : state.printers.find((candidate) => candidate.id === printerId);
  if (printer === undefined) throw new AppError("invoice_delivery.printer_invalid", {});
  const print =
    state.status.actions.print ?? (printer === retry ? { designation: "original" as const } : null);
  if (print === null) throw new AppError("invoice_delivery.active", {});
  if (printer.kind === "a4") {
    const row = await reserveInvoiceDelivery(tx, sale.id, {
      ...reserved,
      medium: "a4",
      pagePrinterId: printer.id,
    });
    const { origin } = deps.cfg;
    if (print.designation === "original" && origin !== undefined) {
      const own = await resolveReceiptPrinter(tx, origin);
      await printOwedCredit(tx, deps, sale.id, request.personId, own);
    }
    return rowAttempt(row);
  }
  const [setting] = await tx
    .select({ ...receiptRollColumns })
    .from(printers)
    .where(and(isReceiptPrinter(), eq(printers.id, printer.id)));
  const ticket =
    "readTicket" in sale
      ? await sale.readTicket()
      : sale.workingOrderId === null
        ? await readTransactionReceipt(deps.backend, tx, deps.cfg, sale.id)
        : await readSettledTicket(deps.backend, tx, deps.cfg, sale.workingOrderId);
  const bytes = await requireReceiptBytes(
    tx,
    deps.cfg,
    ticket,
    sale.id,
    print.designation === "duplicate",
    setting!,
    null,
  );
  const row = await enqueueInvoiceReceipt(
    tx,
    sale.id,
    printer.id,
    bytes,
    print.designation,
    reserved,
  );
  if (row.designation === "duplicate" && deps.onReceiptCopy !== undefined) {
    await deps.onReceiptCopy({ saleId: sale.id, printJobId: row.printJobId! });
  }
  if (row.designation === "original")
    await printOwedCredit(tx, deps, sale.id, request.personId, { id: printer.id, ...setting! });
  return rowAttempt(row);
}

/** Emails the invoice, ending its stuck original print ({@link endPrintsForEmail}), and with an
 * original a credit owed with it. `transport` is asked only for a new request, so a replay is
 * answered even when it would throw. */
export async function requestEmailDelivery(
  tx: Transaction,
  saleId: string,
  request: Request & {
    recipient: string;
    explainMissingContact?: boolean;
    transport: () => Promise<boolean>;
  },
): Promise<InvoiceDeliveryAttempt> {
  await expireInvoiceDeliveryClaims(tx);
  const replay = await replayed(
    tx,
    saleId,
    request.requestKey,
    (row) => row.medium === "email" && !row.madeByRetry && row.recipient === request.recipient,
  );
  if (replay !== undefined) return rowAttempt(replay);
  const [sale] = await tx.select({ id: sales.id }).from(sales).where(eq(sales.id, saleId));
  if (sale === undefined) throw new AppError("invoice_delivery.not_found", {});
  if (!(await request.transport())) throw new AppError("invoice_delivery.email_unavailable", {});
  if (!(await resolveInvoiceEmailContact(tx, { kind: "sale", saleId }))) {
    throw new AppError(
      "invoice_delivery.email_unavailable",
      request.explainMissingContact
        ? { receiptDepartmentId: await VENUE_SERVICE.receiptDefaultDepartment(tx) }
        : {},
    );
  }
  const printEnded = await endPrintsForEmail(tx, saleId);
  const row = await reserveInvoiceDelivery(tx, saleId, {
    requestKey: request.requestKey,
    personId: request.personId,
    medium: "email",
    recipient: request.recipient,
  });
  if (row.designation === "original") await emailOwedCredit(tx, saleId, request, printEnded);
  return rowAttempt(row);
}

/**
 * Emails the invoice again, to the address of the sale's current email attempt once it has failed
 * or may not have arrived, while no original has reached the customer, and a credit owed with it.
 * `transport` is asked only for a new request, as in {@link requestEmailDelivery}.
 */
export async function retryEmailDelivery(
  tx: Transaction,
  saleId: string,
  deliveryId: string,
  request: Request & { transport: () => Promise<boolean> },
): Promise<InvoiceDeliveryAttempt> {
  await expireInvoiceDeliveryClaims(tx);
  const [ended] = await tx
    .select({ generation: invoiceDeliveries.generation, recipient: invoiceDeliveries.recipient })
    .from(invoiceDeliveries)
    .where(and(eq(invoiceDeliveries.id, deliveryId), eq(invoiceDeliveries.saleId, saleId)));
  const replay = await replayed(
    tx,
    saleId,
    request.requestKey,
    (row) => row.madeByRetry && ended !== undefined && row.generation === ended.generation + 1,
  );
  if (replay !== undefined) return rowAttempt(replay);
  const status = await readReceiptEmailDeliveries(tx, saleId, { emailAvailable: true });
  if (ended === undefined) throw new AppError("invoice_delivery.not_found", {});
  if (status.current?.id !== deliveryId || status.actions.retryOriginal?.medium !== "email") {
    throw new AppError("invoice_delivery.active", {});
  }
  if (!(await canEmailInvoice(tx, { kind: "sale", saleId }, await request.transport()))) {
    throw new AppError("invoice_delivery.email_unavailable", {});
  }
  const row = await reserveInvoiceDelivery(tx, saleId, {
    requestKey: request.requestKey,
    personId: request.personId,
    medium: "email",
    recipient: ended.recipient!,
    madeByRetry: true,
  });
  await emailOwedCredit(tx, saleId, { ...request, recipient: ended.recipient! });
  return rowAttempt(row);
}

/**
 * Replaces an A4 or email original nothing has claimed with a receipt original, in the caller's one
 * transaction: the attempt ends `switched` before the receipt is reserved, because a reservation is
 * refused while another attempt is active. A receipt original a print request sent is resent only
 * to a printer `offer` still gives.
 */
export async function switchToReceipt(
  tx: Transaction,
  deps: { backend: FiscalBackend; cfg: OriginConfig },
  sale: { id: string; workingOrderId: string | null },
  offer: PrinterOffer,
  deliveryId: string,
  request: Request,
): Promise<InvoiceDeliveryAttempt> {
  await expireInvoiceDeliveryClaims(tx);
  const replay = await replayed(tx, sale.id, request.requestKey, async (row) => {
    if (!isReceipt(row)) return false;
    const [ended] = await tx
      .select({ generation: invoiceDeliveries.generation })
      .from(invoiceDeliveries)
      .where(
        and(
          eq(invoiceDeliveries.id, deliveryId),
          eq(invoiceDeliveries.saleId, sale.id),
          eq(invoiceDeliveries.failureCode, "switched"),
        ),
      );
    return ended !== undefined && row.generation === ended.generation + 1;
  });
  if (replay !== undefined) return rowAttempt(replay);
  const state = await readInvoiceDeliveryState(tx, sale.id, {
    emailAvailable: false,
    printers: offer,
  });
  if (state === null) throw new AppError("invoice_delivery.full_invoice_required", {});
  const { status, receipt } = state;
  const attempt = status.history.find((candidate) => candidate.id === deliveryId);
  if (attempt === undefined) throw new AppError("invoice_delivery.not_found", {});
  if (status.actions.receiptInstead?.deliveryId !== deliveryId) {
    if (
      attempt.status === "queued" &&
      (attempt.medium === "a4" || attempt.medium === "email") &&
      attempt.designation === "original" &&
      receipt.status !== "not_queued"
    ) {
      if (receipt.canRetry && state.receiptPrinterWithdrawn) {
        throw new AppError("invoice_delivery.printer_invalid", {});
      }
      throw new AppError("print_job.not_resendable", { id: receipt.jobId });
    }
    throw new AppError("invoice_delivery.active", {});
  }
  const switched = await tx
    .update(invoiceDeliveries)
    .set({ status: "failed", failureCode: "switched" })
    .where(
      and(
        eq(invoiceDeliveries.id, deliveryId),
        eq(invoiceDeliveries.status, "queued"),
        attempt.medium === "a4"
          ? exists(
              tx
                .select({ id: printJobs.id })
                .from(printJobs)
                .where(
                  and(
                    eq(printJobs.id, invoiceDeliveries.printJobId),
                    eq(printJobs.status, "queued"),
                    isNull(printJobs.claimedAt),
                  ),
                ),
            )
          : undefined,
      ),
    )
    .returning({ printJobId: invoiceDeliveries.printJobId });
  if (switched.length === 0) throw new AppError("invoice_delivery.active", {});
  if (attempt.medium === "email") await cancelMail(tx, `invoice:${deliveryId}`);
  else await endA4PrintJobs(tx, switched, "switched");
  if (receipt.status === "not_queued") {
    const ticket =
      sale.workingOrderId === null
        ? await readTransactionReceipt(deps.backend, tx, deps.cfg, sale.id)
        : await readSettledTicket(deps.backend, tx, deps.cfg, sale.workingOrderId);
    await enqueueOriginalReceipt(tx, deps.cfg, ticket, sale.id, {
      personId: request.personId,
      requestKey: request.requestKey,
    });
  } else {
    await resendInvoicePrintJob(
      tx,
      saleReceiptLayout(deps.backend, deps.cfg),
      receipt.jobId,
      request.personId,
      undefined,
      request.requestKey,
    );
  }
  // `enqueueOriginalReceipt` queues nothing when the till resolves no receipt printer.
  const made = await replayed(tx, sale.id, request.requestKey, isReceipt);
  if (made === undefined) throw new AppError("invoice_delivery.receipt_unavailable", {});
  return rowAttempt(made);
}
