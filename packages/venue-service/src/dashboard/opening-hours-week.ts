import { watchPainterPhone } from "./painter-frame.js";
import { currentLocale } from "@waitron/dashboard-kit";
import { formatBusinessDate, formatDateRange, formatTimeRange } from "@waitron/shared";
import { nowMark, nowMarkStyles, type NowMark } from "./calendar-now.js";
import { PHONE_WIDTH } from "./painter-parts.js";
import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { styleMap } from "lit/directives/style-map.js";
import {
  baseStyles,
  HorizontalSwipe,
  periodStepper,
  periodStepperStyles,
  visuallyHiddenStyles,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import { clockAt } from "../day-paint.js";
import type { LocalDate } from "../hours-types.js";
import { addDays } from "../hours-rules.js";
import type { OpeningHoursMonth } from "../opening-hours-calendar.js";
import {
  calendarDateControl,
  calendarTickStyles,
  type CalendarTicks,
} from "./calendar-selection.js";
import { DayPicker } from "./day-picking.js";
import { stationIcon } from "./station-icon.js";
import {
  calendarShowStyles,
  showPicker,
  type CalendarShow,
  type PaintedMonth,
} from "./calendar-show.js";
import { formatDayHeading, formatLongDate } from "./hours-view.js";
import {
  chosenDepartment,
  dayNameLines,
  monthNames,
  type MonthNames,
} from "./opening-hours-day.js";
import type { CalendarDayOpen, MonthDepartment } from "./opening-hours-month.js";
import type { ShowStation, StationShow } from "./station-show.js";
import type { Placed } from "../zone-own-hours.js";
import { periodColourStyles } from "./period-colour-styles.js";
import { calendarKey, calendarKeyStyles, zoneClosureHatch } from "./calendar-key.js";
import { dayNameWords, dayNameWordStyles } from "./day-name-words.js";
import { t, VENUE_SERVICE_STRINGS } from "./strings.js";
import {
  daysAt,
  weekDates,
  weekDays,
  weekInRange,
  weekMonth,
  weekRows,
  weekStationRows,
  type WeekRow,
} from "./week-rows.js";

type Day = OpeningHoursMonth["days"][number];

interface Drawn {
  model: OpeningHoursMonth;
  days: Day[];
  chosen: string;
  names: MonthNames;
}

/** What the Week draws below its head: a day's rows, and whether they read as a station's orders. */
interface Body {
  days: Day[];
  names: MonthNames;
  rows: (day: Day) => WeekRow[];
  orders: boolean;
}

const RULER_STEP = 120;
/** How many steps apart the ruler's labels may be drawn, the closest that fits chosen. */
const RULER_SPACINGS = [1, 2, 3, 4, 6, 12];

function spanStyle({ start, end }: Placed, span: number) {
  return styleMap({ left: `${(start / span) * 100}%`, width: `${((end - start) / span) * 100}%` });
}

let widthCandidates: string[] | undefined;
function titleCandidates(): string[] {
  if (!widthCandidates) {
    widthCandidates = [];
    for (const language of Object.keys(VENUE_SERVICE_STRINGS))
      for (let monday = "2026-01-05"; monday < "2027-01-01"; monday = addDays(monday, 7))
        widthCandidates.push(formatDateRange(monday, addDays(monday, 6), language));
  }
  return widthCandidates;
}

/** The dates the phone's day title is sized against: the 22nd to the 28th of each month of 2026,
 *  seven days in a row and so every weekday. Every day of two digits stands for every day, its
 *  digits drawn tabular by `periodStepperStyles`. */
export function dayTitleCandidateDates(): LocalDate[] {
  const dates: LocalDate[] = [];
  for (let month = 1; month <= 12; month++)
    for (let day = 22; day <= 28; day++)
      dates.push(`2026-${String(month).padStart(2, "0")}-${day}`);
  return dates;
}

let dayWidthCandidates: TemplateResult[] | undefined;
/** The phone's day title for each of `dayTitleCandidateDates()`, in each interface language, each
 *  shaped as the title is. */
function dayTitleCandidates(): TemplateResult[] {
  if (!dayWidthCandidates) {
    const titles = new Map<string, TemplateResult>();
    for (const language of Object.keys(VENUE_SERVICE_STRINGS))
      for (const date of dayTitleCandidateDates()) {
        const title = formatBusinessDate(date, language);
        titles.set(
          `${language} ${title}`,
          html`<span class="day-title"><span class="day-title-button">${title}</span></span>`,
        );
      }
    dayWidthCandidates = [...titles.values()];
  }
  return dayWidthCandidates;
}

/** The Monday-to-Sunday week holding `date`, each day a section of rows with its hours drawn as
 *  blocks on one scale, the week's longest day; narrower than `PHONE_WIDTH`, the day `date` alone,
 *  each row's words written under its name. A day's name sends `calendar-day-open`; ‹ › send
 *  `week-change` (a week apart, or a day apart when narrow), and Show `week-department-change` or
 *  `week-station-change`. */
@customElement("opening-hours-week")
export class OpeningHoursWeekView extends LitElement {
  readonly #phoneHeader = watchPainterPhone(this);

  static override styles = [
    calendarShowStyles,
    calendarKeyStyles,
    baseStyles,
    calendarTickStyles,
    periodColourStyles,
    dayNameWordStyles,
    periodStepperStyles,
    nowMarkStyles,
    css`
      .row-name wt-icon {
        margin-inline-end: var(--wt-space-1);
        vertical-align: middle;
      }
      :host {
        display: block;
        min-width: 0;
      }
      .head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-2);
        margin-block-end: var(--wt-space-2);
      }
      [aria-current="date"] {
        outline: var(--wt-field-line-width-active) solid var(--wt-color-primary);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
      }
      section[aria-current="date"] {
        margin-inline: calc(-1 * var(--wt-space-2));
        padding: var(--wt-space-2);
      }
      .today {
        margin-inline-start: var(--wt-space-1);
        padding: 0 var(--wt-space-2);
        background: var(--wt-color-row-selected);
        border-radius: var(--wt-radius-full);
        color: var(--wt-color-primary-text);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
      }
      .no-orders {
        margin: 0;
        color: var(--wt-color-text-muted);
      }
      .no-orders {
        margin-block-start: var(--wt-space-1);
        font-size: var(--wt-font-size-sm);
      }
      .day-title-button {
        display: inline-block;
      }
      button.row {
        inline-size: 100%;
        text-align: start;
      }
      button.row,
      .row[data-online] {
        min-block-size: var(--wt-tap-min);
      }
      button.row:hover {
        background: var(--wt-color-surface-lifted);
      }
      .day-title-button,
      button.row {
        padding: 0;
        border: 0;
        background: transparent;
        color: inherit;
        font: inherit;
        cursor: pointer;
      }
      .day-title-button:hover {
        text-decoration: underline;
      }
      .day-title-button:focus-visible,
      button.row:focus-visible {
        outline: var(
          --pointer-focus-ring,
          var(--wt-field-line-width-active) solid var(--wt-color-focus)
        );
        outline-offset: var(--wt-focus-offset);
      }
      .ruler,
      .row {
        display: grid;
        grid-template-columns: calc(var(--wt-tap-min) * 4) minmax(0, 1fr);
        column-gap: var(--wt-space-2);
        align-items: center;
      }
      .ruler {
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-text-muted);
        border-block-end: 1px solid var(--wt-color-border);
        padding-block-end: var(--wt-space-1);
      }
      .scale {
        position: relative;
        grid-column: 2;
        height: var(--wt-space-4);
      }
      .label {
        position: absolute;
        inset-block-start: 0;
        translate: -50% 0;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      .label[data-thinned] {
        visibility: hidden;
      }
      section {
        padding-block: var(--wt-space-2);
        border-block-end: 1px solid var(--wt-color-border);
      }
      h3 {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: var(--wt-space-2);
        margin: 0 0 var(--wt-space-1);
        font-size: var(--wt-font-size-md);
      }
      .day-name {
        padding: 0;
        border: 0;
        background: transparent;
        color: var(--wt-color-text);
        font: inherit;
        font-weight: var(--wt-font-weight-bold);
        cursor: pointer;
      }
      .week-tick {
        display: inline-flex;
        align-items: center;
        gap: var(--wt-space-2);
        padding-inline: var(--wt-space-1);
        border-radius: var(--wt-radius-sm);
        touch-action: manipulation;
        user-select: none;
      }
      .day-name:focus-visible {
        outline: var(
          --pointer-focus-ring,
          var(--wt-field-line-width-active) solid var(--wt-color-focus)
        );
        outline-offset: var(--wt-focus-offset);
      }
      .name {
        min-width: 0;
        max-width: 100%;
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
      }
      .name.special {
        color: var(--wt-color-palette-purple);
      }
      .name.holiday {
        color: var(--wt-color-palette-red);
      }
      button.row,
      .row {
        margin-block-start: var(--wt-space-1);
        font-size: var(--wt-font-size-sm);
      }
      .row-name {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        color: var(--wt-color-text);
      }
      .row:not(.zone) .row-name {
        font-weight: var(--wt-font-weight-bold);
      }
      .zone .row-name {
        margin-inline-start: var(--wt-space-3);
        color: var(--wt-color-text-muted);
      }
      .spoken {
        ${visuallyHiddenStyles}
      }
      .lane {
        min-width: 0;
      }
      .track {
        position: relative;
        display: flex;
        align-items: center;
        height: calc(var(--wt-tap-min) / 2);
        padding-inline: var(--wt-space-1);
        border-radius: var(--wt-radius-sm);
        background: var(--wt-color-track);
        color: var(--wt-color-text);
        overflow: hidden;
        white-space: nowrap;
      }
      .block {
        container-type: inline-size;
        position: absolute;
        inset-block: 0;
        display: flex;
        align-items: center;
        padding-inline: var(--wt-space-1);
        overflow: hidden;
        background: var(--period-fill);
        color: var(--period-on-fill);
        font-weight: var(--wt-font-weight-bold);
      }
      .zone .track {
        height: var(--wt-space-3);
      }
      .zone .block {
        padding-inline: 0;
      }
      .closure {
        position: absolute;
        inset-block: 0;
        ${zoneClosureHatch}
      }
      .text {
        display: flex;
        flex-wrap: wrap;
        block-size: 1lh;
        overflow: hidden;
        column-gap: var(--wt-space-1);
        min-inline-size: 0;
        white-space: nowrap;
      }
      .period-name {
        max-inline-size: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .period-time {
        flex: none;
        font-variant-numeric: tabular-nums;
      }
      @container (inline-size < 11ch) {
        .period-time {
          display: none;
        }
      }
      .day-title {
        display: inline-flex;
        align-items: center;
        gap: var(--wt-space-2);
      }
      .day-title .day-title-button {
        min-inline-size: var(--wt-space-5);
        min-block-size: var(--wt-space-5);
      }
      .day-names {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-2);
        margin-block-end: var(--wt-space-2);
      }
      .card {
        touch-action: pan-y;
        overflow-wrap: anywhere;
        padding: var(--wt-space-2) var(--wt-space-3);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
      }
      :is(section, .card)[data-special] {
        border-block-end: var(--wt-field-line-width-active) solid var(--wt-color-palette-purple);
      }
      .card .row {
        display: block;
        padding-block: var(--wt-space-2);
        margin: 0;
        border-block-end: 1px solid var(--wt-color-border);
        font-size: var(--wt-font-size-md);
      }
      .card .row:last-child {
        border-block-end: 0;
      }
      .card .track {
        height: var(--wt-space-2);
        padding: 0;
      }
      .card .row-name {
        display: block;
        white-space: normal;
      }
      .card .zone .words {
        margin-inline-start: var(--wt-space-3);
      }
      .card .zone .words,
      .card .words[data-no-orders] {
        color: var(--wt-color-text-muted);
      }
      .words {
        display: block;
        margin-block-end: var(--wt-space-1);
      }
    `,
  ];

  /** The read of `weekMonth(date)`. */
  @property({ attribute: false }) model?: OpeningHoursMonth;
  /** The shown date. */
  @property() date = "";
  /** The chosen department; "" draws every department. */
  @property() departmentId = "";
  @property({ attribute: false }) departments: readonly MonthDepartment[] = [];
  /** The prep stations Show offers. */
  @property({ attribute: false }) stations: readonly ShowStation[] = [];
  /** The station Show shows, drawn in place of `model`'s departments; its rows read as orders. */
  @property({ attribute: false }) station?: StationShow;
  @property() onlineLabel?: string;
  @property({ attribute: false }) painted?: PaintedMonth;
  @property() show: CalendarShow = "";
  @property({ attribute: false }) civilToday: LocalDate = "";
  @property({ attribute: false }) mark?: NowMark;
  @property({ type: Boolean }) readOnly = false;
  @property({ attribute: false }) selection?: CalendarTicks;
  #dayPicker = new DayPicker(this, {
    button: (date) => this.renderRoot.querySelector(`label[data-date="${date}"] input`),
    canPick: () => !!this.selection && !this.narrow,
    ranged: (run) => this.selection?.add(run),
  });

  /** Whether the Week's own width is below `PHONE_WIDTH`. */
  @state() narrow = false;

  /** The month the Calendar switch carries from the Week: the shown date's when narrow, else its week's Monday's. */
  get shownMonth(): string {
    return this.narrow ? this.date.slice(0, 7) : weekMonth(this.date);
  }

  #narrowing = 0;

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("narrow")) this.#swipe.stop();
    if (changed.has("date")) this.#dayPicker.forgetFocus();
  }

  #resizes = new ResizeObserver(([entry]) => {
    const narrow = entry!.contentRect.width < PHONE_WIDTH;
    cancelAnimationFrame(this.#narrowing);
    // Set in this callback, the redraw would change the host's height inside the observer's own
    // pass, which the browser reports as a resize loop.
    this.#narrowing = requestAnimationFrame(() => (this.narrow = narrow));
    this.#fitRuler();
  });

  override updated(): void {
    this.#fitRuler();
  }

  /** Leaves out labels until none is drawn over its neighbour: every step's label, else every
   *  second's, third's and so on; then the one before the last when the last, pulled back inside
   *  the track, would come within a gap of it. */
  #fitRuler(): void {
    const scale = this.renderRoot.querySelector<HTMLElement>(".scale");
    if (!scale) return;
    const labels = [...scale.querySelectorAll<HTMLElement>(".label")];
    const gap = parseFloat(getComputedStyle(scale).getPropertyValue("--wt-space-2"));
    const room = Math.max(...labels.map((label) => label.getBoundingClientRect().width)) + gap;
    const stepWidth = (RULER_STEP / Number(scale.dataset.longest)) * scale.clientWidth;
    const spacing =
      RULER_SPACINGS.find((steps) => steps * stepWidth >= room) ?? RULER_SPACINGS.at(-1)!;
    const kept = labels.filter((_, i) => i % spacing === 0);
    const [before, last] = kept.slice(-2);
    if (
      before &&
      last &&
      last.getBoundingClientRect().left - before.getBoundingClientRect().right < gap
    )
      kept.splice(-2, 1);
    for (const label of labels) label.toggleAttribute("data-thinned", !kept.includes(label));
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // Measured now as well, so a phone's first paint is already its day.
    const box = getComputedStyle(this);
    const around = ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"] as const;
    const content =
      this.getBoundingClientRect().width -
      around.reduce((sum, side) => sum + parseFloat(box[side]), 0);
    this.narrow = content < PHONE_WIDTH;
    this.#resizes.observe(this);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#resizes.disconnect();
    cancelAnimationFrame(this.#narrowing);
    this.#swipe.stop();
  }

  #emit<T>(name: string, detail: T): void {
    this.dispatchEvent(new CustomEvent<T>(name, { detail, bubbles: true, composed: true }));
  }

  #dayButton(date: LocalDate): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>(
      `[data-test="day-name"][data-date="${date}"]`,
    );
  }

  override render() {
    if (!this.date) return nothing;
    if (this.narrow) return this.#phone();
    const dates = weekDates(this.date);
    const heading = formatDateRange(dates[0]!, dates[6]!, currentLocale());
    const model = this.model;
    const days = model && weekDays(model, this.date);
    const drawn = model &&
      days && {
        model,
        days,
        chosen: chosenDepartment(model.days[0]!, this.departmentId),
        names: monthNames(this.departments),
      };
    return html`<div class="head" data-calendar-toolbar>
        ${this.#stepper(
          7,
          html`<h2 data-test="week" aria-live="polite">${heading}</h2>`,
          titleCandidates(),
          "week.previous",
          "week.next",
        )}
        ${drawn ? this.#show(drawn) : nothing}
        <slot name="calendar-selection"></slot>
      </div>
      <slot name="calendar-header"></slot>
      ${drawn && !this.#phoneHeader.matches ? calendarKey("week", this.show === "online", this.painted, drawn.days) : nothing}
      ${drawn ? this.#body(drawn, (body) => this.#week(body)) : nothing}
      ${drawn && this.#phoneHeader.matches ? calendarKey("week", this.show === "online", this.painted, drawn.days) : nothing}`;
  }

  #stepper(
    days: number,
    title: TemplateResult,
    candidates: readonly (string | TemplateResult)[],
    previous: Parameters<typeof t>[0],
    next: Parameters<typeof t>[0],
  ) {
    const target = (by: -1 | 1) => addDays(this.date, by * days);
    return periodStepper({
      title,
      candidates,
      previousLabel: t(previous),
      nextLabel: t(next),
      previousDisabled: !weekInRange(target(-1)),
      nextDisabled: !weekInRange(target(1)),
      onStep: (by) => this.#emit("week-change", { date: target(by) }),
      todayLabel: t("hours.today"),
      onToday: () => this.#emit("week-today", undefined),
    });
  }

  #phone() {
    const model = this.model;
    const day = model?.days.find((d) => d.date === this.date);
    const drawn = model &&
      day && {
        model,
        days: [day],
        chosen: chosenDepartment(day, this.departmentId),
        names: monthNames(this.departments),
      };
    return html`<div class="head" data-calendar-toolbar>
        ${this.#stepper(
          1,
          html`<h2 class="day-title" data-test="week" aria-live="polite">
            ${this.#dayTitle(day)}
          </h2>`,
          dayTitleCandidates(),
          "week.previous_day",
          "week.next_day",
        )}
        ${drawn ? this.#show(drawn) : nothing}
        <slot name="calendar-selection"></slot>
      </div>
      <slot name="calendar-header"></slot>
      ${drawn && !this.#phoneHeader.matches ? calendarKey("week", this.show === "online", this.painted, drawn.days) : nothing}
      ${drawn ? this.#body(drawn, (body) => this.#day(body)) : nothing}
      ${drawn && this.#phoneHeader.matches ? calendarKey("week", this.show === "online", this.painted, drawn.days) : nothing}`;
  }

  #dayTitle(day: Day | undefined) {
    const date = this.date;
    const title = formatDayHeading(date);
    if (this.selection) return this.#tick(date, title, true, day);
    return html`<button
      type="button"
      class="day-title-button"
      data-test="day-name"
      data-date=${date}
      @click=${() =>
        this.#emit<CalendarDayOpen>("calendar-day-open", {
          date,
          returnTo: () => this.#dayButton(date),
        })}
    >
      ${title}
    </button>`;
  }

  #body(drawn: Drawn, draw: (body: Body) => unknown) {
    if (this.show === "online") {
      if (!this.painted) return nothing;
      const days = daysAt(
        this.painted.model,
        drawn.days.map((day) => day.date),
      );
      const names = monthNames(this.painted.departments);
      return days
        ? draw({
            days,
            names,
            rows: (day) => weekRows(day, "", names, this.painted?.emptyLabel),
            orders: false,
          })
        : nothing;
    }
    const station = this.station;
    if (!station || (station.state === "loading" && this.show === "all")) {
      const { days, chosen, names } = drawn;
      return draw({ days, names, rows: (day) => weekRows(day, chosen, names), orders: false });
    }
    if (station.state === "loading") return nothing;
    const days = daysAt(
      station.model,
      drawn.days.map((day) => day.date),
    );
    // A read that lacks a shown date is one still on its way for that week: drawn as loading.
    if (!days) return nothing;
    const names = monthNames(station.departments);
    return draw({
      days,
      names,
      rows: (day) =>
        station.mixed
          ? [
              ...weekRows(
                {
                  ...day,
                  departments: day.departments.filter((row) => !names.station(row.departmentId)),
                },
                "",
                names,
              ),
              ...weekStationRows(
                {
                  ...day,
                  departments: day.departments.filter((row) => names.station(row.departmentId)),
                },
                names,
              ),
            ]
          : weekStationRows(day, names),
      orders: !station.mixed,
    });
  }

  #noOrders(rows: readonly WeekRow[], orders: boolean, day: Day) {
    return orders && !this.show && rows.every((row) => !row.blocks.length)
      ? html`<p
          class="no-orders"
          data-test="no-orders"
          @click=${(event: MouseEvent) => this.#openBarDay(day.date, event, true)}
        >
          ${t("month.no_orders")}
        </p>`
      : undefined;
  }

  #day({ days: [day], names, rows: rowsOf, orders }: Body) {
    const rows = rowsOf(day!);
    const lines = dayNameLines(day!);
    return html`${
        lines.length
          ? html`<div class="day-names">
              ${lines.map(
                (line) =>
                  html`<span class="name ${line.kind}" title=${line.name}
                    >${dayNameWords(line.name)}</span
                  >`,
              )}
            </div>`
          : nothing
      }
      <div
        class="card"
        data-test="day-card"
        ?data-special=${day!.specialDay !== null}
        aria-current=${day!.date === this.civilToday ? "date" : nothing}
        @pointerdown=${(event: PointerEvent) => this.#swipe.start(event)}
      >
        ${this.#todayPill(day!.date)}
        ${this.#noOrders(rows, orders, day!) ?? rows.map((row) => this.#phoneRow(row, day!, names, orders))}
      </div>`;
  }

  readonly #swipe = new HorizontalSwipe((by) => {
    const target = addDays(this.date, by);
    if (weekInRange(target)) this.#emit("week-change", { date: target });
  });

  #openBarDay(
    date: LocalDate,
    event: MouseEvent,
    stationRow: boolean,
    departmentId?: string,
  ): void {
    if (this.selection) return;
    const pointer = stationRow && event.detail > 0;
    const anchor = pointer
      ? ((event.currentTarget as HTMLElement).closest<HTMLElement>(".row") ??
        (event.currentTarget as HTMLElement))
      : this.#dayButton(date)!;
    const rect = anchor.getBoundingClientRect();
    this.#emit<CalendarDayOpen>("calendar-day-open", {
      date,
      returnTo: () => this.#dayButton(date),
      departmentId,
      anchor: pointer ? anchor : undefined,
      point: pointer ? { x: event.clientX - rect.left, y: event.clientY - rect.top } : undefined,
    });
  }

  #departmentRow(row: WeekRow, day: Day, stationRow: boolean, content: TemplateResult) {
    if (this.show === "online" && !this.selection)
      return html`<button
        type="button"
        class="row"
        data-row=${row.key}
        @click=${(event: MouseEvent) => this.#openBarDay(day.date, event, false, row.key)}
      >
        ${content}
      </button>`;
    return html`<div
      class="row ${row.zone ? "zone" : ""}"
      data-row=${row.key}
      ?data-online=${this.show === "online"}
      @click=${stationRow ? (event: MouseEvent) => this.#openBarDay(day.date, event, stationRow) : nothing}
    >
      ${content}
    </div>`;
  }

  #phoneRow(row: WeekRow, day: Day, names: MonthNames, orders: boolean) {
    const stationRow = Boolean(this.station && (orders || row.station));
    const content = html`
      <span class="row-name">${row.station ? stationIcon() : nothing}${row.name}</span>
      <span class="words" ?data-no-orders=${orders && !row.blocks.length}>${row.words}</span>
      <span class="track-wrap">
        <span class="track" aria-hidden="true"
          >${this.#trackSpans(row, day, names, stationRow)}</span
        >
        ${nowMark(this.mark, day)}
      </span>
    `;
    return this.#departmentRow(row, day, stationRow, content);
  }

  #trackSpans(row: WeekRow, day: Day, names: MonthNames, stationRow: boolean) {
    const span = day.endMinute;
    return html`
      ${row.closures?.map(
        (closure) => html`<span class="closure" style=${spanStyle(closure, span)}></span>`,
      )}
      ${row.blocks.map(
        (block) =>
          html`<span
            class="block"
            @click=${
              stationRow || this.show === "online"
                ? nothing
                : (event: MouseEvent) => this.#openBarDay(day.date, event, stationRow)
            }
            data-colour=${names.period(block.periodId).colour || nothing}
            style=${spanStyle(block, span)}
            >${
              !this.narrow && block.text
                ? html`<span class="text"
                    >${row.station ? nothing : html`<span class="period-name">${names.period(block.periodId).name}</span> `}<span
                      class="period-time"
                      >${block.detail ?? formatTimeRange(block.startsAt, block.endsAt)}</span
                    ></span
                  >`
                : nothing
            }</span
          >`,
      )}
    `;
  }

  #show({ model, chosen, names }: Drawn) {
    return showPicker({
      model,
      chosen,
      names,
      onDepartment: (departmentId) => this.#emit("week-department-change", { departmentId }),
      stations: this.stations,
      stationId: this.station?.id ?? "",
      onlineLabel: this.onlineLabel,
      show: this.show,
      onShow: (show) => this.#emit("week-show-change", { show }),
      onStation: (stationId) => this.#emit("week-station-change", { stationId }),
    });
  }

  #week({ days, names, rows, orders }: Body) {
    const longest = Math.max(...days.map((day) => day.endMinute));
    const labels = Array.from(
      { length: Math.floor(longest / RULER_STEP) + 1 },
      (_, i) => i * RULER_STEP,
    );
    return html`<div class="ruler" aria-hidden="true">
        <div class="scale" data-longest=${longest}>
          ${labels.map(
            (minute) =>
              html`<span
                class="label"
                style=${styleMap({ left: `min(${(minute / longest) * 100}%, calc(100% - 2.5ch))` })}
                >${clockAt(minute, days[0]!.dayCutover)}</span
              >`,
          )}
        </div>
      </div>
      ${days.map((day) => this.#weekDay(day, rows(day), orders, names, longest))}`;
  }

  #todayPill(date: LocalDate) {
    return date === this.civilToday
      ? html`<span class="today" data-test="today">${t("hours.today")}</span>`
      : nothing;
  }

  #tick(date: LocalDate, body: string, stop: boolean, day?: Day) {
    return calendarDateControl(this.selection, this.#dayPicker, {
      date,
      body,
      stop,
      week: true,
      name: [
        formatLongDate(date),
        date === this.civilToday && t("hours.today"),
        ...(day ? dayNameLines(day).map(({ name }) => name) : []),
        day?.closedAllDay && t("hours.closed"),
      ]
        .filter(Boolean)
        .join(", "),
    });
  }

  #weekDay(day: Day, rows: WeekRow[], orders: boolean, names: MonthNames, longest: number) {
    const on = this.selection ? this.#dayPicker.handlers : undefined;
    return html`<section
      data-date=${day.date}
      ?data-special=${day.specialDay !== null}
      aria-current=${day.date === this.civilToday ? "date" : nothing}
    >
      <h3
        @pointerdown=${on?.pointerdown}
        @click=${on?.click}
        @keydown=${on?.keydown}
        @contextmenu=${on?.contextmenu}
      >
        ${
          this.selection
            ? this.#tick(
                day.date,
                formatDayHeading(day.date),
                day.date === (this.#dayPicker.focusDate ?? this.date),
                day,
              )
            : html`<button
                type="button"
                class="day-name"
                data-test="day-name"
                data-date=${day.date}
                @click=${() =>
                  this.#emit<CalendarDayOpen>("calendar-day-open", {
                    date: day.date,
                    returnTo: () => this.#dayButton(day.date),
                  })}
              >
                ${formatDayHeading(day.date)}
              </button>`
        }
        ${this.#todayPill(day.date)}
        ${dayNameLines(day).map(
          (line) =>
            html`<span class="name ${line.kind}" title=${line.name}
              >${dayNameWords(line.name)}</span
            >`,
        )}
      </h3>
      ${this.#noOrders(rows, orders, day) ?? rows.map((row) => this.#row(row, day, names, longest, orders))}
    </section>`;
  }

  #row(row: WeekRow, day: Day, names: MonthNames, longest: number, orders: boolean) {
    const stationRow = Boolean(this.station && (orders || row.station));
    const span = day.endMinute;
    const content = html`
      <span class="row-name" aria-hidden="true"
        >${row.station ? stationIcon() : nothing}${row.name}</span
      >
      <span class="spoken"
        >${this.show === "online" ? formatLongDate(day.date) + ", " : nothing}${`${row.station ? t("opening.prep_station") + " " : ""}${row.name}: ${row.words}`}</span
      >
      <span class="lane track-wrap">
        <span
          class="track"
          aria-hidden="true"
          style=${styleMap({ width: `${(span / longest) * 100}%` })}
        >
          ${
            row.blocks.length || row.closures?.length
              ? this.#trackSpans(row, day, names, stationRow)
              : row.empty
          }
        </span>
        ${nowMark(this.mark, day, longest)}
      </span>
    `;
    return this.#departmentRow(row, day, stationRow, content);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "opening-hours-week": OpeningHoursWeekView;
  }
}
