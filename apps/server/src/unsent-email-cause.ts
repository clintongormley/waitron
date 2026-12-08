import { and, eq } from "drizzle-orm";
import { outgoingMail, type OutgoingMailFailureCode, type Transaction } from "@waitron/db";
import type { InvoiceCorrectionDeps } from "./invoice-corrections.js";
import type { InvoiceDeliveryAttempt } from "./invoice-delivery-status.js";
import { canEmailInvoice } from "./invoice-email-contact.js";

/** Why an email attempt failed: the mail queue's code, or what the box lacked to queue it. */
export type EmailFailure = OutgoingMailFailureCode | "mail.not_set_up" | "mail.no_receipt_contact";

/**
 * `sent` with `emailFailure` when it is an email the box knows did not go, and why: the code its
 * mail queue row holds, else, for an attempt recorded unsent with no row, what the box lacks now (a
 * mail transport, or a contact email on `saleId`'s receipt). An attempt the delivery records unknown
 * whose queue row ended `rejected` is answered failed: the queue rejects only what no server took
 * (`mail-sender.ts`), and `invoiceOutcome` records such a send unknown when no server replied. A
 * check that throws names no cause.
 */
export async function withEmailFailure(
  tx: Transaction,
  deps: Pick<InvoiceCorrectionDeps, "invoiceEmailAvailable">,
  saleId: string,
  sent: InvoiceDeliveryAttempt | null,
): Promise<(InvoiceDeliveryAttempt & { emailFailure?: EmailFailure }) | null> {
  if (sent?.medium !== "email" || sent.id === null) return sent;
  if (sent.status !== "failed" && sent.status !== "unknown") return sent;
  const [mail] = await tx
    .select({ status: outgoingMail.status, failureCode: outgoingMail.failureCode })
    .from(outgoingMail)
    .where(and(eq(outgoingMail.kind, "invoice"), eq(outgoingMail.dedupeKey, `invoice:${sent.id}`)));
  if (sent.status === "unknown")
    return mail?.status === "rejected" && mail.failureCode !== null
      ? { ...sent, status: "failed", emailFailure: mail.failureCode }
      : sent;
  if (mail !== undefined)
    return mail.failureCode === null ? sent : { ...sent, emailFailure: mail.failureCode };
  if (sent.failureCode !== "transport_failed") return sent;
  try {
    if ((await deps.invoiceEmailAvailable?.(tx)) !== true)
      return { ...sent, emailFailure: "mail.not_set_up" };
    if (!(await canEmailInvoice(tx, { kind: "sale", saleId }, true)))
      return { ...sent, emailFailure: "mail.no_receipt_contact" };
  } catch {
    return sent;
  }
  return sent;
}
