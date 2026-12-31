import { preventTouchContextMenu } from "@waitron/ui";
import { formatTimeRange } from "@waitron/shared";
import { showAnchoredPopup } from "@waitron/ui/src/popup-helpers.js";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { ifDefined } from "lit/directives/if-defined.js";
import { styleMap } from "lit/directives/style-map.js";
import "@waitron/ui/src/components/wt-button.js";
import { inheritedHours, reopenClosure } from "./special-day-hours.js";
import { t } from "./strings.js";
import { AddHours, addHoursStyles, quarterSteps } from "./paint-grid-add-hours.js";
import { closedHatch, periodColourStyles } from "./period-colour-styles.js";
import {
  ColumnStroke,
  CopyChooser,
  OverflowFade,
  columnMenu,
  columnTimeRuler,
  hourLines,
  isDeleteKey,
  paintGridStyles,
  timeRuler,
} from "./paint-grid-parts.js";
import { clockAt, stepSpan } from "../day-paint.js";
import type { CalendarColour } from "../hours-types.js";
import {
  changeBlockPeriod,
  copyDay,
  deleteBlock,
  paintStretch,
  samePaint,
  type Paint,
} from "../paint-model.js";

export interface PaintColumn {
  key: string;
  label: string;
  cutover?: string;
}
export interface PaintPeriod {
  id: string;
  name: string;
  colour: CalendarColour;
}
export interface PaintChange {
  key: string;
  day: Paint[];
  clear?: boolean;
}

const DAY = 1440;

@customElement("paint-grid")
export class PaintGrid extends LitElement {
  static override styles = [
    periodColourStyles,
    paintGridStyles,
    addHoursStyles,
    css`
      .scroll {
        scroll-padding-inline: calc(var(--fade-from) + var(--fade-start)) var(--fade-end);
      }
      .day[data-hold] {
        touch-action: auto;
      }
      .day:focus-visible {
        outline: none;
      }
      .day:is(:focus-visible, [data-adding])::after {
        content: "";
        position: absolute;
        inset: 0;
        z-index: 1;
        pointer-events: none;
        outline: var(--wt-focus-ring);
        outline-offset: calc(-2 * var(--wt-focus-offset));
      }
      .day[data-adding]::after {
        outline: var(--wt-state-outline);
      }
      .block,
      .all-closed,
      .preview {
        position: absolute;
        inset-inline: var(--wt-space-1);
        box-sizing: border-box;
        border: 0;
        border-radius: var(--wt-radius-sm);
        padding: 0 var(--wt-space-1);
        text-align: start;
        font: inherit;
        font-size: var(--wt-font-size-sm);
        overflow: hidden;
      }
      button.block {
        display: flex;
        flex-wrap: wrap;
        align-content: flex-start;
        column-gap: var(--wt-space-1);
        cursor: pointer;
      }
      button.block:focus-visible,
      button.block[aria-expanded="true"] {
        outline: var(--wt-focus-ring);
        outline-offset: calc(-2 * var(--wt-focus-offset));
        box-shadow: inset 0 0 0 calc(3 * var(--wt-focus-offset)) var(--wt-color-bg);
        padding-inline: calc(var(--wt-space-1) + 2 * var(--wt-focus-offset));
        padding-block-start: calc(3 * var(--wt-focus-offset));
        z-index: 2;
      }
      button.block[aria-expanded="true"] {
        outline: var(--wt-state-outline);
      }
      button.block[data-resizable]:hover {
        padding-block-start: calc(var(--wt-space-2) - var(--wt-field-line-width-active));
      }
      .block span {
        font-weight: var(--wt-font-weight-bold);
      }
      .block[data-colour] {
        color: var(--period-on-fill);
      }
      .closed,
      .all-closed {
        --period-fill: ${closedHatch};
        color: var(--wt-color-text);
        border: 1px solid var(--wt-color-border);
      }
      .block,
      .all-closed {
        background: var(--period-fill);
      }
      .all-closed {
        inset-block: 0;
        padding-block: var(--wt-space-1);
      }
      .all-closed.behind {
        pointer-events: none;
      }
      .underlay {
        isolation: isolate;
        background: transparent;
        pointer-events: none;
      }
      /* Its own background: the faded fill under it would leave any text colour unreadable on some palette colour. */
      button.underlay {
        pointer-events: auto;
      }
      .underlay > span:not([data-edge]) {
        border-radius: var(--wt-radius-sm);
        padding-inline: var(--wt-space-1);
        background: var(--wt-color-bg);
        color: var(--wt-color-text);
        font-weight: var(--wt-font-weight-normal);
      }
      .underlay b {
        font-weight: var(--wt-font-weight-bold);
      }
      .underlay .when {
        font-weight: var(--wt-font-weight-normal);
        white-space: nowrap;
      }
      .underlay::before {
        content: "";
        position: absolute;
        inset: 0;
        z-index: -1;
        background: var(--period-fill);
        opacity: var(--wt-opacity-disabled);
      }
      :host([opening-hours-behind]) .all-closed.behind {
        text-align: end;
        color: var(--wt-color-text-muted);
        border: 0;
        background: transparent;
      }
      :host([opening-hours-behind]) .underlay:not([data-index])::before {
        opacity: calc(var(--wt-opacity-disabled) / 4);
      }
      :host([opening-hours-behind]) .underlay:not([data-index]) > span {
        background: transparent;
      }
      .preview {
        border: 2px dashed var(--wt-color-text);
        background: var(--wt-color-surface);
        color: var(--wt-color-text);
        pointer-events: none;
        z-index: 3;
      }
      .preview[data-colour] {
        background: var(--period-fill);
      }
      .preview span {
        display: block;
      }
    `,
  ];

