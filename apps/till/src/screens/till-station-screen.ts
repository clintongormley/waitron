import { localRefusalStyles } from "../widgets/refusal-box.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { TILL_LIVE_TYPES, type TillLiveConnection } from "../api/live-connection.js";
import { queuedLiveRefresh } from "../state/live-gate.js";
import { limited } from "../state/draft-request.js";
import { LitElement, type PropertyValues, type TemplateResult, html, nothing } from "lit";
import { kitchenScreenLayout } from "./kitchen-screen-layout.js";
import type { KitchenHeaderControls } from "../widgets/kitchen-device-header.js";
import {
  stationIds,
  StationScreenSettings,
  type StationChoice,
} from "../state/station-screen-settings.js";
import { stationTabsStyles } from "../widgets/station-tabs.js";
import {
  kitchenStationSettings,
  kitchenStationSettingsStyles,
} from "../widgets/kitchen-station-settings.js";
import { kitchenHelpStyles } from "../widgets/help-badge.js";
import { leavingSheet } from "../widgets/leaving-sheet.js";
import { customElement, property, state } from "lit/decorators.js";
import { TickingClock, UrlStateController, baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-top-bar.js";
import { tillPath } from "../navigation.js";
import { t } from "../i18n/t.js";
import {
  emptiedScreenGuidance,
  kitchenScreenNoticeText,
  unavailableStyles,
} from "../kitchen-screen-notice.js";
import "../widgets/stale-since.js";
import "../widgets/station-queue.js";
import "../widgets/station-today.js";
import "../widgets/station-choice-dialog.js";
import "../widgets/kitchen-columns-dialog.js";
import { TABLE_REQUEST_LIMIT_MS, resendUnanswered } from "../state/draft-sync.js";
import { stationColumnNames } from "../widgets/station-queue.js";
import {
  type ColumnKey,
  type ColumnScope,
  type ColumnState,
  STATION_COLUMNS,
  setColumnVisible,
  toggleColumnCollapsed,
} from "../state/kitchen-columns.js";
import { KitchenColumnLayouts } from "../state/kitchen-column-layouts.js";
import type {
  KitchenNotice,
  StationQueueGroup,
  StationPrinterDown,
  TillApi,
} from "../api/client.js";
import type { DeviceStationScreen, Station, TicketState } from "../api/kitchen-api.js";
import type { ResolvedKitchenScreen, ScreenSlot } from "../api/device-session-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import {
  drawnDeviceStationBoards,
  stationChipFade,
  renderStationDevice,
  renderStationPicker,
  renderStationStatus,
  renderStationUnavailable,
  type StationBoardHost,
  worked,
} from "./till-station-board.js";
import { tillStationScreenStyles } from "./till-station-screen-styles.js";

/** How often the screen re-reads its queue and notices (plan decision D11). */
const REFRESH_MS = 15_000;

/**
 * How long a refresh read may stay out before it is cancelled: longer than {@link REFRESH_MS}, so a
 * slow server's answer still lands, and due well before the tick after next.
 */
const READ_LIMIT_MS = 25_000;

/** The board a Columns window edits: a station's, or the merged board's with no station. */
interface ColumnsWindow {
  stationId: string | undefined;
  boardName: string;
  opener: HTMLElement;
}

interface DishMove {
  workingOrderId: string;
  lineId: string;
  /** Every portion a grouped row moves; absent, the move is `lineId` alone. */
  lineIds?: string[];
  name: string;
  stationId: string | null;
  stations: Station[];
  busy: boolean;
  refusal: string | null;
  api: TillApi;
  deviceMode: boolean;
  generation: number;
  expectedEdit: BillEditExpected | null;
}

/** `hold-reload`: a request out until `until` settles, which a reload would cut off. */
export interface HoldReloadDetail {
  until: Promise<unknown>;
}

/**
 * The TILL station-display screen: one station's queue. It fetches its own data and handles the queue
 * widget's events itself, STOPPING them so the app (which handles the counter's own default-station
 * widget) never double-fires them. A failed state change is SWALLOWED and the reload reconciles the
 * queue to server truth.
 */
