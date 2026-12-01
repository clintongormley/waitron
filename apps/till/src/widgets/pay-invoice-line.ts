import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import { fill, t } from "../i18n/t.js";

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

/** Pay's choice under its ways to pay; hidden, not removed, while busy, so focus can come back. */
export function renderPayInvoiceLine(offered: boolean, busy: boolean, invoice: PayInvoice | null) {
  if (!offered) return nothing;
  return html`<till-pay-invoice-line
    data-pay-invoice
    ?hidden=${busy}
    .invoice=${invoice}
  ></till-pay-invoice-line>`;
}

/**
 * Pay's invoice choice: "Full invoice instead" with none saved, else the saved one's line with
 * Change and, when allowed, "Receipt instead". Raises `pay-choose-invoice` and `pay-receipt-instead`.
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
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        margin-block-start: var(--wt-space-3);
        padding: calc(var(--wt-space-1) * 1.5);
        padding-inline-start: calc(var(--wt-space-3) + var(--wt-space-1) / 2);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
        font-size: var(--wt-font-size-md);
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

  #raise(name: "pay-choose-invoice" | "pay-receipt-instead", event: Event) {
    event.stopPropagation();
    this.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true }));
  }

  override render() {
    const invoice = this.invoice;
    if (invoice === null)
      return html`<wt-button
        class="link"
        data-full-invoice-instead
        variant="ghost"
        @click=${(event: Event) => this.#raise("pay-choose-invoice", event)}
        >${t("invoice.full_instead")}</wt-button
      >`;
    return html`<div class="line" data-pay-invoice-line>
        <p class="text" data-pay-invoice-text>
          <b>${t("invoice.full")}</b> ·
          ${invoice.name}${
            invoice.delivery === null
              ? nothing
              : html`<br /><span data-pay-invoice-delivery>${deliveryText(invoice.delivery)}</span>`
          }
        </p>
        <wt-button
          class="change"
          data-change-invoice
          variant="ghost"
          @click=${(event: Event) => this.#raise("pay-choose-invoice", event)}
          >${t("invoice.pay_change")}</wt-button
        >
      </div>
      ${
        invoice.receiptAllowed
          ? html`<wt-button
              class="link"
              data-receipt-instead
              variant="ghost"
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
