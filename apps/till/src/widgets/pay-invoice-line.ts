import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import { fill, t } from "../i18n/t.js";
import { receiptLanguageName } from "./receipt-language.js";

/** Where a saved full invoice goes; a printer the caller cannot name is null. `printerId` is the
 * named printer's id, where the caller knows it. */
export type PayInvoiceDelivery =
  | { by: "print"; printer: string | null; printerId?: string }
  | { by: "email"; address: string }
  | null;

export interface PayInvoice {
  name: string;
  delivery: PayInvoiceDelivery;
  /** False over the simplified-invoice limit, once the bill holds a payment other than an advance,
   * or before its balance is read. */
  receiptAllowed: boolean;
}

function deliveryText(delivery: Exclude<PayInvoiceDelivery, null>): string {
  if (delivery.by === "email")
    return fill(t("invoice.pay_emailed_to"), { address: delivery.address });
  return delivery.printer === null
    ? t("invoice.pay_printed_a4")
    : fill(t("invoice.pay_printed_on"), { printer: delivery.printer });
}

/** Pay's choices under its ways to pay; hidden, not removed, while busy, so focus can come back.
 * `receiptLanguage` is null while the venue offers one receipt language. */
export function renderPayInvoiceLine(
  offered: boolean,
  busy: boolean,
  invoice: PayInvoice | null,
  receiptLanguage: string | null,
  readOnly = false,
  choice: TemplateResult | typeof nothing = nothing,
  waiting = false,
) {
  if (receiptLanguage === null && !(readOnly ? invoice !== null : offered)) return nothing;
  return html`<till-pay-invoice-line
    data-pay-invoice
    ?hidden=${busy}
    .invoiceOffered=${offered}
    .readOnly=${readOnly}
    .invoice=${invoice}
    .receiptLanguage=${receiptLanguage}
    .choosing=${choice !== nothing}
    .waiting=${waiting}
    >${choice}</till-pay-invoice-line
  >`;
}

/**
 * Pay's invoice choice: "Full invoice instead" with none saved, else the saved one's line with
 * Change and, when allowed, "Receipt instead"; under the first, or in the saved one's box, the language
 * it prints in with Change. Raises `pay-choose-invoice`, `pay-receipt-instead` and
 * `pay-choose-receipt-language`.
 */
@customElement("till-pay-invoice-line")
export class TillPayInvoiceLine extends LitElement {
  static override shadowRootOptions = { ...LitElement.shadowRootOptions, delegatesFocus: true };

  static override styles = [
    baseStyles,
    css`
      :host {
        display: grid;
        font-size: var(--wt-font-size-md);
      }

      :host([hidden]) {
        display: none;
      }

      wt-button {
        --wt-action-text: var(--wt-color-primary-text);
        --wt-action-font-size: var(--wt-font-size-md);
        --wt-action-weight: var(--wt-font-weight-bold);
        --wt-action-border-color: transparent;
      }

      .link {
        justify-self: center;
        margin-block-start: var(--wt-space-1);
      }

      .line {
        display: grid;
        margin-block-start: var(--wt-space-3);
        padding: calc(var(--wt-space-1) * 1.5);
        padding-inline-start: calc(var(--wt-space-3) + var(--wt-space-1) / 2);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
        font-size: var(--wt-font-size-md);
      }

      .head {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
      }

      .language {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--wt-space-1);
        margin: 0;
        min-block-size: var(--wt-tap-min);
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-text-muted);
      }

      .line .language {
        justify-content: start;
        margin-block: calc(var(--wt-space-1) / -2);
      }

      .language-change {
        --wt-action-font-size: var(--wt-font-size-sm);
        --wt-button-padding-inline: 0;
        --wt-action-border: 0 solid transparent;
      }

      .text {
        flex: 1;
        margin: 0;
        min-inline-size: 0;
        overflow-wrap: anywhere;
        line-height: 1.35;
        color: var(--wt-color-text-muted);
      }

      .text b {
        color: var(--wt-color-text);
        font-weight: var(--wt-font-weight-bold);
      }

      /* Drawn 40 px high in the box; its 44 px tap area reaches into the box's padding. */
      .change {
        flex: none;
        margin-block: calc(var(--wt-space-1) / -2);
        --wt-button-padding-inline: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
        --wt-action-border: 0 solid transparent;
      }
    `,
  ];

