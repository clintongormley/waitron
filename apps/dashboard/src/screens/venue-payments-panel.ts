import { css, html, nothing } from "lit";
import { customElement } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import { t } from "../i18n/t.js";
import { settingsCard, settingsCardStyles } from "../widgets/settings-card.js";
import { PaymentSwitchPanel } from "./payment-switch-panel.js";

@customElement("dashboard-venue-payments-panel")
export class VenuePaymentsPanel extends PaymentSwitchPanel {
  static override styles = [
    baseStyles,
    settingsCardStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      .body {
        display: grid;
        gap: var(--wt-space-3);
      }
      p {
        margin: 0;
      }
      /* Under the switch's label: the switch's control is --wt-tap-min wide, then its gap. */
      .hint {
        margin: calc(-1 * var(--wt-space-3)) 0 0 calc(var(--wt-tap-min) + var(--wt-space-3));
        color: var(--wt-color-text-muted);
      }
    `,
  ];
  protected readonly field = "tipsEnabled";

  override render() {
    return settingsCard({
      id: "payments-card",
      heading: t("venue_settings.card.payments"),
      action: nothing,
      editing: this.dirty,
      body: html`<div class="body">
        ${
          this.draft === undefined
            ? this.error
              ? nothing
              : html`<p role="status">${t("venue_settings.loading")}</p>`
            : this.renderSwitch(t("venue_settings.tips_label"), t("venue_settings.tips_hint"))
        }
        ${this.renderActions()}
      </div>`,
    });
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-venue-payments-panel": VenuePaymentsPanel;
  }
}
