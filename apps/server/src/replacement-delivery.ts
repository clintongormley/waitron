import "./errors.js";
import { and, eq } from "drizzle-orm";
import { invoiceDeliveries, sales, type Transaction } from "@waitron/db";
import type { ReplacementDelivery } from "@waitron/module";
import { saleId as brandSaleId } from "@waitron/shared";
import { readEmailNow, readWayOf } from "./corrective-delivery.js";
import type { InvoiceCorrectionDeps } from "./invoice-corrections.js";
import { recordUnsentInvoiceDelivery, reserveInvoiceDelivery } from "./invoice-delivery.js";
import { deliversAsFullInvoice } from "./invoice-selection.js";
import { optionalDocument, reportOptionalDocumentFailure } from "./optional-document.js";
import { emailCorrectiveReceipt } from "./partial-corrective.js";

const replacementRequestKey = (saleId: string) => `replacement:${saleId}`;

/**
 * Emails the replacement `saleId` of `replacedSaleId`, filed by Fix's Send the replacement under
 * `personId` (request key `replacement:<saleId>`), when this box can email it now: a full invoice's
 * when the way {@link readWayOf} reads for `replacedSaleId` is email, a receipt's where
 * {@link emailCorrectiveReceipt} finds an address. Otherwise, or when that threw, it records a
 * failed attempt, so the replacement shows as undelivered. An error its own reads or writes raise
 * is reported, not thrown, unless the engine ended the whole transaction.
 */
export async function sendFiledReplacement(
  tx: Transaction,
  deps: Pick<InvoiceCorrectionDeps, "invoiceEmailAvailable">,
  {
    saleId,
    replacedSaleId,
    personId,
  }: { saleId: string; replacedSaleId: string; personId: string },
): Promise<void> {
  const requestKey = replacementRequestKey(saleId);
  let recipient: string | null = null;
  const outcome = await optionalDocument(tx, "sendFiledReplacement", saleId, async () => {
    const [sale] = await tx
      .select({ counterpartyTaxId: sales.counterpartyTaxId })
      .from(sales)
      .where(eq(sales.id, saleId));
    if (!deliversAsFullInvoice(sale!)) {
      const emailed = await emailCorrectiveReceipt(tx, deps, brandSaleId(saleId), {
        requestKey,
        personId,
      });
      return emailed ? ("sent" as const) : ("not_emailed" as const);
    }
    const { way } = await readWayOf(tx, replacedSaleId);
    if (way?.medium !== "email" || way.recipient === null) return "not_emailed" as const;
    recipient = way.recipient;
    if (!(await readEmailNow(tx, deps, saleId)).emailAvailable)
      return "invoice_delivery.email_unavailable" as const;
    await reserveInvoiceDelivery(tx, saleId, {
      requestKey,
      personId,
      medium: "email",
      recipient,
    });
    return "sent" as const;
  });
  if (outcome === "sent") return;
  // `optionalDocument` answers undefined when the send threw; it has already reported that.
  await optionalDocument(tx, "sendFiledReplacement", saleId, () =>
    recordUnsentInvoiceDelivery(tx, saleId, {
      requestKey,
      personId,
      failureCode: outcome === "invoice_delivery.email_unavailable" ? "transport_failed" : null,
      // With no address read from a full invoice's way, a receipt attempt stands: it names no
      // destination.
      ...(recipient === null
        ? { medium: "receipt" as const }
        : { medium: "email" as const, recipient }),
    }),
  );
  if (outcome === "invoice_delivery.email_unavailable")
    reportOptionalDocumentFailure({ operation: "sendFiledReplacement", saleId, code: outcome });
}

export async function readSentReplacement(
  tx: Transaction,
  saleId: string,
): Promise<"email" | null> {
  const [row] = await tx
    .select({ medium: invoiceDeliveries.medium, status: invoiceDeliveries.status })
    .from(invoiceDeliveries)
    .where(
      and(
        eq(invoiceDeliveries.saleId, saleId),
        eq(invoiceDeliveries.requestKey, replacementRequestKey(saleId)),
      ),
    );
  return row?.medium === "email" && row.status !== "failed" ? "email" : null;
}

/** The module route context's seats for the replacement that Fix's Send the replacement files. */
export function replacementDelivery(
  deps: Pick<InvoiceCorrectionDeps, "invoiceEmailAvailable">,
): ReplacementDelivery {
  return {
    sendReplacement: (tx, input) => sendFiledReplacement(tx, deps, input),
    replacementSent: readSentReplacement,
  };
}
