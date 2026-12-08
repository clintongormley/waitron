import { and, eq } from "drizzle-orm";
import { outgoingMail, type OutgoingMailFailureCode, type Transaction } from "@waitron/db";
import type { InvoiceCorrectionDeps } from "./invoice-corrections.js";
import type { InvoiceDeliveryAttempt } from "./invoice-delivery-status.js";
import { canEmailInvoice } from "./invoice-email-contact.js";

/** Why an email attempt failed: the mail queue's code, or what the box lacked to queue it. */
export type EmailFailure = OutgoingMailFailureCode | "mail.not_set_up" | "mail.no_receipt_contact";

/**
 * `sent` with `emailFailure` when it is a failed email whose cause the box knows: the code its mail
 * queue row holds, else, for an attempt recorded unsent with no row, what the box lacks now (a
 * mail transport, or a contact email on `saleId`'s receipt). A mail check that throws names none.
 */
export async function withEmailFailure(
  tx: Transaction,
  deps: Pick<InvoiceCorrectionDeps, "invoiceEmailAvailable">,
  saleId: string,
  sent: InvoiceDeliveryAttempt | null,
): Promise<(InvoiceDeliveryAttempt & { emailFailure?: EmailFailure }) | null> {
  if (sent?.medium !== "email" || sent.status !== "failed" || sent.id === null) return sent;
  const [mail] = await tx
    .select({ failureCode: outgoingMail.failureCode })
    .from(outgoingMail)
    .where(and(eq(outgoingMail.kind, "invoice"), eq(outgoingMail.dedupeKey, `invoice:${sent.id}`)));
  if (mail !== undefined)
    return mail.failureCode === null ? sent : { ...sent, emailFailure: mail.failureCode };
  if (sent.failureCode !== "transport_failed") return sent;
  let transport: boolean;
  try {
    transport = (await deps.invoiceEmailAvailable?.(tx)) === true;
  } catch {
    return sent;
  }
  if (!transport) return { ...sent, emailFailure: "mail.not_set_up" };
  if (!(await canEmailInvoice(tx, { kind: "sale", saleId }, true)))
    return { ...sent, emailFailure: "mail.no_receipt_contact" };
  return sent;
}
