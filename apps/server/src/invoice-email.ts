import { guestMessage } from "@waitron/venue-service";
import { COUNTRY_PACKS, FALLBACK_RECEIPT_LOCALE } from "@waitron/country-packs";
import { mailLogo, type MailLogo } from "./mail-brand.js";
import { mailWords } from "./i18n/mail-words.js";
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
import { moneySpacing } from "./receipt-money.js";
import { type CollectionCancellation, formatMoney, saleId as brandSaleId } from "@waitron/shared";
import { INVOICE_EMAIL_NOTICE_WORDS } from "./i18n/invoice-email-notice.js";
import { renderEmail } from "@waitron/ui-core/email";
import { SERVER_THEME_DEFAULTS } from "./theme-defaults.js";
import { cancellationOpening, invoiceOrderLabel } from "./i18n/invoice-email-message.js";

export interface InvoiceEmailPrivacy {
  privacyNoticeUrl: string | null;
  privacyEmail: string | null;
  /** The sale has a filed tax record, which the box sends to the tax authority. */
  taxRecord: boolean;
}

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

function privacyNotice(document: ReceiptDocumentInput, privacy: InvoiceEmailPrivacy | undefined) {
  const { invoiceType } = document.result;
  if (privacy === undefined || !printsAsFullInvoice(invoiceType)) return undefined;
  const contacts = [privacy.privacyEmail, privacy.privacyNoticeUrl].filter(
    (contact): contact is string => contact !== null,
  );
  if (contacts.length === 0) return undefined;
  const locale = document.invoiceLocale;
  const language =
    locale === "ca-ES" || locale === "ca-ES-valencia"
      ? locale
      : locale.split("-")[0] === "en"
        ? "en"
        : "es";
  const words = mailWords(INVOICE_EMAIL_NOTICE_WORDS, language);
  const venue = (document.result.issuer ?? document.issuer).venueName;
  const [before, after] = words.contact.split("{contacts}");
  return {
    noticeLanguage: language,
    notice: [
      (privacy.taxRecord ? words.purposeWithRecord : words.purpose).replace("{venue}", () => venue),
      "\n",
      words.addressSearch,
      "\n",
      before!,
      ...contacts.flatMap((label, index) => [
        ...(index ? [", "] : []),
        {
          label,
          url:
            label === privacy.privacyEmail
              ? "mailto:" + encodeURIComponent(label).replace("%40", "@")
              : label,
        },
      ]),
      after!,
    ],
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
  const title =
    invoiceType === "R1" || invoiceType === "R4" || invoiceType === "R5"
      ? labels.correctiveInvoice
      : simplified
        ? labels.simplifiedInvoice
        : labels.invoice;
  const caption = `${title} ${invoiceNumber}`;
  const amount = moneySpacing(formatMoney(total, locale), locale);
  const sender = letterhead.tradingName ?? letterhead.legalName;
  const body =
    (invoiceType ?? "F2") === "F2" &&
    receipt &&
    guestMessage(receipt, locale, { number: invoiceNumber, venue: sender, amount });
  const notice = privacyNotice(document, privacy);
  const divider = invoiceNumber.lastIndexOf("/");
  const filename = invoicePdfFileName(
    invoiceNumber.slice(0, divider),
    Number(invoiceNumber.slice(divider + 1)),
  );
  const badge = [
    ...(practice ? [labels.practice] : []),
    ...(document.duplicate === true ? [labels.duplicate] : []),
  ].join(" · ");
  return {
    subject: badge ? caption + " · " + badge : caption,
    ...renderEmail(SERVER_THEME_DEFAULTS, {
      language: COUNTRY_PACKS.some(
        (pack) => pack.receiptLabels && Object.hasOwn(pack.receiptLabels, locale),
      )
        ? locale
        : FALLBACK_RECEIPT_LOCALE,
      ...(image && { logo: image.size }),
      sender,
      title: caption,
      ...(cancellation && {
        opening: cancellationOpening(
          locale,
          cancellation.number,
          moneySpacing(formatMoney(cancellation.amount, locale), locale),
        ),
      }),
      ...(body && { body }),
      highlight: { label: labels.taxTotalColumn, value: amount },
      ...(badge && { badge }),
      ...(orderUrl && { action: { label: invoiceOrderLabel(locale), url: orderUrl } }),
      ...notice,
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
