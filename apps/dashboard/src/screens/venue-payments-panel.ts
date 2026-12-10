import { FirstListRead } from "../widgets/first-list-read.js";
import { css, html, nothing } from "lit";
import { customElement } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import { t } from "../i18n/t.js";
import { settingsCard, settingsCardStyles } from "../widgets/settings-card.js";
import { PaymentSwitchPanel, paymentSwitchStyles } from "./payment-switch-panel.js";

@customElement("dashboard-venue-payments-panel")
export class VenuePaymentsPanel extends PaymentSwitchPanel {
  static override styles = [
    baseStyles,
    settingsCardStyles,
    paymentSwitchStyles,
    FirstListRead.styles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      p {
        margin: var(--wt-space-3) 0 0;
      }
      .body {
        display: grid;
        gap: var(--wt-space-3);
      }
    `,
  ];
  protected readonly field = "tipsEnabled";
  protected readonly conflictKey = "venue_settings.payments_refreshed";

  readonly #firstRead = new FirstListRead(this, () => this.draft === undefined && !this.readError, {
    reflectWaiting: true,
  });
  override render() {
    return html`${this.renderReadError()}
    ${
      this.draft === undefined
        ? this.readError
          ? nothing
          : this.#firstRead.render()
        : settingsCard({
            id: "payments-card",
            heading: t("venue_settings.card.payments"),
            action: nothing,
            editing: this.dirty,
            body: html`<div class="body">
              ${this.renderSwitch(t("venue_settings.tips_label"), t("venue_settings.tips_hint"))}
              ${this.renderActions()}
            </div>`,
          })
    }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-venue-payments-panel": VenuePaymentsPanel;
  }
}
