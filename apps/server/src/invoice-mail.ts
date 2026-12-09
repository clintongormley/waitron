import { and, eq, min, max, ne } from "drizzle-orm";
import {
  invoiceDeliveries,
  printJobs,
  readVenue,
  withTransaction,
  type Database,
  type OutgoingMailFailureCode,
  type Transaction,
} from "@waitron/db";
import {
  abandonInvoiceEmail,
  expireInvoiceDeliveryClaims,
  expireInvoiceEmail,
  INVOICE_DELIVERY_LEASE_MS,
  LONGEST_RETRY_WAIT_MS,
  settleInvoiceEmail,
  startInvoiceEmail,
  type InvoiceDelivery,
} from "./invoice-delivery.js";
import { composeInvoiceEmail, invoiceOutcome, type InvoiceEmailPrivacy } from "./invoice-email.js";
import type { ClaimedMail, MailKindOwner } from "./mail-sender.js";
import type { ReceiptDocumentInput } from "./receipt-document.js";

/** Refusals an unchanged resend meets again, so they get no automatic retry. */
const DEFINITE_REFUSALS: ReadonlySet<OutgoingMailFailureCode> = new Set([
  "mail.address_refused",
  "mail.relay_allowance_exhausted",
]);

async function invoicePrintDeadline(db: Transaction, now: Date) {
  const [claims] = await db
    .select({ oldest: min(printJobs.claimedAt), newest: max(printJobs.claimedAt) })
    .from(invoiceDeliveries)
    .innerJoin(printJobs, eq(printJobs.id, invoiceDeliveries.printJobId))
    .where(and(ne(invoiceDeliveries.medium, "email"), eq(invoiceDeliveries.status, "sending")));
  if (!claims?.oldest) return { now: false, nextAt: null };

  const nextAt = new Date(Date.parse(claims.oldest) + INVOICE_DELIVERY_LEASE_MS);
  return {
    now: nextAt <= now || Date.parse(claims.newest!) > now.getTime() + INVOICE_DELIVERY_LEASE_MS,
    nextAt,
  };
}

export function invoiceMail(deps: {
  db: Database;
  readDocument(tx: Transaction, delivery: InvoiceDelivery): Promise<ReceiptDocumentInput>;
  readPrivacy?(tx: Transaction, delivery: InvoiceDelivery): Promise<InvoiceEmailPrivacy>;
  render?: typeof composeInvoiceEmail;
}): MailKindOwner<InvoiceDelivery> & {
  readRetry(
    tx: Transaction,
    mail: ClaimedMail,
  ): Promise<{ recipient: string; prepared: InvoiceDelivery } | null>;
} {
  return {
    kind: "invoice",
    deliveryRule: "invoice",
    retryDelaysMs: [],
    longestWaitMs: LONGEST_RETRY_WAIT_MS,
    async readRetry(tx, mail) {
      if (mail.subjectId === null) return null;
      const [delivery] = await tx
        .select()
        .from(invoiceDeliveries)
        .where(
          and(eq(invoiceDeliveries.id, mail.subjectId), eq(invoiceDeliveries.medium, "email")),
        );
      if (!delivery?.recipient) return null;
      return { recipient: delivery.recipient, prepared: { ...delivery, designation: "duplicate" } };
    },
    async claim(tx, mail) {
      if (mail.subjectId === null) return null;
      const delivery = await startInvoiceEmail(tx, mail.subjectId);
      return delivery ? { recipient: delivery.recipient!, prepared: delivery } : null;
    },
    async compose(delivery, mail) {
      const { document, privacy, timeZone } = await withTransaction(deps.db, async (tx) => {
        const document = await deps.readDocument(tx, delivery);
        return {
          document,
          privacy: await deps.readPrivacy?.(tx, delivery),
          timeZone: (await readVenue(tx)).timeZone,
        };
      });
      return (deps.render ?? composeInvoiceEmail)({
        document: { ...document, duplicate: delivery.designation === "duplicate" },
        cloud: { timeZone, expiresAt: mail.notAfter },
        ...(privacy === undefined ? {} : { privacy }),
      });
    },
    async settle(tx, mail, outcome, now, delivery) {
      if (mail.subjectId === null) return;
      if (outcome.status === "expired") {
        await expireInvoiceEmail(tx, mail.subjectId, now);
        return;
      }
      const attempt = mail.params.attempt as number;
      if (delivery) {
        const retry = !(
          outcome.status === "rejected" && DEFINITE_REFUSALS.has(outcome.failureCode)
        );
        await settleInvoiceEmail(tx, delivery, attempt, invoiceOutcome(outcome), now, retry);
      } else if (outcome.status === "unknown" && outcome.failureCode === "mail.claim_abandoned") {
        await abandonInvoiceEmail(tx, mail.subjectId, now);
      }
    },
    sweep: {
      due: invoicePrintDeadline,
      run: async (tx, now) => {
        await expireInvoiceDeliveryClaims(tx, now);
      },
    },
  };
}