  @property({ attribute: false }) invoice: PayInvoice | null = null;
  @property({ type: Boolean }) choosing = false;
  @property({ type: Boolean }) invoiceOffered = true;
  @property({ type: Boolean }) readOnly = false;
  /** Draws Change and Receipt instead greyed out; they still take a press and keep focus. */
  @property({ type: Boolean }) waiting = false;
  /** The language the receipt or invoice prints in; null hides its choice. */
  @property({ attribute: false }) receiptLanguage: string | null = null;

  /** Focus the language's Change; with none drawn, the line's first choice as `focus()` would. */
  focusReceiptLanguage(): void {
    (this.renderRoot.querySelector<HTMLElement>("[data-change-receipt-language]") ?? this).focus();
  }

  #raise(
    name: "pay-choose-invoice" | "pay-receipt-instead" | "pay-choose-receipt-language",
    event: Event,
  ) {
    event.stopPropagation();
    this.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true }));
  }

  #language(key: "invoice.pay_receipt_language" | "invoice.pay_invoice_language") {
    const language = this.receiptLanguage;
    if (language === null) return nothing;
    const words = fill(t(key), { language: receiptLanguageName(language, false) });
    if (this.readOnly) return html`<p class="language" data-pay-receipt-language>${words}</p>`;
    return html`<p class="language" data-pay-receipt-language>
      <span>${words}</span>
      <span>·</span>
      <wt-button
        class="language-change"
        data-change-receipt-language
        variant="ghost"
        align="start"
        aria-label=${`${t("invoice.pay_change")} · ${words}`}
        @click=${(event: Event) => this.#raise("pay-choose-receipt-language", event)}
        >${t("invoice.pay_change")}</wt-button
      >
    </p>`;
  }

  override render() {
    const invoice = this.invoice;
    if (invoice === null)
      return html`${
        this.invoiceOffered && !this.readOnly
          ? html`<wt-button
              class="link"
              data-full-invoice-instead
              variant="ghost"
              @click=${(event: Event) => this.#raise("pay-choose-invoice", event)}
              >${t("invoice.full_instead")}</wt-button
            >`
          : nothing
      }${this.#language("invoice.pay_receipt_language")}`;
    return html`<div class="line" data-pay-invoice-line>
        <div class="head">
          <p class="text" data-pay-invoice-text>
            <b>${t("invoice.full")}</b> ·
            ${invoice.name}${
              invoice.delivery === null || this.choosing
                ? nothing
                : html`<br /><span data-pay-invoice-delivery
                      >${deliveryText(invoice.delivery)}</span
                    >`
            }
          </p>
          ${
            this.readOnly
              ? nothing
              : html`<wt-button
                  class="change"
                  data-change-invoice
                  variant="ghost"
                  .unavailable=${this.waiting}
                  aria-label=${`${t("invoice.pay_change")} · ${t("invoice.full")} · ${invoice.name}`}
                  @click=${(event: Event) => this.#raise("pay-choose-invoice", event)}
                  >${t("invoice.pay_change")}</wt-button
                >`
          }
        </div>
        ${this.#language("invoice.pay_invoice_language")}
      </div>
      <slot></slot>
      ${
        invoice.receiptAllowed && !this.readOnly
          ? html`<wt-button
              class="link"
              data-receipt-instead
              variant="ghost"
              .unavailable=${this.waiting}
              @click=${(event: Event) => this.#raise("pay-receipt-instead", event)}
              >${t("invoice.choose_receipt")}</wt-button
            >`
          : nothing
      }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-pay-invoice-line": TillPayInvoiceLine;
  }
}
