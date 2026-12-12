import type { PlanRect } from "@waitron/ui";
import "@waitron/ui/src/components/wt-lozenge.js";
import {
  floorCollectionMark,
  floorOtherZone,
  pendingFloorControls,
  floorZoneControls,
  floorZoneMarks,
  type ZoneJob,
  type FloorChooserActions,
  type FloorCollectionChoice,
} from "../widgets/floor-bar.js";
import { floorScreenLayoutStyles } from "../widgets/floor-bar-styles.js";
import { TILL_LIVE_TYPES, type TillLiveConnection } from "../api/live-connection.js";
import { liveGate } from "../state/live-gate.js";
import { watchCounterOrders, type CounterReadyZone } from "../state/counter-ready.js";
import { servicePeriodStyles } from "../widgets/service-period.js";
import { tillPath } from "../navigation.js";
import { LitElement, type PropertyValues, type TemplateResult, html, nothing } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { floorListCard } from "./floor-list-cards.js";
import type { FloorSeating } from "./floor-seating.js";
import { floorBookingRefusal, floorMapPanel, floorTrayItem } from "./till-floor-map-panel.js";
import { floorMapStyles } from "./floor-map-styles.js";
import { tillFloorScreenStyles } from "./till-floor-screen-styles.js";
import {
  floorColumns,
  floorOverview,
  floorOverviewRooms,
  floorOverviewStyles,
  type OverviewRoom,
} from "./floor-overview.js";
import type { CounterZoneSummary } from "../state/counter-zone-summaries.js";
import {
  ALL_ZONES_KEY,
  AllZonesPaging,
  floorAcceptsPaging,
  floorPagingDirection,
  floorZoneDots,
  floorZonePagingStyles,
  swipeRooms,
  zoneCycle,
  ZonePageSlide,
} from "./floor-zone-paging.js";
import { PHONE_WIDTH } from "../widgets/chooser-styles.js";
import type { FloorView, FloorViewChoices } from "../state/floor-view-memory.js";
import { MediaQueryController } from "../state/media-query-controller.js";
import type { FirstReadView } from "../state/first-read.js";
import {
  firstFloorRead,
  firstReadNoticeStyles,
  floorEmptyState,
  offlineFloorNotice,
} from "../widgets/first-read-notice.js";
import { customElement, property, state } from "lit/decorators.js";
import { FloorTablePress, floorTablePressStyles } from "./floor-table-press.js";
import {
  baseStyles,
  UrlStateController,
  buildZoneTabs,
  floorRingStyles,
  floorTrayStyles,
  resolveActiveTabKey,
} from "@waitron/ui";
import type { FloorMapTable, WtFloorMap, ZoneTab } from "@waitron/ui";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { FloorDetailsOptions } from "../widgets/floor-table-menu.js";
import { FloorBookingMove, type FloorRefusal } from "../widgets/floor-move-booking.js";
import { FloorDeliveryMove } from "../widgets/floor-move-delivery.js";
import "../widgets/floor-zone-menu.js";
import { codeMessage } from "../i18n/codes.js";
import { needsMovingToday, seatsGuests, type CarriedRevision } from "../state/floor-today.js";
import { floorMapCopy, listedTables, mapTables } from "../state/floor-map.js";
import type { TillApi } from "../api/client.js";
import type { FloorZone, TableState, TodayPlacement } from "../api/floor-api.js";
import { delayUntil, nextCountdownChange, reminderDueAt } from "../state/release-reminder.js";
import { nextMapJobMinute, reminderClock } from "../state/floor-look.js";
import { type TableWarning } from "../state/table-signals.js";
import { signalChipStyles } from "../widgets/signal-chips.js";
import { snoozeWarningDetail, stepChipStyles, warningCardStyles } from "../widgets/step-chip.js";
import { helpAnchorStyles, helpBadge } from "../widgets/help-badge.js";
import {
  floorJobList,
  floorJobListStyles,
  floorRefusal,
  floorStationList,
  floorStationSummary,
  transferJobs,
} from "./floor-job-list.js";
import type { DepartmentTransfer } from "../api/department-transfers-api.js";
import {
  floorCollectionJobs,
  floorJobs,
  nextCollectionMinute,
  nextTransferJobMinute,
} from "../state/floor-jobs.js";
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
  type ZonedTable,
} from "./till-floor-layout-edits.js";
import {
  FloorTableDialogs,
  type FloorTableDetails,
  type Renaming,
} from "./till-floor-table-dialogs.js";
import { floorRefusalText } from "./till-floor-refusal-text.js";

