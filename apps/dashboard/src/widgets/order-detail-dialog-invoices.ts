import {
  countryNameFor,
  recipientIdentifierLabel,
  shownRecipientAddress,
} from "@waitron/country-packs";
import { formatMoney } from "@waitron/shared";
import { html, nothing } from "lit";
import type { OrderDetailDto, OrderInvoiceReferenceDto } from "../api/orders-api.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { invoicePreviewAddress } from "../navigation.js";

export function invoiceNumber(invoice: OrderInvoiceReferenceDto, canInspect: boolean) {
  const { number, issueDay, saleId } = invoice;
  return canInspect
    ? html`<a href=${invoicePreviewAddress(issueDay, issueDay, saleId)}>${number}</a>`
    : number;
}

/** The name the server's `invoicePdfFileName` gives the file (`apps/server/src/orders-invoice-pdf.ts`). */
export function pdfFileName(invoiceNumber: string): string {
  const cut = invoiceNumber.lastIndexOf("/");
  const series = invoiceNumber.slice(0, cut).replace(/[^A-Za-z0-9_.-]/g, "_");
  return `${series}-${invoiceNumber.slice(cut + 1)}.pdf`;
}

export const invoiceLines = (
  detail: OrderDetailDto,
  date: (at: string) => string,
  canInspect: boolean,
) =>
  [...(detail.advanceInvoices ?? []), ...detail.invoices].map(
    (invoice) =>
      html`<li>
        ${invoice.kind === "corrective" ? t(`orders.detail.${invoice.cancellation ? "cancellation" : "corrective"}_${invoice.invoiceType === "R5" ? "receipt" : "invoice"}`) : invoice.kind === "replacement" ? t(`orders.detail.replacement_${invoice.invoiceType === "R5" ? "receipt" : "invoice"}`) : invoice.invoiceType === "F1" ? t("orders.invoice_full") : t("orders.print_document.receipt")}
        ${invoiceNumber(invoice, canInspect)} · ${date(invoice.issuedAt)} ·
        ${formatMoney(invoice.total, currentLocale())}${invoice.closedByBox ? html` · ${t("orders.detail.closed_by_box")}` : invoice.rungBy === null ? nothing : html` · ${fill("orders.detail.rung_by", { name: invoice.rungBy })}`}${
          invoice.invoiceType === "F1" && invoice.taxpayerDomicile !== undefined
            ? html`<div>${t("orders.detail.issuer_address")}: ${invoice.taxpayerDomicile}</div>`
            : nothing
        }${
          invoice.recipient === undefined
            ? nothing
            : html`<div>
                  ${t("orders.detail.customer")}: ${invoice.recipient.legalName} ·
                  ${invoice.recipient.identifierType && invoice.recipient.identifierType !== "tax-number" ? `${recipientIdentifierLabel(invoice.recipient.identifierType, currentLocale())}: ` : nothing}${invoice.recipient.taxId}
                </div>
                <div>
                  ${shownRecipientAddress(invoice.recipient.address, invoice.recipient.countryCode)}
                </div>
                <div>${countryNameFor(invoice.recipient.countryCode, currentLocale())}</div>`
        }${invoice.undelivered ? html`<div>${t("orders.detail.delivery_failed")}</div>` : nothing}
      </li>`,
  );
