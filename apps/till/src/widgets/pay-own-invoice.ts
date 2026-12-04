import { html, nothing, type TemplateResult } from "lit";
import { t } from "../i18n/t.js";
import type { PayItemsInvoice } from "../state/pay-for-items.js";
import { renderPayInvoiceLine, type PayInvoice } from "./pay-invoice-line.js";

export interface OwnReceiptView {
  ownReceipt: boolean | null;
  busy: boolean;
  invoiceChoiceOffered: boolean;
  savedInvoice: PayInvoice | null;
  ownInvoice: PayItemsInvoice | null;
}

export type OwnInvoiceEvent = "pay-own-choose-invoice" | "pay-own-receipt-instead";

/** The payer's line: their own choice once made, else the bill's. Receipt instead is always
 * offered, as for Pay for items: only the box knows whether this amount may take a receipt. */
function ownLine(view: OwnReceiptView): PayInvoice | null {
  if (view.ownInvoice !== null) return view.ownInvoice.line;
  return view.savedInvoice === null ? null : { ...view.savedInvoice, receiptAllowed: true };
}

/** Whether a part payer wants their own receipt; after Yes, the till's invoice line for that
 * receipt alone, its events raised as `pay-own-choose-invoice` and `pay-own-receipt-instead`. */
export function renderOwnReceiptChoice(
  view: OwnReceiptView,
  radio: (
    name: string,
    value: string,
    label: string,
    checked: boolean,
    pick: () => void,
  ) => TemplateResult,
  answer: (yes: boolean) => void,
  raise: (name: OwnInvoiceEvent) => void,
): TemplateResult {
  const key = view.savedInvoice === null ? "bill_pay.own_receipt" : "bill_pay.own_invoice";
  const answers = [
    { value: "yes", yes: true, label: t(`${key}_yes`) },
    { value: "no", yes: false, label: t(`${key}_no`) },
  ];
  const redirect = (name: OwnInvoiceEvent) => (event: Event) => {
    event.stopPropagation();
    raise(name);
  };
  const line = ownLine(view);
  return html`<fieldset class="choice" data-pay-own-receipt ?disabled=${view.busy}>
      <legend>${t(key)}<span class="required" aria-hidden="true">&#8288;*</span></legend>
      <div class="options">
        ${answers.map(({ value, yes, label }) =>
          radio("ownReceipt", value, label, view.ownReceipt === yes, () => answer(yes)),
        )}
      </div>
    </fieldset>
    ${
      view.ownReceipt === true
        ? html`<div
            data-pay-own-invoice
            @pay-choose-invoice=${redirect("pay-own-choose-invoice")}
            @pay-receipt-instead=${redirect("pay-own-receipt-instead")}
          >
            ${renderPayInvoiceLine(view.invoiceChoiceOffered || line !== null, view.busy, line, null)}
          </div>`
        : nothing
    }`;
}
