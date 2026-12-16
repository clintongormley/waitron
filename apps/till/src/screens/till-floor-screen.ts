import type { PlanRect } from "@waitron/ui";
import "@waitron/ui/src/components/wt-lozenge.js";
import {
  floorCollectionMark,
  pendingFloorControls,
  floorZoneControls,
  type FloorChooserActions,
  type FloorCollectionChoice,
} from "../widgets/floor-bar.js";
import { floorScreenLayoutStyles } from "../widgets/floor-bar-styles.js";
import { TILL_LIVE_TYPES, type TillLiveConnection } from "../api/live-connection.js";
import { liveGate } from "../state/live-gate.js";
import {
  counterAlertAt,
  watchCounterOrders,
  type CounterReadyZone,
} from "../state/counter-ready.js";
import { servicePeriodStyles } from "../widgets/service-period.js";
import { tillPath } from "../navigation.js";
import { LitElement, type PropertyValues, type TemplateResult, html, nothing } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { floorListCard } from "./floor-list-cards.js";
import type { FloorSeating } from "./floor-seating.js";
import { floorMapPanel, floorTrayItem } from "./till-floor-map-panel.js";
import { floorMapStyles } from "./floor-map-styles.js";
import { tillFloorScreenStyles } from "./till-floor-screen-styles.js";
import {
  floorColumns,
  floorOverview,
  floorOverviewMap,
  smallMapRoom,
  smallMapWidth,
  floorOverviewStyles,
} from "./floor-overview.js";
import type { CounterZoneSummary } from "../state/counter-zone-summaries.js";
import {
  ALL_ZONES_KEY,
  AllZonesPaging,
  floorZoneDots,
  floorZonePagingStyles,
  swipeRooms,
  zoneCycle,
  ZonePageKeys,
  ZonePageSlide,
} from "./floor-zone-paging.js";
import { LANDSCAPE_PHONE, PHONE_WIDTH } from "../widgets/chooser-styles.js";
import type { FloorView, FloorViewChoices } from "../state/floor-view-memory.js";
import { MediaQueryController } from "@waitron/ui";
import type { FirstReadView } from "../state/first-read.js";
import {
  firstFloorRead,
  firstReadNoticeStyles,
  floorEmptyState,
  offlineFloorNotice,
} from "../widgets/first-read-notice.js";
import { customElement, property, state } from "lit/decorators.js";
import { FloorTablePress, floorTablePressStyles } from "./floor-table-press.js";
import { baseStyles, UrlStateController, floorRingStyles, floorTrayStyles } from "@waitron/ui";
import type { WtFloorMap } from "@waitron/ui";
import { fill, t } from "../i18n/t.js";
import type { FloorDetailsOptions } from "../widgets/floor-table-menu.js";
import { FloorBookingMove, type FloorRefusal } from "../widgets/floor-move-booking.js";
import { FloorDeliveryMove } from "../widgets/floor-move-delivery.js";
import "../widgets/floor-zone-menu.js";
import { codeMessage } from "../i18n/codes.js";
import { needsMovingToday, type CarriedRevision } from "../state/floor-today.js";
import { floorMapCopy } from "../state/floor-map.js";
import type { TillApi } from "../api/client.js";
import type { FloorZone, TableState } from "../api/floor-api.js";
import { delayUntil, nextCountdownChange, reminderDueAt } from "../state/release-reminder.js";
import { nextMapJobMinute } from "../state/floor-look.js";
import { signalChipStyles } from "../widgets/signal-chips.js";
import { stepChipStyles, warningAnswerDetail, warningCardStyles } from "../widgets/step-chip.js";
import type { WarningReply } from "../widgets/step-chip.js";
import { FirstWidth } from "../widgets/first-width.js";
import { helpAnchorStyles, helpBadge } from "../widgets/help-badge.js";
import {
  floorJobList,
  floorJobListStyles,
  floorStationList,
  floorStationSummary,
  transferJobs,
} from "./floor-job-list.js";
import type { DepartmentTransfer } from "../api/department-transfers-api.js";
import { floorJobs, nextJobMinute, nextTransferJobMinute } from "../state/floor-jobs.js";
import {
  FloorJobActions,
  type FloorBillRequest,
  type FloorJobSettled,
} from "../state/floor-job-actions.js";

import { needsClearing } from "./floor-table-indicators.js";

import {
  FloorLayoutEdits,
  type FloorJoinRefusal,
  type FloorRefreshDetail,
  type Refused,
} from "./till-floor-layout-edits.js";
import {
  FloorTableDialogs,
  type FloorTableDetails,
  type Renaming,
} from "./till-floor-table-dialogs.js";
import { FloorRefusalBox, floorRefusalStyles, floorScroller } from "./floor-refusal-box.js";
import { floorRefusalText } from "./till-floor-refusal-text.js";
import { FloorZones, type ZoneOnScreen } from "./till-floor-zones.js";

export type {
  FloorJoinRefusal,
  FloorRefreshDetail,
  TodayAction,
} from "./till-floor-layout-edits.js";

