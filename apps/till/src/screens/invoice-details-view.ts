import { html } from "lit";
import "../widgets/invoice-details-screen.js";
import type { TillInvoiceDetailsScreen } from "../widgets/invoice-details-screen.js";
import type { InvoiceRecipientDetail } from "../widgets/invoice-details-host.js";
import { codeMessage } from "../i18n/codes.js";
import { t } from "../i18n/t.js";

type Inputs = Pick<
  TillInvoiceDetailsScreen,
  | "backLabel"
  | "billName"
  | "panelInset"
  | "deliveryOptions"
  | "savedDelivery"
  | "staged"
  | "savedRecipient"
  | "rememberedAddress"
  | "lookupAddress"
  | "refusal"
  | "refusalField"
  | "offerSimplified"
>;

export interface InvoiceDetailsView extends Inputs {
  simplified(screen: TillInvoiceDetailsScreen): void;
  edited(field: string): void;
  confirmed(detail: InvoiceRecipientDetail, screen: TillInvoiceDetailsScreen): void;
  left(): void;
}

/** The full invoice's screen as the till opens it. */
export function renderInvoiceDetails(view: InvoiceDetailsView) {
  const screen = (event: Event) => event.currentTarget as TillInvoiceDetailsScreen;
  return html`<till-invoice-details-screen
    .backLabel=${view.backLabel}
    .billName=${view.billName}
    .panelInset=${view.panelInset}
    .deliveryOptions=${view.deliveryOptions}
    .savedDelivery=${view.savedDelivery}
    .staged=${view.staged}
    .savedRecipient=${view.savedRecipient}
    .rememberedAddress=${view.rememberedAddress}
    .lookupAddress=${view.lookupAddress}
    .refusal=${view.refusal}
    .refusalField=${view.refusalField}
    .offerSimplified=${view.offerSimplified}
    @invoice-recipient-simplified=${(event: Event) => view.simplified(screen(event))}
    @invoice-recipient-edit=${(event: CustomEvent<{ field: string }>) =>
      view.edited(event.detail.field)}
    @invoice-recipient-confirm=${(event: CustomEvent<InvoiceRecipientDetail>) =>
      view.confirmed(event.detail, screen(event))}
    @invoice-recipient-cancel=${() => view.left()}
  ></till-invoice-details-screen>`;
}

const RECIPIENT_FIELDS = [
  "taxId",
  "identifierType",
  "identifierCountryCode",
  "legalName",
  "address",
];

/** What a refused save says, and the field it is shown under ("" for the message above the foot). */
export function invoiceRefusalOf(error: unknown): {
  code: unknown;
  message: string;
  field: string;
} {
  const { code, field } = (error ?? {}) as { code?: unknown; field?: unknown };
  if (code === "invoice_delivery.printer_invalid")
    return { code, message: t("invoice.delivery_printer_changed"), field: "printer" };
  if (code === "management.request_invalid" && field === "delivery.recipient")
    return { code, message: t("invoice.email_invalid"), field: "email" };
  return {
    code,
    message: codeMessage(typeof code === "string" ? code : "server.internal"),
    field:
      code === "invoice.recipient_invalid" &&
      typeof field === "string" &&
      RECIPIENT_FIELDS.includes(field)
        ? field
        : "",
  };
}
