import type { LeaveController, WtDialog } from "@waitron/ui";
import { firstReadNotice } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import type { DeviceZoneSelection, DeviceZoneSelectionInput } from "@waitron/venue-service";
import { html, nothing, type LitElement, type TemplateResult } from "lit";
import type { TillApi } from "../api/client.js";
import type { ProfileChoice } from "../api/device-session-api.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";
import { DRAFT_REFUSALS, type DraftSync } from "../state/draft-sync.js";
import { failedTillRead, type FailedReadView } from "../state/first-read.js";
import { lostNothing } from "../state/refusal-errors.js";
import type { DeviceZonesRefusal } from "../widgets/device-zones-dialog.js";
import { PAGE_NOTICE } from "../widgets/page-notices.js";
import type { ProfileNotice } from "../widgets/profile-dialog.js";
import { trackDialog } from "../widgets/track-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";

function zoneRetryButton(retry: () => void): TemplateResult {
  return html`<wt-button data-reload-empty-zones variant="secondary" @click=${retry}
    >${t("find_page.retry")}</wt-button
  >`;
}

export function zoneReadNotice(message: string, retry: (() => void) | undefined, loading: boolean) {
  return html`<div class="zone-recovery-actions ${PAGE_NOTICE}">
    ${firstReadNotice({ failed: message }, readStateCopy(currentLocale()), retry, true, loading)}
  </div>`;
}

export function emptyZones(
  readFailed: boolean,
  retry: () => void,
  openSettings?: () => void,
): TemplateResult {
  return html`<section data-device-zones-empty>
    ${
      readFailed
        ? firstReadNotice(
            { failed: t("device_zones.read_failed") },
            readStateCopy(currentLocale()),
            retry,
            true,
          )
        : html`<p role="status">${codeMessage("device_profile.no_service_zone")}</p>`
    }
    <div class="zone-recovery-actions">
      ${
        openSettings === undefined
          ? nothing
          : html`<wt-button data-open-device-settings variant="secondary" @click=${openSettings}
              >${t("device_zones.settings")}</wt-button
            >`
      }
      ${readFailed ? nothing : zoneRetryButton(retry)}
    </div>
  </section>`;
}

export function deviceSettingsDialog(
  close: () => void,
  openEquipment: () => void,
  openZones: () => void,
): TemplateResult {
  return html`<wt-dialog
    ${trackDialog()}
    .open=${true}
    .heading=${t("device_zones.settings")}
    dismiss-on-backdrop
    @wt-close=${close}
  >
    <div class="device-settings-options">
      <wt-button
        data-settings-equipment
        variant="secondary"
        @click=${() => {
          close();
          openEquipment();
        }}
        >${t("equipment.open")}</wt-button
      >
      <wt-button data-settings-zones variant="secondary" @click=${() => openZones()}
        >${t("device_zones.title")}</wt-button
      >
    </div>
    <wt-form-actions slot="footer">
      <wt-button
        slot="cancel"
        variant="secondary"
        @click=${(event: Event) =>
          void (event.currentTarget as HTMLElement)
            .closest<WtDialog>("wt-dialog")!
            .requestClose("cancel")}
        >${t("equipment.close")}</wt-button
      >
    </wt-form-actions>
  </wt-dialog>`;
}

interface DeviceSettingsCallbacks {
  api(): TillApi;
  deviceId(): string | undefined;
  operatorName(): string;
  operatorSession(): number;
  closeSettings(): void;
  choosesZones(): boolean;
  zoneSelection(): DeviceZoneSelection | null;
  hidesOrderZone(input: DeviceZoneSelectionInput): "counter" | "table" | undefined;
  requestsOut(): boolean;
  tableZoneOnProfile(zones: DeviceZoneSelection["zones"]): boolean;
  acceptZoneSelection(selection: DeviceZoneSelection): void;
  showZoneNotice(message: string): void;
  readIdentity(): Promise<void>;
  activeProfileId(): string;
  approvedProfiles(): ProfileChoice[];
  hasOpenOrder(): boolean;
  leaveCoordinator(): LeaveController["coordinator"];
  basketOwner: object;
  draftSync(): DraftSync | undefined;
  recordProfileSwitch(session: number): void;
  enterSwitchedProfile(session: number): Promise<void>;
}

export class DeviceSettings {
  #deviceZonesOpen = false;
  #deviceZonesReading = false;
  #deviceZonesSaving = false;
  #deviceZonesEditing: DeviceZoneSelection | null = null;
  #deviceZonesReadError?: FailedReadView;
  #deviceZonesRefusal?: DeviceZonesRefusal;
  #deviceZonesOpening = 0;
  #deviceZonesRead = 0;
  #deviceZonesWrite = 0;
  #profileOpen = false;
  #profileNotice: ProfileNotice = null;
  #profileBusy = false;

  constructor(
    private readonly host: Pick<
      LitElement,
      "isConnected" | "renderRoot" | "requestUpdate" | "shadowRoot"
    >,
    private readonly callbacks: DeviceSettingsCallbacks,
  ) {}

  private get api(): TillApi {
    return this.callbacks.api();
  }

