import type { PlanRect } from "@waitron/ui";
import {
  floorOtherZone,
  pendingFloorControls,
  floorScreenLayoutStyles,
  floorZoneControls,
  zoneTabMarks,
  type ZoneTabMark,
  type FloorChooserActions,
} from "../widgets/floor-bar.js";
import { TILL_LIVE_TYPES, type TillLiveConnection } from "../api/live-connection.js";
import { liveGate } from "../state/live-gate.js";
import { watchCounterOrders, type CounterReadyZone } from "../state/counter-ready.js";
import { servicePeriodStyles } from "../widgets/service-period.js";
import { tillPath } from "../navigation.js";
import {
  LitElement,
  type PropertyValues,
  type TemplateResult,
  css,
  html,
  nothing,
  unsafeCSS,
} from "lit";
import { repeat } from "lit/directives/repeat.js";
import { floorMapStyles, floorZoneTabStyles } from "./floor-map-styles.js";
import {
  floorAcceptsPaging,
  floorPagingDirection,
  floorZoneDots,
  floorZonePagingStyles,
  swipeRoom,
} from "./floor-zone-paging.js";
import { PHONE_WIDTH } from "../widgets/chooser-styles.js";
import { edgeFadeStyles, markOverflow, oncePerFrame } from "../widgets/edge-fade.js";
import type { FloorView, FloorViewChoices } from "../state/floor-view-memory.js";
import { MediaQueryController } from "../state/media-query-controller.js";
import type { FirstReadView } from "../state/first-read.js";
import {
  firstFloorRead,
  firstReadNoticeStyles,
  floorEmptyState,
} from "../widgets/first-read-notice.js";
import { customElement, property, state } from "lit/decorators.js";
import { trackDialog } from "../widgets/track-dialog.js";
import { FloorTablePress, floorTablePressStyles } from "./floor-table-press.js";
import {
  baseStyles,
  UrlStateController,
  buildZoneTabs,
  floorRingStyles,
  floorTrayStyles,
  inNumberOrder,
  MAP_SEPARATOR,
  mergeLabel,
  renderFloorChips,
  renderFloorPulse,
  renderFloorRing,
  resolveActiveTabKey,
  toFloorTable,
} from "@waitron/ui";
import type {
  FloorMapDrop,
  FloorMapTable,
  FloorPulse,
  FloorRing,
  FloorTable,
  WtFloorMap,
  ZoneTab,
} from "@waitron/ui";
import { decimal, formatMoney, isZeroDecimal, partyTablesName } from "@waitron/shared";
import { countText, currentLocale, fill, t } from "../i18n/t.js";
import { floorDetailsSheet, type FloorDetailsOptions } from "../widgets/floor-table-menu.js";
import "../widgets/seat-dialog.js";
import "../widgets/today-seats-dialog.js";
import "../widgets/join-with-dialog.js";
import "../widgets/split-joined-dialog.js";
import type { SplitJoinedDetail, TillSplitJoinedDialog } from "../widgets/split-joined-dialog.js";
import "../widgets/floor-zone-menu.js";
import "../widgets/today-name-dialog.js";
import type {
  TillTodayNameDialog,
  TodayNameDetail,
  TodayNameRefusal,
} from "../widgets/today-name-dialog.js";
import type { JoinWithPickDetail } from "../widgets/join-with-dialog.js";
import { otherPartyRead, seatedRead } from "../widgets/table-targets.js";
import type { TodaySeatsDetail } from "../widgets/today-seats-dialog.js";
import { codeMessage } from "../i18n/codes.js";
import {
  type DropAction,
  type SheetAction,
  dropAction,
  dropSeatingRefusal,
  detailsHeading,
  groupName,
  groupSplitOf,
  needsMovingToday,
  nextFloorMoment,
  normalGroupName,
  onTodaysPlan,
  pendingPlaces,
  sheetActions,
  savedNameUnder,
  seatsAtFreeTable,
  seatsGuests,
  shownName,
  shownUnder,
  spareSpot,
  tableSentence,
  withoutTodaysNames,
  type CarriedRevision,
} from "../state/floor-today.js";
import { paidWords, partyPaid, unsentText } from "../widgets/table-details-sheet.js";
import type { SeatConfirmDetail } from "../widgets/seat-dialog.js";
import {
  drawnGroupKey,
  floorPartySummary,
  listedTables,
  mapTables,
  seatsFor,
  seatingCapacity,
  totalSeats,
} from "../state/floor-map.js";
import type { TillApi } from "../api/client.js";
import type {
  FloorAnswer,
  FloorZone,
  JoinMerge,
  TableState,
  TableParty,
  TodayPlacement,
} from "../api/floor-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import { TABLE_REQUEST_LIMIT_MS, limited } from "../state/draft-sync.js";
import { delayUntil, nextCountdownChange, reminderDueAt } from "../state/release-reminder.js";
import {
  MAP_PRECEDENCE,
  fireBadgeWords,
  mapLook,
  nextMapJobMinute,
  readyText,
  reminderClock,
} from "../state/floor-look.js";
import {
  nextReadyBarChange,
  readyBar,
  readyTables,
  signalOf,
  tableWarning,
  type TableWarning,
  type ReadyBarTable,
  type ReadyTable,
} from "../state/table-signals.js";
import { chipState, signalChipStyles } from "../widgets/signal-chips.js";
import {
  snoozeWarningDetail,
  warningChip,
  stepChipStyles,
  warningCardStyles,
} from "../widgets/step-chip.js";
import {
  byPrecedence,
  lateBand,
  tableStates,
  type TableStateKind,
} from "../state/table-precedence.js";
import { helpAnchorStyles, helpBadge } from "../widgets/help-badge.js";

import {
  floorJobList,
  floorJobListStyles,
  floorStationSummary,
  transferJobs,
} from "./floor-job-list.js";
import type { DepartmentTransfer } from "../api/department-transfers-api.js";
import { floorJobs, nextTransferJobMinute } from "../state/floor-jobs.js";
import {
  FloorJobActions,
  type FloorBillRequest,
  type FloorOrderOpen,
  type FloorJobSettled,
} from "../state/floor-job-actions.js";

import {
  WAITING,
  type Waiting,
  needsClearing,
  shownPartyName,
  PULSE_OF,
  RING_OF,
  tableChips,
} from "./floor-table-indicators.js";

type TodayAction = "leave-here" | "mark-moved";

interface CardMark {
  kind: TableStateKind | undefined;
  mark: TemplateResult;
}

/** `poll` is the 15-second re-read; `zones` asks for the zones as well as the tables. */
export interface FloorRefreshDetail {
  poll?: true;
  zones?: true;
}

type JoinAction = Extract<DropAction, { kind: "join" }>;

export interface FloorJoinRefusal {
  cause: unknown;
  api: TillApi;
  operatorSession: number;
  parties: readonly { party: TableParty; edits: BillEditExpected[] }[];
  current: () => boolean;
}

/** What a floor change was asked under; a change to any of it retires the question. */
interface FloorContext {
  api: TillApi;
  operatorSession: number;
  connection: number;
  zone: string | undefined;
  selectedZone: string | undefined;
}

interface PendingDrop {
  context: FloorContext;
  places: Map<string, TodayPlacement>;
  acrossZones: boolean;
  answeredAt?: number;
}

interface FloorJoin extends FloorContext {
  drop: PendingDrop;
  action: JoinAction;
  room: Room;
  read: AbortController;
  parties: { party: TableParty; edits: BillEditExpected[] }[];
}

type ZonedTable = TableState & { zoneId: string };

/** A room and its revision as the screen saw it when a change was asked for. */
interface Room {
  zoneId: string;
  revision: number | null;
}

interface SplitShown {
  joined: TableState;
  parts: TableState[];
  name: string;
  asksSeats(staying: readonly string[]): boolean;
  guestsMoveTo(ticked: readonly string[]): string[];
  strandsGuests(ticked: readonly string[]): boolean;
}

interface SplittingJoined {
  tableId: string;
  /** What the window showed when Split was pressed, until its answer arrives. */
  sent: SplitShown | null;
  refusal: { code: string; field?: string } | null;
  /** The server refused for want of seats, which the till's own `asksSeats` did not foresee. */
  seatsRequired: boolean;
}

interface RenameShown {
  table: TableState;
  heading: string;
  normalName: string;
  savedValue: string;
}

interface Renaming {
  tableId: string;
  /** The name at opening. The waiter's draft lives in the window's own `value`; this one is never
   * changed, so a floor read never replaces what the waiter typed. */
  value: string;
  /** The tables of its group at opening, or null: a rename in a group renames the group, so the
   * window closes when that changes before Save. */
  group: string | null;
  /** What the window showed at Save, until the answer arrives. */
  sent: RenameShown | null;
  refusal: TodayNameRefusal | null;
}

/** A server refusal: its code, and its params as the client spreads them beside it. */
type Refused = { code?: string; field?: unknown } & Record<string, unknown>;

function placedAt(table: TableState, pending: Map<string, TodayPlacement>): TableState {
  const placement = pending.get(table.id);
  return placement === undefined || table.today === null
    ? table
    : { ...table, today: { ...table.today, placement } };
}

type TabsEdge = "start" | "end";

/** The strip's padding box across, to the fraction of a pixel as the browser places tabs and as
 * its intersection observer measures; `clientWidth` is rounded to a whole pixel. */
function stripSpan(strip: HTMLElement): { left: number; right: number } {
  const box = strip.getBoundingClientRect();
  const style = getComputedStyle(strip);
  const borderLeft = parseFloat(style.borderLeftWidth);
  const borderRight = parseFloat(style.borderRightWidth);
  const scrollbar = Math.max(0, strip.offsetWidth - strip.clientWidth - borderLeft - borderRight);
  return { left: box.left + borderLeft, right: box.right - borderRight - scrollbar };
}

const tabKey = (zoneTab: Element): string =>
  zoneTab.querySelector<HTMLElement>("wt-button.tab")!.dataset.zone!;

interface ZoneOnScreen {
  tabs: ZoneTab[];
  /** Keyed by zone; the zone on screen and a zone with nothing urgent have none. */
  marks: Map<string, ZoneTabMark>;
  refusedZone: FloorZone | undefined;
  activeKey: string | undefined;
  planned: boolean;
  /** The active zone's tables as the server last read them, before pending drops are applied. */
  visible: ZonedTable[];
  view: "map" | "list";
  listed: TableState[];
  onMap: FloorMapTable[];
  unplaced: TableState[];
}

