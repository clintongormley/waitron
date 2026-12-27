import { html, nothing } from "lit";
import { guard } from "lit/directives/guard.js";
import "@waitron/ui/src/components/wt-invoice-email-dialog.js";
import type { InvoiceDeliveryStatus } from "../api/invoice-delivery-api.js";
import { codeMessage } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import { deliversAsFullInvoice } from "../screens/ticket-delivery.js";
import type { PaidBillClose } from "../state/close-paid-bill.js";
import type { TillSaleResult } from "../api/payments-api.js";
import { closeWord } from "./order-foot.js";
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

type CloseEmailStep = NonNullable<ReturnType<PaidBillClose["emailStep"]>>;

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

/** With `closing`, the window's button also closes the bill, and answers `closing`, not `owner`. */
export function renderInvoiceEmailDialog(
  owner: HTMLElement,
  copy: boolean,
  busy: boolean,
  refusal?: InvoiceEmailRefusal,
  note?: string,
  closing?: CloseEmailStep,
) {
  return html`<wt-invoice-email-dialog
    ${trackDialog()}
    open
    ?stack-on-phone=${closing !== undefined}
    .busy=${busy}
    .recipient=${closing?.address}
    .labels=${{
      heading: t(copy ? "invoice.email_copy" : "invoice.email_send"),
      address: t("invoice.email"),
      ...(note ? { note } : {}),
      invalid: t("invoice.email_invalid"),
      send: t(closing ? closeWord("email", closing.full, closing.correction) : "action.send"),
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
    .send=${
      closing?.send ??
      ((recipient: string) =>
        owner.dispatchEvent(
          new CustomEvent<InvoiceEmailSendDetail>("invoice-email-send", {
            detail: { recipient },
            bubbles: true,
            composed: true,
          }),
        ))
    }
    @wt-invoice-email-cancel=${(event: Event) => {
      event.stopPropagation();
      if (closing) closing.cancel();
      else
        owner.dispatchEvent(
          new CustomEvent("invoice-email-cancel", { bubbles: true, composed: true }),
        );
    }}
  ></wt-invoice-email-dialog>`;
}

/** The email window a paid bill's email button opens, or nothing without a step. */
export const renderCloseEmailDialog = (owner: HTMLElement, step: CloseEmailStep | null) =>
  step ? renderInvoiceEmailDialog(owner, false, step.busy, step.refusal, undefined, step) : nothing;
