import { clockAt } from "@waitron/venue-service/service-range";
import { formatTimeRange } from "@waitron/shared";
import { LitElement, html, nothing, type PropertyValues } from "lit";
import { customElement, property } from "lit/decorators.js";
import { ifDefined } from "lit/directives/if-defined.js";
import { styleMap } from "lit/directives/style-map.js";
import { currentLocale } from "@waitron/dashboard-kit";
import { preventTouchContextMenu } from "@waitron/ui";
import {
  ColumnStroke,
  OverflowFade,
  columnTimeRuler,
  hourLines,
  isDeleteKey,
  paintGridStyles,
  periodColourStyles,
  timeRuler,
  type Stretch,
} from "@waitron/venue-service/painter";
import {
  MAX_BLOCK_MINUTES,
  addBlock,
  initialHours,
  copyBlocks,
  deleteBlock,
  drawnSpan,
  laneLayout,
  resizeBlock,
  resizeSpan,
  sameBlock,
  sameBlocks,
} from "../block-model.js";
import { type StaffingBlock } from "../slots.js";
import type { StaffRole, StaffingGuideRange } from "../staffing-types.js";
import { roleInitials } from "./role-initials.js";
import { formatStaffingBlock } from "./format.js";
import { staffingGridStyles } from "./staffing-grid-styles.js";
import { dayHeading, staffingActions } from "./staffing-day.js";
import { t } from "./strings.js";

export interface StaffingColumn {
  key: string;
  label: string;
  cutover?: string;
}
export interface StaffingChange {
  key: string;
  /** null: the day follows the season. */
  blocks: StaffingBlock[] | null;
}

const DAY = 1440;

@customElement("staffing-grid")
export class StaffingGrid extends LitElement {
  static override styles = [periodColourStyles, paintGridStyles, staffingGridStyles];

  @property({ attribute: false }) editBlock?: (
    column: StaffingColumn,
    block: number | StaffingBlock,
  ) => void;
  /** Kept stable between renders: the copy chooser reads them while it is open. */
  @property({ attribute: false }) columns: readonly StaffingColumn[] = [];
  /** A null day follows the season. */
  @property({ attribute: false }) days: ReadonlyMap<string, readonly StaffingBlock[] | null> =
    new Map();
  @property({ attribute: false }) seasonBlocks: ReadonlyMap<string, readonly StaffingBlock[]> =
    new Map();
  /** Drawn faintly behind each column's blocks. */
  @property({ attribute: false }) guides: ReadonlyMap<string, readonly StaffingGuideRange[]> =
    new Map();
  @property() guideKind: "department" | "station" = "department";
  @property({ attribute: false }) guideDepartmentIds: readonly string[] = [];
  @property({ attribute: false }) staffRoles: readonly StaffRole[] = [];
  /** The staff role a drag adds; with none, a drag adds nothing. */
  @property({ attribute: false }) chosen: string | undefined = undefined;
  /** How many people a drag's block needs, passed on as given: the grid does not bound it. */
  @property({ type: Number }) headcount = 1;
  @property() cutover = "06:00";
  /** Shows the days only: nothing paints, and no block or day offers a menu. */
  @property({ type: Boolean }) readOnly = false;
  /** What the days belong to. When it changes, a stroke, menu or chooser begun on the old days
   *  is dropped, or its release would land on the new ones. */
  @property() target = "";
  /** A refused save's message per column key: the heading is marked and the day described by it. */
  @property({ attribute: false }) columnErrors: ReadonlyMap<string, string> = new Map();
  /** Adds "Follow the season" to each column's ⋮. */
  @property({ type: Boolean }) followable = false;

