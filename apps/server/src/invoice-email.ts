import { guestMessage } from "@waitron/venue-service";
import { COUNTRY_PACKS, FALLBACK_RECEIPT_LOCALE } from "@waitron/country-packs";
import { mailLogo, type MailLogo } from "./mail-brand.js";
import type { ReceiptDocumentInput } from "./receipt-document.js";
import { receiptFacts } from "./receipt-facts.js";
import { renderInvoicePdf } from "./invoice-pdf.js";
import { printsAsFullInvoice } from "./invoice-typing.js";
import { invoicePdfFileName } from "./orders-invoice-pdf.js";
import type { InvoiceDeliveryOutcome } from "./invoice-delivery.js";
import { cloudEmailLocale } from "./cloud-email.js";
import type { MailMessage, MailSettlement } from "./mail-sender.js";
import type { Transaction } from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import { readPrivacyContact } from "@waitron/provisioning";
import { type CollectionCancellation, saleId as brandSaleId } from "@waitron/shared";
import {
  invoiceEmail,
  invoicePrivacyNotice,
  type InvoiceEmailPrivacy,
} from "@waitron/ui-core/email";
import { SERVER_THEME_DEFAULTS } from "./theme-defaults.js";

export type { InvoiceEmailPrivacy };

export async function readInvoiceEmailPrivacy(
  backend: FiscalBackend,
  tx: Transaction,
  saleId: string,
): Promise<InvoiceEmailPrivacy> {
  const contact = await readPrivacyContact(tx);
  const filed = await backend.filedReceiptFor(tx, brandSaleId(saleId));
  return {
    privacyNoticeUrl: contact?.privacyNoticeUrl ?? null,
    privacyEmail: contact?.privacyEmail ?? null,
    taxRecord: filed !== undefined,
  };
}

export async function composeInvoiceEmail({
  document,
  privacy,
  cloud,
  orderUrl,
  receipt,
  cancellation,
  logo,
}: {
  document: ReceiptDocumentInput;
  privacy?: InvoiceEmailPrivacy;
  logo?: MailLogo;
  orderUrl?: string;
  cancellation?: CollectionCancellation;
  receipt?: Record<string, string>;
  cloud?: { timeZone: string; expiresAt: string };
}): Promise<MailMessage> {
  const image = logo && (await mailLogo(logo).catch(() => undefined));
  const pdf = await renderInvoicePdf(document);
  const { labels, letterhead, locale, practice, total } = receiptFacts(document);
  const { invoiceNumber, invoiceType } = document.result;
  const simplified = !printsAsFullInvoice(invoiceType);
  const sender = letterhead.tradingName ?? letterhead.legalName;
  const notice =
    privacy && !simplified
      ? invoicePrivacyNotice(
          document.invoiceLocale,
          (document.result.issuer ?? document.issuer).venueName,
          privacy,
        )
      : undefined;
  const divider = invoiceNumber.lastIndexOf("/");
  const filename = invoicePdfFileName(
    invoiceNumber.slice(0, divider),
    Number(invoiceNumber.slice(divider + 1)),
  );
  return {
    ...invoiceEmail(SERVER_THEME_DEFAULTS, {
      sender,
      locale,
      labels,
      invoiceNumber,
      invoiceType: invoiceType ?? "F2",
      total,
      practice: Boolean(practice),
      duplicate: document.duplicate === true,
      ...(orderUrl && { orderUrl }),
      ...(cancellation && { cancellation }),
      ...(notice && { notice }),
      ...(receipt && {
        receiptMessage: (amount: string) =>
          guestMessage(receipt, locale, { number: invoiceNumber, venue: sender, amount }),
      }),
      language: COUNTRY_PACKS.some(
        (pack) => pack.receiptLabels && Object.hasOwn(pack.receiptLabels, locale),
      )
        ? locale
        : FALLBACK_RECEIPT_LOCALE,
      ...(image && { logo: image.size }),
    }),
    attachments: [
      { filename, contentType: "application/pdf", content: pdf },
      ...(image ? [image.attachment] : []),
    ],
    ...(cloud && {
      staffNotice: {
        class: "invoice",
        displayName: letterhead.tradingName ?? letterhead.legalName,
        locale: ["ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"].includes(locale)
          ? "es-ES"
          : cloudEmailLocale(locale),
        ...cloud,
        facts: {
          invoiceNumber,
          ...(orderUrl && { orderUrl }),
          invoiceType: invoiceType ?? "F2",
          total,
          duplicate: document.duplicate === true,
          ...(notice !== undefined && privacy !== undefined && { privacy }),
        },
        pdf: {
          filename,
          bytes: pdf,
          ...(notice && { issuerName: letterhead.legalName }),
          ...(image && { logo: image.attachment.content }),
        },
      },
    }),
  };
}

export function invoiceOutcome(
  outcome: Exclude<MailSettlement, { status: "expired" }>,
): InvoiceDeliveryOutcome {
  if (outcome.status === "sent") return outcome;
  if (outcome.status === "rejected" && outcome.serverRefused) {
    return { status: "failed", failureCode: "transport_failed" };
  }
  return {
    status: "unknown",
    failureCode: outcome.failureCode === "email.test_timeout" ? "timeout" : "transport_failed",
  };
}
