import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  signInInPlace,
  type DashboardPermissionContinuation,
  type TableCodesZone,
  type TableOrderingMode,
} from "@waitron/dashboard-kit";
import { baseStyles, draftScopeFor, saveActionState, type LeaveReason } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import { codeMessage, codeOf, refusedPermission } from "../i18n/codes.js";
import { fill, t } from "../i18n/t.js";

/** A signed-in account change can redraw the page, so the unsaved choice crosses it as a hand-over. */
const CARRIED_CHOICE = "table-codes.zone-choice";

interface CarriedChoice {
  zoneId: string;
  mode: TableOrderingMode;
}

/** One zone's window, for one opening. It sends `closed` once it has closed itself. */
@customElement("dashboard-table-codes-zone-dialog")
export class TableCodesZoneDialog extends LitElement {
  static override styles = [
    baseStyles,
    css`
      p {
        margin: 0;
        text-wrap: balance;
      }
      wt-segmented-control + p {
        margin-block-start: var(--wt-space-4);
      }
    `,
  ];

  @property({ attribute: false }) zone!: TableCodesZone;
  @property({ attribute: false }) save!: (mode: TableOrderingMode) => Promise<void>;
  @property({ attribute: false }) permissionContinuation?: DashboardPermissionContinuation;

  @state() private mode: TableOrderingMode = "off";
  @state() private busy = false;
  @state() private closed = false;
  @state() private error = "";
  /** The permission a refused save named, which the next press signs in for. */
  @state() private refused?: string;
  #leave?: ReturnType<typeof draftScopeFor<TableOrderingMode>>;

  override willUpdate() {
    if (this.#leave || this.closed) return;
    this.mode = this.zone.mode;
    this.#leave = draftScopeFor(this, {
      id: this,
      current: () => this.mode,
      snapshot: (mode) => mode,
      equal: (a, b) => a === b,
      restore: (mode) => this.#choose(mode),
    });
    this.#takeCarried();
  }

  override disconnectedCallback() {
    this.#end();
    super.disconnectedCallback();
  }

  #end() {
    this.closed = true;
    this.#leave?.scope.dispose();
    this.#leave = undefined;
  }

  #choose(mode: TableOrderingMode) {
    this.mode = mode;
    this.error = "";
    this.refused = undefined;
    this.#leave?.scope.changed();
  }

  #takeCarried() {
    const carried = this.permissionContinuation?.takeHandOver(CARRIED_CHOICE) as
      CarriedChoice | undefined;
    if (carried?.zoneId === this.zone.id) this.#choose(carried.mode);
  }

  readonly #beforeClose = async (reason: LeaveReason) => {
    const leave = this.#leave?.coordinator;
    return (
      !leave || (await leave.request({ scopes: [this], reason, proceed() {} })) === "proceeded"
    );
  };

  readonly #onClose = (event: Event) => {
    event.stopPropagation();
    this.#end();
    this.dispatchEvent(new Event("closed"));
  };

  async #save() {
    const { mode } = this;
    this.busy = true;
    this.error = "";
    try {
      await this.save(mode);
      if (this.closed) return;
      this.#leave?.scope.commit(mode);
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
    const value: CarriedChoice = { zoneId: this.zone.id, mode: this.mode };
    await signInInPlace(continuation, permission, { key: CARRIED_CHOICE, value, draft: this });
    this.busy = false;
    if (this.isConnected) this.#takeCarried();
  }

  #press() {
    if (this.busy) return;
    const { permissionContinuation, refused } = this;
    if (permissionContinuation && refused) void this.#signIn(permissionContinuation, refused);
    else if (!saveActionState(this.#leave?.scope).unchanged) void this.#save();
  }

  #paidFirst() {
    const { name, settingsHref } = this.zone;
    return html`<wt-modal open size="compact" heading=${name} @wt-close=${this.#onClose}>
      <p>${fill("table_codes.zone_paid_first", { zone: name })}</p>
      <wt-form-actions slot="footer">
        <wt-button
          slot="cancel"
          variant="secondary"
          @click=${() => void this.renderRoot.querySelector("wt-modal")?.requestClose("cancel")}
          >${t("action.back")}</wt-button
        >
        <wt-button variant="primary" href=${settingsHref}
          >${fill("table_codes.change_paid", { zone: name })}</wt-button
        >
      </wt-form-actions>
    </wt-modal>`;
  }

  override render() {
    if (this.closed) return nothing;
    if (this.zone.paidBeforeSending) return this.#paidFirst();
    const action = saveActionState(this.#leave?.scope);
    return html`<wt-dialog
      open
      form-width
      heading=${this.zone.name}
      .dismissible=${!this.busy}
      .beforeClose=${this.#beforeClose}
      @wt-close=${this.#onClose}
    >
      <wt-segmented-control
        name="mode"
        label=${t("table_codes.guests")}
        .options=${[
          { value: "off", label: t("table_codes.off") },
          { value: "on_their_own", label: t("table_codes.on_their_own") },
          { value: "once_seated", label: t("table_codes.once_seated") },
        ]}
        .value=${this.mode}
        ?disabled=${this.busy}
        @wt-change=${(event: CustomEvent<{ value: TableOrderingMode }>) =>
          this.#choose(event.detail.value)}
      ></wt-segmented-control>
      ${this.mode === "off" ? html`<p>${t("table_codes.menu_only")}</p>` : nothing}
      <wt-form-actions slot="footer" .error=${this.error}>
        <wt-button
          slot="cancel"
          variant="secondary"
          ?disabled=${this.busy}
          @click=${() => void this.renderRoot.querySelector("wt-dialog")?.requestClose("cancel")}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          variant=${action.variant}
          ?loading=${this.busy}
          ?disabled=${this.busy || action.unchanged}
          @click=${() => this.#press()}
          >${t(this.refused ? "permission_sign_in.heading" : "action.save")}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-table-codes-zone-dialog": TableCodesZoneDialog;
  }
}
