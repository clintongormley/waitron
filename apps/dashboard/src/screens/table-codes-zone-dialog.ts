import { alternativeDividerStyles } from "@waitron/ui/src/alternative-divider.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  signInInPlace,
  type DashboardPermissionContinuation,
  type TableCodesPayment,
  type TableCodesZone,
  type TableOrderingMode,
} from "@waitron/dashboard-kit";
import {
  baseStyles,
  draftScopeFor,
  EMPTY_REQUIRED,
  FormFeedback,
  saveActionState,
  type LeaveReason,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import { codeMessage, codeOf, fieldOf, refusedPermission } from "../i18n/codes.js";
import { canOffer, missingPayment, type TableCodesLimitsCard } from "./table-codes-limits-card.js";
import { fill, t } from "../i18n/t.js";

/** A signed-in account change can redraw the page, so the unsaved choice crosses it as a hand-over. */
const CARRIED_CHOICE = "table-codes.zone-choice";

const ANY_TILL = "any";

interface Choice {
  mode: TableOrderingMode;
  /** Null is any till; undefined is nothing chosen, or Off. */
  device?: string | null;
}

interface CarriedChoice extends Choice {
  zoneId: string;
  picked: boolean;
}

/** One zone's window, for one opening. It sends `closed` once it has closed itself. */
@customElement("dashboard-table-codes-zone-dialog")
export class TableCodesZoneDialog extends LitElement {
  static override styles = [
    baseStyles,
    alternativeDividerStyles,
    css`
      p {
        margin: 0;
        text-wrap: balance;
      }
      .group,
      .buttons,
      .choices {
        display: grid;
        gap: var(--wt-space-2);
      }
      .choices {
        text-wrap: balance;
        --wt-alternative-divider-margin: var(--wt-space-1);
      }
      .choices > p:first-child {
        margin-block-end: var(--wt-space-2);
      }
      wt-segmented-control + * {
        margin-block-start: var(--wt-space-4);
      }
    `,
  ];

  @property({ attribute: false }) payment?: TableCodesPayment;
  @property({ attribute: false }) openPage!: TableCodesLimitsCard["openPage"];
  @property({ attribute: false }) enablePayment!: (revision: number) => Promise<void>;
  @property({ attribute: false }) zone!: TableCodesZone;
  /** The other zones that are on. */
  @property({ attribute: false }) others: readonly TableCodesZone[] = [];
  @property({ attribute: false }) save!: (
    mode: TableOrderingMode,
    deviceId?: string | null,
  ) => Promise<void>;
  @property({ attribute: false }) permissionContinuation?: DashboardPermissionContinuation;

  @state() private mode: TableOrderingMode = "off";
  @state() private device?: string | null;
  private deviceUnavailable = false;
  @state() private busy = false;
  @state() private closed = false;
  @state() private error = "";
  /** The permission a refused save named, which the next press signs in for. */
  @state() private refused?: string;
  /** The person chose the device, so it stays when the mode changes. */
  #picked = false;
  /** The mode and till the zone had when the window opened. */
  #opened!: Pick<TableCodesZone, "mode" | "deviceId">;
  readonly #feedback = new FormFeedback(this);
  #leave?: ReturnType<typeof draftScopeFor<Choice>>;

  override willUpdate() {
    if (this.#leave || this.closed) return;
    this.#opened = this.zone;
    this.mode = this.zone.mode;
    this.device = this.#startsOn(this.mode);
    this.#leave = draftScopeFor(this, {
      id: this,
      current: () => this.#choice,
      snapshot: (choice) => ({ ...choice }),
      equal: (a, b) => a.mode === b.mode && a.device === b.device,
      restore: ({ mode, device }) => this.#set(mode, device, false),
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

  get #choice(): Choice {
    return this.mode === "off" ? { mode: "off" } : { mode: this.mode, device: this.device };
  }

  #offers(id: string | null | undefined) {
    return this.zone.devices.some((device) => device.id === id);
  }

  #startsOn(mode: TableOrderingMode): string | null | undefined {
    const { mode: saved, deviceId } = this.#opened;
    const { devices } = this.zone;
    if (this.zone.deviceId !== null) return this.zone.deviceId;
    if (mode === saved) return deviceId;
    const used = this.others.map((other) => other.deviceId);
    if (used.every((id) => id === used[0]) && this.#offers(used[0])) return used[0];
    if (devices.length === 1) return devices[0]!.id;
    return undefined;
  }

  #choose(mode: TableOrderingMode) {
    this.#set(mode, this.#picked ? this.device : this.#startsOn(mode), this.#picked);
  }

  #set(mode: TableOrderingMode, device: string | null | undefined, picked: boolean) {
    this.mode = mode;
    this.device = device;
    this.#picked = picked;
    this.#feedback.reset();
    this.error = "";
    this.refused = undefined;
    this.#leave?.scope.changed();
  }

  #takeCarried() {
    const carried = this.permissionContinuation?.takeHandOver(CARRIED_CHOICE) as
      CarriedChoice | undefined;
    if (carried?.zoneId !== this.zone.id) return;
    this.#picked = carried.picked;
    this.device = carried.device;
    this.#choose(carried.mode);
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

  #askForDevice(unavailable: boolean) {
    this.#set(this.mode, undefined, false);
    this.deviceUnavailable = unavailable;
    this.#feedback.press();
    void this.#feedback.focus(this.renderRoot);
  }

  async #save() {
    const choice = this.#choice;
    const { mode, device } = choice;
    if (mode !== "off" && device !== null && !this.#offers(device))
      return this.#askForDevice(device !== undefined);
    this.busy = true;
    this.error = "";
    try {
      await this.save(mode, device);
      if (this.closed) return;
      this.#leave?.scope.commit(choice);
      this.renderRoot.querySelector("wt-dialog")?.closeAfter("saved");
    } catch (error) {
      if (codeOf(error) === "management.request_invalid" && fieldOf(error) === "deviceId")
        return this.#askForDevice(true);
      this.error = codeMessage(codeOf(error));
      this.refused = this.permissionContinuation && refusedPermission(error);
    } finally {
      this.busy = false;
    }
  }

  async #signIn(continuation: DashboardPermissionContinuation, permission: string) {
    this.busy = true;
    const value: CarriedChoice = {
      zoneId: this.zone.id,
      mode: this.mode,
      device: this.device,
      picked: this.#picked,
    };
    const handOver = { key: CARRIED_CHOICE, value, draft: this };
    await signInInPlace(continuation, permission, "permission_sign_in.save", handOver);
    this.busy = false;
    if (this.isConnected) this.#takeCarried();
  }

  #press() {
    if (this.busy) return;
    const { permissionContinuation, refused } = this;
    if (permissionContinuation && refused) void this.#signIn(permissionContinuation, refused);
    else if (!saveActionState(this.#leave?.scope).unchanged) void this.#save();
  }

  async #enable(payment: TableCodesPayment) {
    if (this.busy) return;
    if (this.permissionContinuation && this.refused)
      return this.#signIn(this.permissionContinuation, this.refused);
    this.busy = true;
    this.error = "";
    try {
      await this.enablePayment(payment.revision);
    } catch (error) {
      this.error =
        codeOf(error) === "settings.out_of_date"
          ? t("printers.venue_stale")
          : codeMessage(codeOf(error));
      this.refused = this.permissionContinuation && refusedPermission(error);
    } finally {
      this.busy = false;
    }
  }

  #paidFirst(payment: TableCodesPayment) {
    const { name, settingsHref } = this.zone;
    return html`<wt-modal open size="compact" heading=${name} @wt-close=${this.#onClose}>
      <div class="choices">
        <p>${fill("table_codes.zone_paid_first", { zone: name })}</p>
        ${
          canOffer(payment)
            ? html`<wt-button
                variant="secondary"
                ?loading=${this.busy}
                @click=${() => void this.#enable(payment)}
                >${t(this.refused ? "permission_sign_in.heading" : "table_codes.enable_payment")}</wt-button
              >`
            : html`${missingPayment(payment, this.openPage)}
                <p class="alternative-divider">${t("table_codes.or")}</p>`
        }
        <wt-button variant="secondary" href=${settingsHref}
          >${fill("table_codes.change_paid", { zone: name })}</wt-button
        >
      </div>
      <wt-form-actions slot="footer" .error=${this.error}>
        <wt-button
          slot="cancel"
          variant="secondary"
          @click=${() => void this.renderRoot.querySelector("wt-modal")?.requestClose("cancel")}
          >${t("action.back")}</wt-button
        >
      </wt-form-actions>
    </wt-modal>`;
  }

  #devices(missing: boolean) {
    const { device } = this;
    return html`<wt-combobox
      name="deviceId"
      search="auto"
      required
      label=${t("table_codes.first_orders_on")}
      .options=${[
        ...this.zone.devices.map(({ id, name, profile }) => ({
          value: id,
          label: name,
          description: profile,
        })),
        { value: ANY_TILL, label: t("table_codes.any_till"), fixed: true },
      ]}
      .value=${device === null ? ANY_TILL : (device ?? "")}
      .error=${missing ? (this.deviceUnavailable ? t("devices.linked_device_missing") : EMPTY_REQUIRED) : ""}
      ?disabled=${this.busy}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        const { value } = event.detail;
        this.#set(this.mode, value === ANY_TILL ? null : value, true);
      }}
    ></wt-combobox>`;
  }

  override render() {
    if (this.closed) return nothing;
    if (this.zone.paidBeforeSending && !(this.payment?.phonePayment && canOffer(this.payment)))
      return this.#paidFirst(this.payment!);
    const action = saveActionState(this.#leave?.scope);
    const missing = this.#feedback.attempted;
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
          { value: "on", label: t("table_codes.on") },
        ]}
        .value=${this.mode}
        ?disabled=${this.busy}
        @wt-change=${(event: CustomEvent<{ value: TableOrderingMode }>) =>
          this.#choose(event.detail.value)}
      ></wt-segmented-control>
      ${this.mode === "off" ? html`<p>${t("table_codes.menu_only")}</p>` : this.#devices(missing)}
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
          ?disabled=${this.busy || action.unchanged || missing}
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