export type {
  FloorJoinRefusal,
  FloorRefreshDetail,
  TodayAction,
} from "./till-floor-layout-edits.js";

function placedAt(table: TableState, pending: Map<string, TodayPlacement>): TableState {
  const placement = pending.get(table.id);
  return placement === undefined || table.today === null
    ? table
    : { ...table, today: { ...table.today, placement } };
}

interface ZoneOnScreen {
  tabs: ZoneTab[];
  marks: ReadonlyMap<string, ZoneJob>;
  refusedZone: FloorZone | undefined;
  activeKey: string | undefined;
  planned: boolean;
  /** The active zone's tables as the server last read them, before pending drops are applied. */
  visible: ZonedTable[];
  view: "map" | "list";
  listed: TableState[];
  onMap: FloorMapTable[];
  unplaced: TableState[];
  overviewRooms?: OverviewRoom[];
  collection: ReturnType<typeof floorCollectionJobs>;
}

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
  @property({ attribute: false }) canChangeToday = false;
  @property({ attribute: false }) canSnoozeWarnings = false;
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

  /** The zone on screen, worked out in `willUpdate` when one of `#zoneInputs` changes. */
  #zone!: ZoneOnScreen;
  #zoneInputs?: readonly unknown[];
  #drawnAt = 0;
  #reminderTimer?: ReturnType<typeof setTimeout>;
  @property({ attribute: false }) live?: TillLiveConnection;
  #rereadTimer?: { stop(): void };

  readonly #phone = new MediaQueryController(this, PHONE_WIDTH);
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
    new AllZonesPaging(this, (direction) => this.#pageZone(direction));
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.ownerDocument.addEventListener("keydown", this.#onPageKey);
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
    this.ownerDocument.removeEventListener("keydown", this.#onPageKey);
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
  @property({ attribute: false }) counterReady: readonly CounterReadyZone[] = [];
  @property({ attribute: false }) counterCards: readonly CounterZoneSummary[] = [];
  @property({ attribute: false }) openCounterFromCue?: FloorChooserActions["openCounter"];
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
      this.#compactFloor,
    );
  }

  #emit(type: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  #selectZone(key: string | null): void {
    this.collectionStation = null;
    this.refusedZoneId = null;
    this.refusal = null;
    this.setAllZones?.(key === null);
    if (key === null) return;
    this.activeZone = key;
    this.#url.write({ "till-tab": this.#url.read("till-tab") ?? "floor", "till-zone": key });
  }

  #pagingRooms(): ZoneTab[] {
    if (!this.#zone || this.collectionStation || this.firstRead !== undefined) return [];
    return zoneCycle(this.#zone.tabs, this.zones, this.useFloorFooter && !!this.setAllZones);
  }

  readonly #zoneSlide = new ZonePageSlide(this, (key) => this.#selectZone(key));
  #pageZone(direction: -1 | 1): boolean {
    const shown = this.#showAllZones ? ALL_ZONES_KEY : this.#zone.activeKey;
    return this.#zoneSlide.page(this.#pagingRooms(), shown, direction);
  }

  readonly #onPageKey = (event: KeyboardEvent): void => {
    const direction = floorPagingDirection(event);
    if (direction && floorAcceptsPaging(this) && this.#pageZone(direction)) event.preventDefault();
  };

  #toggleView(current: FloorView): void {
    const next = current === "map" ? "list" : "map";
    const key = this.#zone.activeKey;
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
        this.#compactFloor ? { draft: true } : undefined,
      );
  }

  #requestFloorRefresh(detail?: FloorRefreshDetail, movedBooking?: boolean): void {
    if (movedBooking) this.refusal = null;
    this.dispatchEvent(new CustomEvent("floor-refresh", { detail, bubbles: true, composed: true }));
  }

  #zoneOnScreen(): ZoneOnScreen {
    const inputs = [
      this.tables,
      this.zones,
      this.activeZone,
      this.useFloorFooter,
      this.collectionStation,
      this.allZones,
      this.wideFloor,
      this.canChangeToday,
      this.refusedZoneId,
      this.viewOverride,
      this.viewMemory,
      this.#layoutEdits.pendingDrops,
      currentLocale(),
      reminderClock(this.tables, this.#drawnAt),
    ];
    if (this.#zoneInputs?.every((input, i) => input === inputs[i])) return this.#zone;
    this.#zoneInputs = inputs;
    const tabs = buildZoneTabs(
      this.zones.map((zone) => ({
        ...zone,
        name: zone.closed ? `${zone.name} · ${t("floor.closed")}` : zone.name,
      })),
    );
    const refusedZone = this.zones.find(
      (zone) => zone.id === this.refusedZoneId && (zone.closed || !seatsGuests(zone)),
    );
    const activeKey = resolveActiveTabKey(this.activeZone, tabs);
    const marks = floorZoneMarks(this.tables, tabs, this.#drawnAt);
    const visible = this.tables.filter((table): table is ZonedTable => table.zoneId === activeKey);
    const planned = visible.some((table) => table.today !== null);
    const roomKeys = this.useFloorFooter
      ? new Set(this.zones.filter(seatsGuests).map(({ id }) => id))
      : null;
    const roomTables =
      roomKeys === null
        ? []
        : this.tables.filter(({ zoneId }) => zoneId !== null && roomKeys.has(zoneId));
    const listed = listedTables(this.#showAllZones ? roomTables : visible);
    const pending = new Map<string, TodayPlacement>();
    for (const drop of this.#layoutEdits.pendingDrops)
      for (const [id, place] of drop.places) pending.set(id, place);
    const drawn = pending.size === 0 ? visible : visible.map((table) => placedAt(table, pending));
    const onMap = mapTables(drawn, this.#drawnAt);
    const mapIds = new Set(onMap.map((table) => table.id));
    const unplaced = listed.filter((table) => !mapIds.has(table.id));
    const view = this.#showAllZones
      ? "list"
      : this.wideFloor
        ? "map"
        : (this.viewOverride.get(activeKey) ??
          (activeKey === undefined ? undefined : this.viewMemory?.read(activeKey)) ??
          (onMap.length > 0 ? "map" : "list"));
    const overviewRooms =
      this.#showAllZones && roomKeys !== null && this.wideFloor
        ? floorOverviewRooms(tabs, roomKeys, this.tables, this.#drawnAt)
        : undefined;
    return {
      tabs,
      marks,
      refusedZone,
      activeKey,
      planned,
      visible,
      view,
      listed,
      onMap,
      unplaced,
      overviewRooms,
      collection: floorCollectionJobs(listedTables(roomTables)),
    };
  }

  #savedView(key: string) {
    return this.viewOverride.get(key) ?? this.viewMemory?.read(key);
  }

  footerControls(actions: FloorChooserActions) {
    if (!this.#zone) return nothing;
    const { tabs, marks, activeKey, view } = this.#zone;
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
          !this.collectionStation && !this.wideFloor && !this.#showAllZones
            ? () => this.#toggleView(view)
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

  otherZoneLine(openCounter = this.openCounterFromCue ?? this.#openCounterFloor) {
    if (!this.#zone || this.collectionStation || this.#showAllZones) return nothing;
    const { tabs, marks, activeKey } = this.#zone;
    return floorOtherZone(
      tabs,
      marks,
      activeKey,
      (key) => this.#selectZone(key),
      this.counterReady,
      openCounter,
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
    const jobs =
      (this.wideFloor || ((this.#compactFloor || this.#showAllZones) && view === "list")) &&
      firstRead === undefined &&
      empty === nothing &&
      (!this.#showAllZones || this.tablesAnswered)
        ? floorJobs(listed, this.#drawnAt)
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
            moveBooking: this.canChangeToday ? this.#bookingMove.forJobs(jobs.other) : undefined,
            moving: (table) => this.#layoutEdits.pendingAction(table.id) !== undefined,
            snooze: this.canSnoozeWarnings
              ? (table, warning) => this.#onWarningSnooze(table, warning)
              : undefined,
          });
    this.#jobChange = jobs?.nextChange ?? Number.POSITIVE_INFINITY;
    const showMap = firstRead === undefined && empty === nothing && view === "map";
    const showMapCard = showMap && (!this.wideFloor || onMap.length > 0);
    const bookingRefusal = typeof this.refusal === "object" ? this.refusal : null;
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
          ${helpBadge(
            view === "list"
              ? "help.floor.tables_list"
              : this.canChangeToday
                ? "help.floor.tables_map"
                : "help.floor.tables_map_view",
            t("floor.map_label"),
            { guide: "table-service.service-steps" },
          )}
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
        ${floorRefusal(typeof this.refusal === "string" ? this.refusal : null)}
        ${showMapCard || offline ? nothing : floorBookingRefusal(bookingRefusal)}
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
        ${jobs === null && !showMap ? transferJobs(this.incomingTransfers, this.#drawnAt, transferZoneId, offline) : nothing}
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
                      this.openCounterFromCue ?? this.#openCounterFloor,
                    )
                : this.#plannedMap(showMapCard, this.wideFloor ? jobList : undefined)
        }
        ${this.useFloorFooter ? nothing : this.pagingDots()}
        ${this.#tableDialogs.render(this.#bookingMove)}
      </section>
    `;
  }

  #renderStation(station: FloorCollectionChoice) {
    const retry = () => this.#requestFloorRefresh({ zones: true });
    const rows = this.#zone.collection.find(([row]) => row!.station.stationId === station.id) ?? [];
    this.#jobChange = nextCollectionMinute(rows, this.#drawnAt);
    const content =
      this.firstRead !== undefined
        ? firstFloorRead(this.firstRead, retry)
        : this.floorReadFailed && this.offlineAt === undefined
          ? floorEmptyState(false, false, true, retry)
          : floorStationList(station.name, rows, this.#drawnAt, {
              open: (table) => this.#tableDialogs.openTable(table),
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
      ${this.showOfflineNotice ? offlineFloorNotice(this.offlineAt, retry, this.offlineRetrying, true) : nothing}${floorRefusal(
        typeof this.refusal === "string" ? this.refusal : (this.refusal?.booking ?? null),
      )}
      ${content}${this.#tableDialogs.render(this.#bookingMove)}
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
      refusal: typeof this.refusal === "string" ? null : this.refusal,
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
          this.#compactFloor,
          this.reducedMotion,
          offline,
          this.tables,
          () =>
            this.#tableDialogs.openTable(
              table,
              null,
              undefined,
              this.#compactFloor ? { draft: true } : undefined,
            ),
        ),
      onPage: (event: CustomEvent<{ direction: -1 | 1 }>) => {
        event.stopPropagation();
        if (this.#pageZone(event.detail.direction)) event.preventDefault();
      },
      onTap: (event) => this.#onCanvasOpen(event),
      onDetails: (event) => this.#onDetails(event),
      onDragEnd: (event) => this.#layoutEdits.onDragEnd(event),
      onBinDrop: (event) => this.#layoutEdits.onTodayAction(event),
    });
    return jobs === undefined ? map : floorColumns(map, jobs, this.otherZoneLine(), activeKey);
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
      canSnoozeWarnings: this.canSnoozeWarnings,
      prefersReducedMotion: () => this.#prefersReducedMotion(),
      fireDue: (shown) => this.#fireDue(shown),
      actsOn: (kind) => this.#tableDialogs.actsOn(kind),
      open: (shown) => this.#tableDialogs.openTable(shown),
      leaveHere: (shown) => this.#tableDialogs.leaveHere(shown),
      markWaiting: (kind, shown) => this.#tableDialogs.markWaiting(kind, shown),
      snooze: (shown, warning) => this.#onWarningSnooze(shown, warning),
    });
  }

  #onWarningSnooze(table: TableState, warning: TableWarning): void {
    if (this.offlineAt !== undefined) return;
    this.#emit("table-warning-snooze", snoozeWarningDetail(table, warning));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-floor-screen": TillFloorScreen;
  }
}
