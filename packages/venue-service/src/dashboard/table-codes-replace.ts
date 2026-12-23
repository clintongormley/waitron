import { LitElement, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import type { VenueServiceApi } from "./client.js";
import { t } from "./strings.js";

@customElement("dashboard-replace-table-codes")
export class ReplaceTableCodes extends LitElement {
  static override styles = baseStyles;
  @property({ attribute: false }) api!: Pick<VenueServiceApi, "replaceTableCodes">;
  @property({ type: Boolean }) disabled = false;
  @state() private confirming = false;
  @state() private busy = false;
  @state() private error = "";

  private async replace() {
    if (this.busy) return;
    this.busy = true;
    this.error = "";
    try {
      await this.api.replaceTableCodes();
      this.renderRoot.querySelector("wt-dialog")?.closeAfter("saved");
    } catch {
      this.error = t("menu.save_error");
    } finally {
      this.busy = false;
    }
  }

  override render() {
    return html`
      <wt-button
        variant="secondary"
        ?disabled=${this.disabled}
        @click=${() => {
          this.error = "";
          this.confirming = true;
        }}
        >${t("table_codes.make")}</wt-button
      >
      ${
        this.confirming
          ? html` <wt-dialog
              open
              .heading=${t("table_codes.question")}
              .dismissible=${!this.busy}
              @wt-close=${(event: Event) => {
                event.stopPropagation();
                this.confirming = false;
              }}
            >
              ${t("table_codes.warning")}
              <div>${t("venue.delete_irreversible")}</div>
              <wt-form-actions slot="footer" .error=${this.error}>
                <wt-button
                  slot="cancel"
                  variant="secondary"
                  ?disabled=${this.busy}
                  @click=${() => void this.renderRoot.querySelector("wt-dialog")?.requestClose("cancel")}
                  >${t("table_codes.stop")}</wt-button
                >
                <wt-button
                  variant="danger"
                  ?disabled=${this.busy}
                  ?loading=${this.busy}
                  @click=${this.replace}
                  >${t("table_codes.confirm")}</wt-button
                >
              </wt-form-actions>
            </wt-dialog>`
          : nothing
      }
    `;
  }
}
