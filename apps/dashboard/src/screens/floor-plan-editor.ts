import { typeText } from "./floor-plan-type-field.js";
import { CHECK_FIELDS, checkText, missingFields } from "./floor-plan-editor-fields.js";
import { invalidFieldsMessage, isUnreachableReadError } from "@waitron/dashboard-kit";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  SHORT_NAME_MAX,
  isDashboardPath,
  refusesShortNamePlus,
  shortNameKey,
  shortNameLength,
} from "@waitron/shared";
import {
  EMPTY_REQUIRED,
  focusFirstInvalid,
  UndoHistory,
  UrlStateController,
  baseStyles,
  draftScopeFor,
  formMessage,
  formMessageStyles,
  leaveCoordinatorFor,
  navigationGuardFor,
  saveActionState,
  type DraftScope,
  type FloorPlanCanvasCopy,
  type PlanCanvasTable,
  type TableMove,
  type TableResize,
  type TableRotate,
  type TableSelect,
  type WtFloorPlanCanvas,
  type WtSheet,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-floor-plan-canvas.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-delete-dialog.js";
import "@waitron/ui/src/components/wt-sheet.js";
import "./floor-plan-add-joined-table.js";
import "./floor-plan-add-tables.js";
import "./floor-plan-table-panel.js";
import "./floor-plan-tables-panel.js";
import { bookedReason } from "./floor-plan-booked.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import { DashboardQueries } from "../api/query-controller.js";
import { dashboardPath, leftToBrowser } from "../navigation.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import type { DashboardApi, PlanPlacement } from "../api/client.js";
import type { DashboardTable, FloorPlan, FloorPlanSave, FloorPlanSaved } from "../api/venue-api.js";
import {
  changePlacement,
  checkDraft,
  type DraftCheck,
  deleteTable,
  draftFromPlan,
  joinedTableOf,
  rekeyDraft,
  rekeyWith,
  restoreTable,
  sameDraft,
  saveFromDraft,
  tableName,
  withLiveTables,
  trimLabels,
  withSentShortNames,
  type DraftTable,
  type FloorPlanChange,
  type FloorPlanDraft,
} from "./floor-plan-draft.js";

export interface FloorPlanSelect {
  key: string | null;
}

export interface FloorPlanDeleteAsk {
  key: string;
}

/** A spare table that `placeTable` found no free spot for. */
export interface FloorPlanNoRoom {
  key: string;
}

/** A panel field whose typed text the draft cannot hold. */
export type FloorPlanTypedField = "seats";

/** A panel refusing typed text (`text`), or saying the field it refused holds a value again. */
export type FloorPlanInvalid =
  | { key: string; field: FloorPlanTypedField; text: string; message: () => string }
  | { key: string; field: FloorPlanTypedField; text: null };

/** What the leave guard compares: refused text standing in a field is a change the draft cannot
 *  hold. */
interface StagedPlan {
  draft: FloorPlanDraft;
  refusedText: boolean;
}

const HOME = "/";

/** Below this width, measured inside the editor's modal, the side panel becomes a bottom sheet. */
const NARROW_PX = 600;

interface EditorMessage {
  text: () => string;
  /** The generic sentence standing for a field's own; it goes when that field's mark goes. */
  fix?: true;
  noRoom?: true;
}

/** A table field a side panel shows, so a refusal naming it can sit beside it. */
export type FloorPlanField =
  "label" | "shortName" | "typeId" | "seats" | "fixed" | "shape" | "parts";

export interface FloorPlanFieldError {
  key: string;
  field: FloorPlanField;
  message: string;
}

interface FieldMark {
  key: string;
  field: FloorPlanField;
  text: () => string;
  /** The editor's own check keeps Save disabled; a request's refusal never does. */
  from: "check" | "refusal";
  missing?: FloorPlanField[];
}

/** A panel's refusal of typed text; any of them keeps Save disabled. */
interface TypedMark {
  key: string;
  field: FloorPlanTypedField;
  text: () => string;
  /** Shown in place of the draft's value while the mark stands. */
  typed: string;
  /** The field's draft value when the text was refused; the mark goes when it changes. */
  value: unknown;
}

/** What the table panel shows beside each field of one table. */
export interface FloorPlanPanelError {
  field: string;
  message: string;
  text?: string;
}

const SERVER_FIELDS: Record<string, FloorPlanField> = {
  label: "label",
  shortName: "shortName",
  typeId: "typeId",
  seats: "seats",
  fixed: "fixed",
  "placement.shape": "shape",
  partKeys: "parts",
};

/** Where each field sits in the table panel, label included. */
const FIELD_SELECTORS: Record<FloorPlanField, string> = {
  label: "[name=table-name]",
  shortName: "[name=short-name]",
  typeId: "[name=typeId]",
  seats: "[name=seats]",
  fixed: ".moveable",
  shape: ".shape",
  parts: "[name=made-of]",
};

function fieldValue(table: DraftTable, field: FloorPlanField): unknown {
  if (field === "shape") return table.placement?.shape ?? null;
  return table[field];
}

/** The marked table keeps its mark while it fails at all, even when `checkDraft` blames another. */
function tableProblem(draft: FloorPlanDraft, key: string): DraftCheck | null {
  const table = draft.tables.find((t) => t.key === key);
  if (table === undefined) return null;
  const label = table.label.trim();
  if (label === "") return { key, problem: "label_missing" };
  if (draft.tables.some((t) => t.key !== key && t.label.trim() === label))
    return { key, problem: "label_repeated" };
  const shortName = table.shortName.trim();
  if (shortName === "") return { key, problem: "short_name_missing" };
  if (shortNameLength(shortName) > SHORT_NAME_MAX) return { key, problem: "short_name_too_long" };
  if (refusesShortNamePlus(shortName, table.savedShortName))
    return { key, problem: "short_name_plus" };
  const holder = draft.tables.find(
    (t) => t.key !== key && shortNameKey(t.shortName.trim()) === shortNameKey(shortName),
  );
  if (holder !== undefined)
    return { key, problem: "short_name_repeated", takenBy: tableName(holder), shortName };
  if (table.parts === null && !table.typeId) return { key, problem: "table_type_required" };
  return table.parts !== null && table.parts.length < 2 ? { key, problem: "parts_too_few" } : null;
}

/** A table a save could not delete, put back; the mark lasts while the draft holds this object. */
interface RefusedTable {
  table: DraftTable;
  reason: () => string;
}

/** A set deleted, or no longer holding the zone, reads as the zone gone: the editor has nothing to
 *  open either way. */
const SET_GONE = new Set(["zone.not_found", "floor_plan_set.not_found", "floor_plan_set.invalid"]);

/** `back` when it is a dashboard path on this origin, else the dashboard's home. */
function closeHref(back: string | null): string {
  const url = back === null ? null : URL.parse(back, location.origin);
  return url !== null && url.origin === location.origin && isDashboardPath(url.pathname)
    ? `${url.pathname}${url.search}${url.hash}`
    : HOME;
}

@customElement("dashboard-floor-plan-editor")
export class FloorPlanEditor extends LitElement {
  static override styles = [
    baseStyles,
    dashboardReadNoticeStyles,
    FirstListRead.styles,
    formMessageStyles,
    css`
      :host {
        display: block;
      }
      header {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: var(--wt-space-2) var(--wt-space-4);
        margin-block-end: var(--wt-space-4);
        --wt-form-actions-in-place: true;
      }
      h1 {
        margin: 0;
        font-size: var(--wt-font-size-lg);
        color: var(--wt-color-text);
      }
      p.shared {
        margin: var(--wt-space-1) 0 0;
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-text-muted);
      }
      wt-form-actions {
        flex: 1 1 auto;
        width: auto;
      }
      /* On a phone Reload takes a row of its own, so the form's four buttons keep theirs. */
      header.narrow wt-button[data-action="load-newer"] {
        flex-basis: 100%;
      }
      .history {
        display: inline-flex;
        gap: var(--wt-space-2);
      }
      header:not(.narrow) a.close {
        margin-inline-start: var(--wt-space-4);
      }
      /* Room on a phone for fonts wider than macOS's system font. */
      header.narrow wt-button:not([shape="round"])::part(button),
      header.narrow a.close {
        padding-inline: var(--wt-space-2);
      }
      .booking-warnings ul {
        margin: 0 0 var(--wt-space-4);
        padding: var(--wt-space-3) var(--wt-space-4);
        list-style: none;
        overflow-wrap: anywhere;
        border-radius: var(--wt-radius-md);
        color: var(--wt-color-notice-text);
        background: var(--wt-color-notice-warning-tint);
      }
      .booking-warnings li {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        align-items: start;
        gap: var(--wt-space-2);
      }
      .booking-warnings li + li {
        margin-block-start: var(--wt-space-1);
      }
      .booking-warnings wt-icon {
        width: var(--wt-font-size-xl);
        height: var(--wt-font-size-xl);
        color: var(--wt-color-warning);
      }
      .read-error {
        margin-block-start: var(--wt-space-4);
      }
      .read-error + .read-error {
        margin-block-start: var(--wt-space-3);
      }
      .read-error:not(:has(+ .read-error)) {
        margin-block-end: var(--wt-space-4);
      }
      /* Fills the modal's body; only the canvas, the side column and the sheet's body scroll. */
      .frame {
        display: flex;
        flex-direction: column;
        height: 100%;
      }
      .frame > * {
        flex: none;
      }
      /* The shell's toast positions itself against this strip. */
      .notices {
        position: relative;
      }
      .frame > .layout {
        flex: 1 1 0;
        min-height: 0;
      }
      wt-floor-plan-canvas {
        height: 100%;
      }
      .layout {
        display: grid;
        grid-template-columns:
          minmax(0, 1fr)
          minmax(calc(var(--wt-space-6) * 8), calc(var(--wt-space-6) * 11));
        grid-template-rows: minmax(0, 1fr);
        gap: var(--wt-space-4);
      }
      .side {
        display: flex;
        flex-direction: column;
        min-height: 0;
        overflow-y: auto;
        overscroll-behavior: contain;
      }
      .side floor-plan-tables-panel {
        padding-inline: var(--wt-space-1);
      }
      .table-slot {
        /* Beside the plan, keep the list still across plain, joined and empty selections; errors scroll inside. */
        block-size: calc(4 * var(--wt-field-height) + 5 * var(--wt-space-3));
        overflow-y: auto;
        flex: none;
        /* Leave room for the outer focus ring while keeping the fields aligned with the list. */
        margin-inline: calc(-1 * var(--wt-space-1));
        padding: var(--wt-space-1);
      }
      /* In the sheet the slot gives way to the list. */
      .layout.narrow .table-slot:empty {
        display: none;
      }
      .layout.narrow {
        display: block;
        position: relative;
        container-type: size;
      }
      /* Inside the modal the canvas box is shorter than the window, so the sheet's own 60dvh
         ceiling would leave too little canvas above it to lift a table into. */
      .layout.narrow wt-sheet::part(body) {
        max-height: min(60dvh, calc(60cqh - var(--wt-tap-min)));
      }
      .width-probe {
        height: 0;
      }
      wt-sheet {
        position: absolute;
        inset-inline: 0;
        bottom: 0;
      }
      /* The same box as a wt-button variant="secondary". */
      a.close {
        box-sizing: border-box;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: var(--wt-tap-min);
        min-height: var(--wt-tap-min);
        padding: var(--wt-space-2) var(--wt-space-4);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
        color: var(--wt-color-text);
        font: inherit;
        font-weight: var(--wt-font-weight-bold);
        text-decoration: none;
      }
      a.close:hover {
        border-color: var(--wt-color-primary-text);
      }
      a.close:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;

  @state() private zoneName: string | null = null;
  @state() private layout?: FloorPlan;
  @state() private setName: string | null = null;
  @state() private draft: FloorPlanDraft | null = null;
  @state() private selected: string | null = null;
  @state() private loadError: string | null = null;
  @state() private readError: unknown;
  @state() private back: string | null = null;
  @state() private revision = 0;
  @state() private message: EditorMessage | null = null;
  @state() private bookingWarnings: NonNullable<FloorPlanSaved["bookingWarnings"]> = [];
  @state() private outOfDate = false;
  @state() private saving = false;
  @state() private mark: FieldMark | null = null;
  @state() private typedMarks: readonly TypedMark[] = [];
  @state() private loadingNewer = false;
  @state() private narrow = false;
  @state() private sheetOpen = false;
  @state() private refused: RefusedTable | null = null;
  /** The table whose bin was pressed, while the delete question is open. */
  @state() private deleteAsk: string | null = null;
  /** How far the phone sheet reaches up over the canvas, in px. */
  @state() private sheetOverlap = 0;

  /** The field a save's refusal points at, else the first field whose typed text the editor's own
   *  check refused. */
  get fieldError(): FloorPlanFieldError | null {
    const mark = this.mark ?? this.typedMarks[0] ?? null;
    return mark === null ? null : { key: mark.key, field: mark.field, message: mark.text() };
  }

  /** Other tables of the venue, for the panels' name checks. */
  protected venueTables: DashboardTable[] = [];

  #zoneId: string | null = null;
  #setId: string | null = null;
  #newKeys = 0;
  /** Monotonic, so a key never returns: not after a save turns `new:<n>` into an id, nor on undo. */
  readonly #nextKey = (): string => `new:${++this.#newKeys}`;
  #request = 0;
  #saveRequest = 0;
  /** The refused field's value when the refusal arrived. */
  #markedValue: unknown;
  #history: UndoHistory<FloorPlanDraft> | null = null;
  #opened: FloorPlanDraft | null = null;
  /** The last refresh kept from replacing a changed draft; Undo and Redo take its live tables. */
  #liveFrom: FloorPlanDraft | null = null;
  /** Where each table stood before a change took it off the plan, so the list can put it back. */
  #places = new Map<string, PlanPlacement>();
  #scope?: DraftScope<StagedPlan>;
  readonly #scopeId = {};

  readonly #opening = new FirstListRead(
    this,
    () =>
      this.#setId !== null &&
      this.#zoneId !== null &&
      this.draft === null &&
      this.loadError === null &&
      this.readError === undefined,
  );

  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    () => {},
  );

  readonly #retry = async () => {
    const reads = [];
    if (this.#queries.failing("listZones")) {
      this.api.liveData.invalidate([{ type: "floor_zones" }]);
      reads.push(this.#queries.settled("listZones"));
    }
    if (this.readError !== undefined) {
      const args = [this.#setId!, this.#zoneId!, this.#request] as const;
      reads.push(this.draft ? this.#reread(...args, false) : this.#load(...args));
    }
    await Promise.all(reads);
  };

  readonly #url = new UrlStateController(this, () => this.#route(), dashboardPath);

  /** Watches a zero-height probe, not the host: the host's height changes when `narrow` flips. */
  readonly #resize = new ResizeObserver(([entry]) => {
    this.narrow = entry!.contentRect.width < NARROW_PX;
  });

  /** The sheet grows and shrinks with its panels after it is drawn, so its height is watched. */
  readonly #sheetResize = new ResizeObserver(() => void this.#reveal());
  #watchedSheet: WtSheet | null = null;
  /** Set by a new selection or the sheet opening, cleared by the user's press or wheel, so a later
   *  change in the sheet's height never moves a canvas the user has panned. */
  #revealing = false;
  /** Set when a check or refusal points at a table, which may already be selected, with the sheet
   *  already open: what it draws beside the table (a reason) still has to be lifted. */
  #flagged = false;
  /** Set when a check, a refusal or a row of the list selects a table: the phone sheet keeps its
   *  scroll, so its form, or the field marked on it, has to be brought into view. */
  #showForm = false;
  /** Set by each load, so the canvas opens where the zone's tables are. */
  #showPlan = false;
  readonly #userScrolls = (): void => {
    this.#revealing = false;
  };
  /** The modal stays mounted until its guarded route change is accepted. */
  readonly #leave = async (): Promise<boolean> => {
    this.#navigateBack();
    return false;
  };

  #navigateBack(): void {
    const url = new URL(closeHref(this.back), location.origin);
    const guard = navigationGuardFor(window);
    if (guard) void guard.write(url);
    else location.assign(url.href);
  }

  async #cancel(event: MouseEvent): Promise<void> {
    if (leftToBrowser(event)) return;
    event.preventDefault();
    const coordinator = leaveCoordinatorFor(this);
    if (
      coordinator &&
      (await coordinator.request({ scopes: [this], reason: "cancel", proceed() {} })) !==
        "proceeded"
    )
      return;
    this.#navigateBack();
  }

  constructor() {
    super();
    new LocaleChangeController(this);
    this.addEventListener("floor-plan-change", (event) => {
      const { draft, mergeKey } = (event as CustomEvent<FloorPlanChange>).detail;
      this.#change(draft, mergeKey);
    });
    this.addEventListener("floor-plan-add-tables", () => {
      this.renderRoot.querySelector("floor-plan-add-tables")?.show();
    });
    this.addEventListener("floor-plan-add-joined-table", () => {
      this.renderRoot.querySelector("floor-plan-add-joined-table")?.show();
    });
    this.addEventListener("floor-plan-invalid", (event) => {
      this.#typed((event as CustomEvent<FloorPlanInvalid>).detail);
    });
    this.addEventListener("floor-plan-select", (event) => {
      this.selected = (event as CustomEvent<FloorPlanSelect>).detail.key;
      this.#showForm = this.selected !== null;
    });
    this.addEventListener("floor-plan-delete-ask", (event) => {
      this.deleteAsk = (event as CustomEvent<FloorPlanDeleteAsk>).detail.key;
    });
    this.addEventListener("floor-plan-no-room", () => {
      this.message = { text: () => t("floor_plan_editor.no_room"), noRoom: true };
    });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
    if (this.api.liveData)
      void this.#queries
        .watch("listZones", [], (zones) => {
          if (this.#zoneId && !zones.some((zone) => zone.id === this.#zoneId && zone.active))
            this.#retireZone();
        })
        .catch(() => {});
    window.addEventListener("pointerdown", this.#userScrolls, { capture: true, passive: true });
    window.addEventListener("wheel", this.#userScrolls, { capture: true, passive: true });
    void this.updateComplete.then(() => {
      if (this.isConnected) this.#resize.observe(this.renderRoot.querySelector(".width-probe")!);
    });
  }

  override disconnectedCallback(): void {
    this.#request++;
    this.#cancelPending();
    this.#resize.disconnect();
    this.#sheetResize.disconnect();
    this.#watchedSheet = null;
    window.removeEventListener("pointerdown", this.#userScrolls, { capture: true });
    window.removeEventListener("wheel", this.#userScrolls, { capture: true });
    this.#disposeScope();
    super.disconnectedCallback();
  }

  override willUpdate(): void {
    if (
      this.readError === undefined &&
      !this.#queries.anyFailure &&
      this.shadowRoot?.activeElement?.hasAttribute("data-first-read-retry")
    )
      this.renderRoot.querySelector("h1")?.focus();
    if (!this.isConnected || this.draft === null || this.#scope) return;
    this.#scope = draftScopeFor<StagedPlan>(this, {
      id: this.#scopeId,
      parent: this,
      current: () => ({ draft: this.draft!, refusedText: this.typedMarks.length > 0 }),
      snapshot: (value) => value,
      equal: (a, b) => a.refusedText === b.refusedText && sameDraft(a.draft, b.draft),
      restore: (value) => {
        this.draft = value.draft;
        this.#history?.reset(value.draft);
        this.selected = null;
        this.refused = null;
        this.#clearMark();
        this.#setTyped([]);
      },
    }).scope;
    this.#commit(this.#opened!);
    this.#scope.changed();
  }

  override updated(changed: Map<string, unknown>): void {
    const sheet = this.renderRoot.querySelector("wt-sheet");
    if (sheet !== this.#watchedSheet) {
      this.#sheetResize.disconnect();
      this.#watchedSheet = sheet;
      if (sheet !== null) this.#sheetResize.observe(sheet, { box: "border-box" });
    }
    if (changed.has("selected") || (changed.has("sheetOpen") && this.sheetOpen) || this.#flagged) {
      this.#flagged = false;
      this.#revealing = true;
      void this.#reveal();
    }
    const canvas = this.renderRoot.querySelector<WtFloorPlanCanvas>("wt-floor-plan-canvas");
    if (this.#showPlan && canvas !== null) {
      this.#showPlan = false;
      void canvas.updateComplete.then(() => canvas.showTables());
    }
    if (this.#showForm) {
      this.#showForm = false;
      void this.#scrollToForm();
    }
  }

  async #scrollToForm(): Promise<void> {
    const sheet = this.#watchedSheet;
    const panel = this.renderRoot.querySelector("floor-plan-table-panel");
    if (sheet === null || panel === null) return;
    await Promise.all([sheet.updateComplete, panel.updateComplete]);
    const mark = this.fieldError;
    const field =
      mark === null || mark.key !== this.selected
        ? null
        : panel.shadowRoot!.querySelector(FIELD_SELECTORS[mark.field]);
    (field ?? panel.closest(".table-slot") ?? panel).scrollIntoView({ block: "nearest" });
  }

  /** On a phone, keeps the selected table in the part of the canvas the sheet leaves showing. */
  async #reveal(): Promise<void> {
    const canvas = this.renderRoot.querySelector<WtFloorPlanCanvas>("wt-floor-plan-canvas");
    const sheet = this.#watchedSheet;
    if (canvas === null || sheet === null) return;
    await Promise.all([canvas.updateComplete, sheet.updateComplete]);
    this.sheetOverlap = Math.max(
      0,
      canvas.getBoundingClientRect().bottom - sheet.getBoundingClientRect().top,
    );
    await this.updateComplete;
    await canvas.updateComplete;
    const key = this.selected;
    if (this.#revealing && key !== null) canvas.reveal(key);
  }

  #commit(saved: FloorPlanDraft): void {
    this.#scope?.commit({ draft: saved, refusedText: false });
  }

  #cancelPending(): void {
    this.#saveRequest++;
    this.saving = false;
    this.loadingNewer = false;
  }

  #clearFeedback(): void {
    this.message = null;
    this.bookingWarnings = [];
    this.outOfDate = false;
    this.mark = null;
    this.typedMarks = [];
    this.refused = null;
  }

  #disposeScope(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
  }

  #retireZone(): void {
    this.#request++;
    this.#cancelPending();
    this.#disposeScope();

    this.draft = null;
    this.#opened = null;
    this.#history = null;
    this.#liveFrom = null;
    this.selected = null;
    this.deleteAsk = null;
    this.#places = new Map();
    this.#clearFeedback();
    this.readError = undefined;
    this.loadError = "zone.not_found";
  }

  #route(): void {
    this.back = new URL(navigationGuardFor(window)?.href ?? location.href).searchParams.get("back");
    const setId = this.#url.read("set");
    const zoneId = this.#url.read("zone");
    if (setId === this.#setId && zoneId === this.#zoneId) return;
    this.#setId = setId;
    this.#zoneId = zoneId;
    const request = ++this.#request;
    this.#cancelPending();
    this.#disposeScope();

    this.zoneName = null;
    this.setName = null;
    this.draft = null;
    this.#opened = null;
    this.#history = null;
    this.#liveFrom = null;
    this.selected = null;
    this.deleteAsk = null;
    this.#places = new Map();
    this.loadError = null;
    this.readError = undefined;
    this.#clearFeedback();
    if (setId !== null && zoneId !== null) void this.#load(setId, zoneId, request);
  }

  async #load(setId: string, zoneId: string, request: number): Promise<void> {
    try {
      const [plan, zones, tables] = await Promise.all([
        this.api.getFloorPlan(setId, zoneId),
        this.api.listZones(),
        this.api.listTables({ includeDisabled: true }),
      ]);
      if (request !== this.#request) return;
      const draft = draftFromPlan(plan);

      this.layout = plan;
      this.revision = plan.revision;
      this.zoneName = zones.find((zone) => zone.id === zoneId)?.name ?? null;
      this.setName = plan.setName;
      this.venueTables = tables;
      this.#opened = draft;
      this.#history = new UndoHistory(draft);
      this.draft = draft;
      this.#showPlan = true;
      this.readError = undefined;
    } catch (error) {
      if (request !== this.#request) return;
      if (SET_GONE.has(codeOf(error)))
        [this.loadError, this.readError] = ["zone.not_found", undefined];
      else this.readError = error;
    }
  }

  #change(next: FloorPlanDraft, mergeKey?: string): void {
    if (this.#history === null || next === this.draft) return;
    this.#history.push(next, mergeKey);
    this.#remember(this.draft, next);
    this.draft = next;
    this.#clearNoRoom();
    this.#followMark(next);
    this.#followRefused(next);
    this.#scope?.changed();
    this.requestUpdate();
  }

  #step(step: FloorPlanDraft | undefined): void {
    if (step === undefined) return;
    const next = this.#liveFrom === null ? step : withLiveTables(step, this.#liveFrom);
    this.#remember(this.draft, next);
    this.draft = next;
    this.#setTyped([]);
    this.#clearNoRoom();
    this.#followMark(next);
    this.#followRefused(next);
    if (this.selected !== null && !next.tables.some((table) => table.key === this.selected)) {
      this.selected = null;
    }
    this.#scope?.changed();
    this.requestUpdate();
  }

  #remember(from: FloorPlanDraft | null, to: FloorPlanDraft): void {
    if (from === null) return;
    const before = new Map(from.tables.map((t) => [t.key, t.placement]));
    for (const table of to.tables) {
      const was = before.get(table.key);
      if (table.placement === null && was != null) this.#places.set(table.key, was);
    }
  }

  /** Typed text stays marked until its field holds a value again, or the draft's value changes. */
  #typed(detail: FloorPlanInvalid): void {
    const others = this.typedMarks.filter(
      (mark) => mark.key !== detail.key || mark.field !== detail.field,
    );
    if (detail.text === null) {
      if (others.length !== this.typedMarks.length) this.#setTyped(others);
      return;
    }
    const table = this.draft?.tables.find((t) => t.key === detail.key);
    if (table === undefined) return;
    this.#setTyped([
      ...others,
      {
        key: detail.key,
        field: detail.field,
        text: detail.message,
        typed: detail.text,
        value: fieldValue(table, detail.field),
      },
    ]);
  }

  #setTyped(marks: readonly TypedMark[]): void {
    if (marks.length === 0 && this.typedMarks.length === 0) return;
    this.typedMarks = marks;
    if (marks.length > 0) this.message = this.#fixMessage();
    else if (this.mark === null && this.message?.fix) this.message = null;
    this.#scope?.changed();
  }

  /** A table a check or a refusal points at; on a phone the sheet opens so its fields show. */
  #selectFlagged(key: string): void {
    this.#flagged = true;
    this.#showForm = true;
    this.requestUpdate();
    this.selected = key;
    if (this.narrow) this.sheetOpen = true;
  }

  #clearNoRoom(): void {
    if (!this.message?.noRoom) return;
    this.message = this.typedMarks.length > 0 || this.mark !== null ? this.#fixMessage() : null;
  }

  #fixMessage(): EditorMessage {
    return {
      text: () => {
        const marks = this.mark === null ? this.typedMarks : [...this.typedMarks, this.mark];
        const fields = new Set(marks.map(({ key, field }) => JSON.stringify([key, field])));
        for (const field of this.mark?.missing ?? [])
          fields.add(JSON.stringify([this.mark!.key, field]));
        return invalidFieldsMessage(fields.size);
      },
      fix: true,
    };
  }

  #setMark(mark: FieldMark): void {
    this.mark = mark;
    this.message = this.#fixMessage();
  }

  #clearMark(): void {
    this.mark = null;
    if (this.typedMarks.length === 0 && this.message?.fix) this.message = null;
  }

  #markCheck(draft: FloorPlanDraft): boolean {
    const problem = checkDraft(draft);
    if (problem === null) return false;
    this.#markProblem(problem);
    return true;
  }

  #markProblem(problem: DraftCheck): void {
    this.#setMark({
      key: problem.key,
      field: CHECK_FIELDS[problem.problem],
      text: () => checkText(problem),
      from: "check",
      missing: missingFields(this.draft!.tables.find((t) => t.key === problem.key)!),
    });
  }

  #followRefused(next: FloorPlanDraft): void {
    const refused = this.refused;
    if (refused !== null && !next.tables.includes(refused.table)) this.refused = null;
  }

  /** Puts a table the save could not delete back as last saved, as one undo step, marked and
   *  selected. */
  #restoreRefused(table: DraftTable, params: Record<string, unknown>): void {
    this.#change(restoreTable(this.draft!, table, this.#opened!));
    const restored = this.draft!.tables.find((t) => t.key === table.key)!;
    this.refused = { table: restored, reason: () => bookedReason(params) };
    this.#selectFlagged(restored.key);
  }

  /** A check's mark follows the draft until it passes; a refusal's goes when its field changes. */
  #followMark(next: FloorPlanDraft): void {
    const standing = this.typedMarks.filter((typed) => {
      const table = next.tables.find((t) => t.key === typed.key);
      return table !== undefined && fieldValue(table, typed.field) === typed.value;
    });
    if (standing.length !== this.typedMarks.length) this.#setTyped(standing);
    const mark = this.mark;
    if (mark === null) return;
    if (mark.from === "check") {
      const own = tableProblem(next, mark.key);
      if (own !== null) this.#markProblem(own);
      else if (this.#markCheck(next)) this.#selectFlagged(this.mark!.key);
      else this.#clearMark();
      return;
    }
    const table = next.tables.find((t) => t.key === mark.key);
    if (table === undefined || fieldValue(table, mark.field) !== this.#markedValue) {
      this.#clearMark();
    }
  }

  #placeRefusal(code: string, params: Record<string, unknown>, body: FloorPlanSave): void {
    const { shortName, takenBy } = params;
    const shortNameTaken =
      code === "table.short_name_taken" &&
      typeof shortName === "string" &&
      typeof takenBy === "string";
    const own = shortNameTaken
      ? () => fill("floor_plan_editor.short_name_taken", { takenBy, shortName })
      : () => (code === "table_type.not_found" ? typeText("types.gone") : codeMessage(code));
    const draft = this.draft!;
    let key: string | undefined;
    let serverField: string | undefined;
    if (shortNameTaken) {
      const sentKey = body.tables.find(
        (t) => shortNameKey(t.shortName) === shortNameKey(shortName),
      )?.key;
      key = draft.tables.find((t) => t.key === sentKey)?.key;
      serverField = "shortName";
    } else if (code === "table.label_taken" && typeof params.label === "string") {
      const label = params.label;
      key = draft.tables.find((t) => t.label.trim() === label)?.key;
      serverField = "label";
    } else if (code === "table_type.not_found" && typeof params.typeId === "string") {
      key = draft.tables.find((t) => t.typeId === params.typeId)?.key;
      serverField = "typeId";
    } else if (
      (code === "floor_plan.invalid" || code === "floor_plan.table_type_required") &&
      typeof params.field === "string"
    ) {
      const named = /^tables\.(\d+)\.(.+)$/.exec(params.field);
      const sentKey = named === null ? undefined : body.tables[Number(named[1])]?.key;
      key = draft.tables.find((t) => t.key === sentKey)?.key;
      serverField = named?.[2];
    } else if (code === "table.booked" && typeof params.tableId === "string") {
      const tableId = params.tableId;
      const table = this.#opened!.tables.find((t) => t.liveTableId === tableId);
      if (table !== undefined) {
        this.#restoreRefused(table, params);
        return;
      }
    }
    this.message = { text: own };
    if (key === undefined) return;
    this.#selectFlagged(key);
    const field = serverField === undefined ? undefined : SERVER_FIELDS[serverField];
    if (field === undefined) return;
    const table = draft.tables.find((t) => t.key === key)!;
    this.#markedValue = fieldValue(table, field);
    this.#setMark({ key, field, text: own, from: "refusal" });
  }

  readonly #save = async (): Promise<void> => {
    if (
      !this.isConnected ||
      !this.draft ||
      !this.#scope ||
      this.saving ||
      this.loadingNewer ||
      saveActionState(this.#scope).unchanged
    )
      return;
    if (this.typedMarks.length > 0) return;
    if (this.#markCheck(this.draft!)) {
      this.#selectFlagged(this.mark!.key);
      await this.updateComplete;
      const panel = this.renderRoot.querySelector("floor-plan-table-panel");
      if (panel?.shadowRoot) await focusFirstInvalid(panel.shadowRoot);
      return;
    }
    // A scope exists only once a layout is loaded, so all three are set here.
    const setId = this.#setId!;
    const zoneId = this.#zoneId!;
    const draft = this.draft!;
    const sentDraft = trimLabels(draft);
    const body = saveFromDraft(this.revision, sentDraft);
    const request = this.#request;
    const saveRequest = ++this.#saveRequest;
    this.saving = true;
    this.message = null;
    this.bookingWarnings = [];
    this.mark = null;
    this.refused = null;
    let answer: FloorPlanSaved;
    try {
      answer = await this.api.saveFloorPlan(setId, zoneId, body);
    } catch (error) {
      if (saveRequest !== this.#saveRequest) return;
      this.saving = false;
      if (request !== this.#request) return;
      const code = codeOf(error);
      if (SET_GONE.has(code)) {
        this.#retireZone();
        return;
      }
      if (code === "floor_plan.out_of_date") this.outOfDate = true;
      const params = (error as { params?: Record<string, unknown> } | null)?.params ?? {};
      this.#placeRefusal(code, params, body);
      return;
    }
    if (saveRequest !== this.#saveRequest) return;
    this.saving = false;
    if (request !== this.#request) return;
    const { ids } = answer;
    this.bookingWarnings = answer.bookingWarnings ?? [];
    const saved = rekeyDraft(withSentShortNames(sentDraft, sentDraft), ids);
    const current = rekeyDraft(withSentShortNames(trimLabels(this.draft!, draft), sentDraft), ids);
    const rekey = rekeyWith(ids);
    this.#rekeyMarks(rekey);
    this.#places = new Map([...this.#places].map(([key, place]) => [rekey(key), place]));
    this.revision = answer.revision;
    this.outOfDate = false;
    this.#opened = saved;
    this.#commit(saved);
    this.#history?.reset(current);
    this.draft = current;
    if (this.selected !== null) this.selected = rekey(this.selected);
    if (this.deleteAsk !== null) this.deleteAsk = rekey(this.deleteAsk);
    this.#scope?.changed();
    void this.#reread(setId, zoneId, ++this.#request, false);
  };

  #rekeyMarks(rekey: (key: string) => string): void {
    if (this.typedMarks.some((mark) => rekey(mark.key) !== mark.key)) {
      this.typedMarks = this.typedMarks.map((mark) => ({ ...mark, key: rekey(mark.key) }));
    }
    const mark = this.mark;
    if (mark !== null && rekey(mark.key) !== mark.key)
      this.mark = { ...mark, key: rekey(mark.key) };
  }

  readonly #loadNewer = (): void => {
    this.loadingNewer = true;
    void this.#reread(this.#setId!, this.#zoneId!, ++this.#request, true);
  };

  /** A refresh replaces only an unchanged draft; Reload replaces it whatever it holds. */
  async #reread(setId: string, zoneId: string, request: number, replace: boolean): Promise<void> {
    let plan: FloorPlan;
    try {
      plan = await this.api.getFloorPlan(setId, zoneId);
    } catch (error) {
      if (this.isConnected && request === this.#request) {
        this.loadingNewer = false;
        if (SET_GONE.has(codeOf(error))) this.#retireZone();
        else this.readError = error;
      }
      return;
    }
    if (!this.isConnected || request !== this.#request) return;
    this.loadingNewer = false;
    this.readError = undefined;
    if (replace || (this.outOfDate && saveActionState(this.#scope).unchanged)) {
      this.#clearFeedback();
    } else if (!saveActionState(this.#scope).unchanged) {
      this.#adoptLiveTables(draftFromPlan(plan));
      return;
    }
    const draft = draftFromPlan(plan);
    this.#liveFrom = null;

    this.layout = plan;
    this.revision = plan.revision;
    this.#opened = draft;
    this.#commit(draft);
    this.#history?.reset(draft);
    this.draft = draft;
    if (this.selected !== null && !draft.tables.some((t) => t.key === this.selected)) {
      this.selected = null;
    }
    this.#scope?.changed();
  }

  /** A refresh may not replace a changed draft, but the live tables it names (a table a save just
   *  created has none until then) are the server's, and a booked refusal finds its table by them. */
  #adoptLiveTables(from: FloorPlanDraft): void {
    this.#liveFrom = from;
    this.#opened = withLiveTables(this.#opened!, from);
    this.#commit(this.#opened);
    this.draft = withLiveTables(this.draft!, from);
    this.#followRefused(this.draft);
    this.#scope?.changed();
  }

  readonly #onMove = (event: CustomEvent<TableMove>): void => {
    if (this.draft === null) return;
    const { key, ...change } = event.detail;
    this.#change(changePlacement(this.draft, key, change));
  };

  readonly #onRotate = (event: CustomEvent<TableRotate>): void => {
    if (this.draft === null) return;
    const { key, ...change } = event.detail;
    this.#change(changePlacement(this.draft, key, change));
  };

  readonly #onResize = (event: CustomEvent<TableResize>): void => {
    if (this.draft === null) return;
    const { key, ...change } = event.detail;
    this.#change(changePlacement(this.draft, key, change));
  };

  readonly #onSelect = (event: CustomEvent<TableSelect>): void => {
    this.selected = event.detail.key;
  };

  #tablesFor: FloorPlanDraft | null = null;
  #tablesRefused: RefusedTable | null = null;
  #tablesLocale: string | null = null;
  #tables: PlanCanvasTable[] = [];

  #canvasTables(draft: FloorPlanDraft): PlanCanvasTable[] {
    const refused = this.refused;
    const locale = currentLocale();
    if (
      draft !== this.#tablesFor ||
      refused !== this.#tablesRefused ||
      locale !== this.#tablesLocale
    ) {
      this.#tablesFor = draft;
      this.#tablesRefused = refused;
      this.#tablesLocale = locale;
      this.#tables = draft.tables.flatMap((table) =>
        table.placement === null
          ? []
          : [
              {
                key: table.key,
                label: table.label,
                ...(table.shortName.trim() === "" ? {} : { shortLabel: table.shortName.trim() }),
                fixed: table.fixed,
                placement: table.placement,
                ...(refused?.table === table ? { refused: refused.reason() } : {}),
              },
            ],
      );
    }
    return this.#tables;
  }

  #takenFor: FloorPlanDraft | null = null;
  #takenTables: DashboardTable[] | null = null;
  #taken: ReadonlySet<string> = new Set();

  #takenElsewhere(draft: FloorPlanDraft): ReadonlySet<string> {
    if (draft !== this.#takenFor || this.venueTables !== this.#takenTables) {
      this.#takenFor = draft;
      this.#takenTables = this.venueTables;
      const followed = new Set(draft.tables.map((t) => t.liveTableId));
      this.#taken = new Set(
        this.venueTables
          .filter((t) =>
            t.zoneId === this.#zoneId ? t.planTableId === null && !followed.has(t.id) : true,
          )
          .map((t) => t.label),
      );
    }
    return this.#taken;
  }

  #marksRefused: RefusedTable | null = null;
  #marksMark: FieldMark | null = null;
  #marksTyped: readonly TypedMark[] = [];
  #marksLocale: string | null = null;
  #marks: ReadonlyMap<string, string> = new Map();

  /** Each table's standing mark, typed text first as in its panel; the same map while the marks
   *  and the language stay, so the list does not redraw for it. */
  #listMarks(): ReadonlyMap<string, string> {
    const { refused, mark, typedMarks } = this;
    const locale = currentLocale();
    if (
      refused !== this.#marksRefused ||
      mark !== this.#marksMark ||
      typedMarks !== this.#marksTyped ||
      locale !== this.#marksLocale
    ) {
      this.#marksRefused = refused;
      this.#marksMark = mark;
      this.#marksTyped = typedMarks;
      this.#marksLocale = locale;
      const marks = new Map<string, string>();
      const add = (key: string, text: () => string) => {
        if (!marks.has(key)) marks.set(key, text());
      };
      for (const typed of typedMarks) add(typed.key, typed.text);
      if (mark !== null) add(mark.key, mark.text);
      if (refused !== null) add(refused.table.key, refused.reason);
      this.#marks = marks;
    }
    return this.#marks;
  }

  readonly #confirmDelete = (): void => {
    const key = this.deleteAsk;
    this.deleteAsk = null;
    if (key === null || this.draft === null) return;
    this.#change(deleteTable(this.draft, key));
    if (this.selected === key) this.selected = null;
  };

  #deleteQuestion(draft: FloorPlanDraft) {
    const key = this.deleteAsk;
    const name = tableName(draft.tables.find((table) => table.key === key));
    const joined = key === null ? undefined : joinedTableOf(draft, key);
    return html`<wt-delete-dialog
      data-dialog="delete-table"
      .open=${key !== null}
      .impact=${key === null ? null : { target: { id: key, name }, ends: [], removes: [], refusals: [] }}
      .copy=${{
        heading: fill("floor_plan_editor.delete_question", { name }),
        summary: () => ({
          sentence:
            joined === undefined
              ? t("floor_plan_editor.delete_text")
              : fill("floor_plan_editor.delete_part_text", { name: tableName(joined) }),
          ends: [],
          note: t("floor_plan_editor.delete_on_save"),
        }),
        ends: "",
        refusals: "",
        cancel: t("action.cancel"),
        confirm: t("action.delete"),
        retry: "",
        loading: "",
        refusal: () => "",
      }}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget) this.deleteAsk = null;
      }}
      @wt-delete-confirm=${this.#confirmDelete}
    ></wt-delete-dialog>`;
  }

  #errorFor: FieldMark | null = null;
  #errorTyped: readonly TypedMark[] = [];
  #errorKey: string | null = null;
  #errorLocale: string | null = null;
  #panelErrorValue: readonly FloorPlanPanelError[] = [];

  /** The selected table's marks, typed text first so it wins over a refusal of the same field; the
   *  same array while the marks, the key and the language stay. */
  #panelErrors(key: string): readonly FloorPlanPanelError[] {
    const mark = this.mark;
    const typed = this.typedMarks;
    const locale = currentLocale();
    if (
      mark !== this.#errorFor ||
      typed !== this.#errorTyped ||
      key !== this.#errorKey ||
      locale !== this.#errorLocale
    ) {
      this.#errorFor = mark;
      this.#errorTyped = typed;
      this.#errorKey = key;
      this.#errorLocale = locale;
      const errors: FloorPlanPanelError[] = [];
      for (const { key: tableKey, field, typed: text, text: message } of typed) {
        if (tableKey === key)
          errors.push({ field, text, message: text.trim() === "" ? EMPTY_REQUIRED : message() });
      }
      if (mark?.key === key) {
        const missing = mark.missing ?? [];
        for (const field of missing) errors.push({ field, message: EMPTY_REQUIRED });
        if (!missing.includes(mark.field)) errors.push({ field: mark.field, message: mark.text() });
      }
      this.#panelErrorValue = errors;
    }
    return this.#panelErrorValue;
  }

  #copyLocale: string | null = null;
  #copy!: FloorPlanCanvasCopy;

  #canvasCopy(): FloorPlanCanvasCopy {
    const locale = currentLocale();
    if (locale !== this.#copyLocale) {
      this.#copyLocale = locale;
      this.#copy = {
        label: t("floor_plan_editor.title"),
        fixed: t("floor_plan_editor.fixed"),
        rotate: t("floor_plan_editor.rotate"),
        keys: t("floor_plan_editor.keys"),
        size: t("floor_plan_editor.size"),
      };
    }
    return this.#copy;
  }

  #body(draft: FloorPlanDraft) {
    const canvas = html`<wt-floor-plan-canvas
      .tables=${this.#canvasTables(draft)}
      .selected=${this.selected}
      .copy=${this.#canvasCopy()}
      .bottomInset=${this.narrow ? this.sheetOverlap : 0}
      @wt-table-move=${this.#onMove}
      @wt-table-rotate=${this.#onRotate}
      @wt-table-resize=${this.#onResize}
      @wt-table-select=${this.#onSelect}
    ></wt-floor-plan-canvas>`;
    const tablePanel =
      this.selected !== null && draft.tables.some((table) => table.key === this.selected)
        ? html`<floor-plan-table-panel
            .draft=${draft}
            .tableKey=${this.selected}
            .fieldErrors=${this.#panelErrors(this.selected)}
          ></floor-plan-table-panel>`
        : nothing;
    const panels = html`<floor-plan-tables-panel
      .draft=${draft}
      .selected=${this.selected}
      .marks=${this.#listMarks()}
      .places=${this.#places}
      .inSheet=${this.narrow}
      ><div slot="editor" class="table-slot">${tablePanel}</div></floor-plan-tables-panel
    >`;
    return html`<div class="layout ${this.narrow ? "narrow" : ""}">
        ${canvas}${this.narrow ? this.#sheet(draft, panels) : html`<div class="side">${panels}</div>`}
      </div>
      <floor-plan-add-tables
        .types=${this.layout?.tableTypes ?? []}
        .departmentId=${this.layout?.departmentId ?? ""}
        .request=${this.api.floorPlanRequest}
        .draft=${draft}
        .zoneName=${this.zoneName ?? ""}
        .takenElsewhere=${this.#takenElsewhere(draft)}
        .nextKey=${this.#nextKey}
        .draftParent=${this.#scopeId}
      ></floor-plan-add-tables>
      <floor-plan-add-joined-table
        .draft=${draft}
        .takenElsewhere=${this.#takenElsewhere(draft)}
        .nextKey=${this.#nextKey}
        .draftParent=${this.#scopeId}
      ></floor-plan-add-joined-table>
      ${this.#deleteQuestion(draft)}`;
  }

  #sheet(draft: FloorPlanDraft, panel: unknown) {
    const label = draft.tables.find((table) => table.key === this.selected)?.label.trim();
    return html`<wt-sheet
      .heading=${label || t("floor_plan_editor.tables")}
      .expanded=${this.sheetOpen}
      @wt-sheet-toggle=${(event: CustomEvent<{ expanded: boolean }>) => {
        this.sheetOpen = event.detail.expanded;
      }}
      >${panel}</wt-sheet
    >`;
  }

  override render() {
    const zones = this.#queries.anyFailure?.error;
    const readPanel = (error: unknown, subject: string) =>
      error === undefined
        ? nothing
        : html`<div class="read-error" data-load-error>
            ${dashboardReadNotice(error, this.#retry, subject)}
          </div>`;
    const failure = this.readError ?? zones;
    const save = saveActionState(this.#scope);
    const history = this.#history;
    // On a phone an empty cancel slot would still take a gap the row lacks room for.
    const historySlot = this.narrow ? "cancel" : "secondary";
    const title =
      this.zoneName === null || this.setName === null
        ? t("floor_plan_editor.title")
        : fill("floor_plan_editor.layout_title", { zone: this.zoneName, set: this.setName });
    return html`
      <wt-modal size="full" .open=${true} .beforeClose=${this.#leave} aria-label=${title}>
        <div class="frame">
          <div class="notices"><slot name="notices"></slot></div>
          <div class="width-probe"></div>
          <header class=${this.narrow ? "narrow" : ""}>
            <div>
              <h1 tabindex="-1">${title}</h1>
              ${
                this.draft === null
                  ? nothing
                  : html`<p class="shared" data-shared-tables>
                      ${t("floor_plan_editor.shared_tables")}
                    </p>`
              }
            </div>
            <wt-form-actions .error=${this.message === null ? "" : this.message.text()}>
              ${
                this.outOfDate && !this.saving
                  ? html`<wt-button
                      slot="secondary"
                      data-action="load-newer"
                      variant="secondary"
                      @click=${this.#loadNewer}
                      >${t("floor_plan_editor.reload")}</wt-button
                    >`
                  : nothing
              }
              <span slot=${historySlot} class="history">
                <wt-button
                  data-action="undo"
                  shape="round"
                  variant="secondary"
                  aria-label=${t("floor_plan_editor.undo")}
                  ?disabled=${!history?.canUndo}
                  @click=${() => this.#step(history?.undo())}
                  ><wt-icon name="undo"></wt-icon
                ></wt-button>
                <wt-button
                  data-action="redo"
                  shape="round"
                  variant="secondary"
                  aria-label=${t("floor_plan_editor.redo")}
                  ?disabled=${!history?.canRedo}
                  @click=${() => this.#step(history?.redo())}
                  ><wt-icon name="redo"></wt-icon
                ></wt-button>
              </span>
              <a
                slot="secondary"
                class="close"
                data-action="close"
                data-own-click
                href=${closeHref(this.back)}
                @click=${(event: MouseEvent) => void this.#cancel(event)}
                >${t(save.unchanged ? "action.close" : "action.cancel")}</a
              >
              <wt-button
                data-action="save"
                variant=${save.variant}
                ?disabled=${
                  save.unchanged ||
                  this.saving ||
                  this.loadingNewer ||
                  this.mark?.from === "check" ||
                  this.typedMarks.length > 0
                }
                @click=${this.#save}
                >${t("action.save")}</wt-button
              >
            </wt-form-actions>
          </header>
          <div class="booking-warnings" role="status">
            ${
              this.bookingWarnings.length === 0
                ? nothing
                : html`<ul role="list" aria-label=${t("floor_plan_editor.booking_warnings")}>
                    ${this.bookingWarnings.map(
                      ({ guestName, tableLabel, time }) =>
                        html`<li>
                          <wt-icon name="warning" aria-hidden="true"></wt-icon>
                          <span
                            >${fill("floor_plan_editor.booking_warning", { guestName, tableLabel, time })}</span
                          >
                        </li>`,
                    )}
                  </ul>`
            }
          </div>
          ${
            this.loadError !== null
              ? html`<div data-load-error>${formMessage(codeMessage(this.loadError))}</div>`
              : html`${readPanel(this.readError, t("floor_plan_editor.load_error"))}
                ${
                  isUnreachableReadError(zones) && isUnreachableReadError(this.readError)
                    ? nothing
                    : readPanel(zones, t("floor_plan_editor.zones_error"))
                }`
          }
          ${this.draft ? this.#body(this.draft) : this.loadError === null && failure === undefined ? this.#opening.render() : nothing}
        </div>
      </wt-modal>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-floor-plan-editor": FloorPlanEditor;
  }
}
