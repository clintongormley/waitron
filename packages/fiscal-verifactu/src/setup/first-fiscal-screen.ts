import "./recovery-hour.js";
import "./first-hour.js";
import { LitElement, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { InitialSetupActions, SetupContribution } from "@waitron/module/src/setup-contract.js";
import type { FirstSetupHour } from "./first-hour.js";
import { fiscalSetupLocale } from "./strings.js";
import { agencyTestRefusal } from "../dashboard/agency-test.js";
import { readInvoiceEvidenceReport } from "@waitron/fiscal/src/invoice-evidence.js";
import "./device-invoices.js";

type Context = FirstSetupHour["context"];

@customElement("vf-first-fiscal-screen")
export class FirstFiscalScreen extends LitElement {
  @property({ attribute: false }) context!: Context;
  @property({ attribute: false }) api!: InitialSetupActions;
  @property({ attribute: "lang" }) locale = "en";
  override render() {
    return html`<vf-first-setup-hour
      .context=${this.context}
      .api=${this.api}
      .locale=${fiscalSetupLocale(this.locale)}
    ></vf-first-setup-hour>`;
  }
}
export const FISCAL_SETUP: SetupContribution = {
  module: "fiscal-verifactu",
  createRecovery(context) {
    const element = document.createElement("vf-recovery-hour");
    element.context = context;
    element.locale = context.locale;
    return element;
  },
  createRecoveryEvidence({ locale, taxId, environment }) {
    const observations = readInvoiceEvidenceReport({ taxpayerId: taxId, environment });
    if (observations.length === 0) return null;
    const element = document.createElement("vf-device-invoices");
    element.locale = locale;
    element.observations = observations;
    return element;
  },
  createPromotion(context) {
    const element = document.createElement("vf-recovery-hour");
    element.context = { ...context, mode: "promote" };
    element.locale = context.locale;
    return element;
  },
  testRefusal: agencyTestRefusal,
  create({ locale, request, api }) {
    const element = document.createElement("vf-first-fiscal-screen");
    element.lang = locale;
    element.context = request as Context;
    element.api = api;
    return element;
  },
};
declare global {
  interface HTMLElementTagNameMap {
    "vf-first-fiscal-screen": FirstFiscalScreen;
  }
}