@customElement("till-floor-screen")
export class TillFloorScreen extends LitElement {
  static override styles = [
    baseStyles,
    servicePeriodStyles,
    edgeFadeStyles,
    floorTrayStyles,
    floorScreenLayoutStyles,
    floorJobListStyles,
    floorTablePressStyles,
    firstReadNoticeStyles,
    floorMapStyles,
    floorZoneTabStyles,
    floorZonePagingStyles,
    floorRingStyles,
    signalChipStyles,
    stepChipStyles,
    warningCardStyles,
    helpAnchorStyles,
    css`
      /* Isolated so nothing raised inside the Floor, the Ready bar included, paints over an overlay
         the shell lays over it; at least the scrolling area's height so the bar sits at its foot. */
      :host {
        display: flex;
        flex-direction: column;
        isolation: isolate;
        min-height: 100%;
      }

      .screen {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: var(--wt-space-4);
        padding: var(--wt-space-4);
      }

      .screen:has(> .ready-bar) {
        padding-block-end: 0;
      }

      @media ${unsafeCSS(PHONE_WIDTH)} {
        .screen {
          padding-inline: 0;
        }

        /* Room for the badge hanging past the trailing edge, whether help is on or off. */
        .actions,
        .layout-due,
        .ready-bar {
          margin-inline-end: calc(var(--wt-help-badge-target) / 2);
        }
      }

      .actions {
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--wt-space-2);
        margin-inline-start: auto;
      }

      [data-floor-map]::part(job) {
        padding-inline: var(--wt-space-1);
      }

      .zone-toolbar {
        display: flex;
        min-width: 0;
        align-items: center;
        gap: var(--wt-space-2);
      }

      /* As wide as its words and button, so its help badge hangs on Update layout's corner. */
      .layout-due {
        display: flex;
        width: fit-content;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-2);
      }

      .layout-due p {
        margin: 0;
      }

      /* A token's unsent-order mark hangs below it, into the row gap and the tray's padding. */
      .tray {
        row-gap: var(--wt-space-4);
        padding-bottom: var(--wt-space-4);
      }

      /* A responsive grid: cards flow to fill the width, wrapping onto new rows on a narrow till. */
      .grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(var(--wt-till-table-card-min-width), 1fr));
        gap: var(--wt-space-3);
      }

      .card {
        position: relative;
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: var(--wt-space-2);
        min-height: calc(var(--wt-tap-min) * 1.5);
        padding: var(--wt-space-3);
        border: 1px solid var(--wt-color-border);
        /* The occupancy accent lives on the left edge, coloured by state (tokens below). */
        border-left: var(--wt-space-1) solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
        color: var(--wt-color-text);
        font: inherit;
        text-align: left;
        cursor: pointer;
      }

      .card.state-free {
        border-left-color: var(--wt-color-success);
      }

      .card.state-open-tab {
        border-left-color: var(--wt-color-primary);
      }

      .card.calm {
        border-left-color: var(--wt-color-table-calm-edge);
      }

      .card.state-delivery-pending {
        border-left-color: var(--wt-color-danger);
      }

      .card.clearing {
        border-left-color: var(--wt-color-warning);
        cursor: default;
      }

      .card.edge-forgotten {
        border-left-color: var(--wt-color-danger);
        border-left-width: var(--wt-space-3);
      }

      .badge.forgotten {
        background: var(--wt-color-danger);
        color: var(--wt-color-on-danger);
      }

      .card-head {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: var(--wt-space-2);
        width: 100%;
      }

      .label {
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
      }

      .saved-label,
      .capacity {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }

      .saved-label {
        white-space: nowrap;
      }

      .party-name {
        max-width: 100%;
        font-weight: var(--wt-font-weight-bold);
        overflow-wrap: anywhere;
      }

      .occupancy {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-1);
      }

      .total,
      .paid {
        font-weight: var(--wt-font-weight-bold);
      }

      .lines,
      .party,
      .occupancy.free,
      .occupancy.delivery {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }

      .badges {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-2);
      }

      .badge {
        display: inline-flex;
        align-items: center;
        gap: var(--wt-space-1);
        padding: var(--wt-space-1) var(--wt-space-2);
        border-radius: var(--wt-radius-sm);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
      }

      .badge.to-serve {
        background: var(--wt-color-surface-raised);
        color: var(--wt-color-text);
      }

      /* Mirrors @waitron/ui's wt-table-token .badge.reserved. */
      .badge.reserved {
        background: var(--wt-color-table-reserved);
        color: var(--wt-color-on-table-reserved);
        border: 1px solid var(--wt-color-table-reserved);
      }

      .calm-line {
        display: inline-flex;
        align-items: center;
        gap: var(--wt-space-1);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
      }

      .calm-line wt-icon,
      .badge wt-icon {
        flex: none;
        color: inherit;
      }

      /* "N listos" -- kitchen-done, waiting to be carried out. Distinguished from to-serve by
         the success-coloured border rather than a coloured fill, so the label stays theme text on a
         neutral chip (the a11y-safe pattern wt-table-token's status chip uses). */
      .badge.ready {
        background: var(--wt-color-surface-raised);
        color: var(--wt-color-text);
        border: 1px solid var(--wt-color-success);
      }

      /* Mirrors @waitron/ui's wt-table-token .badge.fire-due. */
      .badge.fire-due {
        background: var(--wt-color-warning);
        color: var(--wt-color-on-warning);
        border: 1px solid var(--wt-color-warning);
      }

      .badge.unsent {
        max-width: 100%;
        overflow-wrap: anywhere;
        background: var(--wt-color-surface-raised);
        color: var(--wt-color-text);
        border: 1px dashed var(--wt-color-warning);
      }

      .stations {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
        padding: var(--wt-space-3);
        border: 1px solid var(--wt-color-success);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
      }

      .stations h2 {
        margin: 0;
        font-size: var(--wt-font-size-md);
        font-weight: var(--wt-font-weight-bold);
      }

      .stations ul {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
        margin: 0;
        padding: 0;
        list-style: none;
      }

      .station-ready {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--wt-space-2);
      }

      .station-tables {
        min-width: 0;
        overflow-wrap: anywhere;
      }

      /* Above the cards' raised parts (z-index 1), which scroll under it. */
      .ready-bar {
        position: sticky;
        bottom: 0;
        z-index: 2;
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        margin-block-start: auto;
        padding: var(--wt-space-2) var(--wt-space-3);
        border: 1px solid var(--wt-color-success);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface-raised);
      }

      .ready-bar h2,
      .ready-bar [data-ready-open],
      .ready-tables wt-button {
        flex: none;
        white-space: nowrap;
      }

      /* Narrower than a small button's own, so three short names fit beside a two-digit warning
         heading on a phone. */
      .ready-bar wt-button::part(button) {
        padding-inline: var(--wt-space-2);
      }

      .ready-tables wt-button::part(button) {
        border-radius: var(--wt-radius-full);
      }

      /* The inset shadow doubles the edge without changing the bar's size. */
      .ready-bar[data-warning] {
        border-color: var(--wt-color-warning);
        box-shadow: inset 0 0 0 1px var(--wt-color-warning);
      }

      .ready-bar.pulsing {
        animation: ready-warning var(--wt-duration-pulse-slow) ease-in-out infinite;
      }

      @keyframes ready-warning {
        50% {
          border-color: var(--wt-color-warning-pulse-dim);
          box-shadow: inset 0 0 0 1px var(--wt-color-warning-pulse-dim);
        }
      }

      @media (prefers-reduced-motion: reduce) {
        .ready-bar.pulsing {
          animation: none;
        }
      }

      .ready-bar h2 wt-icon {
        color: inherit;
      }

      .ready-bar[data-warning] h2 {
        color: var(--wt-color-warning);
      }

      .ready-tables wt-button[data-warning]::part(button) {
        color: var(--wt-color-warning);
        border-color: var(--wt-color-warning);
      }

      /* The shared hover cue, which the part rule above would otherwise override. */
      .ready-tables wt-button[data-warning]::part(button):hover:not(:disabled) {
        border-color: var(--wt-color-primary-text);
      }

      .ready-bar h2 {
        display: flex;
        align-items: center;
        gap: var(--wt-space-1);
        margin: 0;
        font-size: var(--wt-font-size-md);
        font-weight: var(--wt-font-weight-bold);
      }

      .ready-tables {
        display: flex;
        flex: 1;
        gap: var(--wt-space-1);
        min-width: 0;
        overflow-x: auto;
        --fade-width: var(--wt-space-6);
      }
    `,
  ];

  @property({ attribute: false }) zones: FloorZone[] = [];
  @property({ attribute: false }) tables: TableState[] = [];
  /** When the read that drew `tables` started, numbered by `nextFloorMoment`. */
  @property({ attribute: false }) tablesReadAt = 0;
  /** `tables` is a read's answer, not a list kept after a failed read; `tablesReadAt` moves on either. */
  @property({ attribute: false }) tablesAnswered = false;
  @property({ attribute: false }) floorReadFailed = false;
  @property({ attribute: false }) firstRead?: FirstReadView;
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
    this.refusal = cause === null ? null : this.#refusalText((cause ?? {}) as Refused);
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
  @property() selectedZoneId: string | undefined = undefined;
  /** List or Map as this device last chose it for each zone; unset, each zone derives its view. */
  @property({ attribute: false }) viewMemory?: FloorViewChoices;
  /** A toggle tap this session, per zone (`undefined` on a floor with no zones); it wins over
   * `viewMemory`, and a zone with neither derives its view. */
  @state() private viewOverride: ReadonlyMap<string | undefined, FloorView> = new Map();
  @state() private seating: {
    table: TableState;
    heading: string;
    named: boolean;
    withTableIds?: string[];
  } | null = null;
  @state() private refusedZoneId: string | null = null;
  /** The table tapped on the map that needs clearing. */
  @state() private clearing: TableState | null = null;
  /** The table tapped that needs moving. */
  @state() private moving: TableState | null = null;
  /** The table whose details sheet is open, read afresh from `tables` on each render. */
  @state() private details: { tableId: string; restoreFocus: () => void; draft: boolean } | null =
    null;
  /** The floor's last refusal, in its code's words. */
  @state() private refusal: string | null = null;
  /** A table's Leave it here or Mark moved being sent; any other press for it is ignored meanwhile. */
  @state() private sendingToday: ReadonlyMap<string, TodayAction> = new Map();
  /** A merge's seats, or Change seats, waiting for the seats prompt. */
  @state() private askingSeats: {
    heading: string;
    seats: number | null;
    action: "join" | "save";
    resend: (seats: number) => void;
    context: FloorContext;
    drop?: PendingDrop;
  } | null = null;
  /** Join with…'s table; closed when the table leaves the map. */
  @state() private joiningWith: { tableId: string } | null = null;
  /** The table Split tables… was opened on, while its window is open; `#splitShown` says when a
   * floor read closes it. */
  @state() private splittingJoined: SplittingJoined | null = null;
  @state() private renaming: Renaming | null = null;
  #joinWork: FloorJoin | null = null;
  #connection = 0;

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
  #drops = new Set<PendingDrop>();
  /** Each room's revision as this screen's last change there answered it, and that answer's `nextFloorMoment`. */
  #carried = new Map<string | null, CarriedRevision>();
  #mapCopy = { locale: "", copy: { label: "", allergy: "", pan: "" } };

  /** The clock the last render was drawn by. */
  #drawnAt = 0;
  #reminderTimer?: ReturnType<typeof setTimeout>;
  /** Zone keys of the tabs the strip does not show whole, by the end they are beyond. */
  #hiddenTabs = new Map<string, TabsEdge>();
  /** Whether the tabs, without room for the edges, are wider than the strip. */
  #tabsOverflow = false;
  /** The sides an edge was last drawn on: an edge drawn or removed covers or uncovers a tab without
   * moving it, so no observer reports it. */
  #drawnEdges = "";
  #tabsObserver?: IntersectionObserver;
  #stripResize?: ResizeObserver;
  #readyStrip?: HTMLElement;
  #readyResize?: ResizeObserver;
  /** The strip being watched: `null` while there is none, `undefined` while not watching. */
  #tabsStrip?: HTMLElement | null;
  #tabsKeys?: string;
  /** Whether an overflowing strip is still to be rested: set while the strip fits its tabs or is not
   * drawn, cleared once one is rested or found already scrolled. */
  #restDue = true;
  /** Whether the selected zone's tab is still to be brought into sight: set at the start and when
   * `selectedZoneId` changes, cleared at the first check once the strip overflows, or by a tap. */
  #revealDue = true;
  /** Where the screen last left the strip, so a scroll the person made is not undone. */
  #placedAt: number | undefined;
  @property({ attribute: false }) live?: TillLiveConnection;
  #rereadTimer?: { stop(): void };

  readonly #phone = new MediaQueryController(this, PHONE_WIDTH);