  /** The block edge the current stroke moves, and the block as the stroke found it, else null for
   *  a stroke that adds. A refresh that puts another block at its index ends the stroke. */
  #resizing: {
    key: string;
    index: number;
    block: StaffingBlock;
    edge: "start" | "end";
    anchor: number;
  } | null = null;
  readonly #fade = new OverflowFade(this);
  readonly #guideResize = new ResizeObserver(() => this.#hideCoveredGuideLabels());
  readonly #stroke = new ColumnStroke(this, {
    includeChangeover: () => false,
    opensHours: () => !!this.editBlock,
    cutover: (key) => this.#cutover(key),
    canStart: () => !this.readOnly,
    canRelease: () => !this.readOnly && (this.#resizing !== null || this.chosen !== undefined),
    released: (stretch) => this.#released(stretch),
  });
  readonly #actions = staffingActions(
    this,
    () => this.columns,
    () => this.days,
    (key, blocks) => this.#emit(key, blocks),
  );

  #droppedClick = false;
  #awaitingRelease: AbortController | null = null;

  /** Ends the stroke under way without keeping it. One that had stretched swallows the click its
   *  release ends with, as a kept stroke's does, so letting go over a block opens no window. */
  #dropStroke(): void {
    if (this.#stroke.preview !== null) {
      this.#stopAwaitingRelease();
      const awaiting = new AbortController();
      this.#awaitingRelease = awaiting;
      const done = (event: Event) => {
        this.#stopAwaitingRelease();
        if (event.type !== "pointerup") return;
        this.#droppedClick = true;
        setTimeout(() => {
          this.#droppedClick = false;
        });
      };
      for (const type of ["pointerup", "pointercancel"])
        window.addEventListener(type, done, { capture: true, signal: awaiting.signal });
    }
    this.#stroke.stop();
  }
  #stopAwaitingRelease(): void {
    this.#awaitingRelease?.abort();
    this.#awaitingRelease = null;
  }
  #takeDroppedClick(): boolean {
    const dropped = this.#droppedClick;
    this.#droppedClick = false;
    return dropped;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#guideResize.observe(this);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#guideResize.disconnect();
    this.#stopAwaitingRelease();
  }

  protected override willUpdate(changes: PropertyValues<this>): void {
    const resizing = this.#resizing;
    if (
      (changes.has("days") || changes.has("seasonBlocks")) &&
      resizing !== null &&
      !sameBlock(this.#shownBlocks(resizing.key)[resizing.index], resizing.block)
    ) {
      this.#dropStroke();
      this.#resizing = null;
    }
    if ((changes.has("readOnly") && this.readOnly) || (changes.has("target") && this.hasUpdated)) {
      this.#dropStroke();
      this.#actions.chooser.close(false);
    }
  }

  protected override updated(): void {
    this.#hideCoveredGuideLabels();
  }

  #hideCoveredGuideLabels(): void {
    for (const day of this.renderRoot.querySelectorAll(".day")) {
      const labels = day.querySelectorAll(".guide-label");
      if (labels.length === 0) continue;
      const blocks = [...day.querySelectorAll(".block")].map((block) =>
        block.getBoundingClientRect(),
      );
      const covered = [...labels].map((label) => {
        const box = label.getBoundingClientRect();
        return blocks.some(
          (block) =>
            block.left < box.right &&
            block.right > box.left &&
            block.top < box.bottom &&
            block.bottom > box.top,
        );
      });
      labels.forEach((label, index) => label.toggleAttribute("data-covered", covered[index]!));
    }
  }

  #cutover(key: string): string {
    return this.columns.find((column) => column.key === key)?.cutover ?? this.cutover;
  }

  #value(key: string): readonly StaffingBlock[] | null {
    const value = this.days.get(key);
    return value === undefined ? [] : value;
  }
  #shownBlocks(key: string): readonly StaffingBlock[] {
    // Block buttons and edits must index the same rows after trimming to whole quarters.
    return this.#value(key) ?? copyBlocks(this.seasonBlocks.get(key) ?? [], this.#cutover(key));
  }
  #emit(key: string, blocks: StaffingBlock[] | null): void {
    this.dispatchEvent(
      new CustomEvent<StaffingChange>("staffing-change", {
        detail: { key, blocks },
        bubbles: true,
        composed: true,
      }),
    );
  }
  #role(staffRoleId: string): StaffRole | undefined {
    return this.staffRoles.find(({ id }) => id === staffRoleId);
  }
  #formatBlock(block: StaffingBlock) {
    return formatStaffingBlock(block, this.#role(block.staffRoleId)?.name);
  }

  #onPointerdown(event: PointerEvent, key: string): void {
    const edge = event
      .composedPath()
      .find(
        (node): node is HTMLElement =>
          node instanceof HTMLElement && node.classList.contains("edge"),
      );
    const block = this.#shownBlocks(key)[Number(edge?.dataset.index)];
    if (edge === undefined || block === undefined) {
      if (this.chosen !== undefined && this.#stroke.start(event, key)) this.#resizing = null;
      return;
    }
    const side = edge.dataset.edge === "start" ? "start" : "end";
    const { start, end } = resizeSpan(block, this.#cutover(key));
    const [anchor, held] = side === "start" ? [end, start] : [start, end];
    if (this.#stroke.start(event, key, anchor, held))
      this.#resizing = { key, index: Number(edge.dataset.index), block, edge: side, anchor };
  }
  /** The blocks a stretch leaves in its column. */
  #stretched(stretch: Stretch): StaffingBlock[] | null {
    const day = this.#shownBlocks(stretch.key);
    const resizing = this.#resizing;
    const cutover = this.#cutover(stretch.key);
    if (resizing !== null) {
      if (!sameBlock(day[resizing.index], resizing.block)) return null;
      const moved = stretch.start === resizing.anchor ? stretch.end : stretch.start;
      return resizeBlock(day, resizing.index, resizing.edge, clockAt(moved, cutover), cutover);
    }
    return addBlock(day, {
      staffRoleId: this.chosen!,
      headcount: this.headcount,
      startsAt: clockAt(stretch.start, cutover),
      endsAt: clockAt(Math.min(stretch.end, stretch.start + MAX_BLOCK_MINUTES), cutover),
    });
  }
  #released(stretch: Stretch): void {
    const blocks = this.#stretched(stretch);
    this.#resizing = null;
    if (blocks !== null && !sameBlocks(blocks, this.#shownBlocks(stretch.key)))
      this.#emit(stretch.key, blocks);
  }

  #add(column: StaffingColumn, minute?: number) {
    if (this.readOnly) return;
    this.editBlock?.(column, {
      staffRoleId: this.chosen ?? "",
      headcount: this.headcount,
      ...initialHours(this.#cutover(column.key), this.guides.get(column.key) ?? [], minute),
    });
  }

  #select(column: StaffingColumn, index: number): void {
    if (this.#stroke.takeDraggedClick() || this.#takeDroppedClick()) return;
    this.editBlock?.(column, index);
  }
  async focusAfter(key: string, index: number): Promise<void> {
    await this.updateComplete;
    const column = this.renderRoot.querySelector<HTMLElement>(`.day[data-column="${key}"]`);
    (column?.querySelector<HTMLElement>(`button.block[data-index="${index}"]`) ?? column)?.focus();
  }
  #deleteAt(key: string, index: number): void {
    const day = deleteBlock(this.#shownBlocks(key), index);
    this.#emit(key, day);
    void this.focusAfter(key, Math.min(index, day.length - 1));
  }
  #onBlockKeydown(event: KeyboardEvent, key: string, index: number): void {
    if (!isDeleteKey(event)) return;
    event.preventDefault();
    this.#deleteAt(key, index);
  }

  #position(start: number, end: number, lane = 0, lanes = 1) {
    return styleMap({
      top: `${(start / DAY) * 100}%`,
      height: `${((end - start) / DAY) * 100}%`,
      "--lane": String(lane),
      "--lanes": String(lanes),
    });
  }
  #drawn(block: StaffingBlock) {
    return [
      roleInitials(this.#role(block.staffRoleId)?.name ?? ""),
      `×${block.headcount}`,
      block.startsAt,
      block.endsAt,
    ] as const;
  }
  #content(block: StaffingBlock) {
    const [initials, headcount, startsAt, endsAt] = this.#drawn(block);
    // The line breaks between spans draw nothing inside the flex block, but read as word breaks.
    return html`<span class="text name">${initials}</span>
      <span class="text">${headcount}</span>
      <span class="block-times">
        <span class="text">${startsAt}</span>
        <span class="text">${endsAt}</span>
      </span>`;
  }
  #block(
    column: StaffingColumn,
    block: StaffingBlock,
    index: number,
    place: { lane: number; lanes: number },
    inherited: boolean,
    cutover: string,
  ) {
    const { start, end } = drawnSpan(block, cutover);
    const style = this.#position(start, end, place.lane, place.lanes);
    const colour = this.#role(block.staffRoleId)?.colour;
    const title = `${column.label}, ${this.#formatBlock(block).spokenText}`;
    // The name ends with the drawn text as one run, so a spoken command naming it matches (WCAG 2.5.3).
    const label = `${title}: ${this.#drawn(block).filter(Boolean).join(" ")}`;
    if (this.readOnly)
      return html`<div
        class=${inherited ? "block inherited" : "block"}
        role="img"
        aria-label=${label}
        title=${title}
        data-index=${index}
        data-colour=${colour ?? nothing}
        style=${style}
      >
        ${this.#content(block)}
      </div>`;
    return html`<button
      type="button"
      class=${inherited ? "block inherited" : "block"}
      data-index=${index}
      data-colour=${colour ?? nothing}
      aria-label=${label}
      title=${title}
      aria-haspopup="dialog"
      data-resizable
      ?data-short=${end - start < 4 * 60}
      style=${style}
      @click=${() => this.#select(column, index)}
      @keydown=${(event: KeyboardEvent) => this.#onBlockKeydown(event, column.key, index)}
    >
      ${this.#content(block)}
      <span class="edge" data-edge="start" data-index=${index} aria-hidden="true"></span>
      <span class="edge" data-edge="end" data-index=${index} aria-hidden="true"></span>
    </button>`;
  }
  #guideDepartments(): readonly string[] {
    const present = new Set(
      [...this.guides.values()].flatMap((ranges) => ranges.map((range) => range.departmentId)),
    );
    return [...new Set([...this.guideDepartmentIds, ...present])].filter((id) => present.has(id));
  }
  #guideSummary(key: string): string {
    const ranges = this.guides.get(key) ?? [];
    return ranges.length
      ? ranges
          .map((range) =>
            [
              this.guideKind === "station" ? range.departmentName : "",
              range.periodName,
              formatTimeRange(range.startsAt, range.endsAt),
            ]
              .filter(Boolean)
              .join(" "),
          )
          .join("; ")
      : t(this.guideKind === "station" ? "staffing.grid.no_orders" : "staffing.grid.closed");
  }
  #guide(range: StaffingGuideRange, departments: readonly string[], cutover: string) {
    const { start, end } = drawnSpan(range, cutover);
    const lanes = this.guideKind === "station" ? Math.max(1, departments.length) : 1;
    const lane = this.guideKind === "station" ? departments.indexOf(range.departmentId) : 0;
    return html`<div
      class="guide"
      aria-hidden="true"
      data-colour=${range.periodColour}
      style=${styleMap({ top: `${(start / DAY) * 100}%`, height: `${((end - start) / DAY) * 100}%`, "inset-inline-start": `${(lane / lanes) * 100}%`, width: `${100 / lanes}%` })}
    >
      ${this.guideKind === "station" ? html`<span class="guide-label guide-department">${range.departmentName}</span>` : nothing}
      <span class="guide-label"
        >${range.periodName} ${formatTimeRange(range.startsAt, range.endsAt)}</span
      >
    </div>`;
  }
  #preview(column: StaffingColumn, cutover: string) {
    const stretch = this.#stroke.preview;
    if (stretch === null || stretch.key !== column.key) return nothing;
    const blocks = this.#stretched(stretch);
    const block = blocks?.[this.#resizing?.index ?? blocks.length - 1];
    if (block === undefined) return nothing;
    const { start, end } = drawnSpan(block, cutover);
    return html`<div
      class="preview"
      data-colour=${this.#role(block.staffRoleId)?.colour ?? nothing}
      style=${this.#position(start, end)}
    >
      ${this.#formatBlock(block).text}
    </div>`;
  }
  override render() {
    const guideDepartments = this.#guideDepartments();
    const firstStart = this.columns[0]?.cutover ?? this.cutover;
    const perDate = this.columns.some(({ cutover }) => (cutover ?? this.cutover) !== firstStart);
    const days = this.columns.map((column) => {
      const day = this.#shownBlocks(column.key);
      const cutover = column.cutover ?? this.cutover;
      return {
        column,
        day,
        cutover,
        lanes: laneLayout(day, cutover, this.staffRoles, currentLocale()),
      };
    });
    const widths = days.map(({ lanes }) => {
      // Keep fractional grid rounding from taking a lane below the touch target after the border.
      const laneWidth = `var(--wt-tap-min) * ${lanes[0]?.lanes ?? 1} + 2px`;
      const width = `max(var(--wt-space-6) * 4, ${laneWidth})`;
      return perDate ? `calc(${width} + var(--times-width))` : width;
    });
    const minWidth = [perDate ? "0px" : "var(--times-width)", ...widths].join(" + ");
    // With no button inside, a read-only grid's scrolling region takes the focus itself.
    return html`<div
        class=${perDate ? "scroll per-date" : "scroll"}
        role="region"
        aria-label=${t("staffing.grid.label")}
        tabindex=${ifDefined(this.readOnly ? "0" : undefined)}
        @scroll=${() => this.#fade.refresh()}
      >
        <div
          class="layout"
          style=${styleMap({
            "--column-tracks": widths.map((width) => `minmax(${width}, 1fr)`).join(" "),
            "--staffing-min-width": `calc(${minWidth})`,
          })}
        >
          ${perDate ? nothing : html`<div class="heading corner"></div>`}
          ${this.columns.map(
            (column) =>
              html`<div
                class="heading"
                data-column=${column.key}
                ?data-error=${this.columnErrors.has(column.key)}
              >
                <span>
                  ${dayHeading(column.label)}
                  ${
                    this.#value(column.key) === null
                      ? html`<span class="follows" id=${`follows-${column.key}`}
                          >${t("staffing.grid.follows_season")}</span
                        >`
                      : nothing
                  } </span
                >${
                  this.columnErrors.has(column.key)
                    ? html`<span
                        part="column-error"
                        class="column-error"
                        id=${`column-error-${column.key}`}
                        >${this.columnErrors.get(column.key)}</span
                      >`
                    : nothing
                }${this.readOnly ? nothing : this.#actions.menu(column, this.followable)}
              </div>`,
          )}
          ${perDate ? nothing : timeRuler(firstStart)}
          ${days.map(({ column, day, cutover, lanes }) => {
            const inherited = this.#value(column.key) === null;
            const body = html`<div
              class="day"
              role="group"
              aria-label=${column.label}
              aria-describedby=${[
                this.columnErrors.has(column.key) ? `column-error-${column.key}` : "",
                inherited ? `follows-${column.key}` : "",
                `guide-description-${column.key}`,
              ]
                .filter(Boolean)
                .join(" ")}
              data-column=${column.key}
              tabindex=${this.readOnly || !this.editBlock ? "-1" : "0"}
              @contextmenu=${this.editBlock && !this.readOnly ? preventTouchContextMenu : nothing}
              @lostpointercapture=${this.#stroke.abort}
              @pointerdown=${(event: PointerEvent) => this.#onPointerdown(event, column.key)}
              @keydown=${(event: KeyboardEvent) => {
                this.#stroke.forgetDrag();
                if (
                  event.key !== "Enter" ||
                  event.target !== event.currentTarget ||
                  event.defaultPrevented ||
                  event.altKey ||
                  event.ctrlKey ||
                  event.metaKey ||
                  event.isComposing ||
                  this.readOnly ||
                  !this.editBlock
                )
                  return;
                event.preventDefault();
                this.#add(column);
              }}
              @click=${(event: MouseEvent) => {
                if (
                  (event.target as Element).closest("button") ||
                  this.#stroke.takeDraggedClick() ||
                  this.#takeDroppedClick()
                )
                  return;
                const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
                this.#add(column, ((event.clientY - box.top) / box.height) * DAY);
              }}
            >
              ${hourLines(cutover)}
              <span hidden id=${`guide-description-${column.key}`}
                >${this.#guideSummary(column.key)}</span
              >
              ${(this.guides.get(column.key) ?? []).map((range) => this.#guide(range, guideDepartments, cutover))}
              ${!this.guides.get(column.key)?.length ? html`<span class="guide-empty">${this.#guideSummary(column.key)}</span>` : nothing}
              ${day.map((block, index) => this.#block(column, block, index, lanes[index]!, inherited, cutover))}
              ${this.#preview(column, cutover)}
            </div>`;
            return perDate
              ? html`<div class="dated-column">${columnTimeRuler(cutover)}${body}</div>`
              : body;
          })}
        </div>
      </div>
      ${this.#actions.chooser.render()}`;
  }
}

declare global {
  interface HTMLElementEventMap {
    "staffing-change": CustomEvent<StaffingChange>;
  }
  interface HTMLElementTagNameMap {
    "staffing-grid": StaffingGrid;
  }
}
