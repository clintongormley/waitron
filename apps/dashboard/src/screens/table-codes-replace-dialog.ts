import { LitElement, css, html } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { signInInPlace, type DashboardPermissionContinuation } from "@waitron/dashboard-kit";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { codeMessage, codeOf, refusedPermission } from "../i18n/codes.js";
import { t } from "../i18n/t.js";

/** A signed-in account change can redraw the page, so the open window crosses it as a hand-over. */
export const CARRIED_REPLACE = "table-codes.replace";

/** The question before every code is replaced. It sends `closed` once it has closed itself. */
@customElement("dashboard-table-codes-replace-dialog")
export class TableCodesReplaceDialog extends LitElement {
  static override styles = [
    baseStyles,
    css`
      p {
        margin: 0;
        text-wrap: balance;
      }
      .irreversible {
        margin-block-start: var(--wt-space-3);
        font-weight: var(--wt-font-weight-bold);
      }
    `,
  ];

  @property({ attribute: false }) replace!: () => Promise<void>;
  @property({ attribute: false }) permissionContinuation?: DashboardPermissionContinuation;

  @state() private busy = false;
  @state() private error = "";
  /** The permission a refusal named, which the next press signs in for. */
  @state() private refused?: string;

  async #replace() {
    this.busy = true;
    this.error = "";
    try {
      await this.replace();
      this.renderRoot.querySelector("wt-dialog")?.closeAfter("saved");
    } catch (error) {
      this.error = codeMessage(codeOf(error));
      this.refused = this.permissionContinuation && refusedPermission(error);
    } finally {
      this.busy = false;
    }
  }

  async #signIn(continuation: DashboardPermissionContinuation, permission: string) {
    this.busy = true;
    const handOver = { key: CARRIED_REPLACE, value: true };
    if ((await signInInPlace(continuation, permission, handOver)) === "signed-in") {
      this.error = "";
      this.refused = undefined;
    }
    this.busy = false;
    if (this.isConnected) continuation.takeHandOver(CARRIED_REPLACE);
  }

  #press() {
    if (this.busy) return;
    const { permissionContinuation, refused } = this;
    if (permissionContinuation && refused) void this.#signIn(permissionContinuation, refused);
    else void this.#replace();
  }

  override render() {
    return html`<wt-dialog
      open
      heading=${t("table_codes.replace_title")}
      .dismissible=${!this.busy}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.dispatchEvent(new Event("closed"));
      }}
    >
      <p>${t("table_codes.replace_body")}</p>
      <p class="irreversible">${t("printers.delete_irreversible")}</p>
      <wt-form-actions slot="footer" .error=${this.error}>
        <wt-button
          slot="cancel"
          variant="secondary"
          ?disabled=${this.busy}
          @click=${() => void this.renderRoot.querySelector("wt-dialog")?.requestClose("cancel")}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          variant=${this.refused ? "primary" : "danger"}
          ?loading=${this.busy}
          ?disabled=${this.busy}
          @click=${() => this.#press()}
          >${t(this.refused ? "permission_sign_in.heading" : "table_codes.replace_confirm")}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-table-codes-replace-dialog": TableCodesReplaceDialog;
  }
}