  constructor() {
    super();
    new FloorTablePress(
      this,
      (id) => this.tables.find((table) => table.id === id)?.party?.id,
      (tableId, restoreFocus, draft) => this.#showDetails(tableId, restoreFocus, draft),
    );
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
      this.#watchTabs();
      this.#watchReadyStrip();
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.ownerDocument.removeEventListener("keydown", this.#onPageKey);
    this.#connection++;
    this.#retireStale();
    clearTimeout(this.#reminderTimer);
    this.#rereadTimer?.stop();
    this.#rereadTimer = undefined;
    this.#counterWatch?.stop();
    this.#counterWatch = undefined;
    this.#stopWatchingTabs();
    this.#stopWatchingReadyStrip();
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("live")) {
      this.#rereadTimer?.stop();
      this.#rereadTimer = undefined;
    }
    if (changed.has("api") || changed.has("operatorSession") || changed.has("selectedZoneId"))
      this.#clearJoin();
    if (changed.has("selectedZoneId")) {
      this.activeZone = this.selectedZoneId;
      this.#revealDue = true;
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
    // Retiring is judged against the zone now on screen, and can put back what a drop drew.
    this.#retireStale();
    this.#zone = this.#zoneOnScreen();
    if (this.joiningWith !== null && this.#joining(this.joiningWith.tableId) === undefined)
      this.joiningWith = null;
    if (this.splittingJoined !== null && this.#splitShown(this.splittingJoined) === undefined) {
      if (this.splittingJoined.refusal !== null)
        this.refusal = codeMessage(this.splittingJoined.refusal.code);
      this.splittingJoined = null;
    }
    if (this.renaming !== null && this.#renameShown(this.renaming) === undefined) {
      if (this.renaming.refusal !== null) this.refusal = codeMessage(this.renaming.refusal.code);
      this.renaming = null;
    }
  }

  @property({ attribute: false }) useFloorFooter = false;
  @property({ attribute: false }) wideFloor = false;

  get #compactFloor(): boolean {
    return this.useFloorFooter && !this.wideFloor;
  }
  @property({ type: Boolean }) allZones = false;
  @property({ attribute: false }) setAllZones?: (all: boolean) => void;
  @property({ attribute: false }) counterReady: readonly CounterReadyZone[] = [];
  @property({ attribute: false }) incomingTransfers: readonly DepartmentTransfer[] = [];
  @property({ attribute: false }) refreshCounterWaiting?: () => void;
  #counterWatch?: { stop(): void };

  get #showAllZones(): boolean {
    return this.useFloorFooter && this.allZones;
  }
  #footerZone?: ZoneOnScreen;
  #shownZone?: FloorZone;

  override updated(changed: PropertyValues<this>): void {
    this.toggleAttribute(
      "data-floor-job-list",
      this.shadowRoot!.querySelector("[data-floor-job-list]") !== null,
    );
    if (
      this.useFloorFooter &&
      (this.#footerZone !== this.#zone ||
        changed.has("firstRead") ||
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
    this.toggleAttribute("ready-bar", this.shadowRoot!.querySelector("[data-ready-bar]") !== null);
    this.#watchReminders();
    this.#watchFloor();
    if (changed.has("live") || changed.has("refreshCounterWaiting") || !this.useFloorFooter) {
      this.#counterWatch?.stop();
      this.#counterWatch = undefined;
    }
    if (this.isConnected && this.useFloorFooter && this.refreshCounterWaiting)
      this.#counterWatch ??= watchCounterOrders(this.live, this.refreshCounterWaiting);
    this.#watchTabs();
    this.#watchReadyStrip();
    this.#restStrip();
    const drawn = [...this.shadowRoot!.querySelectorAll<HTMLElement>("[data-tabs-edge]")]
      .map((edge) => edge.dataset.tabsEdge)
      .join();
    if (drawn !== this.#drawnEdges) {
      this.#drawnEdges = drawn;
      if (this.#tabsStrip) this.#placeTabs();
    }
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
    if (this.handheld)
      next = Math.min(next, nextReadyBarChange(this.#readyEntries(), this.#drawnAt));
    if (next === Number.POSITIVE_INFINITY) return;
    this.#reminderTimer = setTimeout(() => this.requestUpdate(), delayUntil(next));
  }

  #openTable(
    table: TableState,
    seat: { heading: string; named: boolean; withTableIds: string[] } | null = null,
    seatingRefusal?: string,
    job?: FloorOrderOpen,
  ): void {
    if (!this.tables.some((current) => current.id === table.id)) return;
    if (needsClearing(table)) {
      this.clearing = table;
      return;
    }
    if (needsMovingToday(table)) {
      this.moving = table;
      return;
    }
    if (table.party === null && !table.hasOpenTab) {
      const zone = this.zones.find((candidate) => candidate.id === table.zoneId);
      if (zone !== undefined && (!seatsGuests(zone) || (zone.closed && !this.canChangeToday))) {
        this.refusal = null;
        this.refusedZoneId = zone.id;
        return;
      }
      this.refusedZoneId = null;
      if (!this.canChangeToday) {
        this.refusal = codeMessage("device.forbidden_action");
        return;
      }
      if (seatingRefusal !== undefined) {
        this.refusal = seatingRefusal;
        return;
      }
      this.seating = seat === null ? { table, ...this.#seatHeading(table) } : { table, ...seat };
      return;
    }
    this.#emit("open-table", { tableId: table.id, seated: true, ...job });
  }

  #onSeatConfirm(event: Event, seating: NonNullable<TillFloorScreen["seating"]>): void {
    event.stopPropagation();
    if (
      this.seating !== seating ||
      !this.canChangeToday ||
      [seating.table.id, ...(seating.withTableIds ?? [])].some(
        (id) => !this.tables.some((table) => table.id === id),
      )
    )
      return;
    this.seating = null;
    const detail = (event as CustomEvent<SeatConfirmDetail>).detail;
    const { table, withTableIds } = seating;
    this.#emit("open-table", {
      tableId: table.id,
      seated: false,
      ...detail,
      ...(withTableIds === undefined ? {} : { withTableIds }),
    });
  }

  #onDetails(event: Event): void {
    event.stopPropagation();
    const tableId = (event as CustomEvent<{ tableId: string }>).detail.tableId;
    const opener = (event.currentTarget as WtFloorMap).tableOpener(tableId);
    this.#showDetails(tableId, () => opener?.focus({ preventScroll: true }), this.#compactFloor);
  }

  #showDetails(tableId: string, restoreFocus: () => void, draft: boolean): void {
    if (this.tables.some((table) => table.id === tableId))
      this.details = { tableId, restoreFocus, draft };
  }

  /** The tables of the merge `table` is drawn in, or null for a table drawn on its own. */
  #mergeOf(table: TableState): TableState[] | null {
    const joinId = table.today?.joinId;
    if (joinId == null) return null;
    if (this.#showAllZones && table.zoneId !== this.#zone.activeKey) {
      if (!onTodaysPlan(table)) return null;
      return this.tables.filter(
        (each) =>
          each.zoneId === table.zoneId && each.today?.joinId === joinId && onTodaysPlan(each),
      );
    }
    const ids = new Set(
      this.#zone.onMap.filter((drawn) => drawn.joinId === joinId).map((drawn) => drawn.id),
    );
    return ids.has(table.id) ? this.#zone.visible.filter((each) => ids.has(each.id)) : null;
  }

