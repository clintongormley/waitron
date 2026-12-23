import "./errors.js";
import { and, desc, eq, exists, ne, not, or, sql } from "drizzle-orm";
import {
  invoiceDeliveries,
  isReceiptPrinter,
  printers,
  printJobs,
  sales,
  type InvoiceCorrectionDelivery,
  type Transaction,
} from "@waitron/db";
import type { ReplacementDelivery } from "@waitron/module";
import { originalPrintDoneOrTrying } from "@waitron/printing";
import { deviceOrigin, jobOrigin, saleId as brandSaleId } from "@waitron/shared";
import { readWayOf, sendFiledInvoice } from "./corrective-delivery.js";
import type { InvoiceCorrectionDeps } from "./invoice-corrections.js";
import { readSaleDepartmentPrinter } from "./department-printers.js";
import { deliversAsFullInvoice } from "./invoice-selection.js";
import { optionalDocument } from "./optional-document.js";
import { noCompletedPrint } from "./owed-receipts.js";
import { emailCorrectiveReceipt } from "./partial-corrective.js";
import { resolveReceiptPrinter } from "./receipt-print.js";
import type { TradingContext } from "./trading-context.js";

const replacementRequestKey = (saleId: string) => `replacement:${saleId}`;

/**
 * Where the replacement of receipt `saleId` prints: of the receipt printers it was queued on, a
 * switched-on one first, then one it printed on, then an original's before a copy's, then the
 * newest. When all of those are off or deleted: the receipt's department's
 * ({@link readSaleDepartmentPrinter}) when it is on, else the issuing device's receipt printer now
 * when that is on, else the department's although off. A receipt queued on no receipt printer has
 * only the department's, on or off. `paperOnly` when the receipt printed on a receipt printer and no
 * email of it is recorded as sent. Undefined with no such printer.
 */
async function replacementPrinter(tx: Transaction, saleId: string) {
  const [job] = await tx
    .select({
      printerId: printers.id,
      active: printers.active,
      deviceId: sales.deviceId,
      paperOnly: sql<boolean>`not ${noCompletedPrint(tx)} and not exists (
        select 1 from ${invoiceDeliveries} d
        where d.sale_id = ${sales.id} and d.medium = 'email' and d.status = 'sent')`.mapWith(
        Boolean,
      ),
    })
    .from(printJobs)
    .innerJoin(printers, and(isReceiptPrinter(), eq(printers.id, printJobs.printerId)))
    .innerJoin(sales, eq(sales.id, printJobs.saleId))
    .where(and(eq(printJobs.saleId, saleId), eq(printJobs.kind, "document")))
    .orderBy(
      desc(printers.active),
      desc(eq(printJobs.status, "done")),
      printJobs.receiptCopy,
      desc(sql`${printJobs}.rowid`),
    )
    .limit(1);
  if (job?.active) return job;
  const { deviceId = null, paperOnly = false } = job ?? {};
  const department = await readSaleDepartmentPrinter(tx, saleId);
  const [departmentOn] = await tx
    .select({ id: printers.id })
    .from(printers)
    .where(
      and(isReceiptPrinter(), eq(printers.active, true), eq(printers.id, department?.id ?? "")),
    );
  const own =
    departmentOn === undefined && deviceId !== null
      ? await resolveReceiptPrinter(tx, deviceOrigin(deviceId))
      : undefined;
  const printer = own ?? department;
  return printer && { printerId: printer.id, paperOnly };
}

/** The way the replacement of full invoice `saleId` goes: the one {@link readWayOf} reads. */
async function fullInvoiceWay(
  tx: Transaction,
  saleId: string,
): Promise<InvoiceCorrectionDelivery | undefined> {
  const { way } = await readWayOf(tx, saleId);
  if (way === null) return undefined;
  if (way.printerId !== null) return { medium: "print", printerId: way.printerId };
  return way.recipient === null ? undefined : { medium: "email", recipient: way.recipient };
}

