import { serviceRangeText } from "./week-rows.js";
import { watchPainterPhone } from "./painter-frame.js";
import { currentLocale } from "@waitron/dashboard-kit";
import {
  formatCalendarCellParts,
  formatMonthTitle,
  formatTimeRange,
  formatWeekday,
} from "@waitron/shared";
import { nowMark, nowMarkStyles, type NowMark } from "./calendar-now.js";
import { LitElement, css, html, nothing, unsafeCSS, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { styleMap } from "lit/directives/style-map.js";
import { baseStyles, periodStepper, periodStepperStyles, visuallyHiddenStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import type { CalendarColour, LocalDate } from "../hours-types.js";
import { addDays } from "../hours-rules.js";
import type { OpeningHoursMonth } from "../opening-hours-calendar.js";
import type { ClosedRange, ServiceRange } from "../service-day.js";
import { joinPlacedRanges, placeOnDay, type Placed } from "../zone-own-hours.js";
import { addMonths, FIRST_MONTH, LAST_MONTH } from "./calendar-grid.js";
import {
  chosenDepartment,
  dayNameLines,
  monthNames,
  type MonthNames,
} from "./opening-hours-day.js";
import { format, formatLongDate } from "./hours-view.js";
import { DayPicker, type DayPoint } from "./day-picking.js";
import {
  calendarSelection,
  calendarSelectionStyles,
  calendarDateControl,
  calendarTickStyles,
  type CalendarTicks,
} from "./calendar-selection.js";
import { periodColourStyles } from "./period-colour-styles.js";
import { dayNameWords, dayNameWordStyles } from "./day-name-words.js";
import { SPECIAL_DAY_LINE, seasonTints, seasonTintStyles } from "./season-tint.js";
import { t, VENUE_SERVICE_STRINGS } from "./strings.js";
import { stationIcon } from "./station-icon.js";
import {
  calendarShowStyles,
  showPicker,
  type CalendarShow,
  type PaintedMonth,
} from "./calendar-show.js";
import { placedStationRanges, type ShowStation, type StationShow } from "./station-show.js";
import { calendarKey, calendarKeyStyles } from "./calendar-key.js";

type Day = OpeningHoursMonth["days"][number];

/** What the month reads of a department: its name, its zones' names and its periods' names and colours. */
export interface MonthDepartment {
  id: string;
  name: string;
  station?: boolean;
  zones: readonly { id: string; name: string }[];
  periods: readonly { id: string; name: string; colour: CalendarColour }[];
}

/** What `calendar-day-open` carries; `returnTo` finds the date's button while it is drawn. */
export interface CalendarDayOpen {
  date: LocalDate;
  departmentId?: string;
  returnTo: () => HTMLElement | null;
  point?: DayPoint;
  /** The clicked row when it differs from the date that takes focus back. */
  anchor?: HTMLElement;
}

/** The trigger date and exact selected dates, sorted without duplicates. */
export interface CalendarDaysOpen {
  date: LocalDate;
  dates: readonly LocalDate[];
}

/** A Monday, so its week names the columns Monday first. */
const A_MONDAY = "2024-01-01";
const MONTH_LIST_WIDTH = 600;

interface Row {
  station?: boolean;
  key: string;
  name: string;
  ranges: readonly (ClosedRange & Placed & { periodId?: string })[];
}

@customElement("opening-hours-month")
export class OpeningHoursMonthView extends LitElement {
  readonly #phoneHeader = watchPainterPhone(this);

  static override styles = [
    calendarShowStyles,
    calendarKeyStyles,
    calendarSelectionStyles,
    calendarTickStyles,
    baseStyles,
    seasonTintStyles,
    periodStepperStyles,
    nowMarkStyles,
    periodColourStyles,
    dayNameWordStyles,
    css`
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
      .row-name {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .named-track {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-1);
        min-width: 0;
      }
      .no-orders {
        color: var(--wt-color-text-muted);
      }
      .visually-hidden {
        ${visuallyHiddenStyles}
      }
      table {
        width: 100%;
        border-collapse: separate;
        border-spacing: var(--wt-space-1);
        table-layout: fixed;
      }
      th {
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-normal);
        color: var(--wt-color-text-muted);
        text-align: start;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .special-run {
        background: var(--wt-color-surface);
        position: absolute;
        inset-block-start: 0;
        inset-inline: 0;
        border-block-start: var(--wt-space-1) solid ${unsafeCSS(SPECIAL_DAY_LINE)};
        z-index: 1;
        pointer-events: none;
      }
      .special-run[data-joins-next] {
        inset-inline-end: calc(-1 * var(--wt-space-1));
      }
      td {
        position: relative;
        /* Without a set height the card's 100% resolves to nothing and stops short of the row. */
        height: 1px;
        padding: 0;
        vertical-align: top;
      }
      .day {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-1);
        width: 100%;
        position: relative;
        height: 100%;
        min-width: 0;
        min-height: calc(var(--wt-tap-min) * 2);
        padding: var(--wt-space-1);
        border: 1px solid var(--wt-color-border);
        border-block-start: var(--wt-space-1) solid var(--wt-color-border);
        border-radius: var(--wt-radius-sm);
        background: var(--wt-color-surface);
        color: var(--wt-color-text);
        font: inherit;
        font-size: var(--wt-font-size-sm);
        text-align: start;
        overflow: hidden;
      }
      table.picking {
        user-select: none;
        -webkit-touch-callout: none;
        touch-action: manipulation;
      }
      button.day {
        cursor: pointer;
        touch-action: manipulation;
        -webkit-touch-callout: none;
      }
      .day[aria-current="date"] {
        box-shadow: inset 0 0 0 var(--wt-field-line-width-active) var(--wt-color-primary);
      }
      .day[aria-pressed="true"] {
        box-shadow: 0 0 0 var(--wt-field-line-width-active) var(--wt-color-text);
      }
      /* Beside today's inner ring a picked ring of the same width reads as one thicker ring. */
      .day[aria-pressed="true"][aria-current="date"] {
        box-shadow:
          inset 0 0 0 var(--wt-field-line-width-active) var(--wt-color-primary),
          0 0 0 calc(var(--wt-field-line-width-active) * 2) var(--wt-color-text);
      }
      button.day:focus-visible {
        outline: var(
          --pointer-focus-ring,
          var(--wt-field-line-width-active) solid var(--wt-color-focus)
        );
        outline-offset: var(--wt-focus-offset);
      }
      td[data-tint] .day {
        border-block-start-color: var(--calendar-tick-outline, var(--season-tint-line));
      }
      td[data-outside] .day:not(:has(input:checked)) {
        background: var(--wt-color-bg);
        color: var(--wt-color-text-muted);
        --holiday-name-colour: var(--wt-color-palette-red);
      }
      td[data-outside] .day:not(:has(input:checked)) .track:not(.empty-track) {
        opacity: 0.4;
      }
      td[data-closed] .day {
        background: var(--wt-color-day-closed);
        color: var(--wt-color-on-day-closed);
        --holiday-name-colour: var(--wt-color-holiday-on-closed);
      }
      .top {
        display: flex;
        align-items: baseline;
        gap: var(--wt-space-1);
        min-width: 0;
      }
      .calendar-tick .top {
        padding-inline-end: var(--wt-space-5);
      }
      .date {
        font-weight: var(--wt-font-weight-bold);
      }
      .today {
        margin-inline-start: var(--wt-space-1);
        padding: 0 var(--wt-space-1);
        border-radius: var(--wt-radius-full);
        background: var(--wt-color-row-selected);
        color: var(--wt-color-primary-text);
        white-space: nowrap;
      }
      .name,
      .no-orders {
        display: -webkit-box;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 4;
        overflow: hidden;
      }
      .no-orders {
        overflow-wrap: anywhere;
        hyphens: auto;
      }
      .name {
        font-weight: var(--wt-font-weight-bold);
      }
      .name.special {
        color: var(--wt-color-palette-purple);
      }
      .name.holiday {
        color: var(--holiday-name-colour, var(--wt-color-palette-red));
      }
      td[data-closed] .name:not(.holiday),
      td[data-closed] .no-orders {
        color: inherit;
      }
      .track {
        position: relative;
        display: block;
        height: var(--wt-space-2);
        border-radius: var(--wt-radius-sm);
        background: var(--wt-color-track);
        overflow: hidden;
      }
      .rows wt-icon {
        margin-inline-end: var(--wt-space-1);
        vertical-align: middle;
      }
      .phone-rows {
        margin: var(--wt-space-2) 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        overflow-wrap: anywhere;
      }
      .phone-rows strong {
        color: var(--wt-color-text);
      }
      .named-track .empty-track {
        height: 1lh;
        min-height: var(--wt-space-2);
        background: transparent;
        font-size: var(--wt-font-size-sm);
        white-space: nowrap;
        text-overflow: ellipsis;
      }
      .segment {
        position: absolute;
        inset-block: 0;
        background: var(--period-fill);
      }
      .day-names {
        display: flex;
        gap: var(--wt-space-1);
        min-block-size: 1lh;
      }
      .day-names .name {
        display: block;
        min-inline-size: 0;
        white-space: nowrap;
        text-overflow: ellipsis;
      }
      .day-names .word {
        display: inline;
      }
      td:not(:first-child) .row-name {
        visibility: hidden;
      }
      tr:has(.empty-track) .track-wrap {
        min-block-size: 1lh;
      }
      .phone-month {
        border-spacing: 0 var(--wt-space-2);
      }
      .phone-month .day {
        display: grid;
        grid-template-columns: calc(var(--wt-tap-min) + var(--wt-space-5)) minmax(0, 1fr);
        align-items: center;
        gap: var(--wt-space-2);
        min-height: var(--wt-tap-min);
        padding: var(--wt-space-2);
        border-block-start-width: var(--wt-field-line-width);
      }
      .phone-month td[data-tint] .day {
        border-block-start-color: var(--calendar-tick-outline, var(--wt-color-border));
      }
      .phone-month td[data-special] .day {
        border-block-start: var(--wt-space-1) solid ${unsafeCSS(SPECIAL_DAY_LINE)};
      }
      .phone-month .top {
        display: block;
        padding: var(--wt-space-1) var(--wt-space-2);
        border-radius: var(--wt-radius-sm);
        background: var(--season-tint, var(--wt-color-surface));
        color: var(--season-on-tint, var(--wt-color-text));
        font-weight: var(--wt-font-weight-bold);
      }
      .phone-month .today {
        display: block;
        margin: 0;
        padding: 0;
        background: transparent;
        color: var(--wt-color-text-muted);
        font-weight: var(--wt-font-weight-normal);
      }
      .phone-month .day-hours {
        display: grid;
        gap: var(--wt-space-1);
        min-width: 0;
        overflow-wrap: anywhere;
      }
      .phone-month .calendar-tick .day-hours {
        padding-inline-end: var(--wt-space-5);
      }
      .phone-month .calendar-tick.day input {
        inset-block-start: var(--wt-space-2);
        inset-inline-end: var(--wt-space-2);
      }
      .phone-month .name {
        display: block;
      }
    `,
  ];

  /** The month as the server reads it; the host fetches a new one on `month-change`. */
  @property({ attribute: false }) model?: OpeningHoursMonth;
  /** The `YYYY-MM` the host asked for, ahead of `model` while its read is pending; ‹ › step from it
   *  so presses during the wait add up, and only the heading and ‹ › are drawn until `model` is of
   *  this month. "" steps from `model`. */
  @property() month = "";
  @property({ type: Boolean }) readFailed = false;
  /** The chosen department; "" draws every department. */
  @property() departmentId = "";
  /** The departments' names, zones' names and periods' colours. */
  @property({ attribute: false }) departments: readonly MonthDepartment[] = [];
  @property({ attribute: false }) civilToday?: LocalDate;
  @property({ attribute: false }) mark?: NowMark;
  @property({ type: Boolean }) readOnly = false;
  @property({ attribute: false }) selection?: CalendarTicks;
  /** The prep stations Show offers. */
  @property({ attribute: false }) stations: readonly ShowStation[] = [];
  /** The station Show shows, drawn in place of `model`'s departments; its rows read as orders. */
  @property({ attribute: false }) station?: StationShow;
  @property() onlineLabel?: string;
  @property({ attribute: false }) painted?: PaintedMonth;
  @property() show: CalendarShow = "";
  @state() private narrow = false;
  #layoutFrame = 0;
  #resizes = new ResizeObserver(([entry]) => {
    const narrow = entry!.contentRect.width < MONTH_LIST_WIDTH;
    cancelAnimationFrame(this.#layoutFrame);
    // The new layout changes the height the observer is delivering.
    this.#layoutFrame = requestAnimationFrame(() => this.#setLayout(narrow));
  });
  #dayPicker = new DayPicker(this, {
    button: (date) => this.#dayButton(date),
    canPick: () => !this.readOnly && (!this.station || !!this.selection),
    multiple: true,
    singleColumn: () => this.narrow,
    ranged: (run) => this.selection?.add(run),
    choose: (date, _trigger, point, target) =>
      this.#emit<CalendarDayOpen>("calendar-day-open", {
        date,
        returnTo: () => this.#dayButton(date),
        point: this.station ? point : undefined,
        departmentId:
          this.show === "online" && target instanceof Element
            ? target.closest<HTMLElement>("[data-row]")?.dataset.row
            : undefined,
      }),
    open: (date, _run, _trigger, dates) =>
      this.show === "online" && dates.length === 1
        ? this.#emit<CalendarDayOpen>("calendar-day-open", {
            date,
            returnTo: () => this.#dayButton(date),
          })
        : this.#emit<CalendarDaysOpen>("calendar-days-open", { date, dates }),
  });

  override connectedCallback(): void {
    super.connectedCallback();
    this.narrow = this.clientWidth < MONTH_LIST_WIDTH;
    this.#resizes.observe(this);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#resizes.disconnect();
    cancelAnimationFrame(this.#layoutFrame);
  }

  #setLayout(narrow: boolean): void {
    if (this.narrow === narrow) return;
    const date =
      this.shadowRoot?.activeElement?.closest<HTMLElement>("td[data-date]")?.dataset.date;
    this.narrow = narrow;
    void this.updateComplete.then(() => {
      if (!this.isConnected) return;
      this.#emit("month-layout-change", undefined);
      if (!date) return;
      const active = (this.getRootNode() as Document | ShadowRoot).activeElement;
      if (active && active !== this && active !== document.body) return;
      (
        this.#dayButton(date) ??
        this.renderRoot.querySelector<HTMLElement>('td :is(button, input)[tabindex="0"]')
      )?.focus();
    });
  }

  protected override willUpdate(changes: PropertyValues<this>): void {
    if (changes.has("selection")) this.#dayPicker.clear();
    if (!changes.has("model")) return;
    const before = changes.get("model") as OpeningHoursMonth | undefined;
    if (before?.month !== this.model?.month) this.#dayPicker.clear();
  }

  #scrollDate?: LocalDate;
  scrollToToday(date: LocalDate): void {
    this.#scrollDate = date;
    this.requestUpdate();
  }

  protected override updated(): void {
    const date = this.#scrollDate;
    if (!date) return;
    if (date.slice(0, 7) === this.month) {
      if (this.station?.state === "loading" && !this.readFailed) return;
      const row =
        this.model?.month === this.month &&
        this.renderRoot.querySelector(`td[data-date="${date}"]`);
      if (row) row.scrollIntoView({ block: "nearest" });
      else if (!this.readFailed) return;
    }
    this.#scrollDate = undefined;
  }

  #yearTitles?: { year: number; titles: readonly string[] };
  /** Every month of `year` in every interface language; one array per year, so the stepper's
   *  hidden sizing copies are not rebuilt on each render. */
  #titles(year: number): readonly string[] {
    if (this.#yearTitles?.year !== year)
      this.#yearTitles = {
        year,
        titles: Object.keys(VENUE_SERVICE_STRINGS).flatMap((language) =>
          Array.from({ length: 12 }, (_, index) =>
            formatMonthTitle(
              `${String(year).padStart(4, "0")}-${String(index + 1).padStart(2, "0")}`,
              language,
            ),
          ),
        ),
      };
    return this.#yearTitles.titles;
  }
  #emit<T>(name: string, detail: T): void {
    this.dispatchEvent(new CustomEvent<T>(name, { detail, bubbles: true, composed: true }));
  }

  #dayButton(date: LocalDate): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>(`td[data-date="${date}"] :is(button, input)`);
  }

  #rows(day: Day, chosen: string, names: MonthNames): Row[] {
    const { name } = names;
    const place = placeOnDay(day);
    const placed = (ranges: readonly ServiceRange[]) =>
      ranges.map((range) => ({ ...range, ...place(range) }));
    const departments = chosen
      ? day.departments.filter(({ departmentId }) => departmentId === chosen)
      : day.departments;
    return departments.map((d) => {
      const station = !chosen && names.station(d.departmentId);
      return {
        key: d.departmentId,
        name: name(d.departmentId),
        station,
        ranges: station ? placedStationRanges(day, d.ranges, d.departmentId) : placed(d.ranges),
      };
    });
  }

  #placer({ endMinute }: Day) {
    return ({ start, end }: Placed) =>
      styleMap({
        left: `${(start / endMinute) * 100}%`,
        width: `${((end - start) / endMinute) * 100}%`,
      });
  }

  get #orders(): boolean {
    return this.station !== undefined && !(this.station.state === "ready" && this.station.mixed);
  }

  #noOrders(rows: readonly Row[]): boolean {
    return !this.show && this.#orders && rows.every((row) => !row.ranges.length);
  }

  #describe(day: Day, rows: readonly Row[], names: MonthNames): string[] {
    if (day.closedAllDay) return [];
    if (this.#noOrders(rows)) return [t("month.no_orders")];
    return rows.map((row) => {
      const label = row.station ? `${t("opening.prep_station")} ${row.name}` : row.name;
      if (row.station && !row.ranges.length) return `${label}: ${t("month.no_orders")}`;
      const empty = this.painted?.emptyLabel(day.date, row.key);
      if (!row.ranges.length && empty) return `${label}: ${empty}`;
      if (!row.ranges.length) return format("month.department_closed", { name: row.name });
      if (this.painted)
        return `${label}: ${row.ranges.map((r) => serviceRangeText(r, names)).join(", ")}`;
      const ranges = row.station ? row.ranges : joinPlacedRanges(row.ranges);
      const parts = ranges.map(({ startsAt, endsAt }) => formatTimeRange(startsAt, endsAt));
      return `${label}: ${parts.join(", ")}`;
    });
  }

  #cell(
    day: Day,
    model: OpeningHoursMonth,
    chosen: string,
    tints: Map<string, string>,
    names: MonthNames,
    stop: LocalDate,
  ) {
    const rows = this.#rows(day, chosen, names);
    const none = !this.narrow && this.#noOrders(rows);
    const place = this.#placer(day);
    const isToday = day.date === (this.civilToday ?? model.today);
    const named = dayNameLines(day);
    const lines = [...named];
    if (day.closedAllDay)
      lines[0] = lines[0]
        ? { ...lines[0], name: format("hours.calendar.special_closed", { name: lines[0].name }) }
        : { name: t("hours.closed"), kind: "" };
    const separator = html`<span class="visually-hidden">, </span>`;
    const unseen = this.#describe(day, rows, names).join(", ");
    const nameLines = lines.map(
      (line, index) =>
        html`${index || isToday ? separator : nothing}<span
            class="name ${line.kind}"
            data-test="name"
            title=${line.name}
            >${dayNameWords(line.name)}</span
          >`,
    );
    const around = formatCalendarCellParts(day.date, currentLocale());
    const more = isToday || lines.length > 0;
    const dateTag = html`<span class="top">
      <span class="visually-hidden">${around.before}</span>
      ${this.narrow ? html`<span aria-hidden="true">${formatWeekday(day.date, currentLocale(), "short")} </span>` : nothing}
      <span class="date" data-test="date-heading">${Number(day.date.slice(8))}</span>
      <span class="visually-hidden">${around.after}${more || unseen ? ", " : ""}</span>
      ${isToday ? html`<span class="today" data-test="today">${t("hours.today")}</span>` : nothing}
    </span>`;
    const hours = html`${this.narrow ? nameLines : html`<span class="day-names">${nameLines}</span>`}
    ${
      none && !day.closedAllDay
        ? html`<span class="no-orders" data-test="no-orders">${t("month.no_orders")}</span>`
        : nothing
    }
    ${(none ? [] : rows).map((row) => {
      const empty = !this.narrow && row.station && !row.ranges.length;
      const track = html`<span
        class="track ${empty ? "empty-track" : ""}"
        data-row=${row.key}
        aria-hidden="true"
      >
        ${empty && !day.closedAllDay ? t("month.no_orders") : nothing}
        ${row.ranges.map((range) => {
          const period = names.period(range.periodId ?? "");
          return html`<span
            class="segment"
            data-colour=${period.colour ?? nothing}
            title=${this.painted ? serviceRangeText(range, names) : formatTimeRange(range.startsAt, range.endsAt)}
            style=${place(range)}
          ></span>`;
        })}
      </span>`;
      return html`<span
        class="named-track"
        data-row=${this.painted ? row.key : nothing}
        title=${row.name}
        aria-hidden="true"
      >
        ${
          this.narrow
            ? nothing
            : html`<span class="row-name" data-test="row-name"
                >${row.station ? stationIcon() : nothing}${row.name}</span
              >`
        }
        <span class="track-wrap">${track}${nowMark(this.mark, day)}</span>
      </span>`;
    })}
    ${
      !unseen || none
        ? nothing
        : html`<span class="visually-hidden">${more ? ", " : ""}${unseen}</span>`
    }`;
    const body = html`${dateTag}${this.narrow ? html`<span class="day-hours">${hours}</span>` : hours}`;
    const index = model.days.indexOf(day);
    const joins = (other: Day | undefined) =>
      Boolean(day.specialDay && day.specialDay.id === other?.specialDay?.id);
    return html`<td
      data-date=${day.date}
      data-tint=${(day.seasonId && tints.get(day.seasonId)) || nothing}
      ?data-outside=${!day.inMonth}
      ?data-closed=${day.closedAllDay}
      ?data-special=${Boolean(day.specialDay)}
    >
      ${!this.narrow && day.specialDay ? html`<span class="special-run" data-test="special-run" aria-hidden="true" ?data-joins-previous=${index % 7 !== 0 && joins(model.days[index - 1])} ?data-joins-next=${index % 7 !== 6 && joins(model.days[index + 1])}></span>` : nothing}
      ${calendarDateControl(this.selection, this.#dayPicker, {
        date: day.date,
        body,
        stop: day.date === stop,
        today: isToday,
        name: this.selection
          ? [
              formatLongDate(day.date),
              isToday && t("hours.today"),
              ...lines.map((line) => line.name),
              unseen,
            ]
              .filter(Boolean)
              .join(", ")
          : "",
      })}
    </td>`;
  }

  override render() {
    const current = this.month || this.model?.month;
    if (!current) return nothing;
    const model = this.model?.month === current ? this.model : undefined;
    const chosen = model ? chosenDepartment(model.days[0]!, this.departmentId) : "";
    const names = monthNames(this.departments);
    const target = (by: number) => addMonths(current, by);
    const blocked = (by: number) => target(by) < FIRST_MONTH || target(by) > LAST_MONTH;
    const year = Number(current.slice(0, 4));
    return html`<div class="head" data-calendar-toolbar>
        ${periodStepper({
          title: html`<h2 id="month-title" data-test="month" aria-live="polite">
            ${formatMonthTitle(current, currentLocale())}
          </h2>`,
          candidates: this.#titles(year),
          previousLabel: t("month.previous"),
          nextLabel: t("month.next"),
          previousDisabled: blocked(-1),
          nextDisabled: blocked(1),
          onStep: (by) => this.#emit("month-change", { month: target(by) }),
          todayLabel: t("hours.today"),
          onToday: () => this.#emit("month-today", undefined),
        })}
        ${model ? this.#tools(model, chosen, names) : nothing}
        <slot name="calendar-selection"></slot>
      </div>
      <slot name="calendar-header"></slot>
      ${model && !this.#phoneHeader.matches ? calendarKey("month", this.show === "online", this.painted) : nothing}
      ${model ? this.#body(model, chosen, names) : nothing}
      ${model && this.#phoneHeader.matches ? calendarKey("month", this.show === "online", this.painted) : nothing}
      ${
        model && !this.readOnly && !this.selection && !this.station
          ? calendarSelection({
              dates: this.#dayPicker.dates,
              clear: () => {
                const date = this.#dayPicker.focusDate ?? this.#dayPicker.dates[0]!;
                this.#dayPicker.clear();
                this.#dayButton(date)?.focus();
              },
              open: () =>
                this.#emit<CalendarDaysOpen>("calendar-days-open", {
                  date: this.#dayPicker.dates[0]!,
                  dates: this.#dayPicker.dates,
                }),
            })
          : nothing
      }`;
  }

  #body(model: OpeningHoursMonth, chosen: string, names: MonthNames) {
    if (this.show === "online")
      return this.painted
        ? this.#grid(this.painted.model, "", monthNames(this.painted.departments))
        : nothing;
    const station = this.station;
    if (!station || (station.state === "loading" && this.show === "all"))
      return this.#grid(model, chosen, names);
    if (station.state === "loading") return nothing;
    return html`${
      this.show && !this.narrow
        ? html`<p class="rows" data-test="rows">
            ${t("month.rows")}
            ${station.departments.map((row, index) => html`${index ? " · " : ""}${row.station ? stationIcon() : nothing}${row.name}`)}
          </p>`
        : nothing
    }
    ${this.#grid(station.model, "", monthNames(station.departments))}`;
  }

  #tools(model: OpeningHoursMonth, chosen: string, names: MonthNames) {
    return showPicker({
      model,
      chosen,
      names,
      onDepartment: (departmentId) => this.#emit("month-department-change", { departmentId }),
      stations: this.stations,
      stationId: this.station?.id ?? "",
      onlineLabel: this.onlineLabel,
      show: this.show,
      onShow: (show) => this.#emit("month-show-change", { show }),
      onStation: (stationId) => this.#emit("month-station-change", { stationId }),
    });
  }

  #grid(model: OpeningHoursMonth, chosen: string, names: MonthNames) {
    const tints = seasonTints(model.seasons);
    const days = this.narrow ? model.days.filter((day) => day.inMonth) : model.days;
    const stop =
      [this.#dayPicker.focusDate, this.civilToday ?? model.today].find(
        (date): date is LocalDate => date != null && days.some((day) => day.date === date),
      ) ?? days.find((day) => day.inMonth)!.date;
    const on = this.#dayPicker.handlers;
    const rows = this.narrow
      ? days.map((day) => [day])
      : Array.from({ length: days.length / 7 }, (_, row) => days.slice(row * 7, row * 7 + 7));
    return html`${this.narrow ? this.#rowOrder(this.#rows(days[0]!, chosen, names)) : nothing}
      <table
        class=${this.narrow ? "picking phone-month" : "picking"}
        role=${this.narrow ? "grid" : nothing}
        aria-labelledby=${this.narrow ? "month-title" : nothing}
        @pointerdown=${on?.pointerdown}
        @click=${on?.click}
        @dblclick=${on?.dblclick}
        @keydown=${on?.keydown}
        @contextmenu=${on?.contextmenu}
      >
        ${
          this.narrow
            ? nothing
            : html`<thead>
                <tr>
                  ${Array.from({ length: 7 }, (_, index) => {
                    const date = addDays(A_MONDAY, index);
                    return html`<th
                      scope="col"
                      data-test="weekday"
                      abbr=${formatWeekday(date, currentLocale(), "long")}
                    >
                      ${formatWeekday(date, currentLocale(), "short")}
                    </th>`;
                  })}
                </tr>
              </thead>`
        }
        <tbody>
          ${rows.map(
            (row) =>
              html`<tr>
                ${row.map((day) => this.#cell(day, model, chosen, tints, names, stop))}
              </tr>`,
          )}
        </tbody>
      </table>`;
  }

  #rowOrder(rows: readonly Row[]) {
    if (!rows.length) return nothing;
    return html`<p class="rows phone-rows" data-test="rows">
      ${rows.map(
        (row, i) =>
          html`${i ? " · " : ""}${
              rows.length === 1
                ? nothing
                : i === 0
                  ? t("month.top_bar")
                  : i === rows.length - 1
                    ? t("month.bottom_bar")
                    : nothing
            }
            ${row.station ? stationIcon() : nothing}<strong>${row.name}</strong>`,
      )}
    </p>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "opening-hours-month": OpeningHoursMonthView;
  }
}