  /** The name of the merge `table` is drawn in, or null for a table drawn on its own. */
  #mergeName(table: TableState): string | null {
    const members = this.#mergeOf(table);
    return members === null ? null : groupName(members);
  }

  /** The name `table` is shown under: its merge's, else its own. */
  #shownAs(table: TableState): string {
    return this.#mergeName(table) ?? shownName(table);
  }

  #seatHeading(table: TableState): { heading: string; named: boolean } {
    const heading = this.#shownAs(table);
    const members = this.#mergeOf(table);
    const saved = members === null ? table.label : groupName(members.map(withoutTodaysNames));
    return { heading, named: heading !== saved };
  }

  /** The party `table` is linked to on the map (a party drawn as two or more groups), or null. */
  #linkOf(table: TableState): string | null {
    return this.#zone.onMap.find((drawn) => drawn.id === table.id)?.linkId ?? null;
  }

  /** A linked party's name, as the map names it: every one of its tables, or with a name for
   * today among them, each of its groups' names in their first tables' order. */
  #linkName(linkId: string): string {
    const ids = new Set(
      this.#zone.onMap.filter((drawn) => drawn.linkId === linkId).map((drawn) => drawn.id),
    );
    const tables = this.#zone.visible.filter((each) => ids.has(each.id));
    if (tables.every((each) => each.today?.name == null && each.today?.joinName == null))
      return mergeLabel(tables.map((each) => each.label));
    const groups = new Map<string, TableState[]>();
    for (const each of tables) {
      const key = each.today?.joinId ?? `table:${each.id}`;
      groups.set(key, [...(groups.get(key) ?? []), each]);
    }
    const firstLabel = (members: TableState[]) =>
      members.map((each) => each.label).sort(inNumberOrder)[0]!;
    return partyTablesName(
      [...groups.values()]
        .sort((a, b) => inNumberOrder(firstLabel(a), firstLabel(b)))
        .map(groupName),
      MAP_SEPARATOR,
    );
  }

  #detailsSheet(): TemplateResult | typeof nothing {
    const details = this.details;
    if (details === null) return nothing;
    const table = this.tables.find((candidate) => candidate.id === details.tableId)!;
    const heading = detailsHeading(table, this.#mergeName(table));
    const close = () => {
      if (this.details !== details) return;
      this.details = null;
      details.restoreFocus();
    };
    return floorDetailsSheet({
      table,
      close,
      heading,
      savedName: savedNameUnder(table, heading),
      now: this.#drawnAt,
      primary: this.#detailsPrimary(table, details.draft),
      actions: this.canChangeToday,
      canSnoozeWarnings: this.canSnoozeWarnings,
      tables: this.tables,
      offersJoinWith: this.#offersJoinWith(table),
      api: this.api,
      pendingDraftSave: this.pendingDraftSave,
      billBusy: this.#jobActions.busy,
      choose: (kind, partyId) =>
        this.#openTable(table, null, undefined, {
          floorAction: { kind, partyId },
          ...(details.draft ? { draft: true } : {}),
        }),
      requestBill: (party, requested) => void this.#jobActions.requestBill(party, requested, close),
      todayAction: (event) => this.#onTodayAction(event),
    });
  }

  #detailsPrimary(table: TableState, draft: boolean): FloorDetailsOptions["primary"] {
    if (needsClearing(table))
      return { label: "floor.mark_cleared", run: () => this.#markCleared(table) };
    if (needsMovingToday(table))
      return this.canChangeToday
        ? { label: "floor.mark_moved", run: () => this.#markMoved(table) }
        : undefined;
    if (table.party !== null || table.hasOpenTab)
      return {
        label: "floor.menu_open",
        run: () => this.#openTable(table, null, undefined, draft ? { draft: true } : undefined),
      };
    if (this.canChangeToday) return { label: "floor.menu_seat", run: () => this.#openTable(table) };
  }

  #offersJoinWith(table: TableState): boolean {
    if (seatsGuests(this.zones.find((zone) => zone.id === table.zoneId))) return true;
    const joining = this.#joining(table.id);
    return joining !== undefined && this.#joinTargets(joining, joining.today.placement).length > 0;
  }

  #markCleared(table: TableState): void {
    if (!this.tables.some((current) => current.id === table.id)) return;
    this.clearing = null;
    this.#emit("mark-cleared", { tableId: table.id });
  }

  #markMoved(table: TableState): void {
    this.#sendTodayAction(table, "mark-moved", (api, sent) => api.markMovedToday(table.id, sent));
  }

  #leaveHere(table: TableState): void {
    this.#sendTodayAction(table, "leave-here", (api, sent) => api.leaveHereToday(table.id, sent));
  }

  readonly #todayTurns = new Map<string | null, Promise<void>>();

  #sendTodayAction(
    table: TableState,
    action: TodayAction,
    call: (api: TillApi, revision: number) => Promise<FloorAnswer>,
  ): void {
    this.moving = null;
    const api = this.api;
    if (api === undefined || !this.tables.some((current) => current.id === table.id)) return;
    if (this.sendingToday.has(table.id)) return;
    this.refusal = null;
    this.sendingToday = new Map(this.sendingToday).set(table.id, action);
    this.#queueToday(table.zoneId, async () => {
      try {
        await this.#settle(this.#send(this.#revision(table.zoneId), (sent) => call(api, sent)));
      } finally {
        const sending = new Map(this.sendingToday);
        sending.delete(table.id);
        this.sendingToday = sending;
      }
    });
  }

  #queueToday(zoneId: string | null, run: () => Promise<void>): void {
    const previous = this.#todayTurns.get(zoneId) ?? Promise.resolve();
    const turn = previous.then(run).finally(() => {
      if (this.#todayTurns.get(zoneId) === turn) this.#todayTurns.delete(zoneId);
    });
    this.#todayTurns.set(zoneId, turn);
  }

  #emit(type: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  #selectZone(key: string | null): void {
    this.refusedZoneId = null;
    this.refusal = null;
    this.setAllZones?.(key === null);
    if (key === null) return;
    this.#revealDue = false;
    this.activeZone = key;
    this.#url.write({ "till-tab": this.#url.read("till-tab") ?? "floor", "till-zone": key });
  }

  #pagingRooms(): ZoneTab[] {
    if (!this.#zone || this.#showAllZones || this.firstRead !== undefined) return [];
    return this.#zone.tabs.filter(({ key }) =>
      seatsGuests(this.zones.find(({ id }) => id === key)),
    );
  }

  #pageZone(direction: -1 | 1): boolean {
    const rooms = this.#pagingRooms();
    const at = rooms.findIndex(({ key }) => key === this.#zone.activeKey);
    const next = rooms[at + direction];
    if (at < 0 || !next) return false;
    this.#selectZone(next.key);
    return true;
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
      this.#openTable(found, null, undefined, this.#compactFloor ? { draft: true } : undefined);
  }

  #previewDrop(api: TillApi, action: DropAction): PendingDrop {
    const drop = {
      context: this.#context(api),
      places: pendingPlaces(this.#zone.visible, action),
      acrossZones: action.kind === "move",
    };
    this.#drops = new Set(this.#drops).add(drop);
    this.requestUpdate();
    return drop;
  }

  #forgetDrop(drop: PendingDrop | undefined): void {
    if (drop === undefined || !this.#drops.delete(drop)) return;
    this.#drops = new Set(this.#drops);
    this.requestUpdate();
  }

  #dropCurrent(drop: PendingDrop): boolean {
    return this.#drops.has(drop) && this.#inContext(drop.context, drop.acrossZones);
  }

  /** The room's revision as this screen last saw it: the highest of its read and each answer, its
   * own or the app's, that came after that read started. A room's revision only rises within one
   * venue database, so of a read and an answer that overlapped, the higher is the later; an answer
   * that came before the read started is left out, so a lower revision a read brings still counts. */
  #revision(zoneId: string | null): number | null {
    const read =
      this.tables.find((each) => each.zoneId === zoneId && each.today !== null)?.today!
        .zoneRevision ?? null;
    const answered = [this.#carried.get(zoneId), this.carriedRevisions.get(zoneId)].flatMap(
      (carried) =>
        carried !== undefined && this.tablesReadAt < carried.answeredAt ? [carried.revision] : [],
    );
    return answered.length === 0 ? read : Math.max(...answered, read ?? 0);
  }

  /** The room of the table a drop acted on, which `dropAction` found in `#zone.visible`. */
  #dropRoom(tableId: string): Room {
    const { zoneId } = this.#zone.visible.find((each) => each.id === tableId)!;
    return { zoneId, revision: this.#revision(zoneId) };
  }

  #dropZone(tableId: string): FloorZone | undefined {
    const { zoneId } = this.#zone.visible.find((each) => each.id === tableId)!;
    return this.zones.find((zone) => zone.id === zoneId);
  }

  /** A null revision is answered here as a stale one is, without being sent: only the zone routes
   * accept null. */
  #send<T>(revision: number | null, call: (revision: number) => Promise<T>): Promise<T> {
    return revision === null ? Promise.reject({ code: "floor_today.out_of_date" }) : call(revision);
  }

  #onDragEnd(event: Event): void {
    event.stopPropagation();
    this.#onDrop((event as CustomEvent<FloorMapDrop>).detail);
  }

  #onDrop(drop: FloorMapDrop): void {
    this.#clearJoin();
    this.refusal = null;
    this.refusedZoneId = null;
    const action = dropAction(this.#zone.visible, drop);
    if (seatsAtFreeTable(action) && !seatsGuests(this.#dropZone(drop.tableId))) {
      this.refusal = codeMessage("service_zone.mode_incompatible");
      return;
    }
    switch (action.kind) {
      case "say":
        this.refusal = action.message;
        return;
      case "move": {
        const api = this.api;
        if (api === undefined) return;
        const preview = this.#previewDrop(api, action);
        const { zoneId } = this.#dropRoom(drop.tableId);
        this.#queueToday(zoneId, async () => {
          if (!this.#dropCurrent(preview)) return;
          await this.#settle(
            this.#send(this.#revision(zoneId), (revision) =>
              api.moveToday(action.tableId, { x: action.x, y: action.y }, revision),
            ),
            { drop: preview },
          );
        });
        return;
      }
      case "merge": {
        const api = this.api;
        if (api === undefined) return;
        const preview = this.#previewDrop(api, action);
        const revision = this.#dropRoom(drop.tableId).revision;
        this.askingSeats = {
          heading: action.heading,
          seats: this.#joinSeats(action.tableId, action.targetId),
          action: "join",
          resend: (chosen) => void this.#merge(api, action, revision, chosen, preview),
          context: preview.context,
          drop: preview,
        };
        return;
      }
      case "seat": {
        const table = this.#zone.visible.find((each) => each.id === action.tableId)!;
        const saved = dropAction(this.#zone.visible.map(withoutTodaysNames), drop);
        this.#openTable(
          table,
          {
            heading: action.heading,
            named: saved.kind === "seat" && saved.heading !== action.heading,
            withTableIds: action.withTableIds,
          },
          dropSeatingRefusal(action, this.#zone.visible),
        );
        return;
      }
      case "join": {
        if (this.api === undefined) return;
        const blocked = dropSeatingRefusal(action, this.#zone.visible);
        if (blocked !== undefined) {
          this.refusal = blocked;
          return;
        }
        const preview = this.#previewDrop(this.api, action);
        const room = this.#dropRoom(drop.tableId);
        void this.#prepareJoin(this.api, action, room, preview);
        return;
      }
      default:
        return;
    }
  }

  #onTodayAction(event: Event): void {
    event.stopPropagation();
    this.refusal = null;
    const { action, tableId } = (event as CustomEvent<{ action: SheetAction; tableId: string }>)
      .detail;
    // The sheet is drawn only while `tables` holds its table.
    const table = this.tables.find((each) => each.id === tableId)!;
    const api = this.api;
    if (api === undefined) return;
    const revision = this.#revision(table.zoneId);
    const send = (call: (revision: number) => Promise<FloorAnswer>) =>
      void this.#settle(this.#send(revision, call));
    switch (action) {
      case "join-with":
        this.joiningWith = { tableId };
        return;
      case "split-off":
        this.splittingJoined = { tableId, sent: null, refusal: null, seatsRequired: false };
        return;
      case "rotate":
        send((sent) => api.rotateToday(table.id, sent));
        return;
      case "seats":
        this.askingSeats = {
          heading: this.#shownAs(table),
          seats: seatsFor(table) ?? 0,
          action: "save",
          resend: (seats) => send((sent) => api.setSeatsToday(table.id, seats, sent)),
          context: this.#context(api),
        };
        return;
      case "rename":
        this.renaming = this.#renameOpening(table);
        return;
      case "back":
        void this.#settle(this.#send(revision, (sent) => api.backToSavedToday(table.id, sent)));
        return;
      case "take-off":
        send((sent) => api.takeOffToday(table.id, sent));
        return;
    }
  }

  /** The zone's table Join with… was opened for, while the map draws it. */
  #joining(tableId: string): (ZonedTable & { today: { placement: TodayPlacement } }) | undefined {
    return this.#zone.visible.find(
      (each): each is ZonedTable & { today: { placement: TodayPlacement } } =>
        each.id === tableId && each.today?.placement != null,
    );
  }

  /**
   * One per group of the zone on today's plan, a party linked across groups counting once, its first member
   * in the map's label order named as the map names it, leaving out every group a drop of `table` on it would do nothing with,
   * or would seat guests at a table that cannot take them, sorted by those names.
   */
  #joinTargets(table: TableState, from: TodayPlacement): TableState[] {
    const zoneTables = this.#zone.visible;
    const seats = seatsGuests(this.zones.find((zone) => zone.id === table.zoneId));
    const seen = new Set<string>();
    const targets: TableState[] = [];
    for (const each of [...zoneTables].sort((a, b) => inNumberOrder(a.label, b.label))) {
      if (!onTodaysPlan(each)) continue;
      const linkId = this.#linkOf(each);
      const group = drawnGroupKey(each, linkId);
      if (seen.has(group)) continue;
      seen.add(group);
      const drop = { tableId: table.id, x: from.x, y: from.y, targetId: each.id };
      const action = dropAction(zoneTables, drop);
      if (
        action.kind === "none" ||
        (!seats && seatsAtFreeTable(action)) ||
        dropSeatingRefusal(action, zoneTables) !== undefined
      )
        continue;
      const label = linkId === null ? this.#mergeName(each) : this.#linkName(linkId);
      // `tableTarget` draws a table's own name for today ahead of its label.
      targets.push({
        ...each,
        label: label ?? shownName(each),
        today: { ...each.today!, name: null },
      });
    }
    return targets.sort((a, b) => inNumberOrder(a.label, b.label));
  }

  /** The dialog is drawn only while `#joining` finds its table, so the pick finds it too. */
  #onJoinWithPick(event: Event): void {
    event.stopPropagation();
    const { tableId, targetId } = (event as CustomEvent<JoinWithPickDetail>).detail;
    const { x, y } = this.#joining(tableId)!.today.placement;
    this.#onDrop({ tableId, x, y, targetId });
  }

  #joinWith(): TemplateResult | typeof nothing {
    const joining = this.joiningWith === null ? undefined : this.#joining(this.joiningWith.tableId);
    if (joining === undefined) return nothing;
    return html`<till-join-with-dialog
      .table=${joining}
      .targets=${this.#joinTargets(joining, joining.today.placement)}
      .heading=${t("floor.join_with_title").replace("{table}", () => shownName(joining))}
      @join-with-pick=${(event: Event) => this.#onJoinWithPick(event)}
      @join-with-close=${(event: Event) => {
        event.stopPropagation();
        this.joiningWith = null;
      }}
    ></till-join-with-dialog>`;
  }

  #clearJoin(): void {
    if (this.#joinWork === null) return;
    this.#joinWork.read.abort();
    this.#forgetDrop(this.#joinWork.drop);
    this.#joinWork = null;
    this.askingSeats = null;
  }

  #context(api: TillApi): FloorContext {
    return {
      api,
      operatorSession: this.operatorSession,
      connection: this.#connection,
      zone: this.#zone.activeKey,
      selectedZone: this.selectedZoneId,
    };
  }

  #inContext(context: FloorContext, acrossZones = false): boolean {
    return (
      this.isConnected &&
      this.api === context.api &&
      this.operatorSession === context.operatorSession &&
      this.#connection === context.connection &&
      (acrossZones ||
        (this.#zone.activeKey === context.zone && this.selectedZoneId === context.selectedZone))
    );
  }

  #joinCurrent(asked: FloorJoin): boolean {
    return this.#joinWork === asked && this.#inContext(asked);
  }

  #retireStale(): void {
    if (this.#joinWork !== null && !this.#joinCurrent(this.#joinWork)) this.#clearJoin();
    if (this.askingSeats !== null && !this.#inContext(this.askingSeats.context)) this.#closeSeats();
    // A read started before the answer may still show the old placement.
    for (const drop of this.#drops) {
      if (
        !this.#dropCurrent(drop) ||
        (this.tablesAnswered &&
          drop.answeredAt !== undefined &&
          this.tablesReadAt > drop.answeredAt)
      )
        this.#forgetDrop(drop);
    }
  }

  /** Closes the seats prompt, retiring its join and putting back what its drop drew. */
  #closeSeats(): void {
    this.#forgetDrop(this.askingSeats?.drop);
    this.#clearJoin();
    this.askingSeats = null;
  }

  async #prepareJoin(
    api: TillApi,
    action: JoinAction,
    room: Room,
    drop: PendingDrop,
  ): Promise<void> {
    const asked: FloorJoin = {
      ...drop.context,
      action,
      drop,
      room,
      read: new AbortController(),
      parties: [],
    };
    this.#joinWork = asked;
    const limit = limited(TABLE_REQUEST_LIMIT_MS, asked.read.signal);
    try {
      for (const party of [action.party, ...(action.other === null ? [] : [action.other])]) {
        const answer = await api.listDrafts(party.id, { signal: limit.signal });
        if (!this.#joinCurrent(asked)) return;
        asked.parties.push({
          party,
          edits: answer.billEdits.map(({ billId, editorVersion, draftId, draftRevision }) => ({
            billId,
            editorVersion,
            draftId,
            draftRevision,
          })),
        });
      }
      const expectedEdits = asked.parties
        .flatMap(({ edits }) => edits)
        .sort((a, b) => (a.billId < b.billId ? -1 : a.billId > b.billId ? 1 : 0));
      if (new Set(expectedEdits.map(({ billId }) => billId)).size !== expectedEdits.length)
        throw { code: "draft.out_of_date" };
      const { merge } = action;
      if (merge === null) await this.#join(asked, null, expectedEdits);
      else
        this.askingSeats = {
          heading: action.heading,
          seats: this.#joinSeats(merge.moving, merge.target),
          action: "join",
          resend: (chosen) => void this.#join(asked, { ...merge, seats: chosen }, expectedEdits),
          context: asked,
          drop,
        };
    } catch (cause) {
      if (!this.#joinCurrent(asked)) return;
      const code = (cause as { code?: string } | undefined)?.code;
      this.refusal =
        code === "draft.taken_over" || code === "draft.out_of_date"
          ? codeMessage(code)
          : t("table.draft_read_failed");
      this.#clearJoin();
      this.#requestFloorRefresh();
    } finally {
      limit.done();
    }
  }

  async #join(
    asked: FloorJoin,
    merge: JoinMerge | null,
    expectedEdits: BillEditExpected[],
  ): Promise<void> {
    if (!this.#joinCurrent(asked)) return;
    this.#joinWork = null;
    const { api, action, room, drop } = asked;
    const { party, tableId, other } = action;
    const revisions = {
      expectedPartyRevision: party.revision,
      ...otherPartyRead(
        other === null ? null : { id: other.id, revision: other.revision },
        party.id,
      ),
      expectedEdits,
    };
    const call =
      merge === null
        ? api.joinTables(party.id, tableId, revisions).then(() => null)
        : this.#send(room.revision, async (zoneRevision) => {
            const answer = await api.joinTables(party.id, tableId, revisions, {
              ...merge,
              zoneRevision,
            });
            const revision = answer.zoneRevisions?.[room.zoneId];
            return revision === undefined ? null : { zoneId: room.zoneId, revision };
          });
    await this.#settle(call, {
      drop,
      offerRefusal: (cause) =>
        this.offerJoinConflicts?.({
          cause,
          api,
          operatorSession: asked.operatorSession,
          parties: asked.parties,
          current: () => this.#inContext(asked),
        }) === true,
    });
  }

  async #merge(
    api: TillApi,
    action: Extract<DropAction, { kind: "merge" }>,
    revision: number | null,
    seats: number,
    drop: PendingDrop,
  ): Promise<void> {
    drop.acrossZones = true;
    await this.#settle(
      this.#send(revision, (sent) =>
        api.mergeToday(
          action.tableId,
          { targetId: action.targetId, side: action.side, seats },
          sent,
        ),
      ),
      { drop },
    );
  }

  #joinSeats(movingId: string, targetId: string): number | null {
    return totalSeats(
      [movingId, targetId].map((id) => {
        const table = this.tables.find((each) => each.id === id);
        return table === undefined ? null : seatsFor(table);
      }),
    );
  }

  async #settle(
    call: Promise<FloorAnswer | null>,
    {
      refresh,
      drop,
      offerRefusal,
    }: {
      refresh?: FloorRefreshDetail;
      drop?: PendingDrop;
      offerRefusal?: (cause: unknown) => boolean;
    } = {},
  ): Promise<void> {
    try {
      const answer = await call;
      if (drop !== undefined && !this.#dropCurrent(drop)) return;
      this.#carry(answer);
      if (drop !== undefined) drop.answeredAt = nextFloorMoment();
    } catch (cause) {
      if (drop !== undefined && !this.#dropCurrent(drop)) return;
      const refused = (cause ?? {}) as Refused;
      if (offerRefusal?.(cause) !== true) this.refusal = this.#refusalText(refused);
      this.#forgetDrop(drop);
    }
    this.#requestFloorRefresh(refresh);
  }

  #refusalText(refused: Refused): string {
    const code = refused.code ?? "server.internal";
    return this.#namedRefusal(code, refused) ?? codeMessage(code);
  }

  /** The refusal's sentence naming its tables, or undefined when it names none or the floor read no
   * longer has one of them. */
  #namedRefusal(code: string, refused: Refused): string | undefined {
    const tableOf = (id: unknown) => this.tables.find((each) => each.id === id);
    switch (code) {
      case "table.needs_moving": {
        const table = tableOf(refused.tableId);
        return table === undefined
          ? undefined
          : tableSentence(table, "floor.needs_moving_first", "floor.needs_moving_first_named");
      }
      case "table.booked": {
        const table = tableOf(refused.tableId);
        return table === undefined
          ? undefined
          : tableSentence(table, "floor.booked_first", "floor.booked_first_named");
      }
      case "table.open_delivery_order": {
        const table = tableOf(refused.tableId);
        return table === undefined
          ? undefined
          : tableSentence(table, "floor.open_delivery_first", "floor.open_delivery_first_named");
      }

      default:
        return undefined;
    }
  }

  #carry(answer: FloorAnswer | null): void {
    if (answer !== null)
      this.#carried.set(answer.zoneId, {
        revision: answer.revision,
        answeredAt: nextFloorMoment(),
      });
  }

  #seatsPrompt(): TemplateResult | typeof nothing {
    const asking = this.askingSeats;
    if (asking === null) return nothing;
    return html`<till-today-seats-dialog
      .action=${asking.action}
      .heading=${t("floor.seats_title").replace("{table}", () => asking.heading)}
      .seats=${asking.seats}
      @today-seats-confirm=${(event: Event) => {
        event.stopPropagation();
        if (this.askingSeats !== asking) return;
        this.askingSeats = null;
        asking.resend((event as CustomEvent<TodaySeatsDetail>).detail.seats);
      }}
      @today-seats-cancel=${(event: Event) => {
        event.stopPropagation();
        if (this.askingSeats !== asking) return;
        this.#closeSeats();
      }}
    ></till-today-seats-dialog>`;
  }

  /** The table Split tables… was opened on, while it still offers Split tables…. */
  #splitting(tableId: string): TableState | undefined {
    return this.tables.find(
      (each) => each.id === tableId && sheetActions(each).includes("split-off"),
    );
  }

  #splitShown(splitting: SplittingJoined): SplitShown | undefined {
    if (splitting.sent !== null)
      return this.tables.some((each) => each.id === splitting.tableId) ? splitting.sent : undefined;
    const joined = this.#splitting(splitting.tableId);
    if (joined === undefined) return undefined;
    const group = groupSplitOf(
      joined,
      this.tables.filter((each) => each.zoneId === joined.zoneId),
    );
    if (group === null) return undefined;
    const { members, name, asksSeats, guestsMoveTo, strandsGuests } = group;
    return { joined, parts: members, name, asksSeats, guestsMoveTo, strandsGuests };
  }

  #splitJoined(): TemplateResult | typeof nothing {
    const splitting = this.splittingJoined;
    const shown = splitting === null ? undefined : this.#splitShown(splitting);
    if (splitting === null || shown === undefined) return nothing;
    return html`<till-split-joined-dialog
      .joined=${shown.joined}
      .parts=${shown.parts}
      .name=${shown.name}
      .asksSeats=${shown.asksSeats}
      .guestsMoveTo=${shown.guestsMoveTo}
      .strandsGuests=${shown.strandsGuests}
      .seatsRequired=${splitting.seatsRequired}
      .busy=${splitting.sent !== null}
      .refusal=${splitting.refusal}
      @split-joined-confirm=${(event: CustomEvent<SplitJoinedDetail>) => {
        event.stopPropagation();
        void this.#splitOff(event.currentTarget as TillSplitJoinedDialog, event.detail);
      }}
      @split-joined-cancel=${(event: Event) => {
        event.stopPropagation();
        this.splittingJoined = null;
      }}
    ></till-split-joined-dialog>`;
  }

  /**
   * The window stays open while the split is sent. The answer is applied only to the window that
   * sent it: that window closes if the table it was opened on leaves the floor read meanwhile, and
   * another can open. A refusal shows in the window while the floor still offers Split tables…, and
   * otherwise on the floor, unless another Split tables… window has opened.
   */
  async #splitOff(dialog: TillSplitJoinedDialog, detail: SplitJoinedDetail): Promise<void> {
    const splitting = this.splittingJoined;
    const shown = splitting === null ? undefined : this.#splitShown(splitting);
    const api = this.api;
    if (splitting === null || shown === undefined || splitting.sent !== null || api === undefined)
      return;
    const sending = { ...splitting, sent: shown, refusal: null };
    this.splittingJoined = sending;
    const revision = this.#revision(shown.joined.zoneId);
    const observed = shown.parts.filter((table) => detail.partIds.includes(table.id));
    const expectedParties = [
      ...new Map(
        observed.flatMap((table) => {
          const party = seatedRead(table);
          return party === null ? [] : [[party.id, party] as const];
        }),
      ).values(),
    ];
    try {
      this.#carry(
        await this.#send(revision, (sent) =>
          api.splitOffToday(
            splitting.tableId,
            {
              partIds: detail.partIds,
              expectedParties,
              ...(detail.seats === null ? {} : { seats: detail.seats }),
            },
            sent,
          ),
        ),
      );
      if (this.splittingJoined === sending) {
        dialog.commit();
        this.splittingJoined = null;
      }
    } catch (cause) {
      const refused = (cause ?? {}) as { code?: string; field?: unknown };
      const code = refused.code ?? "server.internal";
      if (this.splittingJoined === sending && this.#splitting(splitting.tableId) !== undefined)
        this.splittingJoined = {
          ...splitting,
          sent: null,
          refusal: typeof refused.field === "string" ? { code, field: refused.field } : { code },
          seatsRequired: splitting.seatsRequired || code === "merge.seats_required",
        };
      else if (this.splittingJoined === sending || this.splittingJoined === null) {
        this.splittingJoined = null;
        this.refusal = codeMessage(code);
      }
    }
    this.#requestFloorRefresh();
  }

  /** A table in a group renames the group. */
  #renameOpening(table: TableState): Renaming {
    const members = this.#mergeRead(table);
    return {
      tableId: table.id,
      value: (members === null ? table.today?.name : table.today?.joinName) ?? "",
      group: this.#groupKey(table),
      sent: null,
      refusal: null,
    };
  }

  /** The tables of `table`'s merge in the floor read now, or null for a table on its own.
   * `#mergeOf` gives the merge as last drawn, which a floor read can be ahead of. */
  #mergeRead(table: TableState): TableState[] | null {
    const joinId = table.today?.joinId ?? null;
    if (joinId === null || !onTodaysPlan(table)) return null;
    return this.tables.filter(
      (each) => each.zoneId === table.zoneId && each.today?.joinId === joinId && onTodaysPlan(each),
    );
  }

  #groupKey(table: TableState): string | null {
    const members = this.#mergeRead(table);
    return members === null
      ? null
      : members
          .map((each) => each.id)
          .sort()
          .join(" ");
  }

  /** The table Rename was opened on, while it still offers Rename. */
  #renamable(tableId: string): TableState | undefined {
    return this.tables.find((each) => each.id === tableId && sheetActions(each).includes("rename"));
  }

  /** While its name is out, the window keeps what it showed until its table leaves the floor read;
   * otherwise it is shown, as the floor reads the table now, while the table offers Rename in the
   * group it was opened in. */
  #renameShown(renaming: Renaming): RenameShown | undefined {
    if (renaming.sent !== null)
      return this.tables.some((each) => each.id === renaming.tableId) ? renaming.sent : undefined;
    const table = this.#renamable(renaming.tableId);
    if (table === undefined || this.#groupKey(table) !== renaming.group) return undefined;
    const members = this.#mergeRead(table);
    const name = members === null ? shownName(table) : groupName(members);
    return {
      table,
      heading: t("floor.rename_title").replace("{table}", () => name),
      normalName: members === null ? table.label : normalGroupName(members),
      savedValue: (members === null ? table.today?.name : table.today?.joinName) ?? "",
    };
  }

  #renameWindow(): TemplateResult | typeof nothing {
    const renaming = this.renaming;
    const shown = renaming === null ? undefined : this.#renameShown(renaming);
    if (renaming === null || shown === undefined) return nothing;
    return html`<till-today-name-dialog
      .heading=${shown.heading}
      .value=${renaming.value}
      .savedValue=${shown.savedValue}
      .normalName=${shown.normalName}
      .busy=${renaming.sent !== null}
      .refusal=${renaming.refusal}
      @today-name-confirm=${(event: CustomEvent<TodayNameDetail>) => {
        event.stopPropagation();
        void this.#rename(event.currentTarget as TillTodayNameDialog, event.detail.name);
      }}
      @today-name-cancel=${(event: Event) => {
        event.stopPropagation();
        this.renaming = null;
      }}
    ></till-today-name-dialog>`;
  }

  /** A refusal shows in the window, keeping what was typed, while the window would still be shown
   * before Save; otherwise it shows on the floor and the window closes, unless another Rename window
   * has opened. */
  async #rename(dialog: TillTodayNameDialog, name: string | null): Promise<void> {
    const renaming = this.renaming;
    const shown = renaming === null ? undefined : this.#renameShown(renaming);
    const api = this.api;
    if (renaming === null || renaming.sent !== null || shown === undefined || api === undefined)
      return;
    const sending = { ...renaming, sent: shown, refusal: null };
    this.renaming = sending;
    try {
      this.#carry(
        await this.#send(this.#revision(shown.table.zoneId), (sent) =>
          api.nameToday(renaming.tableId, name, sent),
        ),
      );
      if (this.renaming === sending) {
        dialog.commit();
        this.renaming = null;
      }
    } catch (cause) {
      const refused = (cause ?? {}) as { code?: string; field?: unknown };
      const code = refused.code ?? "server.internal";
      if (this.renaming === sending && this.#renameShown(renaming) !== undefined)
        this.renaming = {
          ...renaming,
          refusal: typeof refused.field === "string" ? { code, field: refused.field } : { code },
        };
      else if (this.renaming === sending || this.renaming === null) {
        this.renaming = null;
        this.refusal = codeMessage(code);
      }
    }
    this.#requestFloorRefresh();
  }

  #zoneMenu(
    planned: boolean,
    activeKey: string | undefined,
    view: "map" | "list",
  ): TemplateResult | typeof nothing {
    const zone = this.zones.find((each) => each.id === activeKey) ?? null;
    const zoneId = zone?.id ?? null;
    const canChange = zone !== null && (planned || zone.hasPlan) && this.canChangeToday;
    if (!canChange && !this.#phone.matches) return nothing;
    return html`<till-floor-zone-menu
      .zone=${zone}
      .tables=${this.#zone.visible}
      .phone=${this.#phone.matches}
      .embedded=${this.useFloorFooter}
      .view=${view}
      .canChangeToday=${canChange}
      @zone-toggle-view=${(event: Event) => {
        event.stopPropagation();
        this.#toggleView(view);
      }}
      @zone-place-spare=${(event: CustomEvent<{ tableId: string }>) =>
        this.#onZoneChange(event, zoneId, (api, revision) =>
          this.#send(revision, (sent) =>
            api.placeSpareToday(event.detail.tableId, spareSpot(this.#zone.visible), sent),
          ),
        )}
      @zone-put-back=${(event: CustomEvent<{ tableId: string }>) =>
        this.#onZoneChange(event, zoneId, (api, revision) =>
          this.#send(revision, (sent) => api.putBackToday(event.detail.tableId, sent)),
        )}
      @zone-reset=${(event: CustomEvent<{ zoneId: string }>) =>
        this.#onZoneChange(
          event,
          event.detail.zoneId,
          (api, revision) => api.resetZoneToday(event.detail.zoneId, revision),
          { zones: true },
        )}
    ></till-floor-zone-menu>`;
  }

  #onZoneChange(
    event: Event,
    zoneId: string | null,
    call: (api: TillApi, revision: number | null) => Promise<FloorAnswer>,
    refresh?: FloorRefreshDetail,
  ): void {
    event.stopPropagation();
    this.refusal = null;
    const api = this.api;
    if (api === undefined) return;
    void this.#settle(call(api, this.#revision(zoneId)), { refresh });
  }

  #requestFloorRefresh(detail?: FloorRefreshDetail): void {
    this.dispatchEvent(new CustomEvent("floor-refresh", { detail, bubbles: true, composed: true }));
  }

  /** The zones read says which layout is due, so after Update layout the zones are read again too. */
  #layoutBanner(activeKey: string | undefined): TemplateResult | typeof nothing {
    const zone = this.zones.find((each) => each.id === activeKey);
    const offer = zone?.layoutDue ?? null;
    if (zone === undefined || offer === null || !this.canChangeToday) return nothing;
    const { periodName } = offer;
    return html`<div class="layout-due help-anchor" data-layout-due>
      <p role="status">
        ${
          periodName === null
            ? t("floor.layout_newer")
            : t("floor.layout_ready").replace("{period}", () => periodName)
        }
      </p>
      <wt-button
        data-update-layout
        variant="primary"
        @click=${(event: Event) =>
          this.#onZoneChange(
            event,
            zone.id,
            (api, revision) =>
              api.updateLayoutToday(
                zone.id,
                { setId: offer.setId, revision: offer.revision },
                revision,
              ),
            { zones: true },
          )}
      >
        ${t("floor.update_layout")}
      </wt-button>
      ${helpBadge("help.floor.layout_due", t("floor.update_layout"))}
    </div>`;
  }

  /**
   * A `TableState` carries both the placement half and the occupancy half, so it is passed as both. A
   * seated party's token shows what it still owes; a table needing clearing shows that in the status
   * chip.
   */
  #toFloorTable(table: TableState): FloorTable {
    const tabTotal =
      table.party === null
        ? table.tabTotal
        : isZeroDecimal(decimal(table.party.outstanding))
          ? null
          : table.party.outstanding;
    const status = needsClearing(table)
      ? {
          id: "needs-clearing",
          label: t("floor.needs_clearing"),
          color: "var(--wt-color-warning)",
        }
      : null;
    return toFloorTable(
      { id: table.id, label: shownUnder(table), seats: seatsFor(table) },
      {
        ...table,
        timingBand: lateBand(table),
        // The server reads a table no party holds as free; one needing clearing must not look ready to seat.
        state: needsClearing(table) ? "open-tab" : table.state,
        tabTotal,
        status,
        reservedTime: table.nextReservation?.time ?? null,
        unsentDrafts: table.party?.unsentDrafts.map(unsentText),
        partyName: shownPartyName(table),
        fireDue: this.#fireDue(table),
        chips: tableChips(table, this.#drawnAt),
      },
    );
  }

  #zoneOnScreen(): ZoneOnScreen {
    const inputs = [
      this.tables,
      this.zones,
      this.activeZone,
      this.useFloorFooter,
      this.allZones,
      this.canChangeToday,
      this.refusedZoneId,
      this.viewOverride,
      this.viewMemory,
      this.#drops,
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
    const marks = zoneTabMarks(
      this.tables,
      tabs,
      this.useFloorFooter ? undefined : activeKey,
      this.#drawnAt,
      this.useFloorFooter,
    );
    const visible = this.tables.filter((table): table is ZonedTable => table.zoneId === activeKey);
    const planned = visible.some((table) => table.today !== null);
    const roomKeys = this.#showAllZones
      ? new Set(this.zones.filter(seatsGuests).map(({ id }) => id))
      : null;
    const listed = listedTables(
      roomKeys === null
        ? visible
        : this.tables.filter(({ zoneId }) => zoneId !== null && roomKeys.has(zoneId)),
    );
    const pending = new Map<string, TodayPlacement>();
    for (const drop of this.#drops) for (const [id, place] of drop.places) pending.set(id, place);
    const drawn = pending.size === 0 ? visible : visible.map((table) => placedAt(table, pending));
    const onMap = mapTables(drawn, this.#drawnAt);
    const mapIds = new Set(onMap.map((table) => table.id));
    const unplaced = listed.filter((table) => !mapIds.has(table.id));
    const view = this.#showAllZones
      ? "list"
      : (this.viewOverride.get(activeKey) ??
        (activeKey === undefined ? undefined : this.viewMemory?.read(activeKey)) ??
        (onMap.length > 0 ? "map" : "list"));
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
    };
  }

  #floorMapCopy(): { label: string; allergy: string; pan: string } {
    const locale = currentLocale();
    if (this.#mapCopy.locale !== locale)
      this.#mapCopy = {
        locale,
        copy: { label: t("floor.map_label"), allergy: t("floor.allergy"), pan: t("floor.map_pan") },
      };
    return this.#mapCopy.copy;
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
        toggle: () => this.#toggleView(view),
        pending: pendingFloorControls(this, this.activeZone),
        layout: this.shadowRoot?.querySelector("till-floor-zone-menu")?.layoutLayer(),
      },
      actions,
    );
  }
  pagingDots() {
    return floorZoneDots(this.#pagingRooms(), this.#zone?.activeKey);
  }

  otherZoneLine(openCounter: FloorChooserActions["openCounter"]) {
    if (!this.#zone || this.#showAllZones) return nothing;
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
    (
      this.shadowRoot!.querySelector<HTMLElement>('[data-zone][variant="primary"]') ??
      this.shadowRoot!.querySelector<HTMLElement>(".screen")
    )?.focus();
  }

  override render() {
    const { tabs, marks, refusedZone, activeKey, planned, view, listed, onMap, unplaced } =
      this.#zone;
    const transferZoneId = this.#showAllZones ? undefined : activeKey;
    const firstRead = this.firstRead;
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
      (this.#compactFloor || this.#showAllZones) &&
      view === "list" &&
      firstRead === undefined &&
      empty === nothing &&
      (!this.#showAllZones || this.tablesAnswered)
        ? floorJobs(listed, this.#drawnAt)
        : null;
    this.#jobChange = jobs?.nextChange ?? Number.POSITIVE_INFINITY;
    const showMap = firstRead === undefined && empty === nothing && view === "map";
    return html`
      <section
        class="screen"
        ?data-floor-footer=${this.useFloorFooter}
        tabindex="-1"
        aria-label=${t("floor.title")}
      >
        <div class="zone-toolbar">
          ${
            !this.useFloorFooter && tabs.length > 1
              ? html`${this.#tabsEdge("start", tabs, marks)}
                  <nav
                    class="tabs"
                    aria-label=${t("floor.zones")}
                    ?data-overflows=${this.#tabsOverflow}
                  >
                    ${tabs.map((tab) => this.#tab(tab, activeKey, marks.get(tab.key)))}
                  </nav>
                  ${this.#tabsEdge("end", tabs, marks)}`
              : nothing
          }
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
            ${this.#zoneMenu(planned, activeKey, view)}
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
        </div>
        ${this.#showAllZones ? nothing : this.#layoutBanner(activeKey)}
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
        ${this.refusal === null ? nothing : html`<p data-floor-refusal role="status">${this.refusal}</p>`}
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
          this.handheld || this.#showAllZones
            ? nothing
            : floorStationSummary(
                this.tables,
                this.canOpenStation && !this.#compactFloor
                  ? (id) => this.#emit("show-station", { stationId: id })
                  : undefined,
              )
        }
        ${jobs === null && !showMap ? transferJobs(this.incomingTransfers, this.#drawnAt, transferZoneId) : nothing}
        ${
          firstRead !== undefined
            ? firstFloorRead(
                firstRead,
                this.handheld,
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
                  : floorJobList(jobs, this.#drawnAt, {
                      open: (table, job) => this.#openTable(table, null, undefined, job),
                      card: (table) => this.#card(table),
                      allZones: this.#showAllZones,
                      counters: this.#showAllZones ? this.counterReady : [],
                      transfers: this.incomingTransfers,
                      zoneId: transferZoneId,
                      openCounter: (zoneId) =>
                        this.#emit("counter-zone-selected", { zoneId, counterFloor: true }),
                      collect: this.canCollectFloorJobs ? this.#jobActions : undefined,
                      canFire: this.canChangeToday,
                      canPay: this.canPayFloorJobs,
                      clear: (table) => this.#markCleared(table),
                      move: this.canChangeToday ? (table) => this.#markMoved(table) : undefined,
                      moving: (table) => this.sendingToday.has(table.id),
                      snooze: this.canSnoozeWarnings
                        ? (table, warning) => this.#onWarningSnooze(table, warning)
                        : undefined,
                    })
                : this.#plannedMap(onMap, unplaced, activeKey)
        }
        ${this.useFloorFooter ? nothing : this.pagingDots()} ${this.#seatDialog()}
        ${this.#waitingDialog("clear")} ${this.#waitingDialog("move")} ${this.#detailsSheet()}
        ${this.#seatsPrompt()} ${this.#splitJoined()} ${this.#renameWindow()} ${this.#joinWith()}
        ${this.useFloorFooter ? nothing : this.#readyBar()}
      </section>
    `;
  }

  /** `fitKey` and `tables` change in one update, so a new zone is fitted to its own tables. */
  #plannedMap(
    onMap: FloorMapTable[],
    unplaced: TableState[],
    activeKey: string | undefined,
  ): TemplateResult {
    const rooms = this.#pagingRooms();
    const at = rooms.findIndex(({ key }) => key === activeKey);
    const view = (key: string) => this.viewOverride.get(key) ?? this.viewMemory?.read(key);
    const swipes =
      at < 0
        ? null
        : {
            previous: swipeRoom(rooms[at - 1], this.tables, view, this.#drawnAt),
            next: swipeRoom(rooms[at + 1], this.tables, view, this.#drawnAt),
          };
    return html`
      <div class="map">
        ${transferJobs(this.incomingTransfers, this.#drawnAt, activeKey)}
        <wt-floor-map
          data-floor-map
          .tables=${onMap}
          .fitKey=${activeKey ?? ""}
          .compact=${this.#compactFloor}
          .copy=${this.#floorMapCopy()}
          .reducedMotion=${this.reducedMotion}
          .canDrag=${this.canChangeToday}
          .swipeZones=${swipes}
          @wt-floor-map-page=${(event: CustomEvent<{ direction: -1 | 1 }>) => {
            event.stopPropagation();
            if (this.#pageZone(event.detail.direction)) event.preventDefault();
          }}
          @wt-table-tap=${(event: Event) => this.#onCanvasOpen(event)}
          @wt-table-details=${(event: Event) => this.#onDetails(event)}
          @wt-table-drag-end=${(event: Event) => this.#onDragEnd(event)}
        ></wt-floor-map>
        ${this.#tray(unplaced)}
      </div>
    `;
  }

  #tray(unplaced: TableState[]): TemplateResult | typeof nothing {
    return unplaced.length > 0
      ? html`<div class="tray" aria-label=${t("floor.unplaced")}>
          <span class="tray-label">${t("floor.unplaced")}</span>
          ${repeat(
            unplaced,
            ({ id }) => id,
            (table) => this.#trayItem(table),
          )}
        </div>`
      : nothing;
  }

  #trayItem(table: TableState): TemplateResult {
    return html`<button
      class="tray-item"
      data-tray-table=${table.id}
      data-floor-table=${table.id}
      ?data-floor-draft=${this.#compactFloor}
      @click=${() => this.#openTable(table, null, undefined, this.#compactFloor ? { draft: true } : undefined)}
    >
      <wt-table-token
        .table=${this.#toFloorTable(table)}
        .reducedMotion=${this.reducedMotion}
        .locale=${currentLocale()}
        .labels=${{
          covers: t("floor.capacity"),
          toServe: t("floor.to_serve"),
          reserved: t("floor.reserved"),
          unsent: t("floor.unsent_mark"),
          fireDue: fireBadgeWords(table, this.#drawnAt),
          forgotten: t("floor.forgotten"),
        }}
      ></wt-table-token>
    </button>`;
  }

  /** The most urgent tab with a state beyond `side` of the strip, or nothing. */
  #tabsEdge(
    side: TabsEdge,
    tabs: readonly ZoneTab[],
    marks: Map<string, ZoneTabMark>,
  ): TemplateResult | typeof nothing {
    const rank = (mark: ZoneTabMark) => MAP_PRECEDENCE.indexOf(mark.kind);
    const [top] = tabs
      .flatMap((tab) => {
        const mark = marks.get(tab.key);
        return mark !== undefined && this.#hiddenTabs.get(tab.key) === side ? [{ tab, mark }] : [];
      })
      .sort((a, b) => rank(a.mark) - rank(b.mark));
    if (top === undefined) return nothing;
    const { tab, mark } = top;
    const { pulse, moving, filled } = this.#tabLook(mark);
    return html`<button
      class="tabs-edge${filled}"
      data-tabs-edge=${side}
      data-zone-state=${mark.kind}
      aria-label=${t("floor.show_zone").replace("{zone}", () => tab.name)}
      @click=${() => {
        this.#revealDue = false;
        this.#showTab(tab.key, side);
      }}
    >
      ${renderFloorPulse(pulse, moving)}${side === "start" ? html`<span aria-hidden="true">‹</span>` : nothing}${this.#markIcon(mark)}${side === "end" ? html`<span aria-hidden="true">›</span>` : nothing}
    </button>`;
  }

  /** "nearest" leaves a tab wider than the room between the edges where it is once it sticks out
   * of both ends, so such a tab is brought to the strip's start instead. */
  #showTab(key: string, side: TabsEdge): void {
    const strip = this.#tabsStrip!;
    const tabs = [...strip.querySelectorAll<HTMLElement>(".zone-tab")];
    const index = tabs.findIndex((zoneTab) => tabKey(zoneTab) === key);
    const tab = tabs[index]!;
    const style = getComputedStyle(strip);
    const { left, right } = stripSpan(strip);
    const clear = parseFloat(style.scrollPaddingInlineStart);
    const box = tab.getBoundingClientRect();
    if (box.width > right - left - clear - parseFloat(style.scrollPaddingInlineEnd)) {
      const marked = (zoneTab: HTMLElement) => this.#zone.marks.has(tabKey(zoneTab));
      const edgeBefore = tabs.slice(0, index).some(marked);
      const edgeAfter = tabs.slice(index + 1).some(marked);
      const ring = parseFloat(style.paddingBlockStart);
      const spare = right - left - box.width;
      const aim = edgeBefore || (side === "start" && spare >= 1 && !edgeAfter) ? clear : ring;
      // Centred when the spare room is under a ring's at each end: the scroll lands on whole pixels,
      // so a tab within a pixel of the strip's width lands as one wider than it.
      const inset = spare < 1 ? aim : Math.min(aim, Math.max(spare / 2, spare - ring));
      strip.scrollTo({ left: strip.scrollLeft + box.left - (left + inset), behavior: "instant" });
    } else {
      tab.scrollIntoView({ inline: "nearest", block: "nearest", behavior: "instant" });
    }
    // A tab wider than the strip can go from cut at both ends to cut at one with no callback.
    this.#placeTabs();
  }

  /** Re-reads which tabs the strip cuts off whenever the strip or its tabs are redrawn anew. */
  #watchTabs(): void {
    const strip = this.shadowRoot!.querySelector<HTMLElement>("nav.tabs");
    const keys = this.#zone.tabs.map((tab) => tab.key).join("\n");
    if (strip === this.#tabsStrip && keys === this.#tabsKeys) return;
    this.#stopWatchingTabs();
    this.#tabsStrip = strip;
    this.#tabsKeys = keys;
    if (strip === null) return;
    this.#tabsObserver = new IntersectionObserver(() => this.#placeTabs(), {
      root: strip,
      threshold: 1,
    });
    for (const tab of strip.querySelectorAll(".zone-tab")) this.#tabsObserver.observe(tab);
    // A strip that widens until its tabs would fit can leave every tab's visibility as it was. Read
    // a frame later: the padding that reading can change resizes the strip again.
    this.#stripResize = new ResizeObserver(() =>
      requestAnimationFrame(() => {
        if (this.#tabsStrip === strip) this.#placeTabs();
      }),
    );
    this.#stripResize.observe(strip, { box: "border-box" });
    // The observer sees a tab the strip cuts, not one coming out from under an edge.
    strip.addEventListener("scroll", this.#onStripScroll, { passive: true });
  }

  readonly #onStripScroll = () => this.#placeTabs();

  /** The room kept at the start for a start edge stays reachable, but the strip first shows its
   * first tab where it would sit if the tabs fitted. */
  #restStrip(): void {
    const strip = this.#tabsStrip;
    if (!strip?.hasAttribute("data-overflows")) {
      this.#restDue = true;
      return;
    }
    if (!this.#restDue && !this.#revealDue) return;
    const style = getComputedStyle(strip);
    const room = parseFloat(style.paddingInlineStart) - parseFloat(style.paddingBlockStart);
    // Tabs not yet drawn leave nothing to scroll; the next #placeTabs or update tries again.
    if (strip.scrollWidth - strip.clientWidth < room) return;
    if (this.#restDue) {
      this.#restDue = false;
      // A person may have scrolled it before its tabs were drawn.
      if (strip.scrollLeft === 0) {
        strip.scrollTo({ left: room, behavior: "instant" });
        this.#placedAt = strip.scrollLeft;
      } else this.#placedAt = undefined;
    }
    if (!this.#revealDue) return;
    // Cleared first: #showTab comes back here through #placeTabs.
    this.#revealDue = false;
    if (strip.scrollLeft !== 0 && strip.scrollLeft !== this.#placedAt) return;
    const activeKey = this.#zone.activeKey;
    const tab = [...strip.querySelectorAll<HTMLElement>(".zone-tab")].find(
      (zoneTab) => tabKey(zoneTab) === activeKey,
    );
    if (tab === undefined) return;
    const span = stripSpan(strip);
    const edge = (side: TabsEdge) =>
      this.shadowRoot!.querySelector(`[data-tabs-edge="${side}"]`)?.getBoundingClientRect();
    const left = Math.max(span.left, edge("start")?.right ?? span.left);
    const right = Math.min(span.right, edge("end")?.left ?? span.right);
    const box = tab.getBoundingClientRect();
    if (box.left >= left && box.right <= right) return;
    this.#showTab(activeKey!, box.left < left ? "start" : "end");
    this.#placedAt = strip.scrollLeft;
  }

  #stopWatchingTabs(): void {
    this.#tabsObserver?.disconnect();
    this.#tabsObserver = undefined;
    this.#stripResize?.disconnect();
    this.#stripResize = undefined;
    this.#tabsStrip?.removeEventListener("scroll", this.#onStripScroll);
    this.#tabsStrip = undefined;
    this.#hiddenTabs = new Map();
  }

  /** Reads from layout which tabs the strip cuts off or a shown edge covers, and beyond which end.
   * The observer only says when to read: a tab one scroll jump carries from beyond one end to beyond
   * the other gets no callback of its own. */
  #placeTabs(): void {
    this.#restStrip();
    const strip = this.#tabsStrip!;
    const span = stripSpan(strip);
    const tabs = [...strip.querySelectorAll(".zone-tab")];
    const first = tabs[0]!.getBoundingClientRect();
    const last = tabs[tabs.length - 1]!.getBoundingClientRect();
    // The block padding is the ring's room: the strip's inline padding too while the tabs fit.
    const ring = parseFloat(getComputedStyle(strip).paddingBlockStart);
    const overflows = last.right - first.left + 2 * ring > span.right - span.left;
    // Once the tabs fit, the strip hides none of them, whatever edge is still drawn.
    const edge = (side: TabsEdge) =>
      overflows
        ? this.shadowRoot!.querySelector(`[data-tabs-edge="${side}"]`)?.getBoundingClientRect()
        : undefined;
    const [start, end] = [edge("start"), edge("end")];
    const left = Math.max(span.left, start?.right ?? span.left);
    const right = Math.min(span.right, end?.left ?? span.right);
    const edgeRoom = (start ?? end)?.width ?? 0;
    const marked = tabs.map((tab) => this.#zone.marks.has(tabKey(tab)));
    const [firstMarked, lastMarked] = [marked.indexOf(true), marked.lastIndexOf(true)];
    const sides = new Map<string, TabsEdge>();
    // A tab hidden at both ends goes to an end the strip itself cuts it at, if there is one.
    for (const [i, tab] of tabs.entries()) {
      const box = tab.getBoundingClientRect();
      const under = box.left < left ? "start" : box.right > right ? "end" : undefined;
      if (box.left < span.left) sides.set(tabKey(tab), "start");
      else if (box.right > span.right) sides.set(tabKey(tab), "end");
      else if (under !== undefined) {
        // The edge over it, and one at the other end only if a tab beyond that end has a state:
        // a whole tab too wide to clear those is shown.
        const edges =
          Number(under === "start" || firstMarked < i) + Number(under === "end" || lastMarked > i);
        if (box.width <= span.right - span.left - 2 * ring - edges * edgeRoom)
          sides.set(tabKey(tab), under);
      }
    }
    const same =
      sides.size === this.#hiddenTabs.size &&
      [...sides].every(([key, side]) => this.#hiddenTabs.get(key) === side);
    if (same && overflows === this.#tabsOverflow) return;
    this.#hiddenTabs = sides;
    this.#tabsOverflow = overflows;
    this.requestUpdate();
  }

  #tabLook(mark: ZoneTabMark | undefined): {
    pulse: FloorPulse | null;
    moving: boolean;
    filled: string;
  } {
    const moving = !this.#prefersReducedMotion();
    const pulse = (mark === undefined ? undefined : PULSE_OF[mark.kind]) ?? null;
    const filled = mark?.kind === "forgotten" && !moving ? " filled-forgotten" : "";
    return { pulse, moving, filled };
  }

  #markIcon(mark: ZoneTabMark | undefined): TemplateResult | typeof nothing {
    return mark?.icon ? html`<wt-icon name=${mark.icon} size="sm"></wt-icon>` : nothing;
  }

  #tab(tab: ZoneTab, activeKey: string | undefined, mark: ZoneTabMark | undefined): TemplateResult {
    const active = tab.key === activeKey;
    const { pulse, moving, filled } = this.#tabLook(mark);
    return html`<span class="zone-tab${filled}" data-zone-state=${mark?.kind ?? nothing}
      >${renderFloorPulse(pulse, moving)}<wt-button
        class="tab"
        data-zone=${tab.key}
        variant=${active ? "primary" : "secondary"}
        aria-label=${mark === undefined ? nothing : `${tab.name}, ${mark.words}`}
        @click=${() => this.#selectZone(tab.key)}
      >
        ${tab.name} ${this.#markIcon(mark)}
      </wt-button></span
    >`;
  }

  #prefersReducedMotion(): boolean {
    return this.reducedMotion ?? window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  #seatDialog(): TemplateResult | typeof nothing {
    const seating = this.seating;
    if (seating === null) return nothing;
    return html`<till-seat-dialog
      .tableLabel=${seating.heading}
      .named=${seating.named}
      .room=${this.zones.find((zone) => zone.id === seating.table.zoneId)?.name ?? ""}
      .seats=${seatingCapacity(this.tables, seating.table.id, seating.withTableIds)}
      @seat-confirm=${(event: Event) => this.#onSeatConfirm(event, seating)}
      @seat-cancel=${(event: Event) => {
        event.stopPropagation();
        this.seating = null;
      }}
    ></till-seat-dialog>`;
  }

  /** The question a table that needs clearing or moving asks when it is tapped. */
  #waitingDialog(kind: Waiting): TemplateResult | typeof nothing {
    const table = kind === "clear" ? this.clearing : this.moving;
    if (table === null) return nothing;
    const words = WAITING[kind];
    const clear = kind === "clear";
    const close = () => {
      if (clear) this.clearing = null;
      else this.moving = null;
    };
    return html`<wt-dialog
      ${trackDialog()}
      ?data-clear-dialog=${clear}
      ?data-move-dialog=${!clear}
      .open=${true}
      .heading=${tableSentence(table, words.title, words.titleNamed)}
      @wt-close=${close}
    >
      ${
        !clear && this.#actsOn(kind)
          ? helpBadge("help.floor.needs_moving", t("floor.needs_moving"), { slot: "help" })
          : nothing
      }
      <p>${t(words.body)}</p>
      <wt-button
        slot="footer"
        ?data-clear-cancel=${clear}
        ?data-move-cancel=${!clear}
        variant=${clear ? "secondary" : "ghost"}
        @click=${close}
      >
        ${t("action.cancel")}
      </wt-button>
      ${
        !clear && this.#actsOn(kind)
          ? html`<wt-button
              slot="footer"
              data-leave-here
              variant="secondary"
              @click=${() => this.#leaveHere(table)}
            >
              ${t("floor.leave_here")}
            </wt-button>`
          : nothing
      }
      ${
        this.#actsOn(kind)
          ? html`<wt-button
              slot="footer"
              ?data-mark-cleared=${clear}
              ?data-mark-moved=${!clear}
              variant="primary"
              @click=${() => this.#markWaiting(kind, table)}
            >
              ${t(words.action)}
            </wt-button>`
          : nothing
      }
    </wt-dialog>`;
  }

  /** A button cannot hold a button, so a table needing clearing or moving is a plain box instead. */
  #waitingCard(table: TableState, kind: Waiting): TemplateResult {
    const words = WAITING[kind];
    const clear = kind === "clear";
    const sending = this.sendingToday.get(table.id);
    return html`<div class="card state-${table.state} clearing" data-table=${table.id}>
      <span class="card-head">${this.#cardName(table)} ${this.#seats(table)}</span>
      <span class="occupancy" ?data-needs-clearing=${clear} ?data-needs-moving=${!clear}
        >${t(words.state)}</span
      >
      ${
        !clear && this.#actsOn(kind)
          ? html`<wt-button
              size="sm"
              variant="secondary"
              data-leave-here
              .loading=${sending === "leave-here"}
              .disabled=${sending !== undefined}
              @click=${() => this.#leaveHere(table)}
            >
              ${t("floor.leave_here")}
            </wt-button>`
          : nothing
      }
      ${
        this.#actsOn(kind)
          ? html`<wt-button
              size="sm"
              variant="secondary"
              ?data-mark-cleared=${clear}
              ?data-mark-moved=${!clear}
              data-floor-table=${table.id}
              .loading=${!clear && sending === "mark-moved"}
              .disabled=${!clear && sending !== undefined}
              @click=${() => this.#markWaiting(kind, table)}
            >
              ${t(words.action)}
            </wt-button>`
          : html`<button
              type="button"
              class="card-open"
              data-floor-table=${table.id}
              aria-label=${`${this.#spokenName(table)}, ${t(words.state)}`}
              @click=${() => this.#openTable(table)}
            ></button>`
      }
    </div>`;
  }

  #actsOn(kind: Waiting): boolean {
    return kind === "clear" || this.canChangeToday;
  }

  #markWaiting(kind: Waiting, table: TableState): void {
    if (kind === "clear") this.#markCleared(table);
    else this.#markMoved(table);
  }

  /** What {@link #cardName} reads aloud. */
  #spokenName(table: TableState): string {
    const shown = shownUnder(table);
    return shown === table.label ? shown : `${shown} ${table.label}`;
  }

  /** Today's name, with the saved name small after it when they differ. */
  #cardName(table: TableState): TemplateResult {
    const shown = shownUnder(table);
    return html`<span
      ><span class="label">${shown}</span>${
        shown === table.label
          ? nothing
          : html` <span class="saved-label" data-saved-label>${table.label}</span>`
      }</span
    >`;
  }

  #seats(table: TableState): TemplateResult | typeof nothing {
    const seats = seatsFor(table);
    return seats !== null
      ? html`<span class="capacity">${seats} ${t("floor.capacity")}</span>`
      : nothing;
  }

  #card(table: TableState): TemplateResult {
    if (needsClearing(table)) return this.#waitingCard(table, "clear");
    if (needsMovingToday(table)) return this.#waitingCard(table, "move");
    const states = tableStates(table, this.#drawnAt);
    const top = states[0];
    const ring =
      states.map((kind) => RING_OF[kind]).find((r) => r !== undefined) ??
      (mapLook([table], this.#drawnAt).outline === "waiting" ? "waiting" : null);
    const moving = !this.#prefersReducedMotion();
    const edge = top === "forgotten" && !moving ? " edge-forgotten" : "";
    const calm = top === "held" || top === "nothing-needed" ? " calm" : "";
    if (this.#snoozeOffered(table)) {
      return html`<div
        class="card state-${table.state}${edge}${calm} step-card"
        data-table=${table.id}
        data-top=${top ?? nothing}
        @click=${() => this.#openTable(table)}
      >
        <button
          type="button"
          class="card-open"
          data-card-open
          data-floor-table=${table.id}
          aria-label=${`${this.#spokenName(table)}, ${mapLook([table], this.#drawnAt).description}`}
        ></button>
        ${this.#cardBody(table, ring, moving, top)}
      </div>`;
    }
    return html`<button
      class="card state-${table.state}${edge}${calm}"
      data-table=${table.id}
      data-top=${top ?? nothing}
      data-floor-table=${table.id}
      @click=${() => this.#openTable(table)}
    >
      ${this.#cardBody(table, ring, moving, top)}
    </button>`;
  }

  #cardBody(
    table: TableState,
    ring: FloorRing | null,
    moving: boolean,
    top: TableStateKind | undefined,
  ): TemplateResult {
    return html`${renderFloorRing(ring, moving)}
      <span class="card-head">${this.#cardName(table)} ${this.#seats(table)}</span>
      ${this.#partyName(table)} ${this.#occupancy(table)}
      <span class="badges"
        >${byPrecedence(this.#marks(table, top), (mark) => mark.kind).map(({ mark }) => mark)}</span
      >`;
  }

  #snoozeOffered(table: TableState): TableWarning | undefined {
    return this.canSnoozeWarnings && table.party !== null ? tableWarning(table.signals) : undefined;
  }

  #onWarningSnooze(table: TableState, warning: TableWarning): void {
    this.#emit("table-warning-snooze", snoozeWarningDetail(table, warning));
  }

  #marks(table: TableState, top: TableStateKind | undefined): CardMark[] {
    const marks: CardMark[] = [];
    if (top === "nothing-needed") {
      marks.push({
        kind: "nothing-needed",
        mark: html`<span class="calm-line" data-nothing-needed
          ><wt-icon name="floor-check" size="sm"></wt-icon>${t("floor.nothing_needed")}</span
        >`,
      });
    }
    if (lateBand(table) === "forgotten") {
      marks.push({
        kind: "forgotten",
        mark: html`<span class="badge forgotten" data-forgotten
          ><wt-icon name="floor-timer" size="sm"></wt-icon>${t("floor.forgotten")}</span
        >`,
      });
    }
    if (this.#fireDue(table)) {
      marks.push({
        kind: "fire",
        mark: html`<span class="badge fire-due" data-fire-due
          ><wt-icon name="floor-fire" size="sm"></wt-icon
          >${fireBadgeWords(table, this.#drawnAt)}</span
        >`,
      });
    }
    const hint = this.#hint(table);
    if (hint !== null) marks.push(hint);
    for (const draft of table.party?.unsentDrafts ?? []) {
      marks.push({
        kind: "not-sent",
        mark: html`<span class="badge unsent" data-unsent
          ><wt-icon name="floor-unsent" size="sm"></wt-icon>${unsentText(draft)}</span
        >`,
      });
    }
    if (table.nextReservation !== null) {
      marks.push({
        kind: "reserved",
        mark: html`<span class="badge reserved" data-reserved
          >${t("floor.reserved")} ${table.nextReservation.time}</span
        >`,
      });
    }
    const warning = this.#snoozeOffered(table);
    for (const chip of tableChips(table, this.#drawnAt)) {
      const kind = chipState(chip, table.signals);
      if (warning !== undefined && chip.key === "table-warning") {
        marks.push({
          kind,
          mark: warningChip(warning, this.#drawnAt, () => this.#onWarningSnooze(table, warning)),
        });
      } else marks.push({ kind, mark: renderFloorChips([chip])[0]! });
    }
    return marks;
  }

  #readyEntries(): ReadyTable[] {
    return readyTables(this.tables, new Set(this.zones.map((zone) => zone.id)));
  }

  /**
   * The tables with food ready in the zones this Floor shows: warning tables first, then the rest,
   * each longest-waiting first; Open opens the first listed.
   */
  #readyBar(): TemplateResult | typeof nothing {
    if (!this.handheld) return nothing;
    const { tables: ready, waitedMinutes } = readyBar(this.#readyEntries(), this.#drawnAt);
    const first = ready[0];
    if (first === undefined) return nothing;
    const pulsing = waitedMinutes !== null && !this.#prefersReducedMotion();
    return html`<section
      class="ready-bar help-anchor${pulsing ? " pulsing" : ""}"
      data-ready-bar
      ?data-warning=${waitedMinutes !== null}
      aria-labelledby="ready-bar-title"
    >
      <h2 id="ready-bar-title">
        <wt-icon name="floor-ready" size="sm"></wt-icon>${
          waitedMinutes === null
            ? t("floor.ready_title")
            : t("floor.ready_bar_waited").replace("{n}", String(waitedMinutes))
        }
      </h2>
      <div class="ready-tables edge-fade" @scroll=${this.#readyScroll.schedule}>
        ${ready.map((entry) => this.#readyEntry(entry))}
      </div>
      <wt-button
        size="sm"
        variant="secondary"
        data-ready-open
        aria-label=${t("floor.ready_bar_open_label").replace("{table}", () => first.name)}
        @click=${() => this.#openReady(first)}
        >${t("floor.ready_bar_open")}</wt-button
      >
      ${helpBadge("help.floor.ready_bar", t("floor.ready_title"), {
        guide: "table-service.ready-bar",
      })}
    </section>`;
  }

  /** Keeps the fade on whichever end of the Ready bar's strip hides an entry as the strip resizes,
   * and once a redraw's entries have drawn, since entries added to the strip do not resize it. */
  #watchReadyStrip(): void {
    const strip = this.shadowRoot!.querySelector<HTMLElement>("[data-ready-bar] .ready-tables");
    if (strip !== this.#readyStrip) {
      this.#stopWatchingReadyStrip();
      this.#readyStrip = strip ?? undefined;
      if (strip !== null) {
        this.#readyResize = new ResizeObserver(this.#markReadyOverflow);
        this.#readyResize.observe(strip);
      }
    }
    if (strip === null) return;
    const entries = [...strip.children] as Partial<LitElement>[];
    void Promise.all(entries.map((entry) => entry.updateComplete)).then(this.#markReadyOverflow);
  }

  #stopWatchingReadyStrip(): void {
    this.#readyResize?.disconnect();
    this.#readyResize = undefined;
    this.#readyStrip = undefined;
    this.#readyScroll.cancel();
  }

  readonly #markReadyOverflow = () => {
    if (this.#readyStrip !== undefined) markOverflow(this.#readyStrip);
  };

  readonly #readyScroll = oncePerFrame(this.#markReadyOverflow);

  #readyEntry(entry: ReadyBarTable): TemplateResult {
    return html`<wt-button
      size="sm"
      variant="secondary"
      data-ready-table=${entry.tableId}
      ?data-warning=${entry.warning}
      @click=${() => this.#openReady(entry)}
      >${fill(t("floor.ready_bar_table"), { table: entry.name, n: String(entry.count) })}</wt-button
    >`;
  }

  #openReady(entry: ReadyTable): void {
    const table = this.tables.find((candidate) => candidate.id === entry.tableId);
    if (table !== undefined) this.#openTable(table);
  }

  #partyName(table: TableState): TemplateResult | typeof nothing {
    const name = shownPartyName(table);
    return name === undefined
      ? nothing
      : html`<span class="party-name" data-party-name>${name}</span>`;
  }

  #hint(table: TableState): CardMark | null {
    if (table.readyToServe > 0) {
      if (signalOf(table.signals, "ready") !== undefined) return null;
      return {
        kind: "ready",
        mark: html`<span class="badge ready" data-ready>${readyText(table.readyToServe)}</span>`,
      };
    }
    if (table.pendingToServe > 0) {
      return {
        kind: undefined,
        mark: html`<span class="badge to-serve" data-to-serve
          >${table.pendingToServe} ${t("floor.to_serve")}</span
        >`,
      };
    }
    return null;
  }

  /** The switch is exhaustive over {@link TableState.state}, so a new occupancy state is a compile error
   * here rather than a silently blank card. */
  #occupancy(table: TableState): TemplateResult {
    switch (table.state) {
      case "open-tab": {
        const total = table.party?.outstanding ?? table.tabTotal;
        const party = floorPartySummary(table.party);
        return html`<span class="occupancy tab-open">
          ${
            partyPaid(table)
              ? html`<span class="paid" data-paid>${paidWords(table)}</span>`
              : total === undefined || isZeroDecimal(decimal(total))
                ? nothing
                : html`<span class="total">${formatMoney(total, currentLocale())}</span>`
          }
          ${
            table.hasOpenTab
              ? html`<span class="lines"
                  >${countText(table.tabLineCount!, "floor.line_count", "floor.line_count_one")}</span
                >`
              : nothing
          }
          ${party === "" ? nothing : html`<span class="party">${party}</span>`}
        </span>`;
      }
      case "delivery-pending":
        return html`<span class="occupancy delivery"
          >${table.pendingDeliveries} ${t("floor.pending_delivery")}</span
        >`;
      case "free":
        return html`<span class="occupancy free">${t("floor.free")}</span>`;
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-floor-screen": TillFloorScreen;
  }
}
