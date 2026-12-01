import "./errors.js";
import { and, eq } from "drizzle-orm";
import { invoiceDeliveries, sales, type Transaction } from "@waitron/db";
import type { ReplacementDelivery } from "@waitron/module";
import { readEmailNow, readWayOf } from "./corrective-delivery.js";
import type { InvoiceCorrectionDeps } from "./invoice-corrections.js";
import { recordUnsentInvoiceDelivery, reserveInvoiceDelivery } from "./invoice-delivery.js";
import { optionalDocument, reportOptionalDocumentFailure } from "./optional-document.js";

const replacementRequestKey = (saleId: string) => `replacement:${saleId}`;

/**
 * Emails the replacement `saleId` of a full invoice, filed by Put this right under `personId`
 * (request key `replacement:<saleId>`), when the way {@link readWayOf} reads for the invoice it
 * replaced is email and this box can email it now. Any other way sends nothing. When the way was
 * email but it cannot be sent, or reading the way or sending threw, it records a failed attempt so
 * the replacement shows as undelivered. An error its own reads or writes raise is reported, not
 * thrown, unless the engine ended the whole transaction.
 */
export async function sendFiledReplacement(
  tx: Transaction,
  deps: Pick<InvoiceCorrectionDeps, "invoiceEmailAvailable">,
  { saleId, personId }: { saleId: string; personId: string },
): Promise<void> {
  const requestKey = replacementRequestKey(saleId);
  let recipient: string | null = null;
  const outcome = await optionalDocument(tx, "sendFiledReplacement", saleId, async () => {
    const [replacement] = await tx
      .select({ replaced: sales.correctsSaleId })
      .from(sales)
      .where(eq(sales.id, saleId));
    const { way } = await readWayOf(tx, replacement!.replaced!);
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
  if (outcome === "sent" || outcome === "not_emailed") return;
  // `optionalDocument` answers undefined when the send threw; it has already reported that.
  await optionalDocument(tx, "sendFiledReplacement", saleId, () =>
    recordUnsentInvoiceDelivery(tx, saleId, {
      requestKey,
      personId,
      ...(outcome === "invoice_delivery.email_unavailable"
        ? { failureCode: "transport_failed" as const }
        : { failureCode: null }),
      // A receipt attempt names no destination, so it stands for a way never read.
      ...(recipient === null
        ? { medium: "receipt" as const }
        : { medium: "email" as const, recipient }),
    }),
  );
  if (outcome !== undefined)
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

/** The module route context's seats for a full invoice's replacement. */
export function replacementDelivery(
  deps: Pick<InvoiceCorrectionDeps, "invoiceEmailAvailable">,
): Required<ReplacementDelivery> {
  return {
    sendReplacement: (tx, input) => sendFiledReplacement(tx, deps, input),
    replacementSent: readSentReplacement,
  };
}
