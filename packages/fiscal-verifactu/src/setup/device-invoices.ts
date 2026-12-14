import { LitElement, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { readInvoiceEvidenceReport } from "@waitron/fiscal/src/invoice-evidence.js";
import { fiscalSetupLocale, type FiscalSetupLocale } from "./strings.js";

const deviceInvoicesWords = {
  en: {
    heading: "Invoices seen on this device",
    hint: "These are the last invoices this browser kept for this taxpayer and environment. The list may be incomplete.",
  },
  es: {
    heading: "Facturas vistas en este dispositivo",
    hint: "Son las últimas facturas que este navegador guardó para este contribuyente y entorno. La lista puede estar incompleta.",
  },
  "ca-ES": {
    heading: "Factures vistes en aquest dispositiu",
    hint: "Són les últimes factures que aquest navegador ha guardat per a aquest contribuent i entorn. La llista pot ser incompleta.",
  },
  "ca-ES-valencia": {
    heading: "Factures vistes en este dispositiu",
    hint: "Són les últimes factures que este navegador ha guardat per a este contribuent i entorn. La llista pot ser incompleta.",
  },
} satisfies Record<FiscalSetupLocale, { heading: string; hint: string }>;

export interface DeviceInvoicesScope {
  taxId: string;
  environment: "production" | "preproduction";
}

export function hasDeviceInvoices(scope: DeviceInvoicesScope): boolean {
  return (
    readInvoiceEvidenceReport({ taxpayerId: scope.taxId, environment: scope.environment }).length >
    0
  );
}

/** Drawn into the page's own tree, so the list takes the styles of the page that holds it. */
@customElement("vf-device-invoices")
export class DeviceInvoices extends LitElement {
  @property() locale = "en";
  @property() taxId = "";
  @property() environment: "production" | "preproduction" = "production";
  protected override createRenderRoot(): HTMLElement {
    return this;
  }
  override render() {
    const observations = readInvoiceEvidenceReport({
      taxpayerId: this.taxId,
      environment: this.environment,
    });
    if (observations.length === 0) return nothing;
    const words = deviceInvoicesWords[fiscalSetupLocale(this.locale)];
    return html`<section data-test="device-invoices" aria-label=${words.heading}>
      <h4>${words.heading}</h4>
      <p>${words.hint}</p>
      <dl>
        ${observations.map(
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
