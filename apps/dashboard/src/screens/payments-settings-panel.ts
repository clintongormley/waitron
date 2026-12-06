import { css, html, nothing } from "lit";
import { customElement } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import type { PaymentSettingsView } from "../api/payments-api.js";
import { t } from "../i18n/t.js";
import { PaymentSwitchPanel } from "./payment-switch-panel.js";

@customElement("dashboard-payments-settings")
export class PaymentsSettingsPanel extends PaymentSwitchPanel {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }
      :host([hidden]) {
        display: none;
      }
      section {
        display: grid;
        gap: var(--wt-space-3);
      }
      h2,
      p {
        margin: 0;
      }
    `,
  ];
  protected readonly field = "testProviders";

  protected override viewReceived(view: PaymentSettingsView): void {
    if (view.testProvidersAvailable)
      this.dispatchEvent(
        new CustomEvent("payment-simulator-changed", { detail: !view.testProviders }),
      );
  }

  override willUpdate(): void {
    this.hidden = !this.latest?.testProvidersAvailable;
  }

  override render() {
    if (this.hidden || this.draft === undefined) return nothing;
    return html`<section aria-labelledby="payment-settings-heading">
      <h2 id="payment-settings-heading">${t("payments.settings_heading")}</h2>
      ${this.renderSwitch(t("payments.test_providers_label"), t("payments.test_providers_hint"))}
      ${this.renderActions()}
    </section>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-payments-settings": PaymentsSettingsPanel;
  }
}