@customElement("till-station-screen")
export class TillStationScreen extends LitElement {
  constructor() {
    super();
    new TickingClock(this, REFRESH_MS, undefined, { onTick: () => void this.#refresh() });
  }
  readonly #tabClock = new TickingClock(
    this,
    20_000,
    () =>
      this.deviceMode &&
      this.#stationSettings.layout === "tabs" &&
      this.#controlledStations().length > 1,
  );

  static override styles = [
    localRefusalStyles,
    baseStyles,
    emptyReadMessageStyles,
    unavailableStyles,
    kitchenScreenLayout,
    kitchenHelpStyles,
    tillStationScreenStyles,
    kitchenStationSettingsStyles,
    stationTabsStyles,
  ];

  @property({ attribute: false }) api!: TillApi;
  /**
   * An always-on ENROLLED display: no login, its kitchen screen's stations, no picker and no
   * Back-to-counter. A 401 on its probe emits `device-unauthorized` so the app re-boots through the
   * front door.
   */
  @property() deviceMode = false;
  /** The screen the app already probed at cold boot, adopted ONCE so the mount does not read it again. */
  @property({ attribute: false }) initialDeviceStation?: DeviceStationScreen;
  @property({ attribute: false }) deviceHeader?: KitchenHeaderControls;
  @property({ attribute: false }) deviceId?: string;
  @property({ attribute: false }) serverOrigin?: string;
  @property({ type: Boolean }) embedded = false;
  @property({ attribute: false }) backKey: "station.back" | "action.back_to_floor" | "action.back" =
    "station.back";
  @property({ type: Boolean }) canMoveStation = false;

  @state() private stations: Station[] = [];
  @state() private lostStations: ScreenSlot[] = [];
  @state() private stationScreenGone = false;
  #choiceRead = false;
  #choiceRequest = 0;
  #appliedChoice = 0;
  #chosenIds: ReadonlySet<string> = new Set();
  // A closed station may send dishes to one outside the displayed choices.
  @state() private allStations: Station[] = [];
  @state() private activeStationId?: string;
  @state() private groups: StationQueueGroup[] = [];
  @state() private printersDown: StationPrinterDown[] = [];
  @state() private notices: KitchenNotice[] = [];
  @state() private deviceStations: DeviceStationScreen["stations"] = [];
  @state() private choices?: StationChoice[];
  @state() private settingsOpener?: HTMLElement;
  #canControl = false;
  readonly #stationSettings = new StationScreenSettings();
  @state() private reprintErrorCode?: string;
  @state() private acknowledgeError?: { code: string; noticeId: string };
  readonly #chipFade = stationChipFade();
  @state() private chipError?: string;
  @state() private bumpErrorCode?: string;
  @state() private stale = false;
  @state() private moving: DishMove | null = null;
  @state() private columnsWindow: ColumnsWindow | null = null;
  /** Why the last Move could not read the stations; its own field, so a queue read never clears it. */
  @state() private moveErrorCode?: string;
  #moveOpening = false;
  #moveGeneration = 0;
  #collectGeneration = 0;
  readonly #collecting = new Set<string>();
  #lastGoodAt = new Date();
  #initialConsumed = false;
  @property({ attribute: false }) live?: TillLiveConnection;
  #liveRefresh?: { stop(): void };
  #refreshLifetime!: AbortController;
  /**
   * Notices this screen has acknowledged, filtered out of every answer until one arrives without them:
   * a read that set out before the acknowledgement landed still lists the notice.
   */
  readonly #acknowledged = new Set<string>();

  /** Numbers every queue read; an answer is used only when its read set out after the one on screen. */
  #queueRequest = 0;
  #appliedRequest = 0;
  #failedRequest = 0;
  // Preserve the requested ID until the station list can validate it.
  #stationsLoaded = false;
  readonly #url = new UrlStateController(
    this,
    () => {
      if (this.#stationsLoaded && this.#ownsStationPath()) void this.#restoreStation();
    },
    tillPath,
  );

  #ownsStationPath(): boolean {
    return (
      this.isConnected &&
      !this.embedded &&
      !this.deviceMode &&
      this.#url.read("till-view") === "station"
    );
  }

  async #restoreStation(): Promise<void> {
    const requested = this.#ownsStationPath() ? this.#url.read("till-station") : null;
    const active =
      this.stations.find((station) => station.id === requested) ??
      this.stations.find((station) => station.isDefault) ??
      this.stations[0];
    if (active === undefined) {
      this.activeStationId = undefined;
      if (this.#ownsStationPath()) this.#url.write({ "till-station": null }, true);
      return;
    }
    await this.#selectStation(active.id, true);
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("deviceId") || changed.has("serverOrigin"))
      this.#stationSettings.restoreView(this.deviceId, this.#columnScope(undefined));
    const scopeKeys = ["api", "deviceMode", "deviceId"] as const;
    if (scopeKeys.some((key) => changed.has(key) && changed.get(key) !== undefined)) {
      this.#moveGeneration++;
      this.#moveOpening = false;
      this.moving = null;
    }
    if (scopeKeys.some((key) => changed.has(key))) this.columnsWindow = null;
    if (this.columnsWindow !== null && !this.#drawnBoards().includes(this.columnsWindow.stationId))
      this.columnsWindow = null;
  }

