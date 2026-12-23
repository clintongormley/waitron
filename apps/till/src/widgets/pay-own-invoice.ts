import { html, nothing, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import type { WtSegmentedControl } from "@waitron/ui";
import "@waitron/ui/src/components/wt-segmented-control.js";
import { compareDecimal, decimal } from "@waitron/shared";
import { t } from "../i18n/t.js";
import type { PayItemsInvoice } from "../state/pay-for-items.js";
import { renderPayInvoiceLine, type PayInvoice } from "./pay-invoice-line.js";
import { ownChoiceLine } from "./pay-items-invoice-line.js";

export interface OwnReceiptView {
  delivery?: {
    render(): TemplateResult | typeof nothing;
    invoiceChoice(): TemplateResult | typeof nothing;
  };
  busy: boolean;
  invoiceChoiceOffered: boolean;
  savedInvoice: PayInvoice | null;
  ownInvoice: PayItemsInvoice | null;
  simplifiedLimit: string | null;
}

/** The question's answer, the payment's amount, and the language its line names (null for none:
 * in the usual Pay window the payer's line takes the bill's place, language and all). `switched`
 * is an answer given on An amount, so Pay draws only the payer's line. */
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

export function separateDocumentLabel(
  savedInvoice: PayInvoice | null,
  ownInvoice: PayItemsInvoice | null,
): string {
  const invoice = ownInvoice === null ? savedInvoice : ownInvoice.line;
  return t(
    invoice === null ? "bill_pay.amount_separate_receipt" : "bill_pay.amount_separate_invoice",
  );
}

export function renderOwnReceiptChoice(
  view: OwnReceiptView,
  asked: OwnReceiptAnswer,
  answer: (separate: boolean) => boolean,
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
          renderPayInvoiceLine(
            offered,
            view.busy,
            line,
            asked.receiptLanguage,
            false,
            view.delivery?.invoiceChoice(),
          ),
        )
      : nothing;
  const delivery = asked.answer ? view.delivery?.render() : nothing;
  if (asked.switched) return html`${delivery}${ownLine}`;
  const label = t("bill_pay.receipt_for_amount");
  const selected = asked.answer ? "separate" : "part";
  return html`<div class="choice" data-pay-own-receipt>
    <wt-segmented-control
      name="ownReceipt"
      hide-label
      equal-width
      .label=${label}
      .options=${[
        { value: "part", label: t("bill_pay.amount_part_payment") },
        {
          value: "separate",
          label: separateDocumentLabel(view.savedInvoice, ownInvoice),
        },
      ]}
      .value=${live(selected)}
      .disabled=${view.busy}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        if (!answer(event.detail.value === "separate"))
          (event.currentTarget as WtSegmentedControl).value = selected;
      }}
    ></wt-segmented-control>
    ${delivery}${ownLine}
  </div>`;
}
