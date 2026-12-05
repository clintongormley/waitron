import { html, nothing, type TemplateResult } from "lit";
import { compareDecimal, decimal } from "@waitron/shared";
import { t } from "../i18n/t.js";
import type { PayItemsInvoice } from "../state/pay-for-items.js";
import { renderPayInvoiceLine, type PayInvoice } from "./pay-invoice-line.js";
import { ownChoiceLine } from "./pay-items-invoice-line.js";

export interface OwnReceiptView {
  busy: boolean;
  invoiceChoiceOffered: boolean;
  savedInvoice: PayInvoice | null;
  ownInvoice: PayItemsInvoice | null;
  simplifiedLimit: string | null;
}

/** The question's answer, the payment's amount, and the language its line names (null for none:
 * in the usual Pay window the payer's line takes the bill's place, language and all). `switched`
 * is an answer given on An amount's Part payment | Separate receipt choice, which leaves only the
 * payer's line to draw. */
export interface OwnReceiptAnswer {
  answer: boolean | null;
  applied: string;
  receiptLanguage: string | null;
  switched: boolean;
}

export type OwnInvoiceEvent = "pay-own-choose-invoice" | "pay-own-receipt-instead";

/** The box refuses a payer's own receipt naming no customer over the simplified-invoice limit. */
function receiptAllowed(view: OwnReceiptView, applied: string): boolean {
  const limit = view.simplifiedLimit;
  return limit === null || compareDecimal(decimal(applied), decimal(limit)) <= 0;
}

/** The payer's choice as Pay shows and sends it for a payment of `applied`: a held receipt gives way
 * to the bill's own choice over the simplified-invoice limit, where the box refuses it. */
export function ownInvoiceAt(view: OwnReceiptView, applied: string): PayItemsInvoice | null {
  const own = view.ownInvoice;
  return own?.overLimit === undefined || receiptAllowed(view, applied) ? own : own.overLimit;
}

/** Whether a payer's own receipt can lead to a full invoice for a payment of `applied`. */
export function ownMayBeInvoice(view: OwnReceiptView, applied: string): boolean {
  const own = ownInvoiceAt(view, applied);
  return (
    view.savedInvoice !== null || (own !== null && (view.invoiceChoiceOffered || own.line !== null))
  );
}

/** Whether a part payer wants their own receipt; after Yes, inside the question, the till's invoice
 * line for that receipt alone (only that line after An amount's choice). */
export function renderOwnReceiptChoice(
  view: OwnReceiptView,
  asked: OwnReceiptAnswer,
  radio: (
    name: string,
    value: string,
    label: string,
    checked: boolean,
    pick: () => void,
  ) => TemplateResult,
  answer: (yes: boolean) => void,
  raise: (name: OwnInvoiceEvent, receiptAllowed: boolean) => void,
): TemplateResult | typeof nothing {
  const allowed = receiptAllowed(view, asked.applied);
  const ownInvoice = ownInvoiceAt(view, asked.applied);
  const own = ownInvoice?.line ?? null;
  const line = own === null || allowed ? own : { ...own, receiptAllowed: false };
  const offered = ownInvoice !== null && (view.invoiceChoiceOffered || line !== null);
  const ownLine =
    asked.answer === true && ownInvoice !== null
      ? ownChoiceLine(
          "own",
          (name) => raise(name, allowed),
          renderPayInvoiceLine(offered, view.busy, line, asked.receiptLanguage),
        )
      : nothing;
  if (asked.switched) return ownLine;
  // Yes may lead to either; both answers name the final document the bill is set for.
  const asks = ownMayBeInvoice(view, asked.applied)
    ? "bill_pay.own_invoice"
    : "bill_pay.own_receipt";
  const final = view.savedInvoice === null ? "bill_pay.own_receipt" : "bill_pay.own_invoice";
  const answers = [
    {
      value: "yes",
      yes: true,
      label: t(asks === final ? `${asks}_yes` : "bill_pay.own_invoice_yes_final_receipt"),
    },
    { value: "no", yes: false, label: t(`${final}_no`) },
  ];
  return html`<fieldset class="choice" data-pay-own-receipt ?disabled=${view.busy}>
    <legend>${t(asks)}<span class="required" aria-hidden="true">&#8288;*</span></legend>
    <div class="options">
      ${answers.map(({ value, yes, label }) =>
        radio("ownReceipt", value, label, asked.answer === yes, () => answer(yes)),
      )}
    </div>
    ${ownLine}
  </fieldset>`;
}