  @property({ attribute: false }) columns: readonly PaintColumn[] = [];
  @property({ attribute: false }) days: ReadonlyMap<string, readonly Paint[]> = new Map();
  @property({ attribute: false }) underlay: ReadonlyMap<string, readonly Paint[]> = new Map();
  @property({ attribute: false }) periods: readonly PaintPeriod[] = [];
  /** The paint chip: a period id, `null` for Closed, `undefined` for nothing chosen. */
  @property({ attribute: false }) chosen: string | null | undefined = undefined;
  @property({ attribute: false }) following: ReadonlySet<string> = new Set();
  @property({ attribute: false }) restoreSeason?: (key: string) => void;
  @property() emptyLabel?: string;
  @property({ attribute: false }) blockDetail?: (
    paint: Paint,
    cutover: string,
    day: readonly Paint[],
  ) => string;
  @property({ type: Boolean }) quartersOnly = false;
  @property() cutover = "06:00";
  @property({ attribute: false }) copyRefusal?: (
    paint: readonly Paint[],
    destination: PaintColumn,
  ) => string | undefined;
  @property({ type: Boolean }) followSeason = false;
  @property({ type: Boolean }) closedErases = true;
  /** A refused save's message per column key: the heading is marked and the day described by it. */
  @property({ attribute: false }) columnErrors: ReadonlyMap<string, string> = new Map();
  /** What a selected block may change to; every period and Closed when unset. */
  @property({ attribute: false }) paintable: readonly (string | null)[] | undefined = undefined;
  /** Columns drawn closed all day, hiding their underlay and paint, which stay in `days`; nothing
   *  paints there. */
  @property({ attribute: false }) closedAllDay: ReadonlySet<string> = new Set();
  /** Per column, a label for a full-day Closed block drawn BEHIND the column's paint, as the
   *  underlay is: unlike `closedAllDay`, the column's paint stays drawn on top and strokes still run
   *  without changing their stored times. */
  @property({ attribute: false }) closedBehind: ReadonlyMap<string, string> = new Map();
  /** Shows the week only: nothing paints, and no block or day offers a menu. */
  @property({ type: Boolean }) readOnly = false;
  /** What the days belong to. When it changes, a stroke, menu or chooser begun on the old days
   *  is dropped, or its release would land on the new ones. */
  @property() target = "";

