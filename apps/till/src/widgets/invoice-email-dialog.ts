import { html, nothing } from "lit";
import { guard } from "lit/directives/guard.js";
import "@waitron/ui/src/components/wt-invoice-email-dialog.js";
import type { InvoiceDeliveryStatus } from "../api/invoice-delivery-api.js";
import { codeMessage } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import { deliversAsFullInvoice } from "../screens/ticket-delivery.js";
import type { TillSaleResult } from "../api/payments-api.js";
import { trackDialog } from "./track-dialog.js";

export interface InvoiceEmailSendDetail {
  recipient: string;
}

export interface InvoiceEmailRefusal {
  code?: string;
  field?: string;
  /** The till's own words for the refusal, in place of its code's. */
  text?: string;
}

interface InvoiceEmailDialogOwner extends HTMLElement {
  result: TillSaleResult | undefined;
  emailOpen: boolean;
  canPrintReceipt: boolean;
  deliveries?: InvoiceDeliveryStatus | null;
  deliveryBusy: boolean;
  emailRefusal?: InvoiceEmailRefusal;
}

export function renderOpenInvoiceEmailDialog(
  owner: InvoiceEmailDialogOwner,
  offered = owner.canPrintReceipt,
) {
  if (!owner.emailOpen || !offered) return nothing;
  return renderInvoiceEmailDialog(
    owner,
    owner.deliveries?.actions.email?.designation === "duplicate",
    owner.deliveryBusy,
    owner.emailRefusal,
    owner.deliveries?.actions.email?.designation === "original" &&
      !deliversAsFullInvoice(owner.result)
      ? t("invoice.email_note")
      : undefined,
  );
}

export function renderInvoiceEmailDialog(
  owner: HTMLElement,
  copy: boolean,
  busy: boolean,
  refusal?: InvoiceEmailRefusal,
  note?: string,
) {
  const emit = (name: string, detail?: InvoiceEmailSendDetail) =>
    owner.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  return emailDialog({
    heading: t(copy ? "invoice.email_copy" : "invoice.email_send"),
    button: t("action.send"),
    note,
    busy,
    refusal,
    send: (recipient) => emit("invoice-email-send", { recipient }),
    cancel: () => emit("invoice-email-cancel"),
  });
}

interface EmailStep {
  busy: boolean;
  refusal?: InvoiceEmailRefusal | undefined;
  send(recipient: string): unknown;
  cancel(): unknown;
}

/** The email window whose button also closes the bill (`PaidBillClose.emailStep`). */
export function renderCloseEmailDialog(step: EmailStep | null) {
  if (step === null) return nothing;
  return emailDialog({
    ...step,
    heading: t("invoice.email_send"),
    button: t("close_paid.email"),
  });
}

function emailDialog(
  step: EmailStep & { heading: string; button: string; note?: string | undefined },
) {
  const { note, refusal } = step;
  return html`<wt-invoice-email-dialog
    ${trackDialog()}
    open
    .busy=${step.busy}
    .labels=${{
      heading: step.heading,
      address: t("invoice.email"),
      ...(note ? { note } : {}),
      invalid: t("invoice.email_invalid"),
      send: step.button,
      cancel: t("action.cancel"),
    }}
    .refusal=${guard([refusal], () =>
      refusal?.field === "recipient"
        ? { recipient: true }
        : refusal && {
            get message() {
              if (refusal.text !== undefined) return refusal.text;
              return refusal.code === undefined
                ? t("invoice.delivery_error")
                : codeMessage(refusal.code);
            },
            clearOnEdit: refusal.field !== undefined,
          },
    )}
    .send=${step.send}
    @wt-invoice-email-cancel=${(event: Event) => {
      event.stopPropagation();
      step.cancel();
    }}
  ></wt-invoice-email-dialog>`;
}
