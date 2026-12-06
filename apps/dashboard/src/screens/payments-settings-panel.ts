import { css, html, nothing, type PropertyValues } from "lit";
import { customElement } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import { t } from "../i18n/t.js";
import { PaymentSwitchPanel, paymentSwitchStyles } from "./payment-switch-panel.js";

@customElement("dashboard-payments-settings")
export class PaymentsSettingsPanel extends PaymentSwitchPanel {
  static override styles = [
    baseStyles,
    paymentSwitchStyles,
    css`
      :host {
        display: block;
      }
      section {
        display: grid;
        gap: var(--wt-space-3);
        margin-bottom: var(--wt-space-5);
      }
      /* wt-form-actions' own --wt-space-2 bottom padding is part of the gap above the readers. */
      section:has(> wt-form-actions:last-child) {
        margin-bottom: calc(var(--wt-space-5) - var(--wt-space-2));
      }
      h2,
      p {
        margin: 0;
      }
    `,
  ];
  protected readonly field = "testProviders";
  protected readonly conflictKey = "payments.settings_refreshed";

  override willUpdate(): void {
    this.hidden = !this.readError && !this.latest?.testProvidersAvailable;
  }

  override updated(changed: PropertyValues): void {
    if (changed.has("latest") && this.latest?.testProvidersAvailable)
      this.dispatchEvent(
        new CustomEvent("payment-simulator-changed", { detail: !this.latest.testProviders }),
      );
  }

  override render() {
    if (this.hidden) return nothing;
    return html`<section aria-labelledby="payment-settings-heading">
      <h2 id="payment-settings-heading">${t("payments.settings_heading")}</h2>
      ${this.renderReadError(t("payments.settings_retry"))}
      ${
        this.draft === undefined || !this.latest?.testProvidersAvailable
          ? nothing
          : html`${this.renderSwitch(
              t("payments.test_providers_label"),
              t("payments.test_providers_hint"),
            )}
            ${this.renderActions()}`
      }
    </section>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-payments-settings": PaymentsSettingsPanel;
  }
}
