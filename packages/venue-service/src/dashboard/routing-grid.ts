import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { ref } from "lit/directives/ref.js";
import { styleMap } from "lit/directives/style-map.js";
import { currentLocale, subscribeLocale } from "@waitron/dashboard-kit";
import { isStationColour, type StationColour } from "@waitron/shared";
import {
  ChangeObserver,
  baseStyles,
  itemEditLink,
  pressLinkOnSpace,
  visuallyHiddenStyles,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-input.js";
import {
  cellKey,
  followFallbacks,
  rowKey,
  targetKey,
  zoneKey,
  selectRoutingCell,
  type CellAddress,
  type RoutingModel,
  type GridCategory,
  type GridProduct,
  type GridRow,
  type RouteTarget,
  type RoutingRow,
  type RoutingRules,
  type RoutingSelectionRules,
  type RoutingView,
  type SelectedCell,
} from "../routing.js";
import { format } from "./hours-view.js";
import { OverflowFade } from "./paint-grid-parts.js";
import { DEFAULT_ROUTE_ADDRESS, type PeriodLine, type RoutingModelCell } from "../routing-types.js";
import "./routing-cell-editor.js";
import type { RoutingCellEditorCell, RoutingCellSave } from "./routing-cell-editor.js";
import {
  blankZoneCell,
  cellPeriodLines,
  collapseCategory,
  expandAll,
  expandCategory,
  expandParents,
  highlighted,
  matchCount,
  offeredPeriods,
  pruneExpanded,
  routeCellPath,
  routingLookups,
  routingSearch,
  rowInModel,
  stationDuring,
  usedStations,
  visibleRoutingRows,
  type CellPeriodLines,
  type PeriodLineText,
  type RoutingLookups,
  type RoutingSearch,
  type SearchRow,
} from "./routing-grid-model.js";
import { stationColourDot, stationColourStyles } from "./station-colour-styles.js";
import { t } from "./strings.js";

/** A refused write. `code` and `params` reach the cell's editor while it is open. */
export type RoutingRefusal = {
  address: CellAddress;
  message: string;
  code?: string;
  params?: Record<string, unknown>;
};
/**
 * `periods` is present when the cell had lines or is saved with some; without it the server keeps
 * the stored lines, which are then none.
 */
export type RoutingCellChange = {
  address: CellAddress;
  target: RouteTarget | null;
  periods?: PeriodLine[];
};
/** A choice the host has not saved yet, shown at its address in place of the saved value. */
export type RoutingPending = RoutingCellChange;

type Zone = { id: string | null; name: string; departmentId?: string | null };

const sameAddress = (a: CellAddress, b: CellAddress) => cellKey(a) === cellKey(b);

/**
 * Set here; inherited in the Every zone column; inherited in a zone column and differing from the
 * row's own Every zone; or the same as it, drawn empty.
 */
type CellStyle = "set" | "inherited" | "differs" | "blank";
/** The cell's name around its station: "Drinks, Every zone: " and ", set here.". */
type Spoken = { before: string; after: string };

/**
 * A cell's content and the colour of the station it draws, if painted. `saved` is where the saved
 * routing sends work, during the chosen period if there is one, ignoring a choice still waiting.
 */
type DrawnCell = {
  saved: RouteTarget | null;
  colour: StationColour | undefined;
  content: unknown;
};

type ComboboxOption = HTMLElementTagNameMap["wt-combobox"]["options"][number];

@customElement("venue-routing-grid")
export class RoutingGrid extends LitElement {
  constructor() {
    super();
    new ChangeObserver(this, subscribeLocale);
  }

  static override styles = [
    baseStyles,
    stationColourStyles,
    css`
      :host {
        --routing-first: calc(var(--wt-cell-name-max-width) * 1.5);
        --routing-zone: calc(var(--wt-space-6) * 5);
        display: block;
        min-width: 0;
        container-type: inline-size;
      }
      @container (max-width: 40rem) {
        .scroll {
          --routing-first: calc(var(--wt-space-6) * 4);
          --routing-zone: calc(var(--wt-space-6) * 3.25);
          --routing-pad: var(--wt-space-1);
          --routing-indent: var(--wt-space-2);
        }
      }
      .short-heading {
        display: none;
      }
      @container (max-width: 40rem) {
        .long-heading {
          display: none;
        }
        .short-heading {
          display: inline;
        }
      }
      .toolbar {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        align-items: center;
        gap: var(--wt-space-2);
        margin-block-end: var(--wt-space-3);
      }
      .toolbar wt-input {
        min-inline-size: 0;
      }
      .toolbar:has(wt-combobox) {
        grid-template-columns: minmax(0, 1fr) minmax(0, calc(var(--wt-space-6) * 6));
      }
      .toolbar wt-combobox {
        min-inline-size: 0;
      }
      @container (max-width: 40rem) {
        .toolbar:has(wt-combobox) {
          grid-template-columns: minmax(0, 1fr);
        }
      }
      .count {
        display: block;
        color: var(--wt-color-text-muted);
      }
      mark {
        background: var(--wt-color-highlight);
        color: var(--wt-color-on-highlight);
      }
      .scroll {
        overflow: auto;
        max-block-size: 65dvh;
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
      }
      .scroll:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: calc(var(--wt-focus-offset) * -1);
      }
      :host([data-overflow="end"]) .scroll,
      :host([data-overflow="both"]) .scroll {
        mask-image: linear-gradient(
          to right,
          var(--wt-color-bg) calc(100% - var(--wt-space-5)),
          transparent
        );
      }
      /* Fixed layout: a long warning or label wraps inside its column instead of widening it. */
      table {
        table-layout: fixed;
        border-collapse: separate;
        border-spacing: 0;
        inline-size: max(
          100%,
          calc(var(--routing-first) + var(--routing-zone) * var(--routing-zones))
        );
      }
      th,
      td {
        padding: var(--routing-pad, var(--wt-space-2));
        border-block-end: 1px solid var(--wt-color-border);
        text-align: start;
        vertical-align: top;
        background: var(--wt-color-surface);
        color: var(--wt-color-text);
        overflow-wrap: anywhere;
      }
      td[data-station-colour] {
        background: var(--station-fill);
      }
      td[data-station-colour]:has(> .cell:not([data-style="set"])) {
        background: var(--station-pale);
      }
      /* A shadow, not a border, so the cell's link still covers the whole cell. */
      td ~ td[data-station-colour] {
        box-shadow: inset 2px 0 0 var(--wt-color-surface);
      }
      thead th {
        position: sticky;
        inset-block-start: 0;
        z-index: 2;
        font-weight: var(--wt-font-weight-bold);
        font-size: var(--wt-font-size-md);
      }
      thead th:first-child {
        inline-size: var(--routing-first);
      }
      th:first-child {
        position: sticky;
        inset-inline-start: 0;
        z-index: 1;
        border-inline-end: 1px solid var(--wt-color-border);
        box-shadow: var(--wt-shadow-1);
      }
      thead th:first-child {
        z-index: 3;
      }
      .all-note,
      .key-note {
        display: block;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .legend {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-1) var(--wt-space-4);
        margin-block: var(--wt-space-2);
      }
      .key-note {
        margin: 0;
      }
      /* The label or its toggle carries the block padding, so the padding is inside the toggle's tap area. */
      tbody th {
        font-weight: var(--wt-font-weight-normal);
        padding-block: 0;
        padding-inline-start: calc(
          var(--routing-pad, var(--wt-space-2)) + var(--routing-indent, var(--wt-space-4)) *
            var(--routing-depth, 0)
        );
      }
      tbody tr.heading th {
        font-weight: var(--wt-font-weight-medium);
        background: var(--wt-color-surface-sunken);
      }
      .toggle {
        display: inline-flex;
        align-items: flex-start;
        gap: var(--wt-space-1);
        min-inline-size: 0;
        min-block-size: var(--wt-tap-min);
        padding: var(--routing-pad, var(--wt-space-2)) 0;
        border: 0;
        background: none;
        color: inherit;
        font: inherit;
        font-weight: var(--wt-font-weight-medium);
        text-align: start;
        cursor: pointer;
      }
      .arrow {
        display: inline-flex;
        flex: none;
        justify-content: center;
        inline-size: var(--wt-space-5);
        align-items: center;
        block-size: 1lh;
      }
      .arrow wt-icon {
        flex: none;
        color: var(--wt-color-text-muted);
        rotate: -90deg;
      }
      .toggle[aria-expanded="true"] .arrow wt-icon {
        rotate: 0deg;
      }
      .toggle:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }
      .default-station {
        display: block;
        font-weight: var(--wt-font-weight-bold);
      }
      .note {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      /* The No category heading keeps its colour: muted text is under 4.5:1 on its sunken fill. */
      tbody tr:not(.heading) .label.parent {
        color: var(--wt-color-text-muted);
      }
      /* Top-aligned with a zone cell's padding, so a name's first line meets its station's. */
      .label {
        display: flex;
        align-items: flex-start;
        min-block-size: var(--wt-tap-min);
        padding-block: var(--routing-pad, var(--wt-space-2));
      }
      .label:has(> .all-note) {
        flex-direction: column;
      }
      .label:has(> .toggle) {
        padding-block: 0;
      }
      /* One inline run, so a mark never splits the name; a word breaks only when it cannot fit. */
      .name {
        min-inline-size: 0;
        overflow-wrap: break-word;
      }
      @container (max-width: 40rem) {
        .arrow {
          inline-size: var(--wt-space-3);
        }
        .name {
          overflow-wrap: normal;
          overflow: hidden;
          text-overflow: ellipsis;
        }
      }
      .warning,
      .repair {
        display: block;
        margin: var(--wt-space-1) 0 0;
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-warning);
      }
      wt-form-actions {
        margin-block-start: var(--wt-space-2);
      }
      .cell {
        display: flex;
        flex-direction: column;
        align-items: stretch;
        gap: var(--wt-space-1);
        /* The cell keeps its padding and the link spreads over it, so the whole cell is the target. */
        inline-size: calc(100% + var(--routing-pad, var(--wt-space-2)) * 2);
        block-size: calc(100% + var(--routing-pad, var(--wt-space-2)) * 2);
        min-block-size: var(--wt-tap-min);
        margin: calc(var(--routing-pad, var(--wt-space-2)) * -1);
        padding: var(--routing-pad, var(--wt-space-2));
        border: 0;
        background: transparent;
        color: var(--wt-color-text);
        font: inherit;
        text-align: start;
        text-decoration: none;
        cursor: pointer;
      }
      /* A definite height, which the row then grows, lets the link's percentage height resolve. */
      td:has(> .cell) {
        block-size: 1px;
      }
      /* Drawn inside the cell, so the outline never covers a neighbour. */
      .cell:is(:hover, :focus-visible) {
        outline: var(--wt-focus-ring);
        outline-offset: calc(var(--wt-focus-offset) * -1);
      }
      @media (hover: hover) {
        .cell:hover {
          outline: var(--wt-state-outline);
        }
      }
      /* A painted cell keeps its fill: the tint can look like another station's. Untinted under a
         refusal: the danger colour falls under 4.5:1 on the tint in the dark theme. */
      td:not([data-station-colour]) > .cell:hover:not(:has(.cell-error)) {
        background: var(--wt-color-surface-lifted);
      }
      .visually-hidden {
        ${visuallyHiddenStyles}
      }
      .notes {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-1);
      }
      .cell .warning,
      .cell .repair,
      .cell .cell-error {
        margin: 0;
      }
      .cell[data-style="set"] .station,
      .cell[data-style="set"] .line {
        font-weight: var(--wt-font-weight-bold);
        color: var(--wt-color-text);
      }
      .station.inherited,
      .line.inherited {
        color: var(--wt-color-text-muted);
      }
      .line {
        font-size: var(--wt-font-size-sm);
      }
      .dot {
        ${stationColourDot}
        margin-inline-end: var(--wt-space-1);
      }
      .key {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-2) var(--wt-space-4);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .key li {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
      }
      .swatch {
        inline-size: var(--wt-space-4);
        block-size: var(--wt-space-4);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-sm);
        background: var(--station-dot);
      }
      .cell-error {
        display: block;
        margin: var(--wt-space-1) 0 0;
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-danger);
      }
    `,
  ];

  @property({ attribute: false }) model: RoutingView | null = null;
  /** A refused write: its message shows in that cell and once at the bottom of the grid. */
  @property({ attribute: false }) refusal: RoutingRefusal | null = null;
  /** Set by the host while it previews or saves a choice, and cleared when that settles. */
  @property({ attribute: false }) pending: RoutingPending | null = null;

  /** Never written while a search is shown, so clearing the search restores the tree as it was. */
  @state() private expanded: ReadonlySet<string> = new Set();
  @state() private query = "";
  /** The categories open in the search view; `null` until the person opens or closes one. */
  @state() private searchOpen: ReadonlySet<string> | null = null;
  /** The period whose stations the cells show; `null` shows every period's lines. */
  @state() private period: string | null = null;
  /** The cell whose editor is open. */
  @state() private editing: CellAddress | null = null;

  readonly #fade = new OverflowFade(this);
  #lookups: RoutingLookups | null = null;
  #rules: RoutingSelectionRules | null = null;
  #fallbackRules: RoutingRules | null = null;
  #cells: ReadonlyMap<string, RoutingModelCell> = new Map();
  #products = new Map<string, GridProduct>();
  #categories = new Map<string, GridCategory>();
  #stations = new Map<string, RoutingModel["stations"][number]>();
  #allRows: ReadonlyMap<string, GridRow> | null = null;
  #blank: ReturnType<typeof blankZoneCell> | null = null;
  #searchOf: ReturnType<typeof routingSearch> | null = null;
  #searched: {
    locale: string;
    query: string;
    open: ReadonlySet<string> | null;
    result: RoutingSearch | undefined;
  } | null = null;
  /** Rebuilt with the model and the language, which the lines' words are in. */
  #lines: {
    model: RoutingView;
    locale: string;
    of: ReturnType<typeof cellPeriodLines>;
  } | null = null;
  #used: { model: RoutingModel; stations: RoutingModel["stations"] } | null = null;
  /** Kept so the Period field is handed the same list, and does not redraw, on each render. */
  #periodOptions: { model: RoutingModel; locale: string; options: ComboboxOption[] } | null = null;

  override willUpdate(changed: Map<PropertyKey, unknown>): void {
    if (!changed.has("model") || this.model === null) return;
    const model = this.model;
    const lookups = (this.#lookups = routingLookups(model));
    this.#rules = lookups.rules;
    this.#fallbackRules = null;
    this.#cells = lookups.cells;
    this.#products = new Map(model.products.map((product) => [product.id, product]));
    this.#categories = new Map(model.categories.map((category) => [category.id, category]));
    this.#stations = new Map(model.stations.map((station) => [station.id, station]));
    this.#allRows = null;
    this.#blank = blankZoneCell(model, lookups);
    this.#searchOf = routingSearch(model);
    this.#searched = null;
    const previous = changed.get("model") as RoutingView | null | undefined;
    this.expanded = pruneExpanded(previous ?? model, model, this.expanded);
    if (this.period !== null && !offeredPeriods(model).some(({ id }) => id === this.period)) {
      this.period = null;
    }
    const editing = this.editing;
    if (
      editing !== null &&
      ((editing.zoneId !== null && !model.zones.some((zone) => zone.id === editing.zoneId)) ||
        !rowInModel(model, editing.row))
    ) {
      const waiting = this.pending !== null && sameAddress(this.pending.address, editing);
      if (!waiting && this.shadowRoot?.querySelector("routing-cell-editor")?.dirty) {
        this.#emit("routing-draft-lost", { address: editing });
      }
      this.editing = null;
    }
  }

  /** Closes the open editor, as its host does once the editor's choice is saved. */
  closeEditor(): void {
    this.editing = null;
  }

  /** Opens the cell the page's address names, drawing its row if no search is hiding the tree. */
  openCell(address: CellAddress): void {
    if (this.query.trim() === "")
      this.expanded = expandParents(this.model!, this.expanded, address.row);
    this.editing = address;
  }

  #periodLines(
    row: RoutingRow,
    zoneId: string | null,
    waiting: RoutingPending | undefined,
    inherited: SelectedCell,
  ): CellPeriodLines {
    const model = this.model!;
    const locale = currentLocale();
    if (this.#lines?.model !== model || this.#lines.locale !== locale) {
      this.#lines = {
        model,
        locale,
        of: cellPeriodLines(model, (target) => this.#targetText(target), this.#lookups!),
      };
    }
    return this.#lines.of(row, zoneId, waiting, inherited);
  }

  #station(id: string) {
    return this.#stations.get(id);
  }

  /** The colour a target paints in; none for No preparation, a missing or disabled station, or a colour outside `STATION_COLOURS`. */
  #colourOf(target: RouteTarget | null): StationColour | undefined {
    if (target?.kind !== "station") return undefined;
    const station = this.#station(target.stationId);
    return station?.active === true && isStationColour(station.colour) ? station.colour : undefined;
  }

  #targetText(target: RouteTarget | null): string {
    if (target === null) return t("routing.no_station");
    if (target.kind === "no_preparation") return t("prep.no_preparation");
    const station = this.#station(target.stationId);
    const name = station?.name ?? target.stationId;
    return station?.active === false ? format("routing.disabled_station", { station: name }) : name;
  }

  #categoryOf(row: RoutingRow): string | null {
    if (row.kind !== "product") return null;
    return this.#products.get(row.productId)?.categoryId ?? null;
  }

  /** What the coordinate would show with no cell of its own. */
  #inherited(row: RoutingRow, zoneId: string | null): SelectedCell {
    return selectRoutingCell(this.#rules!, row, zoneId, this.#categoryOf(row), { skipOwn: true });
  }

  #spoken(row: string, zone: string, state: string): Spoken {
    return {
      before: format("routing.cell_before", { row, zone }),
      after: format("routing.cell_after", { state }),
    };
  }

  #disabledStationId(target: RouteTarget | null): string | undefined {
    return target?.kind === "station" && this.#station(target.stationId)?.active !== true
      ? target.stationId
      : undefined;
  }

  #replacementFor(stationId: string): RouteTarget | null {
    this.#fallbackRules ??= {
      ...this.#rules!,
      timing: new Map(this.model!.stationTimes.map((times) => [times.stationId, { today: null }])),
    };
    const { stationId: receiver } = followFallbacks(this.#fallbackRules, stationId, null);
    return receiver === null ? null : { kind: "station", stationId: receiver };
  }

  #disabledNotice(stationId: string): string {
    const disabled = format("routing.disabled_target", {
      station: this.#station(stationId)?.name ?? stationId,
    });
    const replacement = this.#replacementFor(stationId);
    const outcome =
      replacement === null
        ? t("prep.no_replacement_ask")
        : format("prep.work_goes_to", { station: this.#targetText(replacement) });
    return `${disabled} ${outcome}`;
  }

  #rowName(entry: GridRow): string {
    if (entry.row.kind === "all") return t("routing.all_categories");
    if (entry.row.kind === "no_category") return t("routing.no_category");
    return [...entry.path, entry.name].join(" › ");
  }

  /** The refused cell named by its row path and zone, whether or not its row is shown. */
  #refusalText(refusal: RoutingRefusal): string {
    const model = this.model!;
    this.#allRows ??= new Map(
      visibleRoutingRows(model, expandAll(model)).map((entry) => [rowKey(entry.row), entry]),
    );
    const entry = this.#allRows.get(rowKey(refusal.address.row));
    const zoneId = refusal.address.zoneId;
    const zone =
      zoneId === null
        ? t("routing.every_zone")
        : model.zones.find((candidate) => candidate.id === zoneId)?.name;
    if (entry === undefined || zone === undefined) return refusal.message;
    return format("routing.refusal_at", {
      row: this.#rowName(entry),
      zone,
      message: refusal.message,
    });
  }

  #refusalAt(address: CellAddress): string {
    return this.refusal !== null && sameAddress(this.refusal.address, address)
      ? this.refusal.message
      : "";
  }

  #emit<T>(name: string, detail: T): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  #error(address: CellAddress) {
    const message = this.#refusalAt(address);
    return message === ""
      ? null
      : html`<span class="cell-error" data-test="cell-error">${message}</span>`;
  }

  /** `notes` are drawn inside the link, so the whole cell stays the target and they join its name. */
  #link(
    address: CellAddress,
    spoken: Spoken,
    target: RouteTarget | null,
    style: CellStyle,
    station: string,
    lines: readonly PeriodLineText[],
    notes: readonly (TemplateResult | null)[] = [],
  ) {
    const shownNotes = notes.filter((note) => note !== null);
    const blank = style === "blank";
    const look = {
      set: "",
      inherited: " inherited",
      differs: " inherited differs",
      blank: " inherited",
    }[style];
    // WCAG 2.5.3: no aria-label; the name is what the cell draws, with its row, zone and state.
    const content = html`
      <span class="visually-hidden">${spoken.before}${blank ? station : ""}</span>
      <span class=${`station${look}`}>${blank ? "" : station}</span>
      <span class="visually-hidden">${spoken.after}</span>
      ${(blank ? [] : lines).map((line) => {
        const dot = this.#colourOf(line.target);
        return html`<span class=${`line${look}`}
            >${
              dot === undefined
                ? nothing
                : html`<span class="dot" aria-hidden="true" data-station-colour=${dot}></span>`
            }${line.text}</span
          >${
            line.flagText === undefined
              ? nothing
              : html`<span class="warning" data-test="period-flag">${line.flagText}</span>`
          }`;
      })}
      ${shownNotes.length === 0 ? nothing : html`<span class="notes">${shownNotes}</span>`}
    `;
    return itemEditLink({
      test: "routing-cell",
      className: "cell",
      data: { target: targetKey(target), style },
      href: routeCellPath(address),
      disabled: false,
      content,
      open: () => {
        this.editing = address;
        this.#emit("routing-cell-open", { address });
      },
    });
  }

  /** `every` is the row's Every zone's `saved`; a period view names a blank cell that differs. */
  #cell(entry: GridRow, zone: Zone, every: RouteTarget | null): DrawnCell {
    const address: CellAddress = { row: entry.row, zoneId: zone.id };
    const own = this.#cells.get(cellKey(address));
    const selected = this.#inherited(entry.row, zone.id);
    const inherited = selected.target;
    const waiting =
      this.pending !== null && sameAddress(this.pending.address, address)
        ? this.pending
        : undefined;
    const shown = waiting === undefined ? (own?.target ?? null) : waiting.target;
    const periodLines = this.#periodLines(entry.row, zone.id, waiting, selected);
    const period = this.period;
    // An inherited cell's period lines are the deciding cell's, not this cell's to warn about.
    const setHere =
      period === null || periodLines.inherited
        ? shown
        : stationDuring(periodLines.lines, period, shown);
    const disabled = this.#disabledStationId(setHere);
    const target =
      period === null
        ? (shown ?? inherited)
        : stationDuring(periodLines.lines, period, shown ?? inherited);
    const lines = period === null ? periodLines.lines : [];
    const saved =
      waiting === undefined
        ? target
        : period === null
          ? (own?.target ?? inherited)
          : stationDuring(
              this.#periodLines(entry.row, zone.id, undefined, selected).lines,
              period,
              own?.target ?? inherited,
            );
    const text = this.#targetText(target);
    const spoken = this.#spoken(
      this.#rowName(entry),
      zone.name,
      t(shown === null ? "routing.inherited" : "routing.set_here"),
    );
    const style: CellStyle =
      shown !== null
        ? "set"
        : zone.id === null
          ? "inherited"
          : !this.#blank!(entry.row, zone.id, selected)
            ? "differs"
            : period !== null && targetKey(target) !== targetKey(every)
              ? "differs"
              : "blank";
    const content = this.#link(address, spoken, shown, style, text, lines, [
      this.#error(address),
      disabled === undefined
        ? null
        : html`<span class="warning" data-test="disabled-target"
            >${this.#disabledNotice(disabled)}</span
          >`,
    ]);
    return { saved, colour: this.#colourOf(target), content };
  }

  #defaultTarget(): RouteTarget | null {
    const id = this.model!.defaultStationId;
    return id !== null && this.#station(id)?.active === true
      ? { kind: "station", stationId: id }
      : null;
  }

  #defaultCell(): DrawnCell {
    const saved = this.#defaultTarget();
    const address = DEFAULT_ROUTE_ADDRESS;
    const target =
      this.pending !== null && sameAddress(this.pending.address, address)
        ? this.pending.target
        : saved;
    if (this.model!.canMakeDefault) {
      return {
        saved,
        colour: this.#colourOf(target),
        content: this.#link(
          address,
          this.#spoken(
            t("routing.all_categories"),
            t("routing.every_zone"),
            t("routing.default_state"),
          ),
          target,
          "set",
          this.#targetText(target),
          [],
          [this.#error(address)],
        ),
      };
    }
    return {
      saved,
      colour: this.#colourOf(target),
      content:
        target === null
          ? html`<span class="repair">${t("routing.no_station")}</span>`
          : html`<span class="station default-station">${this.#targetText(target)}</span>`,
    };
  }

  #rowNameOf(row: RoutingRow, includePath = false): string {
    const model = this.model!;
    this.#allRows ??= new Map(
      visibleRoutingRows(model, expandAll(model)).map((entry) => [rowKey(entry.row), entry]),
    );
    const entry = this.#allRows.get(rowKey(row));
    if (entry === undefined) return "";
    if (includePath || row.kind === "all" || row.kind === "no_category")
      return this.#rowName(entry);
    return entry.name;
  }

  #zoneName(zoneId: string | null): string {
    return zoneId === null
      ? t("routing.every_zone")
      : (this.model!.zones.find((zone) => zone.id === zoneId)?.name ?? zoneId);
  }

  #source(address: CellAddress, selected: SelectedCell): string {
    const decidedBy = selected.decidedBy;
    if (decidedBy?.kind !== "cell") return t("routing.editor_reason_default");
    const row = this.#rowNameOf(decidedBy.address.row);
    if (rowKey(decidedBy.address.row) === rowKey(address.row))
      return format("routing.editor_reason_every", { row });
    return decidedBy.address.zoneId === null
      ? format("routing.editor_reason_category", { row })
      : format("routing.editor_reason_category_zone", {
          row,
          zone: this.#zoneName(decidedBy.address.zoneId),
        });
  }

  #rowProducts: { model: RoutingView; row: string; ids: string[] } | null = null;

  /** One array per model and row, so the open editor's memo of the row's periods holds. */
  #rowProductIds(row: RoutingRow): string[] {
    const model = this.model!;
    const key = rowKey(row);
    const memo = this.#rowProducts;
    if (memo?.model === model && memo.row === key) return memo.ids;
    const ids = this.#productsOfRow(row);
    this.#rowProducts = { model, row: key, ids };
    return ids;
  }

  /** The active products the row covers: a category's are those of its whole subtree. */
  #productsOfRow(row: RoutingRow): string[] {
    const products = this.model!.products;
    if (row.kind === "all") return products.map((product) => product.id);
    if (row.kind === "product") return [row.productId];
    if (row.kind === "no_category") {
      return products
        .filter(({ categoryId }) => categoryId === null || !this.#categories.has(categoryId))
        .map((product) => product.id);
    }
    const children = new Map<string, string[]>();
    for (const category of this.#categories.values()) {
      if (category.parentId === null) continue;
      const list = children.get(category.parentId);
      if (list === undefined) children.set(category.parentId, [category.id]);
      else list.push(category.id);
    }
    const within = new Set([row.categoryId]);
    for (const id of within) for (const child of children.get(id) ?? []) within.add(child);
    return products
      .filter(({ categoryId }) => categoryId !== null && within.has(categoryId))
      .map((product) => product.id);
  }

  #editorCell(address: CellAddress): RoutingCellEditorCell {
    const name = this.#rowNameOf(address.row);
    const row =
      address.row.kind === "product" ? format("routing.editor_product", { row: name }) : name;
    const zone = this.#zoneName(address.zoneId);
    const label = format("routing.cell_place", { row: this.#rowNameOf(address.row, true), zone });
    if (sameAddress(address, DEFAULT_ROUTE_ADDRESS))
      return { address, label, target: this.#defaultTarget() };

    const own = this.#cells.get(cellKey(address));
    const selected = this.#inherited(address.row, address.zoneId);
    const deciding =
      selected.decidedBy?.kind === "cell"
        ? this.#cells.get(cellKey(selected.decidedBy.address))
        : undefined;
    const target = own?.target ?? selected.target;
    const disabled = this.#disabledStationId(target);
    const disabledFallback = this.#disabledStationId(selected.target);
    const receiver =
      disabledFallback === undefined ? selected.target : this.#replacementFor(disabledFallback);
    const fallback =
      receiver === null
        ? { station: null }
        : {
            station: this.#targetText(receiver),
            reason:
              disabledFallback === undefined
                ? this.#source(address, selected)
                : format("routing.editor_reason_disabled", {
                    station: this.#station(disabledFallback)?.name ?? disabledFallback,
                  }),
          };

    return {
      address,
      label,
      place: format(address.zoneId === null ? "routing.editor_every" : "routing.editor_zone", {
        row,
        zone,
      }),
      target,
      periods: own === undefined ? (deciding?.periods ?? []) : own.periods,
      inherited: own === undefined,
      fallback,
      ...(disabled === undefined ? {} : { disabledNotice: this.#disabledNotice(disabled) }),
    };
  }

  #refusalFor(address: CellAddress) {
    const refusal = this.refusal;
    return refusal?.code !== undefined && sameAddress(refusal.address, address)
      ? (refusal as RoutingRefusal & { code: string })
      : undefined;
  }

  #save(address: CellAddress, { target, periods }: RoutingCellSave): void {
    const stored = this.#cells.get(cellKey(address))?.periods ?? [];
    this.#emit<RoutingCellChange>(
      "routing-cell-change",
      periods.length > 0 || stored.length > 0 ? { address, target, periods } : { address, target },
    );
  }

  #editorDialog() {
    const address = this.editing;
    if (address === null) return nothing;
    const model = this.model!;
    const pending = this.pending;
    const zoneDepartmentId =
      address.zoneId === null
        ? null
        : (model.zones.find((zone) => zone.id === address.zoneId)?.departmentId ?? null);
    return html`<routing-cell-editor
      .open=${true}
      .busy=${pending !== null && sameAddress(pending.address, address)}
      .cell=${this.#editorCell(address)}
      .periods=${model.periods}
      .stations=${model.stations}
      .rowProductIds=${this.#rowProductIds(address.row)}
      .zoneDepartmentId=${zoneDepartmentId}
      .zoneWithoutDepartment=${address.zoneId !== null && zoneDepartmentId === null}
      .refusal=${this.#refusalFor(address)}
      @routing-cell-save=${(event: CustomEvent<RoutingCellSave>) => {
        event.stopPropagation();
        this.#save(address, event.detail);
      }}
      @routing-cell-clear=${(event: Event) => {
        event.stopPropagation();
        this.#emit<RoutingCellChange>("routing-cell-change", { address, target: null });
      }}
      @routing-cell-close=${(event: Event) => {
        event.stopPropagation();
        if (this.editing === address) this.editing = null;
      }}
    ></routing-cell-editor>`;
  }

  /** A closed editor hands focus back to its cell's link, when the cell is still drawn. */
  protected override updated(changed: Map<PropertyKey, unknown>): void {
    if (changed.has("model")) this.#fade.observe();
    const closed = changed.get("editing") as CellAddress | null | undefined;
    if (!changed.has("editing") || this.editing !== null || !closed) return;
    this.#emit("routing-editor-close", {});
    this.shadowRoot!.querySelector<HTMLElement>(
      `td[data-row="${rowKey(closed.row)}"][data-zone="${zoneKey(closed.zoneId)}"] .cell`,
    )?.focus();
  }

  readonly #headingSize = new ResizeObserver(([entry]) =>
    this.shadowRoot!.querySelector("slot")!.style.setProperty(
      "--wt-floating-refusal-offset",
      `calc(${(entry!.target as HTMLElement).offsetHeight}px + var(--wt-space-1))`,
    ),
  );
  readonly #observeHeading = (heading?: Element): void =>
    heading ? this.#headingSize.observe(heading) : this.#headingSize.disconnect();

  #search(): RoutingSearch | undefined {
    const { query, searchOpen: open } = this;
    const memo = this.#searched;
    const locale = currentLocale();
    if (memo?.query === query && memo.open === open && memo.locale === locale) return memo.result;
    const result = this.#searchOf!(query, open ?? undefined);
    this.#searched = { locale, query, open, result };
    return result;
  }

  #setOpen(search: RoutingSearch | undefined, next: ReadonlySet<string>): void {
    if (search === undefined) this.expanded = next;
    else this.searchOpen = next;
  }

  #rowLabel(entry: GridRow, found: SearchRow | undefined, search: RoutingSearch | undefined) {
    if (entry.row.kind === "all" || entry.row.kind === "no_category") {
      return html`<span class="name">${this.#rowName(entry)}</span> ${
          entry.row.kind === "all"
            ? html`<span class="all-note">${t("routing.all_unrouted")}</span>`
            : nothing
        }`;
    }
    const name = html`<span class="name">${highlighted(entry.name, found?.ranges ?? [])}</span>`;
    if (entry.row.kind === "product") return name;
    const id = entry.row.categoryId;
    const open = search === undefined ? this.expanded : search.open;
    const expanded = open.has(id);
    return html`<button
      type="button"
      class="toggle"
      data-category=${id}
      aria-expanded=${expanded ? "true" : "false"}
      @click=${() => {
        this.#setOpen(
          search,
          expanded ? collapseCategory(this.model!, open, id) : expandCategory(open, id),
        );
      }}
    >
      <span class="arrow" aria-hidden="true"
        ><wt-icon name="chevron-down" size="sm"></wt-icon
      ></span>
      ${name}
    </button>`;
  }

  #row(
    { entry, found }: { entry: GridRow; found?: SearchRow },
    zones: readonly Zone[],
    search: RoutingSearch | undefined,
  ) {
    const heading = entry.row.kind === "no_category";
    let every: RouteTarget | null = null;
    return html`<tr class=${heading ? "heading" : ""}>
      <th
        scope=${heading ? "rowgroup" : "row"}
        style=${styleMap({ "--routing-depth": String(entry.path.length) })}
      >
        <span class=${found?.parent ? "label parent" : "label"}
          >${this.#rowLabel(entry, found, search)}</span
        >
      </th>
      ${repeat(
        zones,
        (zone) => zoneKey(zone.id),
        (zone) => {
          const { saved, colour, content } =
            entry.row.kind === "all" && zone.id === null
              ? this.#defaultCell()
              : this.#cell(entry, zone, every);
          if (zone.id === null) every = saved;
          return html`<td
            data-row=${rowKey(entry.row)}
            data-zone=${zoneKey(zone.id)}
            data-station-colour=${colour ?? nothing}
            @keydown=${pressLinkOnSpace}
          >
            ${content}
          </td>`;
        },
      )}
    </tr>`;
  }

  #rows(
    rows: readonly { entry: GridRow; found?: SearchRow }[],
    zones: readonly Zone[],
    search: RoutingSearch | undefined,
  ) {
    return repeat(
      rows,
      ({ entry }) => rowKey(entry.row),
      (row) => this.#row(row, zones, search),
    );
  }

  #key(model: RoutingModel) {
    if (this.#used?.model !== model) {
      const stations = usedStations(model).filter((station) => isStationColour(station.colour));
      this.#used = { model, stations };
    }
    const { stations } = this.#used;
    if (stations.length === 0) return nothing;
    return html`<div class="legend">
      <ul class="key" aria-label=${t("routing.colour_key")}>
        ${stations.map(
          (station) =>
            html`<li>
              <span class="swatch" aria-hidden="true" data-station-colour=${station.colour}></span
              >${station.name}
            </li>`,
        )}
      </ul>
      <p class="key-note"><strong>${t("routing.key_bold")}</strong>${t("routing.key_note")}</p>
    </div>`;
  }

  #periodField(model: RoutingModel) {
    const locale = currentLocale();
    if (this.#periodOptions?.model !== model || this.#periodOptions.locale !== locale) {
      const periods = offeredPeriods(model);
      const grouped = new Set(periods.map(({ departmentId }) => departmentId)).size > 1;
      const options: ComboboxOption[] =
        periods.length === 0
          ? []
          : [
              { value: "", label: t("routing.all_periods") },
              ...periods.map(({ id, name, departmentName }) =>
                grouped
                  ? { value: id, label: name, group: departmentName }
                  : { value: id, label: name },
              ),
            ];
      this.#periodOptions = { model, locale, options };
    }
    const { options } = this.#periodOptions;
    if (options.length === 0) return nothing;
    return html`<wt-combobox
      name="period"
      label=${t("routing.period")}
      search="auto"
      show-empty-option
      .options=${options}
      .value=${this.period ?? ""}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        this.period = event.detail.value === "" ? null : event.detail.value;
        this.#emit("wt-filter-change", { filters: { period: event.detail.value } });
      }}
    ></wt-combobox>`;
  }

  override render() {
    const model = this.model;
    if (model === null) return nothing;
    const search = this.#search();
    const rows: readonly { entry: GridRow; found?: SearchRow }[] =
      search === undefined
        ? visibleRoutingRows(model, this.expanded).map((entry) => ({ entry }))
        : search.rows.map((found) => ({ entry: found.entry, found }));
    const zones: Zone[] = [{ id: null, name: t("routing.every_zone") }, ...model.zones];
    const heading = rows.findIndex(({ entry }) => entry.row.kind === "no_category");
    const tree = heading < 0 ? rows : rows.slice(0, heading);
    const uncategorised = heading < 0 ? [] : rows.slice(heading);
    return html`<div class="toolbar">
        <wt-input
          type="search"
          variant="outlined"
          clear-label=${t("routing.clear_search")}
          name="search"
          hide-label
          autocomplete="off"
          label=${t("routing.search")}
          placeholder=${t("routing.search")}
          .value=${this.query}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            this.query = event.detail.value;
            this.searchOpen = null;
            this.#emit("wt-search-change", { value: this.query });
          }}
        ></wt-input
        >${this.#periodField(model)}
      </div>
      <span class="count" role="status"
        >${search === undefined ? "" : matchCount(search.count)}</span
      >
      ${this.#key(model)}
      <slot name="row-refusal"></slot>
      <div
        class="scroll"
        data-test="grid-scroll"
        role="region"
        aria-label=${t("routing.grid_scroll")}
        tabindex="0"
        @scroll=${() => this.#fade.refresh()}
      >
        <table
          class="layout"
          aria-label=${t("routing.grid")}
          style=${styleMap({ "--routing-zones": String(zones.length) })}
        >
          <thead ${ref(this.#observeHeading)}>
            <tr>
              <th scope="col">
                <span class="long-heading">${t("routing.row_heading")}</span>
                <span class="short-heading">${t("routing.row_heading_short")}</span>
              </th>
              ${repeat(
                zones,
                (zone) => zoneKey(zone.id),
                (zone) => html`<th scope="col">${zone.name}</th>`,
              )}
            </tr>
          </thead>
          <tbody>
            ${this.#rows(tree, zones, search)}
          </tbody>
          ${
            heading < 0
              ? nothing
              : html`<tbody>
                  ${this.#rows(uncategorised, zones, search)}
                </tbody>`
          }
        </table>
      </div>
      <wt-form-actions
        .error=${this.refusal === null ? "" : this.#refusalText(this.refusal)}
      ></wt-form-actions>
      ${this.#editorDialog()}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "venue-routing-grid": RoutingGrid;
  }
}
