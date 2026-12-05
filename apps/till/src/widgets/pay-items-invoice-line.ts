import { html, nothing, type TemplateResult } from "lit";
import { fill, t } from "../i18n/t.js";
import type { PayItemsInvoice } from "../state/pay-for-items.js";
import { renderPayInvoiceLine, type PayInvoice } from "./pay-invoice-line.js";

/** The till's invoice line for one payment's own choice, in `[data-pay-items-invoice]` or
 * `[data-pay-own-invoice]`: its Change or Full invoice instead and its Receipt instead are raised as
 * `pay-<kind>-choose-invoice` and `pay-<kind>-receipt-instead`, never as the bill's own events. */
export function ownChoiceLine<K extends "items" | "own">(
  kind: K,
  raise: (name: `pay-${K}-choose-invoice` | `pay-${K}-receipt-instead`) => void,
  line: TemplateResult | typeof nothing,
): TemplateResult {
  const redirect = (name: Parameters<typeof raise>[0]) => (event: Event) => {
    event.stopPropagation();
    raise(name);
  };
  return html`<div
    ?data-pay-items-invoice=${kind === "items"}
    ?data-pay-own-invoice=${kind === "own"}
    @pay-choose-invoice=${redirect(`pay-${kind}-choose-invoice`)}
    @pay-receipt-instead=${redirect(`pay-${kind}-receipt-instead`)}
  >
    ${line}
  </div>`;
}

export interface PayInvoiceChoiceView {
  invoiceChoiceOffered: boolean;
  busy: boolean;
  invoice: PayInvoice | null;
  receiptLanguage: string | null;
  itemsInvoice: PayItemsInvoice | null;
  billName: string;
}

/** Pay's invoice choice. Pay for items puts the items on a bill of their own, printed in this bill's
 * language: where the box starts them as the bill's full invoice it offers that choice for this
 * payment alone, raised as `pay-items-choose-invoice` and `pay-items-receipt-instead`; from any
 * other bill the items get a receipt. `items` is false once every item is picked, which is the whole bill, paid
 * with the bill's own invoice. */
export function renderPayInvoiceChoice(
  items: boolean,
  view: PayInvoiceChoiceView,
  pickedCount: number,
  warning: TemplateResult | typeof nothing,
  raise: (name: "pay-items-choose-invoice" | "pay-items-receipt-instead") => void,
) {
  const { busy, receiptLanguage } = view;
  if (!items)
    return renderPayInvoiceLine(view.invoiceChoiceOffered, busy, view.invoice, receiptLanguage);
  const own = view.itemsInvoice;
  if (own !== null)
    return html`${warning}
    ${ownChoiceLine("items", raise, renderPayInvoiceLine(true, busy, own.line, receiptLanguage))}`;
  const language = renderPayInvoiceLine(false, busy, null, receiptLanguage);
  const notice =
    warning !== nothing
      ? warning
      : html`<p data-pay-items-receipt>
          ${t(pickedCount === 1 ? "bill_pay.items_own_receipt_one" : "bill_pay.items_own_receipt")}
          ${view.billName ? fill(t("bill_pay.items_rest_stays"), { bill: view.billName }) : nothing}
        </p>`;
  return html`${notice} ${language}`;
}
