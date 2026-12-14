import { LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import type { InvoiceEvidence } from "@waitron/fiscal/src/invoice-evidence.js";
import { deviceInvoicesWords } from "./device-invoices-words.js";
import { fiscalSetupLocale } from "./strings.js";

/** Draws the invoices it is given; it reads no storage itself. */
@customElement("vf-device-invoices")
export class DeviceInvoices extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        overflow-wrap: anywhere;
      }
      dl {
        display: grid;
        gap: var(--wt-space-2);
        margin-block: var(--wt-space-3);
      }
      dd {
        margin: 0;
      }
      dt {
        color: var(--wt-color-text-muted);
      }
    `,
  ];
  @property() locale = "en";
  @property({ attribute: false }) observations: readonly InvoiceEvidence[] = [];
  override render() {
    const words = deviceInvoicesWords[fiscalSetupLocale(this.locale)];
    return html`<section data-test="device-invoices" aria-label=${words.heading}>
      <h4>${words.heading}</h4>
      <p>${words.hint}</p>
      <dl>
        ${this.observations.map(
          (observation) =>
            html`<dt>${observation.invoiceNumber}</dt>
              <dd>${observation.issuedDate}<br />${observation.recordEvidence}</dd>`,
        )}
      </dl>
    </section>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "vf-device-invoices": DeviceInvoices;
  }
}
