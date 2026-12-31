import { html } from "lit";
import type { TillApi } from "../api/client.js";
import type { InvoiceDeliveryOptions } from "../api/invoice-delivery-api.js";
import { limited, pause } from "../state/draft-sync.js";
import "../widgets/invoice-details-screen.js";
import type {
  InvoiceRecipientDetail,
  TillInvoiceDetailsScreen,
} from "../widgets/invoice-details-screen.js";
import { RECIPIENT_REFUSAL_FIELDS } from "@waitron/ui/src/components/wt-invoice-recipient-fields.js";
import { invoiceDeliveryRefusalOf } from "./ticket-delivery.js";
import { codeMessage } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import { ABOUT_REFUNDS } from "../state/customer-change-words.js";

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
  | "deviceId"
>;

export interface InvoiceDetailsView
  extends
    Inputs,
    Partial<
      Pick<
        TillInvoiceDetailsScreen,
        "refreshing" | "saveLabel" | "deliveryOnPay" | "overPay" | "openedChanged"
      >
    > {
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
    .deliveryOnPay=${view.deliveryOnPay ?? false}
    .overPay=${view.overPay ?? false}
    .deliveryOptions=${view.deliveryOptions}
    .savedDelivery=${view.savedDelivery}
    .staged=${view.staged}
    .savedRecipient=${view.savedRecipient}
    .openedChanged=${view.openedChanged ?? false}
    .rememberedAddress=${view.rememberedAddress}
    .lookupAddress=${view.lookupAddress}
    .refusal=${view.refusal}
    .refusalField=${view.refusalField}
    .offerSimplified=${view.offerSimplified}
    .refreshing=${view.refreshing ?? false}
    .saveLabel=${view.saveLabel ?? ""}
    .deviceId=${view.deviceId}
    @invoice-recipient-simplified=${(event: Event) => view.simplified(screen(event))}
    @invoice-recipient-edit=${(event: CustomEvent<{ field: string }>) =>
      view.edited(event.detail.field)}
    @invoice-recipient-confirm=${(event: CustomEvent<InvoiceRecipientDetail>) =>
      view.confirmed(event.detail, screen(event))}
    @invoice-recipient-cancel=${() => view.left()}
  ></till-invoice-details-screen>`;
}

/** How long the full-invoice screen waits for the delivery options before opening without them. */
const OPTIONS_LIMIT_MS = 5_000;

/** The delivery options for order `orderId`; null when the read fails or outlasts
 * {@link OPTIONS_LIMIT_MS}. */
export async function readInvoiceDeliveryOptions(
  api: TillApi,
  orderId: string,
  bookingFailure?: (error: unknown) => void,
): Promise<InvoiceDeliveryOptions | null> {
  const limit = limited(OPTIONS_LIMIT_MS);
  try {
    return await Promise.race([
      api.getInvoiceDeliveryOptions(orderId, {
        signal: limit.signal,
        ...(bookingFailure && { bookingRefund: true }),
      }),
      pause(limit.signal).then(() => {
        throw limit.signal.reason;
      }),
    ]);
  } catch (error) {
    bookingFailure?.(error);
    return null;
  } finally {
    limit.done();
  }
}

const REASONED = new Set<string | undefined>([
  "sale.reissue_not_admitted",
  "fiscal.credit_not_admitted",
]);

/** What a refused save says, and the field it is shown under ("" for the message above the foot). */
export function invoiceRefusalOf(error: unknown): {
  code?: string;
  message: string;
  field: string;
} {
  const { code, field } = invoiceDeliveryRefusalOf(error);
  if (code === "invoice_delivery.printer_invalid")
    return { code, message: t("invoice.delivery_printer_changed"), field: "printer" };
  if (code === "management.request_invalid" && field === "delivery.recipient")
    return { code, message: t("invoice.email_invalid"), field: "email" };
  const { reason } = (error ?? {}) as { reason?: unknown };
  return {
    code,
    message: codeMessage(
      code === undefined || ABOUT_REFUNDS.test(code) ? "server.internal" : code,
      undefined,
      REASONED.has(code) ? { reason } : {},
    ),
    field:
      code === "invoice.recipient_invalid" &&
      field !== undefined &&
      RECIPIENT_REFUSAL_FIELDS.includes(field)
        ? field
        : "",
  };
}