  #drawnBoards(): (string | undefined)[] {
    if (!this.deviceMode) return this.stations.length > 0 ? [this.activeStationId] : [];
    const { layout, selectedTab } = this.#stationSettings;
    return drawnDeviceStationBoards(this.#controlledStations(), layout, selectedTab);
  }

  readonly #layouts = new KitchenColumnLayouts(
    window.innerWidth < 1200
      ? setColumnVisible(STATION_COLUMNS, "overview", false)
      : STATION_COLUMNS,
  );

  #columnScope(stationId: string | undefined): ColumnScope | null {
    if (!this.deviceId || !this.serverOrigin) return null;
    return { venueId: this.serverOrigin, deviceId: this.deviceId, screen: "station", stationId };
  }

  #columnsFor(stationId?: string): ColumnState {
    return this.#layouts.get(this.#columnScope(stationId), stationId ?? "");
  }

  #keepColumns(stationId: string | undefined, layout: ColumnState): void {
    this.#layouts.keep(this.#columnScope(stationId), stationId ?? "", layout);
    this.requestUpdate();
  }

  #onToggleColumn(event: Event, stationId?: string): void {
    event.stopPropagation();
    const { key: column } = (event as CustomEvent<{ key: ColumnKey }>).detail;
    this.#keepColumns(stationId, toggleColumnCollapsed(this.#columnsFor(stationId), column));
  }

  #onOpenColumns(event: Event, stationId: string | undefined, boardName: string): void {
    event.stopPropagation();
    const { opener } = (event as CustomEvent<{ opener: HTMLElement }>).detail;
    this.columnsWindow = { stationId, boardName, opener };
  }

  #renderColumnsWindow(open: ColumnsWindow): TemplateResult {
    const { stationId } = open;
    return html`<till-kitchen-columns-dialog
      .layout=${this.#columnsFor(stationId)}
      .names=${stationColumnNames()}
      .boardName=${open.boardName}
      .opener=${open.opener}
      @column-move=${(event: Event) => {
        event.stopPropagation();
        this.#layouts.applyMove(this.#columnScope(stationId), stationId ?? "", event);
        this.requestUpdate();
      }}
      @column-show=${(event: Event) => {
        event.stopPropagation();
        this.#layouts.applyShow(this.#columnScope(stationId), stationId ?? "", event);
        this.requestUpdate();
      }}
      @close=${(event: Event) => {
        event.stopPropagation();
        if (this.columnsWindow === open) this.columnsWindow = null;
      }}
    ></till-kitchen-columns-dialog>`;
  }

  override connectedCallback(): void {
    this.#refreshLifetime = new AbortController();
    this.#stationSettings.restoreView(this.deviceId, this.#columnScope(undefined));
    super.connectedCallback();
    if (this.deviceMode) {
      void this.#loadDevice();
    } else {
      void this.#load();
    }
    this.#liveRefresh = queuedLiveRefresh(this.live, {
      types: TILL_LIVE_TYPES.station!,
      run: () => this.#refresh(),
    });
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#collectGeneration++;
    this.#moveGeneration++;
    this.#moveOpening = false;
    this.moving = null;
    this.#collecting.clear();
    this.#liveRefresh?.stop();
    this.#refreshLifetime.abort();
  }

  /**
   * Every tick reads afresh, even when the previous tick's read has not answered, so one read that
   * never answers cannot freeze the display; that read is cancelled at {@link READ_LIMIT_MS}, which
   * counts as a failed refresh.
   */
  async #refresh(): Promise<void> {
    const limit = limited(READ_LIMIT_MS, this.#refreshLifetime.signal);
    try {
      if (this.deviceMode) await this.#loadDevice(limit.signal);
      else await this.#load(limit.signal);
    } finally {
      limit.done();
    }
  }

  #isNewest(request: number): boolean {
    if (request <= this.#appliedRequest) return false;
    this.#appliedRequest = request;
    return true;
  }

  #readSucceeded(request: number): void {
    this.#lastGoodAt = new Date();
    if (request > this.#failedRequest) this.stale = false;
  }

  /** A failure of a read older than the answer on screen says nothing about that answer. */
  #readFailed(request: number): void {
    if (request <= this.#appliedRequest) return;
    this.stale = true;
    this.#failedRequest = Math.max(this.#failedRequest, request);
  }

  #adoptNotices(notices: KitchenNotice[]): void {
    this.#forgetUnlisted(notices);
    this.notices = this.#unacknowledged(notices);
  }

  #forgetUnlisted(notices: KitchenNotice[]): void {
    const listed = new Set(notices.map((notice) => notice.id));
    if (this.acknowledgeError && !listed.has(this.acknowledgeError.noticeId))
      this.acknowledgeError = undefined;
    for (const id of this.#acknowledged) if (!listed.has(id)) this.#acknowledged.delete(id);
  }

  #unacknowledged(notices: KitchenNotice[]): KitchenNotice[] {
    return notices.filter((notice) => !this.#acknowledged.has(notice.id));
  }

  async #load(signal?: AbortSignal): Promise<void> {
    const request = ++this.#choiceRequest;
    const choice = this.#readStationChoice(signal);
    try {
      const listed = await this.api.listStations({ signal });
      const screen = await choice;
      if (request < this.#appliedChoice) return;
      this.#appliedChoice = request;
      if (screen !== null || !this.#choiceRead) {
        this.#choiceRead = screen !== null;
        const slots = screen?.stations ?? [];
        this.#chosenIds = new Set(slots.filter((slot) => slot.available).map((slot) => slot.id));
        this.lostStations = slots.filter((slot) => !slot.available);
        this.stationScreenGone = screen?.available === false;
      }
      const chosen = this.#chosenIds;
      this.allStations = listed;
      if (screen === null) this.stale = true;
      this.stations = listed.filter((station) => chosen.has(station.id));
      this.#stationsLoaded = true;
    } catch {
      if (request > this.#appliedChoice) this.stale = true;
      return;
    }
    if (!this.isConnected) return;
    if (this.stations.some((station) => station.id === this.activeStationId))
      await this.#reload(signal);
    else await this.#restoreStation();
  }

  /** The device's station screen; undefined when it has none, null when the read failed. */
  async #readStationChoice(
    signal: AbortSignal | undefined,
  ): Promise<ResolvedKitchenScreen | undefined | null> {
    try {
      const { kitchenScreens } = await this.api.getDeviceIdentity({ signal });
      return kitchenScreens.find((screen) => screen.kind === "station");
    } catch {
      return null;
    }
  }

  /**
   * Any failure other than `device.unauthorized` is transient: keep the last-known queue rather than
   * tearing the kiosk down for a blip.
   */
  async #loadDevice(signal?: AbortSignal): Promise<void> {
    if (this.initialDeviceStation !== undefined && !this.#initialConsumed) {
      this.#initialConsumed = true;
      this.#adoptDeviceStation(this.initialDeviceStation, this.#queueRequest);
      return;
    }
    const request = ++this.#queueRequest;
    try {
      const answer = await this.#readDeviceStation(signal);
      if (this.#isNewest(request)) this.#adoptDeviceStation(answer, request);
    } catch (error) {
      if ((error as { code?: string }).code === "device.unauthorized") {
        this.dispatchEvent(
          new CustomEvent("device-unauthorized", { bubbles: true, composed: true }),
        );
      } else {
        this.#readFailed(request);
      }
    }
  }

  #readDeviceStation(signal: AbortSignal | undefined): Promise<DeviceStationScreen> {
    if (this.choices === undefined && signal === undefined)
      return this.api.getDeviceStationScreen();
    return this.api.getDeviceStationScreen({
      signal,
      ...this.#stationSettings.readFilters(this.choices),
    });
  }

  #adoptDeviceStation(answer: DeviceStationScreen, request: number): void {
    const { stations } = answer;
    // A refused bump's own reload lands here too, so the line clears only when the stations change.
    const ids = (list: readonly { id: string }[]) => list.map((station) => station.id).join("\n");
    if (ids(stations) !== ids(this.deviceStations)) this.bumpErrorCode = undefined;
    this.#forgetUnlisted(stations.flatMap((station) => (worked(station) ? station.notices : [])));
    this.deviceStations = stations.map((station) =>
      worked(station)
        ? {
            ...station,
            printersDown: station.printersDown ?? [],
            notices: this.#unacknowledged(station.notices),
          }
        : station,
    );
    this.#readSucceeded(request);
    if (answer.canControl !== undefined) {
      this.#canControl = answer.canControl;
      if (this.#resolveStationChoices()) void this.#refresh();
    }
    this.#publishDeviceStation();
  }

  #publishDeviceStation(): void {
    this.dispatchEvent(
      new CustomEvent<DeviceStationScreen>("station-screen-snapshot", {
        detail: {
          stations: this.deviceStations,
          ...(this.choices === undefined ? {} : { canControl: this.#canControl }),
        },
        bubbles: true,
        composed: true,
      }),
    );
  }

  async #reload(signal?: AbortSignal, refreshStations = false): Promise<void> {
    if (this.deviceMode) {
      const request = ++this.#queueRequest;
      try {
        const answer = await this.#readDeviceStation(signal);
        if (this.#isNewest(request)) this.#adoptDeviceStation(answer, request);
      } catch {
        this.#readFailed(request);
      }
      return;
    }
    if (this.activeStationId === undefined) return;
    const request = ++this.#queueRequest;
    try {
      const [{ items, notices, printersDown }, stations] = await Promise.all([
        signal === undefined
          ? this.api.getStationQueue(this.activeStationId)
          : this.api.getStationQueue(this.activeStationId, { signal }),
        refreshStations ? this.api.listStations({ signal }) : Promise.resolve(this.allStations),
      ]);
      if (this.isConnected && this.#isNewest(request)) {
        const chosen = this.#chosenIds;
        this.allStations = stations;
        this.stations =
          chosen === null ? stations : stations.filter((station) => chosen.has(station.id));
        this.groups = items;
        this.printersDown = printersDown ?? [];
        this.#adoptNotices(notices);
        this.#readSucceeded(request);
      }
    } catch {
      this.#readFailed(request);
    }
  }

  async #selectStation(id: string, replace = false): Promise<void> {
    // No queue read happens before the first pick (`#reload` returns while no station is picked),
    // so there is nothing to reset and the clock keeps the creation time.
    if (this.activeStationId !== undefined && this.activeStationId !== id) {
      this.groups = [];
      this.notices = [];
      this.printersDown = [];
      this.bumpErrorCode = undefined;
      this.acknowledgeError = undefined;
      // Reads still out are for the station being left.
      this.#appliedRequest = this.#queueRequest;
      this.#lastGoodAt = new Date();
      this.stale = false;
    }
    this.activeStationId = id;
    if (this.#ownsStationPath()) this.#url.write({ "till-station": id }, replace);
    await this.#reload();
  }

  #back(): void {
    this.dispatchEvent(new CustomEvent("back-to-counter", { bubbles: true, composed: true }));
  }

  async #advance(call: () => Promise<void>): Promise<void> {
    this.bumpErrorCode = undefined;
    try {
      await call();
    } catch (error) {
      if (this.#switched(error)) return;
      if ((error as { code?: unknown } | null)?.code === "storage.disk_full")
        this.bumpErrorCode = "storage.disk_full";
      // Any other refusal: the reload reconciles the queue to server truth.
    }
    await this.#reload();
  }

  #switched(error: unknown): boolean {
    if (!this.deviceMode || (error as { code?: unknown } | null)?.code !== "device.unauthorized")
      return false;
    this.dispatchEvent(
      new CustomEvent("kitchen-screen-changed", {
        detail: { from: "station" },
        bubbles: true,
        composed: true,
      }),
    );
    return true;
  }

  async #onAdvanceTicketItem(event: Event): Promise<void> {
    event.stopPropagation();
    const { itemId, stationId, to } = (
      event as CustomEvent<{
        itemId: string;
        stationId: string;
        to: Exclude<TicketState, "queued">;
      }>
    ).detail;
    await this.#advance(() =>
      this.deviceMode
        ? this.api.deviceAdvance(itemId, to)
        : this.api.advanceTicketItem(itemId, stationId, to),
    );
  }

  async #onAdvanceDishes(event: Event): Promise<void> {
    event.stopPropagation();
    const { itemIds, stationId, to } = (
      event as CustomEvent<{
        itemIds: readonly string[];
        stationId: string;
        to: Exclude<TicketState, "queued">;
      }>
    ).detail;
    // In turn, never Promise.all: the dishes move in the order the cook sees, and the first refusal
    // stops the rest.
    await this.#advance(async () => {
      for (const itemId of itemIds) {
        await (this.deviceMode
          ? this.api.deviceAdvance(itemId, to)
          : this.api.advanceTicketItem(itemId, stationId, to));
      }
    });
  }

  async #onMarkCollected(event: Event): Promise<void> {
    event.stopPropagation();
    // A device holds no session for this verb; the advance-only widget hides the button, and this guards
    // a stray composed event.
    if (this.deviceMode) return;
    const { orderId } = (event as CustomEvent<{ orderId: string }>).detail;
    if (this.#collecting.has(orderId)) return;
    this.#collecting.add(orderId);
    const generation = this.#collectGeneration;
    const submissionId = crypto.randomUUID();
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      await this.#advance(() => {
        const sent = resendUnanswered(
          (signal) => this.api.markCollected(orderId, submissionId, { signal }),
          limit.signal,
          () => this.isConnected && generation === this.#collectGeneration,
        );
        this.dispatchEvent(
          new CustomEvent<HoldReloadDetail>("hold-reload", {
            detail: { until: sent },
            bubbles: true,
            composed: true,
          }),
        );
        return sent;
      });
    } finally {
      limit.done();
      if (generation === this.#collectGeneration) this.#collecting.delete(orderId);
    }
  }

  async #onReprintOrder(event: Event): Promise<void> {
    event.stopPropagation();
    if (this.deviceMode) return;
    const { orderId } = (event as CustomEvent<{ orderId: string }>).detail;
    this.reprintErrorCode = undefined;
    try {
      await this.api.reprintOrder(orderId);
    } catch (error) {
      // Reprinting changes no order state, so a refresh cannot show the failure.
      this.reprintErrorCode = (error as { code?: string }).code ?? "server.internal";
    }
  }

  async #onAcknowledgeNotice(event: Event): Promise<void> {
    event.stopPropagation();
    const { noticeId } = (event as CustomEvent<{ noticeId: string }>).detail;
    this.acknowledgeError = undefined;
    try {
      await (this.deviceMode
        ? this.api.deviceAcknowledgeKitchenNotice(noticeId)
        : this.api.acknowledgeKitchenNotice(noticeId));
    } catch (error) {
      if (this.#switched(error)) return;
      if ((error as { code?: string }).code !== "kitchen_notice.not_found") {
        this.acknowledgeError = {
          code: (error as { code?: string }).code ?? "server.internal",
          noticeId,
        };
        return;
      }
    }
    this.#acknowledged.add(noticeId);
    this.notices = this.notices.filter((notice) => notice.id !== noticeId);
    this.deviceStations = this.deviceStations.map((station) =>
      worked(station) ? { ...station, notices: this.#unacknowledged(station.notices) } : station,
    );
    if (this.deviceMode) this.#publishDeviceStation();
  }

  #canMove(): boolean {
    return this.canMoveStation;
  }

  async #onMoveStation(event: Event): Promise<void> {
    event.stopPropagation();
    if (!this.#canMove() || this.moving !== null || this.#moveOpening) return;
    const detail = (
      event as CustomEvent<
        Pick<DishMove, "workingOrderId" | "lineId" | "lineIds" | "name" | "stationId">
      >
    ).detail;
    this.#moveOpening = true;
    this.moveErrorCode = undefined;
    const limit = limited(READ_LIMIT_MS);
    const api = this.api;
    const deviceMode = this.deviceMode;
    const generation = this.#moveGeneration;
    const live = () =>
      this.isConnected &&
      api === this.api &&
      deviceMode === this.deviceMode &&
      generation === this.#moveGeneration;
    try {
      const stations = await (deviceMode
        ? api.deviceStations({ signal: limit.signal })
        : api.listStations({ signal: limit.signal }));
      if (!live()) return;
      const bill = deviceMode
        ? null
        : await api.getFindBill(detail.workingOrderId, { signal: limit.signal });
      if (!live()) return;
      const expectedEdit =
        bill?.partyId == null || bill.edit == null
          ? null
          : {
              billId: bill.edit.billId,
              editorVersion: bill.edit.editorVersion,
              draftId: bill.edit.draftId,
              draftRevision: bill.edit.draftRevision,
            };
      this.moving = {
        ...detail,
        stations,
        busy: false,
        refusal: null,
        api,
        deviceMode,
        generation,
        expectedEdit,
      };
    } catch (error) {
      if (live() && !this.#switched(error)) {
        const code = (error as { code?: unknown }).code;
        this.moveErrorCode = typeof code === "string" ? code : "server.internal";
      }
    } finally {
      limit.done();
      if (live()) this.#moveOpening = false;
    }
  }

  async #onStationChosen(event: Event, open: DishMove): Promise<void> {
    const live = () =>
      this.isConnected &&
      open.api === this.api &&
      open.deviceMode === this.deviceMode &&
      open.generation === this.#moveGeneration;
    if (this.moving !== open || !live()) return;
    const { stationId } = (event as CustomEvent<{ stationId: string | null }>).detail;
    if (open.busy || stationId === null || stationId === open.stationId) return;
    const body = {
      submissionId: crypto.randomUUID(),
      lineIds: open.lineIds ?? [open.lineId],
      stationId,
    };
    const busy = { ...open, busy: true, refusal: null };
    this.moving = busy;
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const sent = resendUnanswered(
        (signal) =>
          open.deviceMode
            ? open.api.deviceMoveDishStation(open.workingOrderId, body, { signal })
            : open.api.moveDishStation(
                open.workingOrderId,
                { ...body, expectedEdit: open.expectedEdit },
                { signal },
              ),
        limit.signal,
        live,
      );
      // The till app counts it, so a box update does not reload the page while it is out.
      this.dispatchEvent(
        new CustomEvent<HoldReloadDetail>("hold-reload", {
          detail: { until: sent },
          bubbles: true,
          composed: true,
        }),
      );
      await sent;
      if (!live()) return;
      if (this.moving === busy) this.moving = null;
    } catch (error) {
      if (!live()) return;
      if (this.#switched(error)) {
        if (this.moving === busy) this.moving = null;
        return;
      }
      const code = (error as { code?: unknown }).code;
      if (this.moving === busy)
        this.moving = { ...open, refusal: typeof code === "string" ? code : "server.internal" };
    } finally {
      limit.done();
    }
    if (live()) await this.#reload();
  }

  #renderMoveDialog(open: DishMove): TemplateResult {
    return html`<till-station-choice-dialog
      mode="move"
      .dishName=${open.name}
      .stations=${open.stations}
      .currentStationId=${open.stationId}
      .busy=${open.busy}
      .refusal=${open.refusal}
      @station-chosen=${(event: Event) => {
        event.stopPropagation();
        void this.#onStationChosen(event, open);
      }}
      @close=${(event: Event) => {
        event.stopPropagation();
        if (this.moving === open) this.moving = null;
      }}
    ></till-station-choice-dialog>`;
  }

  override render() {
    return html`${this.deviceMode ? this.#renderDevice() : this.#renderOperator()}${
      this.moving === null ? nothing : this.#renderMoveDialog(this.moving)
    }${this.columnsWindow === null ? nothing : this.#renderColumnsWindow(this.columnsWindow)}${leavingSheet(
      this.settingsOpener && this.choices
        ? kitchenStationSettings({
            anchor: this.settingsOpener,
            choices: this.choices,
            canControl: this.#canControl,
            layout: this.#stationSettings.layout,
            chooseLayout: (layout) => {
              this.#stationSettings.chooseLayout(this.deviceId, layout);
              this.requestUpdate();
              void this.#refresh();
            },
            close: () => {
              this.settingsOpener = undefined;
            },
            choose: (id, role) => {
              this.#stationSettings.choose(id, role);
              if (this.#resolveStationChoices()) void this.#refresh();
            },
          })
        : nothing,
    )}`;
  }

  #renderOperator(): TemplateResult {
    return this.#renderQueueSurface({
      showBack: true,
      body: html`${this.#renderStatus()}${
        this.stationScreenGone
          ? html`<p class="unavailable" role="status" data-unavailable>
              ${kitchenScreenNoticeText({ kind: "unavailable", screen: "station" })}
            </p>`
          : nothing
      }
      ${this.lostStations.map((station) => renderStationUnavailable(station.name))}
      ${
        this.stations.length > 0
          ? this.#body()
          : this.stationScreenGone || this.lostStations.length > 0
            ? emptiedScreenGuidance(this.stationScreenGone)
            : this.stale && !this.#choiceRead
              ? html`<p class="empty">${t("kitchen_screen.read_failed")}</p>`
              : emptyReadMessage(t("station.no_stations"))
      }`,
    });
  }

  #resolveStationChoices(): boolean {
    const before = JSON.stringify(this.choices?.map(({ station, role }) => [station.id, role]));
    this.choices = this.#stationSettings.resolve(
      this.#columnScope(undefined),
      this.deviceStations,
      this.#canControl,
    );
    return before !== JSON.stringify(this.choices.map(({ station, role }) => [station.id, role]));
  }

  #controlledStations(): DeviceStationScreen["stations"] {
    return this.choices === undefined
      ? this.deviceStations
      : this.choices.flatMap(({ station, role }) => (role === "control" ? [station] : []));
  }

  #renderDevice(): TemplateResult {
    const view = renderStationDevice({
      choices: this.choices,
      controlled: this.#controlledStations(),
      watched: stationIds(this.choices, "watch"),
      header: this.deviceHeader,
      layout: this.#stationSettings.layout,
      selected: this.#stationSettings.selectedTab,
      now: this.#tabClock.now,
      select: (id) => {
        this.#stationSettings.chooseTab(this.#columnScope(undefined), id);
        this.requestUpdate();
      },
      live: this.live,
      host: {
        ...this.#boardHost,
        api: this.api,
        reload: () => this.#reload(),
        chipFade: this.#chipFade,
        chipError: this.chipError,
        reportChipError: (code) => {
          this.chipError = code;
        },
      },
      status: this.#renderStatus(),
      open: (opener) => {
        this.settingsOpener = opener;
      },
    });
    return view.watch ? view.body : this.#renderQueueSurface({ showBack: false, body: view.body });
  }

  get #boardHost(): StationBoardHost {
    return {
      canMove: () => this.#canMove(),
      columnsFor: (stationId) => this.#columnsFor(stationId),
      onToggleColumn: (event, stationId) => this.#onToggleColumn(event, stationId),
      onOpenColumns: (event, stationId, name) => this.#onOpenColumns(event, stationId, name),
    };
  }

  #renderQueueSurface(opts: { showBack: boolean; body: TemplateResult }): TemplateResult {
    return html`
      <section
        class="screen"
        aria-label=${t("station.title")}
        ?data-device-header=${this.deviceHeader !== undefined}
        @advance-ticket-item=${(event: Event) => void this.#onAdvanceTicketItem(event)}
        @advance-dishes=${(event: Event) => void this.#onAdvanceDishes(event)}
        @mark-collected=${(event: Event) => void this.#onMarkCollected(event)}
        @reprint-order=${(event: Event) => void this.#onReprintOrder(event)}
        @acknowledge-notice=${(event: Event) => void this.#onAcknowledgeNotice(event)}
        @move-station=${(event: Event) => void this.#onMoveStation(event)}
      >
        ${
          this.embedded || this.deviceHeader
            ? nothing
            : opts.showBack
              ? html`<wt-top-bar
                  wrap-heading
                  ?data-counter-back=${this.backKey === "station.back"}
                  .heading=${this.#activeStation?.name ?? t("station.title")}
                  .backLabel=${t(this.backKey === "station.back" ? "tab.counter" : this.backKey === "action.back_to_floor" ? "tab.floor" : "action.back")}
                  .backAccessibleLabel=${t(this.backKey)}
                  @wt-back=${() => this.#back()}
                ></wt-top-bar>`
              : html`<header><h1 class="title">${t("station.title")}</h1></header>`
        }
        ${opts.body}
      </section>
    `;
  }

  #renderStatus(): TemplateResult {
    return renderStationStatus({
      stale: this.stale,
      lastGoodAt: this.#lastGoodAt,
      bumpErrorCode: this.bumpErrorCode,
      reprintErrorCode: this.reprintErrorCode,
      moveErrorCode: this.moveErrorCode,
      acknowledgeError: this.acknowledgeError,
      resting: () => this,
      clear: (key) => {
        this[key] = undefined;
      },
    });
  }

  get #activeStation(): Station | undefined {
    return this.stations.find((station) => station.id === this.activeStationId);
  }

  #body(): TemplateResult {
    return renderStationPicker({
      host: { ...this.#boardHost, api: this.api, reload: () => this.#reload(undefined, true) },
      stations: this.stations,
      allStations: this.allStations,
      active: this.#activeStation,
      queue: this.groups,
      notices: this.notices,
      printersDown: this.printersDown,
      choose: (id) => void this.#selectStation(id),
    });
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-station-screen": TillStationScreen;
  }
}