@customElement("till-floor-screen")
export class TillFloorScreen extends LitElement {
  static override styles = [
    baseStyles,
    servicePeriodStyles,
    floorTrayStyles,
    floorScreenLayoutStyles,
    floorJobListStyles,
    floorTablePressStyles,
    firstReadNoticeStyles,
    floorMapStyles,
    floorRefusalStyles,
    floorOverviewStyles,
    floorZonePagingStyles,
    floorRingStyles,
    signalChipStyles,
    stepChipStyles,
    warningCardStyles,
    helpAnchorStyles,
    tillFloorScreenStyles,
  ];

  @property({ attribute: false }) zones: FloorZone[] = [];
  @property({ attribute: false }) tables: TableState[] = [];
  /** When the read that drew `tables` started, numbered by `nextFloorMoment`. */
  @property({ attribute: false }) tablesReadAt = 0;
  @property({ attribute: false }) tablesAnswered = false;
  @property({ attribute: false }) floorReadFailed = false;
  @property({ attribute: false }) firstRead?: FirstReadView;
  @property({ attribute: false }) offlineAt?: number;
  @property({ attribute: false }) offlineRetrying = false;
  @property({ attribute: false }) answeringWarnings: ReadonlySet<string> = new Set();
  @property({ attribute: false }) showOfflineNotice = true;
  @property({ attribute: false }) rememberedPlan?: ReadonlyMap<string, PlanRect[]>;
  @property({ attribute: false }) knownZones?: readonly Pick<FloorZone, "id" | "name">[];
  @property({ attribute: false }) onZoneShown?: (zone: Pick<FloorZone, "id" | "name">) => void;
  /** Rooms' revisions a change the app sent was answered with, as `tablesReadAt` is numbered. */
  @property({ attribute: false }) carriedRevisions: ReadonlyMap<string | null, CarriedRevision> =
    new Map();
  @property({ attribute: false }) api?: TillApi;
  @property({ attribute: false }) offerJoinConflicts?: (refusal: FloorJoinRefusal) => boolean;
  @property({ attribute: false }) operatorSession = 0;
  @property({ attribute: false }) personId = "";
  @property({ attribute: false }) canChangeToday = false;
  @property({ attribute: false }) canAnswerWarnings = false;
  @property({ attribute: false }) pendingDraftSave?: FloorDetailsOptions["pendingDraftSave"];
  @property({ attribute: false }) canCollectFloorJobs = false;
  @property({ attribute: false }) floorBillRequest?: FloorBillRequest;
  @property({ attribute: false }) floorJobSettled?: FloorJobSettled;
  @property({ attribute: false }) canPayFloorJobs = false;
  @property({ attribute: false }) hasSavedFloorDraft?: (
    party: NonNullable<TableState["party"]>,
  ) => boolean;
  readonly #jobActions = new FloorJobActions(this, (cause) => {
    this.refusal = cause === null ? null : floorRefusalText(this.tables, (cause ?? {}) as Refused);
  });
  #jobChange = Number.POSITIVE_INFINITY;
  /** The device has a station view, so each station's ready work links into it. */
  @property({ attribute: false }) canOpenStation = false;
  /** On a handheld, which draws the Ready bar in place of the stations' summary. */
  @property({ type: Boolean }) handheld = false;
  /**
   * `undefined` checks the live `prefers-reduced-motion` query on every render; a test injects a value.
   *
   * NO `TickingClock` here, unlike the station and expo views: the read-model ships each table's
   * ALREADY-REDUCED `timingBand`, never the per-line ages and thresholds, so a tick would re-render
   * identical classes. A table crossing into a worse band shows on the next refresh.
   */
  @property({ attribute: false }) reducedMotion?: boolean;
  /** Injectable clock; unset reads the real one, and `#watchReminders` schedules the redraws. */
  @property({ attribute: false }) now?: number;

  @state() private activeZone: string | undefined = undefined;
  @state() private collectionStation: FloorCollectionChoice | null = null;
  @property() selectedZoneId: string | undefined = undefined;
  /** List or Map as this device last chose it for each zone; unset, each zone derives its view. */
  @property({ attribute: false }) viewMemory?: FloorViewChoices;
  /** A toggle tap this session, per zone (`undefined` on a floor with no zones); it wins over
   * `viewMemory`, and a zone with neither derives its view. */
  @state() private viewOverride: ReadonlyMap<string | undefined, FloorView> = new Map();
  @state() private seating: FloorSeating | null = null;
  @state() private refusedZoneId: string | null = null;
  /** The table tapped on the map that needs clearing. */
  @state() private clearing: TableState | null = null;
  @state() private moving: TableState | null = null;
  /** The table whose details sheet is open, read afresh from `tables` on each render. */
  @state() private details: FloorTableDetails | null = null;
  @state() private refusal: FloorRefusal = null;
  readonly #refusalBox = new FloorRefusalBox(this, () => (this.refusal = null));
  @state() private renaming: Renaming | null = null;

  readonly #layoutEdits = new FloorLayoutEdits({
    host: this,
    zone: () => this.#zone,
    openTable: (table, seat, seatingRefusal) =>
      this.#tableDialogs.openTable(table, seat, seatingRefusal),
    shownAs: (table) => this.#tableDialogs.shownAs(table),
    linkOf: (table) => this.#tableDialogs.linkOf(table),
    linkName: (linkId) => this.#tableDialogs.linkName(linkId),
    mergeName: (table) => this.#tableDialogs.mergeName(table),
    refusalText: (refused, withBookingTime) =>
      floorRefusalText(this.tables, refused, withBookingTime),
    setRefusal: (refusal, booked) => (this.refusal = this.#bookingMove.offer(refusal, booked)),
    clearRefusedZone: () => {
      this.refusedZoneId = null;
    },
    requestFloorRefresh: (detail) => this.#requestFloorRefresh(detail),
    openRename: (table) => {
      this.renaming = this.#tableDialogs.renameOpening(table);
    },
    renaming: () => this.renaming,
    renameShown: (renaming) => this.#tableDialogs.renameShown(renaming),
    setRenaming: (renaming) => {
      this.renaming = renaming;
    },
  });

  readonly #url = new UrlStateController(
    this,
    () => {
      const zone = this.#url.read("till-zone");
      this.activeZone = zone === null || zone === "" ? undefined : zone;
    },
    tillPath,
  );

  #zone!: ZoneOnScreen;
  readonly #zones = new FloorZones();
  #drawnAt = 0;
  #reminderTimer?: ReturnType<typeof setTimeout>;
  @property({ attribute: false }) live?: TillLiveConnection;
  #rereadTimer?: { stop(): void };

  readonly #overviewSize = new FirstWidth(
    this,
    // Not a card: a block sharing its row is narrower than the small maps.
    () => this.shadowRoot?.querySelector(".overview-stack") ?? null,
    // No notice, transfer or card on the floor changes the scroller's height.
    () => {
      const page = floorScroller(this);
      // Sideways, how far the first name wraps depends on whether its room is a block: one line.
      const name = this.#sideways.matches
        ? ".overview-name-probe"
        : ".overview-stack [data-floor-overview-zone] > span";
      return page ? [page, this.shadowRoot!.querySelector(name)!] : [];
    },
  );
  readonly #phone = new MediaQueryController(this, PHONE_WIDTH);
  readonly #sideways = new MediaQueryController(this, LANDSCAPE_PHONE);
  readonly #bookingMove = new FloorBookingMove(this, (moved) =>
    this.#requestFloorRefresh(undefined, moved),
  );
  readonly #deliveryMove = new FloorDeliveryMove(this, () => this.#requestFloorRefresh());

  readonly #tableDialogs = new FloorTableDialogs({
    host: this,
    zone: () => this.#zone,
    showAllZones: () => this.#showAllZones,
    drawnAt: () => this.#drawnAt,
    emit: (type, detail) => this.#emit(type, detail),
    layoutEdits: this.#layoutEdits,
    jobActions: this.#jobActions,
    deliveryMove: this.#deliveryMove,
    seating: () => this.seating,
    setSeating: (value) => {
      this.seating = value;
    },
    clearing: () => this.clearing,
    setClearing: (value) => {
      this.clearing = value;
    },
    moving: () => this.moving,
    setMoving: (value) => {
      this.moving = value;
    },
    details: () => this.details,
    setDetails: (value) => {
      this.details = value;
    },
    renaming: () => this.renaming,
    setRenaming: (value) => {
      this.renaming = value;
    },
    setRefusal: (value) => {
      this.refusal = value;
    },
    setRefusedZoneId: (value) => {
      this.refusedZoneId = value;
    },
  });

  constructor() {
    super();
    new FloorTablePress(
      this,
      (id) => this.tables.find((table) => table.id === id)?.party?.id,
      (tableId, restoreFocus, draft) =>
        this.#tableDialogs.showDetails(tableId, restoreFocus, draft),
    );
    const page = (direction: -1 | 1) => this.#pageZone(direction);
    new AllZonesPaging(this, () => this.shadowRoot?.querySelector("[data-all-zones-paging]"), page);
    new ZonePageKeys(this, page);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // The timers stopped while the screen was off the page. A reminder that fell due meanwhile
    // redraws at once; the floor's re-read waits a full 15 s.
    if (this.hasUpdated) {
      this.#watchReminders();
      this.#watchFloor();
      this.requestUpdate();
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#layoutEdits.disconnected();
    this.#bookingMove.clearTakeOff();
    clearTimeout(this.#reminderTimer);
    this.#rereadTimer?.stop();
    this.#rereadTimer = undefined;
    this.#counterWatch?.stop();
    this.#counterWatch = undefined;
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("live")) {
      this.#rereadTimer?.stop();
      this.#rereadTimer = undefined;
    }
    if (changed.has("api") || changed.has("operatorSession") || changed.has("selectedZoneId"))
      this.#layoutEdits.clearJoin();
    if (changed.has("selectedZoneId")) {
      this.activeZone = this.selectedZoneId;
    }
    if (this.seating !== null && !this.canChangeToday) {
      this.seating = null;
      this.refusal = codeMessage("device.forbidden_action");
    }
    if (
      this.seating !== null &&
      [this.seating.table.id, ...(this.seating.withTableIds ?? [])].some(
        (id) => !this.tables.some((table) => table.id === id),
      )
    )
      this.seating = null;
    if (this.clearing !== null && !this.tables.some((table) => table.id === this.clearing!.id))
      this.clearing = null;
    if (
      this.moving !== null &&
      !this.tables.some((table) => table.id === this.moving!.id && needsMovingToday(table))
    )
      this.moving = null;
    this.#drawnAt = this.now ?? Date.now();
    if (this.details !== null && !this.tables.some((table) => table.id === this.details!.tableId))
      this.details = null;
    this.#zone = this.#zoneOnScreen();
    this.#layoutEdits.retireStale();
    this.#zone = this.#zoneOnScreen();
    this.refusal = this.#bookingMove.reconcile(this.#zone, this.refusal);
    this.#layoutEdits.reconcileDialogs();
    if (this.renaming !== null && this.#tableDialogs.renameShown(this.renaming) === undefined) {
      if (this.renaming.refusal !== null) this.refusal = codeMessage(this.renaming.refusal.code);
      this.renaming = null;
    }
  }

  @property({ attribute: false }) useFloorFooter = false;
  @property({ type: Boolean, attribute: "data-wide-floor", reflect: true }) wideFloor = false;

  get #compactFloor(): boolean {
    return this.useFloorFooter && !this.wideFloor;
  }
  @property({ type: Boolean }) allZones = false;
  @property({ attribute: false }) setAllZones?: (all: boolean) => void;
  /** Called as a person chooses a room or All zones, which may open only after a slide. */
  @property({ attribute: false }) zoneChosen?: () => void;
  @property({ attribute: false }) writeZone?: (changes: Record<string, string>) => void;
  @property({ attribute: false }) counterReady: readonly CounterReadyZone[] = [];
  @property({ attribute: false }) counterCards: readonly CounterZoneSummary[] = [];
  @property({ attribute: false }) openCounterFromCard?: FloorChooserActions["openCounter"];
  @property({ attribute: false }) incomingTransfers: readonly DepartmentTransfer[] = [];
  @property({ attribute: false }) refreshCounterOrders?: () => void;
  #counterWatch?: { stop(): void };

  get #showAllZones(): boolean {
    return this.useFloorFooter && this.allZones;
  }
  #footerZone?: ZoneOnScreen;
  #shownZone?: FloorZone;

  override updated(changed: PropertyValues<this>): void {
    this.toggleAttribute(
      "data-floor-job-list",
      this.shadowRoot!.querySelector(".screen > [data-floor-job-list]") !== null,
    );
    this.toggleAttribute(
      "data-floor-overview-map",
      this.shadowRoot!.querySelector(".overview-stack") !== null,
    );
    if (
      this.useFloorFooter &&
      (this.#footerZone !== this.#zone ||
        changed.has("firstRead") ||
        changed.has("offlineAt") ||
        changed.has("tablesAnswered") ||
        changed.has("knownZones") ||
        changed.has("counterReady"))
    )
      this.dispatchEvent(new Event("floor-footer-update", { bubbles: true }));
    this.#footerZone = this.useFloorFooter ? this.#zone : undefined;
    if (this.onZoneShown !== undefined && this.firstRead === undefined && this.tablesAnswered) {
      const zone = this.zones.find(({ id }) => id === this.#zone.activeKey);
      if (zone !== this.#shownZone && zone !== undefined) this.onZoneShown(zone);
      this.#shownZone = zone;
    }
    this.#watchReminders();
    this.#watchFloor();
    if (changed.has("live") || changed.has("refreshCounterOrders") || !this.useFloorFooter) {
      this.#counterWatch?.stop();
      this.#counterWatch = undefined;
    }
    if (this.isConnected && this.useFloorFooter && this.refreshCounterOrders)
      this.#counterWatch ??= watchCounterOrders(this.live, this.refreshCounterOrders);
  }

  #watchFloor(): void {
    if (!this.isConnected) {
      this.#rereadTimer?.stop();
      this.#rereadTimer = undefined;
      return;
    }
    this.#rereadTimer ??= liveGate(this.live, {
      types: TILL_LIVE_TYPES.floor!,
      intervalMs: 15_000,
      run: () => this.#emit("floor-refresh", { poll: true } satisfies FloorRefreshDetail),
      quietWhileConnected: false,
    });
  }

  #fireDue(table: TableState): boolean {
    return reminderDueAt(table.party?.reminder) <= this.#drawnAt;
  }
  #watchReminders(): void {
    clearTimeout(this.#reminderTimer);
    if (this.now !== undefined || !this.isConnected) return;
    let next = nextTransferJobMinute(this.incomingTransfers, this.#drawnAt, this.#jobChange);
    next = Math.min(next, counterAlertAt(this.counterCards, this.#drawnAt));
    const zone = this.#zone;
    const mapIds = zone?.view === "map" ? new Set(zone.onMap.map((table) => table.id)) : undefined;
    const cueZones = this.useFloorFooter ? new Set(zone?.tabs.map(({ key }) => key)) : undefined;
    for (const table of this.tables) {
      const hasCue = table.zoneId !== null && cueZones?.has(table.zoneId);
      next = Math.min(
        next,
        nextMapJobMinute(table, this.#drawnAt, "table-warning"),
        (hasCue || table.zoneId === zone?.activeKey) &&
          table.party?.reminder?.courseName !== undefined
          ? nextMapJobMinute(table, this.#drawnAt, "fire")
          : Number.POSITIVE_INFINITY,
        hasCue || mapIds?.has(table.id)
          ? nextMapJobMinute(table, this.#drawnAt)
          : Number.POSITIVE_INFINITY,
      );
      const dueAt = reminderDueAt(table.party?.reminder);
      if (dueAt <= this.#drawnAt || dueAt === Number.POSITIVE_INFINITY) continue;
      const at = table.signals.some((signal) => signal.kind === "held")
        ? nextCountdownChange(dueAt, this.#drawnAt)
        : dueAt;
      if (at < next) next = at;
    }
    if (next === Number.POSITIVE_INFINITY) return;
    this.#reminderTimer = setTimeout(() => this.requestUpdate(), delayUntil(next));
  }

  #onDetails(event: Event): void {
    event.stopPropagation();
    const tableId = (event as CustomEvent<{ tableId: string }>).detail.tableId;
    const opener = (event.currentTarget as WtFloorMap).tableOpener(tableId);
    this.#tableDialogs.showDetails(
      tableId,
      () => opener?.focus({ preventScroll: true }),
      this.useFloorFooter,
    );
  }

  #emit(type: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  #selectZone(key: string | null, chosen = true): void {
    if (chosen) this.zoneChosen?.();
    this.collectionStation = null;
    this.refusedZoneId = null;
    this.refusal = null;
    this.setAllZones?.(key === null);
    if (key === null) return;
    this.activeZone = key;
    const changes = { "till-tab": this.#url.read("till-tab") ?? "floor", "till-zone": key };
    if (this.writeZone) this.writeZone(changes);
    else this.#url.write(changes);
  }

  #pagingRooms() {
    if (!this.#zone || this.collectionStation || this.firstRead !== undefined) return [];
    const offer = this.useFloorFooter && !!this.setAllZones;
    return zoneCycle(this.#zone.tabs, this.zones, offer, this.counterCards);
  }

  readonly #zoneSlide = new ZonePageSlide(
    this,
    (key) => this.#selectZone(key, false),
    (zoneId) => (this.openCounterFromCard ?? this.#openCounterFloor)(zoneId),
    () => this.zoneChosen?.(),
  );
  #pageZone(direction: -1 | 1) {
    const shown = this.#showAllZones ? ALL_ZONES_KEY : this.#zone.activeKey;
    return this.#zoneSlide.page(this.#pagingRooms(), shown, direction);
  }

  #toggleView(current: FloorView, key = this.#zone.activeKey): void {
    const next = current === "map" ? "list" : "map";
    this.viewOverride = new Map(this.viewOverride).set(key, next);
    if (key !== undefined) this.viewMemory?.remember(key, next);
  }

  #onCanvasOpen(event: Event): void {
    event.stopPropagation();
    const { tableId } = (event as CustomEvent<{ tableId: string }>).detail;
    const found = this.tables.find((table) => table.id === tableId);
    if (found !== undefined)
      this.#tableDialogs.openTable(
        found,
        null,
        undefined,
        this.useFloorFooter ? { draft: true } : undefined,
      );
  }

  #requestFloorRefresh(detail?: FloorRefreshDetail, movedBooking?: boolean): void {
    if (movedBooking) this.refusal = null;
    this.dispatchEvent(new CustomEvent("floor-refresh", { detail, bubbles: true, composed: true }));
  }

  #zoneOnScreen(): ZoneOnScreen {
    return this.#zones.read({
      tables: this.tables,
      zones: this.zones,
      activeZone: this.activeZone,
      useFloorFooter: this.useFloorFooter,
      collectionStation: this.collectionStation,
      allZones: this.allZones,
      wideFloor: this.wideFloor,
      canChangeToday: this.canChangeToday,
      refusedZoneId: this.refusedZoneId,
      viewOverride: this.viewOverride,
      viewMemory: this.viewMemory,
      pendingDrops: this.#layoutEdits.pendingDrops,
      showAllZones: this.#showAllZones,
      drawnAt: this.#drawnAt,
    });
  }

  #savedView(key: string) {
    return this.viewOverride.get(key) ?? this.viewMemory?.read(key);
  }

  footerControls(actions: FloorChooserActions) {
    if (!this.#zone) return nothing;
    const { tabs, marks, activeKey, overviewView } = this.#zone;
    const view = overviewView ?? this.#zone.view;
    const toggleKey = this.#showAllZones ? ALL_ZONES_KEY : activeKey;
    return floorZoneControls(
      tabs,
      marks,
      {
        active: activeKey,
        view,
        allZones: this.#showAllZones,
        select: (key) => this.#selectZone(key),
        selectAll: this.setAllZones === undefined ? undefined : () => this.#selectZone(null),
        toggle:
          !this.collectionStation &&
          !this.wideFloor &&
          (!this.#showAllZones || overviewView !== undefined)
            ? () => this.#toggleView(view, toggleKey)
            : undefined,
        collection: {
          active: this.collectionStation,
          stations: this.#zone.collection.map(([row]) => ({
            id: row!.station.stationId,
            name: row!.station.stationName,
            mark: floorCollectionMark(row!, this.#drawnAt),
          })),
          select: (station) => {
            this.refusal = null;
            this.collectionStation = station;
          },
        },
        pending: this.#showAllZones ? undefined : pendingFloorControls(this, this.activeZone),
        layout: this.shadowRoot?.querySelector("till-floor-zone-menu")?.layoutLayer(),
      },
      actions,
    );
  }
  pagingDots() {
    return floorZoneDots(this.#pagingRooms(), this.#zone?.activeKey, this.#showAllZones, (to) =>
      this.#pageZone(to),
    );
  }

  coversDraft(tableId: string): boolean {
    const table = this.#zone?.listed.find(({ id }) => id === tableId);
    return (
      !this.floorReadFailed &&
      this.firstRead === undefined &&
      table?.party != null &&
      !needsMovingToday(table) &&
      !needsClearing(table) &&
      this.hasSavedFloorDraft?.(table.party) === true
    );
  }

  focusZoneToolbar(): void {
    this.shadowRoot!.querySelector<HTMLElement>(".screen")?.focus();
  }

  #smallMapWidth(): number | undefined {
    const { width } = this.#overviewSize;
    return width === undefined ? undefined : smallMapWidth(this, width);
  }

  #smallMapRoom(): number {
    const [page, name] = this.#overviewSize.heights ?? [];
    return page === undefined ? Infinity : smallMapRoom(this, page, name!);
  }

  readonly #retryOfflineFloor = () => this.#requestFloorRefresh({ zones: true });
  override render() {
    if (this.collectionStation) return this.#renderStation(this.collectionStation);
    const { refusedZone, activeKey, planned, view, listed, onMap, overviewRooms } = this.#zone;
    const transferZoneId = this.#showAllZones ? undefined : activeKey;
    const firstRead = this.firstRead;
    const offline = this.offlineAt !== undefined;
    const knownZone =
      this.knownZones?.find(({ id }) => id === this.activeZone) ?? this.knownZones?.[0];
    const shapes = knownZone === undefined ? undefined : this.rememberedPlan?.get(knownZone.id);
    const remembered = firstRead !== undefined && !!shapes?.length;
    const empty =
      listed.length === 0 && onMap.length === 0 && !(this.#showAllZones && this.tablesAnswered)
        ? floorEmptyState(
            this.tablesAnswered && activeKey !== undefined,
            this.#zone.visible.length > 0,
            this.floorReadFailed,
            () => this.#requestFloorRefresh({ zones: true }),
          )
        : nothing;
    const overviewMap =
      firstRead === undefined && empty === nothing && this.#zone.overviewView === "map";
    const jobs =
      (this.wideFloor || ((this.#compactFloor || this.#showAllZones) && view === "list")) &&
      !overviewMap &&
      firstRead === undefined &&
      empty === nothing &&
      (!this.#showAllZones || this.tablesAnswered)
        ? floorJobs(listed, this.#drawnAt, this.#showAllZones ? this.counterCards : [])
        : null;
    const jobList =
      jobs === null
        ? nothing
        : floorJobList(jobs, this.#drawnAt, {
            open: (table, job) => this.#tableDialogs.openTable(table, null, undefined, job),
            card: (table) => this.#card(table),
            allZones: this.#showAllZones,
            rooms: this.#showAllZones ? this.#zone.tabs : undefined,
            counters: this.#showAllZones ? this.counterReady : [],
            transfers: this.incomingTransfers,
            zoneId: transferZoneId,
            offline,
            openCounter: this.#openCounterFloor,
            collect: this.canCollectFloorJobs ? this.#jobActions : undefined,
            canFire: this.canChangeToday,
            canPay: this.canPayFloorJobs,
            clear: (table) => this.#tableDialogs.markCleared(table),
            move: this.canChangeToday ? (table) => this.#tableDialogs.markMoved(table) : undefined,
            moveDelivery: this.canChangeToday ? this.#deliveryMove.open : undefined,
            moveBooking: this.canChangeToday ? this.#bookingMove : undefined,
            moving: (table) => this.#layoutEdits.pendingAction(table.id) !== undefined,
            answer: this.canAnswerWarnings
              ? (table, reply) => this.#onWarningAnswer(table, reply)
              : undefined,
            answering: this.answeringWarnings,
          });
    this.#jobChange = jobs?.nextChange ?? Number.POSITIVE_INFINITY;
    const showMap = firstRead === undefined && empty === nothing && view === "map";
    const showMapCard = showMap && (!this.wideFloor || onMap.length > 0);
    return html`
      <section
        class="screen"
        ?data-floor-footer=${this.useFloorFooter}
        ?data-floor-offline=${offline}
        ?data-floor-list=${view === "list"}
        ?data-all-zones-paging=${this.#showAllZones}
        tabindex="-1"
        aria-label=${t("floor.title")}
      >
        <div class="actions help-anchor">
          ${
            this.useFloorFooter ||
            this.#phone.matches ||
            (firstRead === undefined ? empty !== nothing : !remembered)
              ? nothing
              : html`<wt-button
                  class="view-toggle"
                  data-view-toggle
                  variant="secondary"
                  ?disabled=${firstRead !== undefined}
                  @click=${() => this.#toggleView(view)}
                >
                  ${remembered || view === "map" ? t("floor.view_list") : t("floor.view_map")}
                </wt-button>`
          }
          ${this.#layoutEdits.zoneMenu(planned, view, this.#phone.matches, () => this.#toggleView(view))}
          ${
            overviewMap
              ? nothing
              : helpBadge(
                  view === "list"
                    ? "help.floor.tables_list"
                    : this.canChangeToday
                      ? "help.floor.tables_map"
                      : "help.floor.tables_map_view",
                  t("floor.map_label"),
                  { guide: "table-service.service-steps" },
                )
          }
        </div>
        ${this.#showAllZones ? nothing : this.#layoutEdits.layoutBanner(activeKey)}
        ${
          refusedZone === undefined
            ? nothing
            : refusedZone.closed
              ? html`<p data-zone-closed role="status">
                  ${t("menu.zone_closed").replace("{zone}", () => refusedZone.name)}
                </p>`
              : html`<p data-zone-no-seating role="status">
                  ${codeMessage("service_zone.mode_incompatible")}
                </p>`
        }
        ${(() => {
          const zone = this.#showAllZones ? undefined : this.zones.find((z) => z.id === activeKey);
          return zone?.closesAt
            ? html`<div class="service-period" data-zone-control>
                <p role="status">
                  ${fill(t(zone.closed ? "floor.zone_closed_now" : "floor.zone_closes_today"), {
                    zone: zone.name,
                    time: zone.closesAt,
                  })}
                </p>
              </div>`
            : nothing;
        })()}
        ${
          this.wideFloor || this.handheld || this.#showAllZones
            ? nothing
            : floorStationSummary(
                this.tables,
                this.canOpenStation && !this.#compactFloor
                  ? (id) => this.#emit("show-station", { stationId: id })
                  : undefined,
              )
        }
        ${jobs === null && !showMap && !overviewMap ? transferJobs(this.incomingTransfers, this.#drawnAt, transferZoneId, offline) : nothing}
        ${showMapCard || !this.showOfflineNotice ? nothing : offlineFloorNotice(this.offlineAt, this.#retryOfflineFloor, this.offlineRetrying, true)}
        ${
          firstRead !== undefined
            ? firstFloorRead(
                firstRead,
                () => this.#requestFloorRefresh({ zones: true }),
                shapes?.length
                  ? html`<wt-floor-map
                      inert
                      aria-hidden="true"
                      .placeholders=${shapes}
                      .fitKey=${knownZone!.id}
                      .compact=${this.#compactFloor}
                    ></wt-floor-map>`
                  : undefined,
              )
            : empty !== nothing
              ? empty
              : overviewMap
                ? floorOverviewMap(
                    overviewRooms!,
                    this.#zone.marks,
                    (key) => this.#selectZone(key),
                    transferJobs(this.incomingTransfers, this.#drawnAt, undefined, offline),
                    this.counterCards,
                    this.openCounterFromCard ?? this.#openCounterFloor,
                    this.#drawnAt,
                    this.#smallMapWidth(),
                    this.#smallMapRoom(),
                  )
                : view === "list"
                  ? jobs === null
                    ? html`<div class="grid">
                        ${repeat(
                          listed,
                          ({ id }) => id,
                          (table) => this.#card(table),
                        )}
                      </div>`
                    : floorOverview(
                        overviewRooms,
                        this.#zone.marks,
                        (key) => this.#selectZone(key),
                        jobList,
                        this.#showAllZones ? this.counterCards : [],
                        this.openCounterFromCard ?? this.#openCounterFloor,
                        this.#drawnAt,
                      )
                  : this.#plannedMap(showMapCard, this.wideFloor ? jobList : undefined)
        }
        ${this.#refusalBox.render(this.refusal, offline)}
        ${this.useFloorFooter ? nothing : this.pagingDots()}
        ${this.#tableDialogs.render(this.#bookingMove)}
      </section>
    `;
  }

  #renderStation(station: FloorCollectionChoice) {
    const retry = () => this.#requestFloorRefresh({ zones: true });
    const rows = this.#zone.collection.find(([row]) => row!.station.stationId === station.id) ?? [];
    this.#jobChange = nextJobMinute(rows, this.#drawnAt);
    const content =
      this.firstRead !== undefined
        ? firstFloorRead(this.firstRead, retry)
        : this.floorReadFailed && this.offlineAt === undefined
          ? floorEmptyState(false, false, true, retry)
          : floorStationList(station.name, rows, this.#drawnAt, {
              open: (table, job) => this.#tableDialogs.openTable(table, null, undefined, job),
              rooms: this.#zone.tabs,
              offline: this.offlineAt !== undefined,
              collect: this.canCollectFloorJobs ? this.#jobActions : undefined,
            });
    return html`<section
      class="screen"
      data-floor-footer
      ?data-floor-offline=${this.offlineAt !== undefined}
      tabindex="-1"
      aria-label=${t("floor.title")}
    >
      ${this.showOfflineNotice ? offlineFloorNotice(this.offlineAt, retry, this.offlineRetrying, true) : nothing}
      ${content}${this.#refusalBox.render(this.refusal, this.offlineAt !== undefined)}${this.#tableDialogs.render(this.#bookingMove)}
    </section>`;
  }

  readonly #openCounterFloor = (zoneId: string) =>
    this.#emit("counter-zone-selected", { zoneId, counterFloor: true });

  #plannedMap(showMap: boolean, jobs?: TemplateResult | typeof nothing): TemplateResult {
    const { onMap, unplaced, activeKey } = this.#zone;
    const offline = this.offlineAt !== undefined;
    const map = floorMapPanel({
      onMap,
      notice: this.showOfflineNotice
        ? offlineFloorNotice(this.offlineAt, this.#retryOfflineFloor, this.offlineRetrying)
        : nothing,
      unplaced,
      activeKey,
      showMap,
      fitRoundCaptions: this.wideFloor,
      transfers: this.wideFloor
        ? nothing
        : transferJobs(this.incomingTransfers, this.#drawnAt, activeKey, offline),
      compact: this.#compactFloor,
      copy: floorMapCopy(),
      reducedMotion: this.reducedMotion,
      canDrag: this.canChangeToday,
      offline,
      swipes: swipeRooms(
        this.#pagingRooms(),
        activeKey,
        this.tables,
        (key) => (this.wideFloor ? undefined : this.#savedView(key)),
        this.#drawnAt,
      ),
      drawTrayItem: (table) =>
        floorTrayItem(
          table,
          this.#drawnAt,
          this.#fireDue(table),
          this.useFloorFooter,
          this.reducedMotion,
          offline,
          this.tables,
          () =>
            this.#tableDialogs.openTable(
              table,
              null,
              undefined,
              this.useFloorFooter ? { draft: true } : undefined,
            ),
        ),
      onPage: (event: CustomEvent<{ direction: -1 | 1 }>) => {
        event.stopPropagation();
        // A counter's list opens once loaded, if at all, so the map slides back to rest meanwhile.
        if (this.#pageZone(event.detail.direction) === true) event.preventDefault();
      },
      onTap: (event) => this.#onCanvasOpen(event),
      onDetails: (event) => this.#onDetails(event),
      onDragEnd: (event) => this.#layoutEdits.onDragEnd(event),
      onBinDrop: (event) => this.#layoutEdits.onTodayAction(event),
    });
    return jobs === undefined ? map : floorColumns(map, jobs, activeKey);
  }

  #prefersReducedMotion(): boolean {
    return this.reducedMotion ?? window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  #card(table: TableState): TemplateResult {
    return floorListCard(table, {
      tables: this.tables,
      drawnAt: this.#drawnAt,
      offline: this.offlineAt !== undefined,
      pendingAction: this.#layoutEdits.pendingAction(table.id),
      canAnswerWarnings: this.canAnswerWarnings,
      answering: this.answeringWarnings,
      prefersReducedMotion: () => this.#prefersReducedMotion(),
      fireDue: (shown) => this.#fireDue(shown),
      actsOn: (kind) => this.#tableDialogs.actsOn(kind),
      open: (shown) => this.#tableDialogs.openTable(shown),
      leaveHere: (shown) => this.#tableDialogs.leaveHere(shown),
      markWaiting: (kind, shown) => this.#tableDialogs.markWaiting(kind, shown),
      answer: (shown, reply) => this.#onWarningAnswer(shown, reply),
    });
  }

  #onWarningAnswer(table: TableState, reply: WarningReply): void {
    if (this.offlineAt !== undefined) return;
    this.#emit("table-warning-answer", warningAnswerDetail(table, reply));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-floor-screen": TillFloorScreen;
  }
}