  get #operatorSession(): number {
    return this.callbacks.operatorSession();
  }

  get zoneOpening(): number {
    return this.#deviceZonesOpening;
  }

  get zoneWrite(): number {
    return this.#deviceZonesWrite;
  }

  refreshOpenZones(selection: DeviceZoneSelection): void {
    if (this.#deviceZonesOpen) {
      this.#deviceZonesRead++;
      this.#deviceZonesReading = false;
      this.#deviceZonesEditing = selection;
      this.host.requestUpdate();
    }
  }

  clearZoneEditing(): void {
    if (this.#deviceZonesEditing === null) return;
    this.#deviceZonesEditing = null;
    this.host.requestUpdate();
  }

  get profileBusy(): boolean {
    return this.#profileBusy;
  }

  closeProfile(): void {
    if (!this.#profileOpen) return;
    this.#profileOpen = false;
    this.host.requestUpdate();
  }

  closeZones(): void {
    const changed = this.#deviceZonesOpen || this.#deviceZonesReading || this.#deviceZonesSaving;
    this.#deviceZonesOpen = false;
    this.#deviceZonesReading = false;
    this.#deviceZonesSaving = false;
    this.#deviceZonesOpening++;
    this.#deviceZonesRead++;
    if (changed) this.host.requestUpdate();
  }

  openZones(): void {
    if (
      !this.host.isConnected ||
      this.callbacks.operatorName() === "" ||
      !this.callbacks.choosesZones()
    )
      return;
    this.callbacks.closeSettings();
    if (this.#deviceZonesOpen) return;
    this.#deviceZonesOpening++;
    this.#deviceZonesEditing = this.callbacks.zoneSelection();
    this.#deviceZonesRefusal = undefined;
    this.#deviceZonesReadError = undefined;
    this.#deviceZonesOpen = true;
    this.host.requestUpdate();
    void this.#readDeviceZonesEditor();
  }

  async #readDeviceZonesEditor(): Promise<void> {
    const read = ++this.#deviceZonesRead;
    const opening = this.#deviceZonesOpening;
    const session = this.#operatorSession;
    const api = this.api;
    const device = this.callbacks.deviceId();
    const write = this.#deviceZonesWrite;
    const current = () =>
      this.host.isConnected &&
      this.#deviceZonesOpen &&
      opening === this.#deviceZonesOpening &&
      session === this.#operatorSession &&
      api === this.api &&
      device === this.callbacks.deviceId() &&
      read === this.#deviceZonesRead &&
      write === this.#deviceZonesWrite;
    if (!this.#deviceZonesReading) {
      this.#deviceZonesReading = true;
      this.host.requestUpdate();
    }
    try {
      const selection = await api.getDeviceZones();
      if (!current()) return;
      this.#deviceZonesEditing = selection;
      this.#deviceZonesReadError = undefined;
    } catch (error) {
      if (current()) this.#deviceZonesReadError = failedTillRead(error, "device_zones.read_failed");
    } finally {
      if (current()) {
        this.#deviceZonesReading = false;
        this.host.requestUpdate();
      }
    }
  }

  async #saveDeviceZones(input: DeviceZoneSelectionInput): Promise<void> {
    if (
      !this.#deviceZonesOpen ||
      this.#deviceZonesSaving ||
      !this.host.isConnected ||
      this.callbacks.operatorName() === ""
    )
      return;
    const inTheWay = this.callbacks.hidesOrderZone(input);
    if (inTheWay !== undefined || this.callbacks.requestsOut()) {
      this.#deviceZonesRefusal = {
        message: t(
          inTheWay !== "table"
            ? "device_zones.order_in_zone"
            : this.#deviceZonesEditing !== null &&
                !this.callbacks.tableZoneOnProfile(this.#deviceZonesEditing.zones)
              ? "device_zones.table_zone_removed"
              : "device_zones.table_order_in_zone",
        ),
      };
      this.host.requestUpdate();
      return;
    }
    const opening = this.#deviceZonesOpening;
    const session = this.#operatorSession;
    const api = this.api;
    const device = this.callbacks.deviceId();
    const write = ++this.#deviceZonesWrite;
    this.#deviceZonesRead++;
    this.#deviceZonesReading = false;
    const current = () =>
      this.host.isConnected &&
      this.#deviceZonesOpen &&
      opening === this.#deviceZonesOpening &&
      session === this.#operatorSession &&
      api === this.api &&
      device === this.callbacks.deviceId() &&
      write === this.#deviceZonesWrite;
    this.#deviceZonesSaving = true;
    this.#deviceZonesRefusal = undefined;
    this.host.requestUpdate();
    try {
      const selection = await api.setDeviceZones(input);
      if (!current()) return;
      this.host.shadowRoot!.querySelector("till-device-zones-dialog")?.acceptSaved(input);
      this.closeZones();
      this.callbacks.acceptZoneSelection(selection);
      const savedWrite = this.#deviceZonesWrite;
      try {
        await api.getDeviceZones();
      } catch {
        if (
          this.host.isConnected &&
          session === this.#operatorSession &&
          api === this.api &&
          device === this.callbacks.deviceId() &&
          savedWrite === this.#deviceZonesWrite
        )
          this.callbacks.showZoneNotice(t("device_zones.read_failed"));
      }
    } catch (error) {
      if (current()) {
        const refusal = error as { code?: string; field?: unknown };
        this.#deviceZonesRefusal = {
          code: refusal.code,
          field: typeof refusal.field === "string" ? refusal.field : undefined,
        };
      }
    } finally {
      if (current()) {
        this.#deviceZonesSaving = false;
        this.host.requestUpdate();
      }
    }
  }

  renderZones(): TemplateResult | typeof nothing {
    return this.#deviceZonesOpen
      ? html`<till-device-zones-dialog
          .open=${true}
          .selection=${this.#deviceZonesEditing}
          .loading=${this.#deviceZonesReading}
          .busy=${this.#deviceZonesSaving}
          .readError=${this.#deviceZonesReadError}
          .refusal=${this.#deviceZonesRefusal}
          @save-device-zones=${(event: CustomEvent<DeviceZoneSelectionInput>) => void this.#saveDeviceZones(event.detail)}
          @retry-device-zones=${() => void this.#readDeviceZonesEditor()}
          @close-device-zones=${() => this.closeZones()}
        ></till-device-zones-dialog>`
      : nothing;
  }

  /** Reads the device again first, so the dialog offers the approvals as they stand now. */
  async openProfile(): Promise<void> {
    const session = this.#operatorSession;
    await this.callbacks.readIdentity();
    if (session !== this.#operatorSession) return;
    this.#profileNotice = null;
    this.#profileBusy = false;
    this.#profileOpen = true;
    this.host.requestUpdate();
  }

  async #onProfileSwitch(event: CustomEvent<{ profileId: string }>): Promise<void> {
    if (this.#profileBusy) return;
    const { profileId } = event.detail;
    if (profileId === this.callbacks.activeProfileId()) {
      this.closeProfile();
      return;
    }
    if (this.callbacks.hasOpenOrder()) {
      this.#profileNotice = "order_open";
      this.host.requestUpdate();
      return;
    }
    if (this.callbacks.leaveCoordinator().isDirty(undefined, [this.callbacks.basketOwner])) {
      const session = this.#operatorSession;
      const chooser = this.host.renderRoot.querySelector("till-profile-dialog");
      await this.callbacks.leaveCoordinator().request({
        scopes: "all",
        except: [this.callbacks.basketOwner],
        reason: "navigation",
        proceed: () => {
          if (
            session !== this.#operatorSession ||
            !this.host.isConnected ||
            !chooser?.isConnected ||
            chooser !== this.host.renderRoot.querySelector("till-profile-dialog")
          )
            return;
          return this.#switchProfile(profileId);
        },
      });
    } else await this.#switchProfile(profileId);
  }

  async #switchProfile(profileId: string): Promise<void> {
    if (this.#profileBusy) return;
    if (this.callbacks.hasOpenOrder()) {
      this.#profileNotice = "order_open";
      this.host.requestUpdate();
      return;
    }
    const session = this.#operatorSession;
    this.#profileNotice = null;
    this.#profileBusy = true;
    this.host.requestUpdate();
    const sync = this.callbacks.draftSync();
    if (sync !== undefined) {
      const ownEditWaiting = sync.ownEditWaiting;
      const saved = await sync.flush();
      if (session !== this.#operatorSession) return;
      if (saved !== "saved" && !lostNothing(saved, ownEditWaiting)) {
        this.#profileBusy = false;
        this.#profileNotice =
          saved !== "failed" && DRAFT_REFUSALS.has(saved.refused)
            ? "draft_replaced"
            : "draft_unsaved";
        this.host.requestUpdate();
        return;
      }
    }
    try {
      await this.api.switchDeviceProfile(profileId);
      this.callbacks.recordProfileSwitch(session);
    } catch (error) {
      if (session !== this.#operatorSession) return;
      const code = (error as { code?: unknown } | null)?.code;
      this.#profileNotice = { code: typeof code === "string" ? code : "server.internal" };
      this.#profileBusy = false;
      this.host.requestUpdate();
      return;
    }
    if (session !== this.#operatorSession) return;
    try {
      await this.callbacks.enterSwitchedProfile(session);
    } finally {
      this.endProfileSwitch();
    }
  }

  endProfileSwitch(): void {
    const changed = this.#profileBusy || this.#profileOpen;
    this.#profileBusy = false;
    this.#profileOpen = false;
    if (changed) this.host.requestUpdate();
  }

  renderProfile(): TemplateResult | typeof nothing {
    return this.#profileOpen
      ? html`<till-profile-dialog
          .open=${true}
          .profiles=${this.callbacks.approvedProfiles()}
          .activeProfileId=${this.callbacks.activeProfileId()}
          .notice=${this.#profileNotice}
          .busy=${this.#profileBusy}
          @profile-switch=${(event: CustomEvent<{ profileId: string }>) =>
            void this.#onProfileSwitch(event)}
          @close=${() => {
            if (!this.#profileBusy) this.closeProfile();
          }}
        ></till-profile-dialog>`
      : nothing;
  }
}
