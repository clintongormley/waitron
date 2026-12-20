import { floorViewChoices, type FloorViewChoices } from "../state/floor-view-memory.js";
import * as tillStorage from "../state/local-storage.js";
import type { LeaveController, WtDialog } from "@waitron/ui";
import { firstReadNotice } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import type { DeviceZoneSelection, DeviceZoneSelectionInput } from "@waitron/venue-service";
import { html, nothing, type LitElement, type TemplateResult } from "lit";
import type { TillApi } from "../api/client.js";
import type { BuiltInScreen } from "../built-in-screens.js";
import type { FormFactor } from "../layout.js";
import type { deviceZoneNavigation } from "../state/device-zones.js";
import type { TillInfo, ProfileChoice } from "../api/device-session-api.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";
import { DRAFT_REFUSALS, type DraftSync } from "../state/draft-sync.js";
import { failedTillRead, type FailedReadView } from "../state/first-read.js";
import { lostNothing } from "../state/refusal-errors.js";
import type { DeviceZonesRefusal } from "../widgets/device-zones-dialog.js";
import { PAGE_NOTICE, pendingZonesNotice } from "../widgets/page-notices.js";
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

function deviceSettingsDialog(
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

type ZoneSetup = { till: TillInfo; asked: number };
interface DeviceSettingsCallbacks {
  formFactor(): FormFactor | undefined;
  counterHasItems(): boolean;
  counterServiceZoneId(): string;
  partylessLines(): number;
  tableZoneId(): string | undefined;
  orderScreenShown(): boolean;
  nextSetupNumber(): number;
  zonesUnread(): boolean;
  zoneNotice(): string;
  handheld(): boolean;
  floorLoadedWithoutTables(): boolean;
  deviceNavigation(): ReturnType<typeof deviceZoneNavigation> | null;
  activeTab(): BuiltInScreen | undefined;
  hasDrill(): boolean;
  noBoxSpeaks(): boolean;
  refreshContext(): Promise<void>;
  openSettings(): void;
  queueProfileSetup(till: TillInfo, asked: number): void;
  applySelection(selection: DeviceZoneSelection, setup: ZoneSetup | undefined): void;
  retrySignIn(): Promise<void>;

  api(): TillApi;
  origin(): string;
  deviceId(): string | undefined;
  operatorName(): string;
  operatorSession(): number;
  closeSettings(): void;
  zoneSelection(): DeviceZoneSelection | null;
  requestsOut(): boolean;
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
  #floorViewMemory?: { origin: string; deviceId: string; choices: FloorViewChoices };
  /** The same object while the origin and device stay, so a redraw does not reset the Floor's view. */
  floorViewChoices(): FloorViewChoices | undefined {
    const deviceId = this.callbacks.deviceId();
    if (deviceId === undefined) return undefined;
    const origin = this.callbacks.origin();
    const kept = this.#floorViewMemory;
    if (kept?.origin === origin && kept.deviceId === deviceId) return kept.choices;
    const choices = floorViewChoices(tillStorage.localStorageOrNull(), { origin, deviceId });
    this.#floorViewMemory = { origin, deviceId, choices };
    return choices;
  }

  dialog(openEquipment: () => void) {
    return deviceSettingsDialog(this.callbacks.closeSettings, openEquipment, () =>
      this.openZones(),
    );
  }

  #orderKey() {
    return `waitron.orderStart.${JSON.stringify([this.callbacks.origin(), this.callbacks.deviceId()])}`;
  }

  orderStart() {
    const ids = this.callbacks.deviceNavigation()?.counterZoneIds ?? [];
    const key = this.#orderKey();
    let start: "floor" | "menu" | undefined;
    let savedCounter: string | undefined;
    if (ids.length && this.callbacks.deviceId()) {
      try {
        const saved = JSON.parse(tillStorage.readSetting(key) ?? "{}");
        if (saved?.start === "menu" || saved?.start === "floor") start = saved.start;
        if (ids.includes(saved?.counter)) savedCounter = saved.counter;
      } catch {
        // A till without browser storage still opens its profile's starting zone.
      }
    }
    return { start, counter: ids.length === 1 ? ids[0] : savedCounter, savedCounter };
  }

  orderChoices(counters: readonly { id: string; name: string }[]) {
    if (!counters.length || !this.callbacks.deviceId()) return undefined;
    const { start, savedCounter } = this.orderStart();
    const save = (next: { start: typeof start; counter: string | undefined }) => {
      try {
        localStorage.setItem(this.#orderKey(), JSON.stringify(next));
      } catch {
        this.callbacks.showZoneNotice(t("device_zones.write_failed"));
      }
      this.host.requestUpdate();
    };
    const show = (event: Event, key: string) =>
      (event.currentTarget as HTMLElement).closest("till-floor-menu-layers")!.openLayer(key);
    return {
      counters:
        counters.length < 2
          ? undefined
          : html`<div data-counter-tiles>
              ${[{ id: "", name: t("device_zones.ask") }, ...counters].map(
                ({ id, name }) =>
                  html`<wt-choice-tile
                    data-counter-choice=${id}
                    .label=${name}
                    .selected=${id === (savedCounter ?? "")}
                    data-keep-open
                    @click=${(event: Event) => {
                      save({ start, counter: id || undefined });
                      void show(event, "phone");
                    }}
                  ></wt-choice-tile>`,
              )}
            </div>`,
      settings: html`<span data-sheet-heading>${t("device_zones.starts")}</span>
        <div data-start-tiles>
          ${(["floor", "menu"] as const).map(
            (choice) =>
              html`<wt-choice-tile
                data-start=${choice}
                .selected=${start === choice}
                .label=${choice === "menu" ? t("table.view_menu") : t("device_zones.floor")}
                data-keep-open
                @click=${() => {
                  save({ start: choice, counter: savedCounter });
                }}
              ></wt-choice-tile>`,
          )}
        </div>
        ${
          counters.length < 2
            ? nothing
            : html`
                <span data-sheet-heading>${t("device_zones.named_counter")}</span>
                <wt-menu-row
                  action
                  chevron
                  data-default-counter
                  .label=${counters.find((c) => c.id === savedCounter)?.name ?? t("device_zones.ask")}
                  data-keep-open
                  @click=${(event: Event) => void show(event, "counter")}
                ></wt-menu-row>
              `
        }`,
    };
  }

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

  #pendingDeviceZoneSelection: DeviceZoneSelection | null = null;
  #pendingDeviceZoneSetup?: ZoneSetup;
  #pendingDeviceZoneSetupRead = false;

  #deviceZonesRetrying = false;
  #deviceZoneRecoveryBusy = false;

  resetPendingZones(): void {
    this.#pendingDeviceZoneSelection = null;
    this.#pendingDeviceZoneSetup = undefined;
    this.#pendingDeviceZoneSetupRead = false;
  }

  #hidesOrderZone(
    input: Pick<DeviceZoneSelectionInput, "selectedZoneIds"> &
      Partial<Pick<DeviceZoneSelection, "zones">>,
  ): "counter" | "table" | undefined {
    if (
      this.callbacks.counterHasItems() &&
      !input.selectedZoneIds.includes(this.callbacks.counterServiceZoneId())
    )
      return "counter";
    return this.#tableHoldsZone(input) ? "table" : undefined;
  }

  /** A zone this device can no longer serve holds a narrowing back only while its table is on screen:
   * that table cannot send or remove its dishes, and leaving a table keeps its draft. */
  #tableHoldsZone(
    input: Pick<DeviceZoneSelectionInput, "selectedZoneIds"> &
      Partial<Pick<DeviceZoneSelection, "zones">>,
  ): boolean {
    const zoneId = this.callbacks.tableZoneId();
    const selection = this.callbacks.zoneSelection();
    return (
      (this.callbacks.partylessLines() > 0 ||
        (this.callbacks.draftSync()?.store.lines.length ?? 0) > 0) &&
      zoneId !== undefined &&
      !input.selectedZoneIds.includes(zoneId) &&
      (input.zones === undefined ||
        this.#tableZoneOnProfile(input.zones) ||
        this.callbacks.orderScreenShown()) &&
      (selection === null
        ? this.callbacks.formFactor() !== "till"
        : selection.selectedZoneIds.includes(zoneId))
    );
  }

  pendingZoneLine(): TemplateResult | typeof nothing {
    const pending = this.#pendingDeviceZoneSelection;
    const inTheWay = pending ? this.#hidesOrderZone(pending) : undefined;
    if (inTheWay === undefined) return nothing;
    return pendingZonesNotice(
      t(
        inTheWay === "counter"
          ? "device_zones.order_in_zone"
          : this.#tableZoneOnProfile(pending!.zones)
            ? "device_zones.table_order_pending"
            : "device_zones.table_zone_removed",
      ),
    );
  }

  #tableZoneOnProfile(zones: DeviceZoneSelection["zones"]): boolean {
    return zones.some((zone) => zone.id === this.callbacks.tableZoneId());
  }

  choosesZones(): boolean {
    return (
      this.callbacks.formFactor() === "till" || this.callbacks.formFactor() === "phone-portrait"
    );
  }

  deviceZoneAllows(zoneId: string, holdingTable = false): boolean {
    if (!this.choosesZones()) return true;
    const pending = this.#pendingDeviceZoneSelection;
    const scope =
      pending &&
      !(holdingTable && this.#tableHoldsZone(pending) && this.#tableZoneOnProfile(pending.zones))
        ? pending
        : this.callbacks.zoneSelection();
    if (scope === null && this.callbacks.formFactor() !== "till") return true;
    return scope?.selectedZoneIds.includes(zoneId) === true;
  }

  async readLiveDeviceZones(signal: AbortSignal): Promise<void> {
    if (!this.host.isConnected || this.callbacks.operatorName() === "" || !this.choosesZones())
      return;
    const session = this.#operatorSession;
    const api = this.api;
    const device = this.callbacks.deviceId();
    const profile = this.callbacks.activeProfileId();
    const opening = this.#deviceZonesOpening;
    const write = this.#deviceZonesWrite;
    const current = () =>
      !signal.aborted &&
      this.host.isConnected &&
      session === this.#operatorSession &&
      api === this.api &&
      device === this.callbacks.deviceId() &&
      profile === this.callbacks.activeProfileId() &&
      opening === this.#deviceZonesOpening &&
      write === this.#deviceZonesWrite;
    const selection = await api.getDeviceZones({ signal });
    if (!current()) return;
    const previous = this.#pendingDeviceZoneSelection ?? this.callbacks.zoneSelection();
    if (
      !this.#pendingDeviceZoneSetupRead &&
      previous?.snapshot === selection.snapshot &&
      previous.profileId === selection.profileId &&
      previous.startingZoneId === selection.startingZoneId &&
      previous.selectedZoneIds.length === selection.selectedZoneIds.length &&
      previous.selectedZoneIds.every((id) => selection.selectedZoneIds.includes(id))
    ) {
      this.reconcileSavedDeviceZones();
      return;
    }
    this.#pendingDeviceZoneSelection = selection;
    this.#pendingDeviceZoneSetupRead = true;
    this.host.requestUpdate();
    this.#refreshOpenZones(selection);
    const asked = this.callbacks.nextSetupNumber();
    const setup = await api.getTill({ signal });
    if (!current()) return;
    this.#pendingDeviceZoneSetupRead = false;
    this.#pendingDeviceZoneSetup = { till: setup, asked };
    this.callbacks.queueProfileSetup(setup, asked);
    this.reconcileSavedDeviceZones();
  }

  #acceptZoneSelection(selection: DeviceZoneSelection): void {
    this.#pendingDeviceZoneSelection = selection;
    this.#pendingDeviceZoneSetup = undefined;
    this.#pendingDeviceZoneSetupRead = false;
    this.callbacks.showZoneNotice("");
    this.reconcileSavedDeviceZones();
  }

  reconcileSavedDeviceZones(): void {
    const selection = this.#pendingDeviceZoneSelection;
    if (
      !this.host.isConnected ||
      this.callbacks.operatorName() === "" ||
      !selection ||
      this.#pendingDeviceZoneSetupRead ||
      this.#hidesOrderZone(selection) !== undefined ||
      this.callbacks.requestsOut()
    )
      return;
    this.#pendingDeviceZoneSelection = null;

    const setup = this.#pendingDeviceZoneSetup;
    this.#pendingDeviceZoneSetup = undefined;
    this.callbacks.applySelection(selection, setup);
  }

  #unreadFloorWithoutTables(): boolean {
    return (
      this.callbacks.handheld() &&
      this.callbacks.zonesUnread() &&
      this.callbacks.activeTab() === "floor" &&
      this.callbacks.floorLoadedWithoutTables()
    );
  }

  handheldWithoutZones(): boolean {
    return (
      this.callbacks.handheld() &&
      ((this.#deviceZonesRetrying && this.callbacks.zoneSelection() === null) ||
        this.callbacks.deviceNavigation()?.home === null ||
        this.#unreadFloorWithoutTables())
    );
  }

  #retryLiveDeviceZones = (): void => {
    this.#deviceZoneRecoveryBusy = true;
    this.host.requestUpdate();
    void this.callbacks.refreshContext().finally(() => {
      this.#deviceZoneRecoveryBusy = false;
      this.host.requestUpdate();
    });
  };

  emptyZoneView(handheld: boolean) {
    const readFailed = this.callbacks.zoneSelection() === null && this.callbacks.zonesUnread();
    if (readFailed && this.callbacks.noBoxSpeaks()) return nothing;
    return emptyZones(
      readFailed,
      () => this.#retryDeviceZones(),
      handheld ? undefined : this.callbacks.openSettings,
    );
  }

  #deviceZonesRetry = 0;

  // A newer Retry's sign-in replaces an older one's, so only the newest may clear the flag.
  #retryDeviceZones(): void {
    const retry = ++this.#deviceZonesRetry;
    this.#deviceZonesRetrying = true;
    this.host.requestUpdate();
    void this.callbacks.retrySignIn().finally(() => {
      if (retry === this.#deviceZonesRetry) {
        this.#deviceZonesRetrying = false;
        this.host.requestUpdate();
      }
    });
  }

  zoneNotice() {
    return this.callbacks.zoneNotice() &&
      !this.#unreadFloorWithoutTables() &&
      !this.callbacks.noBoxSpeaks()
      ? zoneReadNotice(
          this.callbacks.zoneNotice(),
          this.callbacks.zonesUnread() &&
            !this.callbacks.hasDrill() &&
            this.callbacks.activeTab() === "floor"
            ? this.#retryLiveDeviceZones
            : undefined,
          this.#deviceZoneRecoveryBusy,
        )
      : nothing;
  }

  #refreshOpenZones(selection: DeviceZoneSelection): void {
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
    if (!this.host.isConnected || this.callbacks.operatorName() === "" || !this.choosesZones())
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
    const inTheWay = this.#hidesOrderZone(input);
    if (inTheWay !== undefined || this.callbacks.requestsOut()) {
      this.#deviceZonesRefusal = {
        message: t(
          inTheWay !== "table"
            ? "device_zones.order_in_zone"
            : this.#deviceZonesEditing !== null &&
                !this.#tableZoneOnProfile(this.#deviceZonesEditing.zones)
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
      this.#acceptZoneSelection(selection);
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
          .retryRead=${() => this.#readDeviceZonesEditor()}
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