/**
 * Sends the replacement `saleId` of `replacedSaleId`, filed by Fix's Send the replacement under
 * `personId` (request key `replacement:<saleId>`). A full invoice's goes by
 * {@link fullInvoiceWay}. A receipt's is emailed where {@link emailCorrectiveReceipt} finds an
 * address, unless the receipt went on paper only and the replacement can print; otherwise it prints
 * ({@link replacementPrinter}). One sent no way is recorded as undelivered, as
 * {@link sendFiledInvoice} records it.
 */
export async function sendFiledReplacement(
  tx: Transaction,
  deps: Pick<InvoiceCorrectionDeps, "backend" | "invoiceEmailAvailable">,
  cfg: TradingContext,
  {
    saleId,
    replacedSaleId,
    personId,
  }: { saleId: string; replacedSaleId: string; personId: string },
): Promise<void> {
  const operation = "sendFiledReplacement" as const;
  const request = { requestKey: replacementRequestKey(saleId), personId };
  let waitsOn: string | undefined;
  const chosen = await optionalDocument(tx, operation, saleId, async () => {
    const [sale] = await tx
      .select({ counterpartyTaxId: sales.counterpartyTaxId })
      .from(sales)
      .where(eq(sales.id, saleId));
    if (deliversAsFullInvoice(sale!)) return fullInvoiceWay(tx, replacedSaleId);
    const printer = await replacementPrinter(tx, replacedSaleId);
    if (printer?.paperOnly !== true) {
      // Its own savepoint, so an email that cannot be queued still leaves the print to try.
      const emailed = await optionalDocument(tx, "emailCorrectiveReceipt", saleId, () =>
        emailCorrectiveReceipt(tx, deps, brandSaleId(saleId), request),
      );
      if (emailed === true) return "emailed" as const;
    }
    waitsOn = printer?.printerId;
    return printer && { medium: "print" as const, printerId: printer.printerId };
  });
  if (chosen === "emailed") return;
  await sendFiledInvoice(
    tx,
    deps,
    { ...cfg, origin: jobOrigin("operator_script") },
    { operation, ...request, waitsOn },
    saleId,
    chosen,
  );
}

/** `"email"` unless the email this box sent it by has failed; `"print"` while any original of it is
 * printing or once one printed, or a copy {@link noCompletedPrint} counts, whoever asked for it, an
 * office print unless it failed. */
export async function readSentReplacement(
  tx: Transaction,
  saleId: string,
): Promise<"email" | "print" | null> {
  const sent = await tx
    .select({ medium: invoiceDeliveries.medium })
    .from(invoiceDeliveries)
    .where(
      and(
        eq(invoiceDeliveries.saleId, saleId),
        ne(invoiceDeliveries.status, "failed"),
        or(
          and(
            eq(invoiceDeliveries.medium, "email"),
            eq(invoiceDeliveries.requestKey, replacementRequestKey(saleId)),
          ),
          and(eq(invoiceDeliveries.medium, "a4"), eq(invoiceDeliveries.designation, "original")),
        ),
      ),
    );
  if (sent.some(({ medium }) => medium === "email")) return "email";
  if (sent.length > 0) return "print";
  const [print] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(
      and(
        eq(sales.id, saleId),
        or(
          exists(
            tx
              .select({ one: sql`1` })
              .from(printJobs)
              .where(originalPrintDoneOrTrying(saleId)),
          ),
          not(noCompletedPrint(tx)),
        ),
      ),
    );
  return print === undefined ? null : "print";
}

/** The module route context's seats for the replacement that Fix's Send the replacement files. */
export function replacementDelivery(
  deps: Pick<InvoiceCorrectionDeps, "backend" | "invoiceEmailAvailable">,
  cfg: TradingContext,
): ReplacementDelivery {
  return {
    sendReplacement: (tx, input) => sendFiledReplacement(tx, deps, cfg, input),
    replacementSent: readSentReplacement,
  };
}