  @state() private selected: { key: string; startsAt: string } | null = null;
  @property({ attribute: false }) changeHours?: (
    key: string,
    startsAt: string,
    addition?: Paint,
    existing?: Paint,
  ) => void;
  @query(".menu") private menu!: HTMLElement;
  readonly #fade = new OverflowFade(this);
  #resizing?: Paint;
  #strokePeriod() {
    return this.#resizing ? this.#resizing.periodId : this.chosen;
  }
  #startStroke(event: PointerEvent, key: string) {
    const target = event.target as HTMLElement;
    const edge = target.dataset.edge;
    if (!edge || event.pointerType === "touch") {
      if (this.#stroke.start(event, key)) this.#resizing = undefined;
      return;
    }
    const block = this.#editable(key)[Number(target.closest("button")!.dataset.index)]!;
    const [start, end] = stepSpan(block, this.#cutover(key));
    const [anchor, held] = edge === "start" ? [end, start] : [start, end];
    if (this.#stroke.start(event, key, anchor, held)) this.#resizing = block;
  }
  readonly #stroke = new ColumnStroke(this, {
    includeChangeover: () => !this.quartersOnly,
    cutover: (key) => this.#cutover(key),
    opensHours: () => !!this.changeHours,
    canStart: (key) => !this.readOnly && this.chosen !== undefined && !this.closedAllDay.has(key),
    canRelease: () => this.chosen !== undefined,
    released: (stretch) => {
      const cutover = this.#cutover(stretch.key);
      const paint: Paint = {
        periodId: this.#strokePeriod()!,
        startsAt: clockAt(stretch.start, cutover),
        endsAt: clockAt(stretch.end, cutover),
      };
      const day = this.#day(stretch.key);
      const block = this.#resizing;
      const index = block
        ? this.#editable(stretch.key).findIndex((p) => samePaint([p], [block]))
        : -1;
      if (block && index < 0) return;
      const base = block ? this.#withoutBlock(stretch.key, index) : day;
      this.#emit(stretch.key, paintStretch(base, paint, cutover, this.closedErases));
    },
  });
  readonly #addHours = new AddHours(
    this,
    () => this.#brushes(),
    (brush) => this.#name(brush),
    (key, paint) => {
      const cutover = this.#cutover(key);
      this.#emit(key, paintStretch(this.#day(key), paint, cutover, this.closedErases));
    },
  );
  readonly #chooser = new CopyChooser(this, {
    columns: () => this.columns,
    trigger: (key) =>
      this.renderRoot.querySelector<HTMLElement>(`.heading[data-column="${key}"] wt-row-actions`),
    refusal: (from, to) => {
      for (const column of this.columns) {
        if (!to.includes(column.key)) continue;
        const refusal = this.copyRefusal?.(this.#day(from), column);
        if (refusal !== undefined) return refusal;
      }
    },
    copy: (from, to) => {
      const copied = copyDay(this.days, from, to);
      for (const key of to)
        if (!samePaint(copied.get(key)!, this.#day(key))) this.#emit(key, copied.get(key)!);
    },
  });

  override disconnectedCallback(): void {
    this.#closeMenu();
    this.#chooser.close(false);
    this.#addHours.close(false);
    super.disconnectedCallback();
  }

  protected override willUpdate(changes: PropertyValues<this>): void {
    if (changes.has("days") && this.selected !== null && this.#selectedIndex() < 0)
      this.#closeMenu();
    if ((changes.has("readOnly") && this.readOnly) || (changes.has("target") && this.hasUpdated)) {
      this.#stroke.stop();
      this.#closeMenu();
      this.#chooser.close(false);
      this.#addHours.close(false);
    }
    const adding = this.#addHours.key;
    if (adding !== undefined) {
      const day = this.columns.find(({ key }) => key === adding);
      const cutover =
        day && !this.closedAllDay.has(adding) ? (day.cutover ?? this.cutover) : undefined;
      this.#addHours.keepFor(cutover);
    }
  }

  #brushes(): readonly (string | null)[] {
    return this.paintable ?? [...this.periods.map(({ id }) => id), null];
  }

  #day(key: string): readonly Paint[] {
    return this.days.get(key) ?? [];
  }
  #inherited(key: string) {
    const season = this.underlay.get(key) ?? [];
    return this.followSeason && this.changeHours && !this.readOnly
      ? inheritedHours(season, this.#day(key), this.#cutover(key))
      : [];
  }
  #editable(key: string) {
    return [
      ...this.#day(key),
      ...this.#inherited(key).filter((p) => !this.paintable || p.periodId === null),
    ];
  }
  #selectedIndex(): number {
    const selected = this.selected;
    if (selected === null) return -1;
    return this.#day(selected.key).findIndex(({ startsAt }) => startsAt === selected.startsAt);
  }
  #emit(key: string, day: Paint[], clear = false): void {
    this.dispatchEvent(
      new CustomEvent<PaintChange>("paint-change", {
        detail: clear ? { key, day, clear } : { key, day },
        bubbles: true,
        composed: true,
      }),
    );
  }
  #name(periodId: string | null): string {
    return periodId === null
      ? (this.emptyLabel ?? t("hours.closed"))
      : (this.periods.find(({ id }) => id === periodId)?.name ?? "");
  }
  #colour(periodId: string | null): CalendarColour | undefined {
    return this.periods.find(({ id }) => id === periodId)?.colour;
  }

  #stopWatchingMenu?: () => void;

  async #select(key: string, paint: Paint, trigger: HTMLElement): Promise<void> {
    if (this.#stroke.takeDraggedClick()) return;
    if (this.changeHours) return this.changeHours(key, paint.startsAt, undefined, paint);
    this.selected = { key, startsAt: paint.startsAt };
    await this.updateComplete;
    this.#stopWatchingMenu?.();
    this.#stopWatchingMenu = showAnchoredPopup(this.menu, trigger, "side");
    this.menu.querySelector<HTMLElement>("wt-button:not([disabled])")?.focus();
  }
  #closeMenu(): void {
    this.#stopWatchingMenu?.();
    this.#stopWatchingMenu = undefined;
    if (this.menu?.matches(":popover-open")) this.menu.hidePopover();
    this.selected = null;
  }
  /** Focuses the block starting at `startsAt` once the host has redrawn, else the column. */
  async #focusAfter(key: string, startsAt: string | undefined): Promise<void> {
    await this.updateComplete;
    const column = this.#dayBody(key);
    const target =
      startsAt === undefined
        ? null
        : (column?.querySelector<HTMLElement>(`button.block[data-starts="${startsAt}"]`) ?? null);
    const next = target ?? column;
    next?.focus({ preventScroll: true });
    this.#fade.refresh();
    next?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  focusHours(key: string, startsAt?: string) {
    return this.#focusAfter(key, startsAt);
  }
  #dayBody(key: string): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>(`.day[data-column="${key}"]`);
  }
  #covering(key: string, clock: string, day = this.#editable(key)): Paint | undefined {
    const cutover = this.#cutover(key);
    const [at] = stepSpan({ startsAt: clock, endsAt: clock }, cutover);
    return day.find((paint) => {
      const [start, end] = stepSpan(paint, cutover);
      return start <= at && at < end;
    });
  }
  #onMenuKeydown(event: KeyboardEvent): void {
    const selected = this.selected;
    if (selected === null) return;
    const target = event.composedPath()[0];
    if (
      isDeleteKey(event) &&
      !(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)
    ) {
      event.preventDefault();
      this.#delete();
      return;
    }
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    this.#closeMenu();
    void this.#focusAfter(selected.key, selected.startsAt);
  }
  #cutover(key: string): string {
    return this.columns.find((column) => column.key === key)?.cutover ?? this.cutover;
  }

  #change(periodId: string | null): void {
    const selected = this.selected;
    const index = this.#selectedIndex();
    if (selected === null || index < 0) return;
    this.#closeMenu();
    const cutover = this.#cutover(selected.key);
    const day = changeBlockPeriod(
      this.#day(selected.key),
      index,
      periodId,
      cutover,
      this.closedErases,
    );
    const block = this.#day(selected.key)[index]!;
    const covering = this.#covering(selected.key, block.startsAt, day);
    this.#emit(selected.key, day);
    void this.#focusAfter(selected.key, covering?.startsAt);
  }
  #delete(): void {
    const selected = this.selected;
    const index = this.#selectedIndex();
    if (selected === null || index < 0) return;
    this.#closeMenu();
    this.#deleteAt(selected.key, index);
  }
  #withoutBlock(key: string, index: number, removing = false): Paint[] {
    const day = this.#day(key);
    const block = this.#editable(key)[index]!;
    if (!removing && this.followSeason && this.paintable && block.periodId === null)
      return reopenClosure(
        deleteBlock(day, index),
        block,
        this.underlay.get(key) ?? [],
        this.#cutover(key),
      );
    // A special department period leaves Closed behind. Removing a zone override
    // or an explicit closure instead reveals the usual hours.
    return !this.closedErases && !this.paintable && block.periodId !== null
      ? paintStretch(day, { ...block, periodId: null }, this.#cutover(key), false)
      : deleteBlock(day, index);
  }
  #deleteAt(key: string, index: number): void {
    const day = this.#withoutBlock(key, index, true);
    const joined = this.#covering(key, this.#editable(key)[index]!.startsAt, day);
    this.#emit(key, day);
    void this.#focusAfter(key, (joined ?? day[index] ?? day[index - 1])?.startsAt);
  }
  #resize(key: string, startsAt: string, later: boolean): void {
    const day = this.#editable(key);
    const index = day.findIndex((paint) => paint.startsAt === startsAt);
    const block = day[index];
    if (!block) return;
    const cutover = this.#cutover(key);
    const [start, end] = stepSpan(block, cutover);
    const steps = quarterSteps(cutover, this.quartersOnly);
    const next = later
      ? steps.find((step) => step > end)
      : steps.reverse().find((step) => step < end);
    if (next === undefined || next <= start) return;
    const stretch = { ...block, endsAt: clockAt(next, cutover) };
    const resized = paintStretch(this.#withoutBlock(key, index), stretch, cutover, false);
    this.#emit(key, resized);
    void this.#focusAfter(key, this.#covering(key, startsAt, resized)?.startsAt);
  }

  #moveFocus(key: string, arrow: string, startsAt?: string): boolean {
    if (arrow === "ArrowLeft" || arrow === "ArrowRight") {
      const index = this.columns.findIndex((column) => column.key === key);
      const neighbour = this.columns[index + (arrow === "ArrowLeft" ? -1 : 1)];
      if (!neighbour) return false;
      const block = startsAt === undefined ? undefined : this.#covering(neighbour.key, startsAt);
      void this.#focusAfter(neighbour.key, block?.startsAt);
      return true;
    }
    const cutover = this.#cutover(key);
    const ordered = this.#editable(key).sort(
      (a, b) => stepSpan(a, cutover)[0] - stepSpan(b, cutover)[0],
    );
    const current = ordered.findIndex((paint) => paint.startsAt === startsAt);
    const next = arrow === "ArrowDown" ? current + 1 : (current < 0 ? ordered.length : current) - 1;
    const block = ordered[next];
    if (!block) return false;
    void this.#focusAfter(key, block.startsAt);
    return true;
  }
  #clickDay(event: MouseEvent, column: PaintColumn) {
    if (
      !this.changeHours ||
      this.readOnly ||
      this.closedAllDay.has(column.key) ||
      (event.target as Element).closest("button") ||
      this.#stroke.takeDraggedClick()
    )
      return;
    const day = event.currentTarget as HTMLElement;
    const box = day.getBoundingClientRect();
    const minute = Math.max(0, ((event.clientY - box.top) / box.height) * DAY);
    void this.#addHours.open(column, this.#cutover(column.key), day, minute);
  }

  #onGridKeydown(event: KeyboardEvent, column: PaintColumn, startsAt?: string): void {
    this.#stroke.forgetDrag();
    if (
      this.readOnly ||
      event.composedPath()[0] !== event.currentTarget ||
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.isComposing
    )
      return;
    const { key } = column;
    if (event.key === "Enter" && startsAt === undefined && !this.closedAllDay.has(key)) {
      event.preventDefault();
      void this.#addHours.open(column, this.#cutover(key), event.currentTarget as HTMLElement);
      return;
    }
    if (startsAt !== undefined && isDeleteKey(event)) {
      const index = this.#editable(key).findIndex((paint) => paint.startsAt === startsAt);
      if (index >= 0 && (!this.paintable || index < this.#day(key).length)) {
        event.preventDefault();
        this.#closeMenu();
        this.#deleteAt(key, index);
      }
      return;
    }
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    if (event.shiftKey) {
      if (startsAt === undefined || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
      this.#resize(key, startsAt, event.key === "ArrowDown");
    } else if (!this.#moveFocus(key, event.key, startsAt)) {
      return;
    }
    event.preventDefault();
  }

  #clear(key: string): void {
    if (this.#day(key).length > 0) this.#emit(key, []);
    else if (this.following.has(key)) this.#emit(key, [], true);
  }

  #position(start: number, end: number) {
    return styleMap({ top: `${(start / DAY) * 100}%`, height: `${((end - start) / DAY) * 100}%` });
  }
  #block(column: PaintColumn, paint: Paint, index: number, cutover: string) {
    const [start, end] = stepSpan(paint, cutover);
    const name = this.#name(paint.periodId);
    const hours = formatTimeRange(paint.startsAt, paint.endsAt);
    const detail = this.blockDetail?.(paint, cutover, this.#day(column.key)) ?? hours;
    const inherited = this.following.has(column.key) || index >= this.#day(column.key).length;
    const content = inherited
      ? html`<span>↳ <b>${name}</b> <span class="when">${detail}</span></span>`
      : html`<span>${name}</span> ${detail}`;
    if (this.readOnly)
      return html`<div
        class=${inherited ? "block underlay" : paint.periodId === null ? "block closed" : "block"}
        data-index=${index}
        data-starts=${paint.startsAt}
        data-colour=${this.#colour(paint.periodId) ?? nothing}
        style=${this.#position(start, end)}
      >
        ${content}
      </div>`;
    const expanded = this.selected?.key === column.key && this.selected.startsAt === paint.startsAt;
    return html`<button
      type="button"
      class=${"block" + (paint.periodId === null ? " closed" : "") + (inherited ? " underlay" : "")}
      data-index=${index}
      data-starts=${paint.startsAt}
      data-colour=${this.#colour(paint.periodId) ?? nothing}
      tabindex="-1"
      aria-label=${`${name} ${hours}${detail && detail !== hours ? `, ${detail}` : ""}, ${column.label}`}
      ?data-resizable=${!!this.changeHours}
      aria-haspopup="dialog"
      aria-controls=${this.changeHours ? nothing : "block-menu"}
      aria-expanded=${expanded ? "true" : "false"}
      style=${this.#position(start, end)}
      @click=${(event: Event) =>
        void this.#select(column.key, paint, event.currentTarget as HTMLElement)}
      @keydown=${(event: KeyboardEvent) => this.#onGridKeydown(event, column, paint.startsAt)}
    >
      ${content}
      ${this.changeHours ? html`<span data-edge="start"></span><span data-edge="end"></span>` : nothing}
    </button>`;
  }
  #underlay(paint: Paint, cutover: string) {
    const [start, end] = stepSpan(paint, cutover);
    return html`<div
      class=${paint.periodId === null ? "block underlay closed" : "block underlay"}
      data-colour=${this.#colour(paint.periodId) ?? nothing}
      style=${this.#position(start, end)}
    >
      <span
        ><b>${this.#name(paint.periodId)}</b>
        <span class="when">${formatTimeRange(paint.startsAt, paint.endsAt)}</span></span
      >
    </div>`;
  }
  #preview(column: PaintColumn, cutover: string) {
    const stretch = this.#stroke.preview;
    const period = this.#strokePeriod();
    if (stretch === null || stretch.key !== column.key || period === undefined) return nothing;
    const replaced = [
      ...new Set(
        this.#day(column.key)
          .filter((paint) => {
            const [start, end] = stepSpan(paint, cutover);
            return paint.periodId !== period && start < stretch.end && stretch.start < end;
          })
          .map((paint) => this.#name(paint.periodId)),
      ),
    ];
    const colour = this.#colour(period);
    return html`<div
      class=${colour === undefined ? "preview closed" : "preview block"}
      data-colour=${colour ?? nothing}
      style=${this.#position(stretch.start, stretch.end)}
    >
      <span
        >${`${this.#name(period)} ${formatTimeRange(clockAt(stretch.start, cutover), clockAt(stretch.end, cutover))}`}</span
      >${
        replaced.length > 0
          ? html`<span>${t("paint.replaces").replace("{names}", replaced.join(", "))}</span>`
          : nothing
      }
    </div>`;
  }
  #menu() {
    const selected = this.selected;
    const paint = selected === null ? undefined : this.#day(selected.key)[this.#selectedIndex()];
    const choices = this.#brushes();
    return html`<div
      class="menu"
      id="block-menu"
      popover
      role="dialog"
      aria-label=${
        paint === undefined
          ? t("paint.change_to")
          : `${this.#name(paint.periodId)} ${formatTimeRange(paint.startsAt, paint.endsAt)}`
      }
      @keydown=${(event: KeyboardEvent) => this.#onMenuKeydown(event)}
      @toggle=${(event: ToggleEvent) => {
        if (event.newState === "closed") this.#closeMenu();
      }}
    >
      ${
        paint === undefined
          ? nothing
          : html`<p>${t("paint.change_to")}</p>
              ${choices.map(
                (periodId) =>
                  html`<wt-button
                    variant="secondary"
                    ?disabled=${periodId === paint.periodId}
                    @click=${() => this.#change(periodId)}
                    >${this.#name(periodId)}</wt-button
                  >`,
              )}
              <wt-button variant="danger" @click=${() => this.#delete()}
                >${t("paint.delete")}</wt-button
              >`
      }
    </div>`;
  }

  override render() {
    const firstStart = this.columns[0]?.cutover ?? this.cutover;
    const perDate = this.columns.some(({ cutover }) => (cutover ?? this.cutover) !== firstStart);
    const minDay = "calc(var(--wt-space-6) * 4)";
    const minColumn = perDate ? `calc(${minDay} + var(--times-width))` : minDay;
    // With no button inside, a read-only grid's scrolling region takes the focus itself.
    return html`<div
        class=${perDate ? "scroll per-date" : "scroll"}
        role="region"
        aria-label=${t("paint.grid")}
        tabindex=${ifDefined(this.readOnly ? "0" : undefined)}
        @scroll=${() => this.#fade.refresh()}
      >
        <div
          class="layout"
          style=${styleMap({
            "--column-tracks": `repeat(${this.columns.length}, minmax(${minColumn}, 1fr))`,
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
                <span>${column.label}</span>${
                  this.columnErrors.has(column.key)
                    ? html`<span class="column-error" id=${`column-error-${column.key}`}
                        >${this.columnErrors.get(column.key)}</span
                      >`
                    : nothing
                }${
                  this.readOnly
                    ? nothing
                    : html`<slot name=${`column-menu-${column.key}`}
                        >${columnMenu(
                          column.label,
                          {
                            copy:
                              this.columns.length > 1
                                ? () => void this.#chooser.open(column.key)
                                : undefined,
                            followSeason: this.followSeason,
                            clear: () => this.#clear(column.key),
                          },
                          this.restoreSeason
                            ? [
                                {
                                  icon: "menu-follow-season",
                                  label: t("paint.follow_season"),
                                  select: () => this.restoreSeason?.(column.key),
                                },
                              ]
                            : [],
                        )}</slot
                      >`
                }<slot name=${`column-head-${column.key}`}></slot>
              </div>`,
          )}
          ${perDate ? nothing : timeRuler(firstStart)}
          ${this.columns.map((column) => {
            const shut = this.closedAllDay.has(column.key);
            const day = shut ? [] : this.#day(column.key);
            const cutover = column.cutover ?? this.cutover;
            const body = html`<div
              class="day"
              role="group"
              aria-label=${!shut && !day.length && this.emptyLabel ? `${column.label}, ${this.emptyLabel}` : column.label}
              aria-describedby=${ifDefined(
                this.columnErrors.has(column.key) ? `column-error-${column.key}` : undefined,
              )}
              data-column=${column.key}
              tabindex=${this.readOnly || shut ? "-1" : "0"}
              ?data-hold=${!!this.changeHours}
              @contextmenu=${this.changeHours && !this.readOnly ? preventTouchContextMenu : nothing}
              ?data-adding=${this.#addHours.key === column.key}
              @click=${(event: MouseEvent) => this.#clickDay(event, column)}
              @lostpointercapture=${this.#stroke.abort}
              @pointerdown=${(event: PointerEvent) => this.#startStroke(event, column.key)}
              @keydown=${(event: KeyboardEvent) => this.#onGridKeydown(event, column)}
            >
              ${hourLines(cutover)}
              ${
                shut
                  ? nothing
                  : this.followSeason && this.changeHours && !this.readOnly
                    ? this.#inherited(column.key)
                        .filter((p) => this.paintable && p.periodId !== null)
                        .map((p) => this.#underlay(p, cutover))
                    : (this.underlay.get(column.key) ?? []).map((paint) =>
                        this.#underlay(paint, cutover),
                      )
              }
              ${
                !shut && this.closedBehind.has(column.key)
                  ? html`<div class="all-closed behind">${this.closedBehind.get(column.key)}</div>`
                  : shut || (this.closedErases && !this.emptyLabel && day.length === 0)
                    ? html`<div class="all-closed">${t("paint.closed_all_day")}</div>`
                    : nothing
              }
              ${(shut ? [] : this.#editable(column.key)).map((paint, index) => this.#block(column, paint, index, cutover))}
              ${this.#preview(column, cutover)}
            </div>`;
            return perDate
              ? html`<div class="dated-column">${columnTimeRuler(cutover)}${body}</div>`
              : body;
          })}
        </div>
      </div>
      ${this.#menu()} ${this.#chooser.render()} ${this.#addHours.render()}`;
  }
}

declare global {
  interface HTMLElementEventMap {
    "paint-change": CustomEvent<PaintChange>;
  }
  interface HTMLElementTagNameMap {
    "paint-grid": PaintGrid;
  }
}
