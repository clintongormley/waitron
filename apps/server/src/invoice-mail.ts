import { collectionCancellation } from "./partial-corrective.js";
import { GUEST_MAIL_SETTINGS } from "@waitron/venue-service";
import { readMailLogo } from "./mail-brand.js";
import { and, eq, min, max, ne } from "drizzle-orm";
import {
  invoiceDeliveries,
  sales,
  collectionSchedule,
  printJobs,
  readVenue,
  readSettings,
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
import type { Logger } from "./logger.js";
import type { KeyRing } from "@waitron/credentials";
import { createOrderKey, verifyOrderKey } from "./collection-key.js";
import type { ClaimedMail, MailKindOwner } from "./mail-sender.js";
import type { ReceiptDocumentInput } from "./receipt-document.js";
import { saysCopy } from "./receipt-stands.js";

/** Email refusals the queue does not resend by itself. */
const RESEND_REFUSALS: ReadonlySet<OutgoingMailFailureCode> = new Set([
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
  log?: Logger;
  collection?: { ring: KeyRing; origin(): Promise<string | undefined> };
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
      const { document, privacy, timeZone, orderId, logo, receipt, cancellation } =
        await withTransaction(deps.db, async (tx) => {
          const document = await deps.readDocument(tx, delivery);
          const duplicate =
            delivery.designation === "duplicate" || (await saysCopy(tx, delivery.saleId));
          const orderId = deps.collection && (await receiptOrderId(tx, delivery));
          return {
            document: { ...document, duplicate },
            cancellation: await collectionCancellation(tx, delivery.saleId, delivery.recipient),
            logo: await readMailLogo(tx, document).catch(() => {
              deps.log?.("warn", "invoice.logo_unavailable");
              return null;
            }),
            orderId,
            receipt: orderId
              ? (await readSettings(tx, GUEST_MAIL_SETTINGS)).doc.receipt
              : undefined,
            privacy: await deps.readPrivacy?.(tx, delivery),
            timeZone: (await readVenue(tx)).timeZone,
          };
        });
      const collection = deps.collection;
      const key =
        orderId &&
        collection &&
        (await withTransaction(deps.db, (tx) =>
          receiptOrderKey(tx, collection.ring, orderId, delivery),
        ).catch(() => {
          deps.log?.("warn", "invoice.order_link_unavailable");
          return undefined;
        }));
      const origin = key && (await deps.collection?.origin().catch(() => undefined));
      return (deps.render ?? composeInvoiceEmail)({
        document,
        ...(cancellation && { cancellation }),
        ...(logo && { logo }),
        ...(key && receipt && { receipt }),
        ...(origin && { orderUrl: `${origin}/_order/o/${key}` }),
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
        const retry = !(outcome.status === "rejected" && RESEND_REFUSALS.has(outcome.failureCode));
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

async function receiptOrderId(tx: Transaction, delivery: InvoiceDelivery) {
  const [order] = await tx
    .select({ id: collectionSchedule.orderId })
    .from(sales)
    .innerJoin(collectionSchedule, eq(collectionSchedule.orderId, sales.workingOrderId))
    .where(eq(sales.id, delivery.saleId));
  return order?.id;
}

async function receiptOrderKey(
  tx: Transaction,
  ring: KeyRing,
  orderId: string,
  delivery: InvoiceDelivery,
) {
  const key = await createOrderKey(tx, ring, orderId);
  const verified = await verifyOrderKey(tx, ring, key, Date.now());
  return "receiptEmail" in verified && verified.receiptEmail === delivery.recipient
    ? key
    : undefined;
}
