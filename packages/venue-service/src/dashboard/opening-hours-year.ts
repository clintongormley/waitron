import { currentLocale } from "@waitron/dashboard-kit";
import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import { compareHolidayFacts, holidayDateName, holidayDisplayName } from "../holiday-naming.js";
import type { LocalDate } from "../hours-types.js";
import { addDays } from "../hours-rules.js";
import type { OpeningHoursYear, OpeningHoursYearDay } from "../opening-hours-calendar.js";
import { MONTHS, monthGrid } from "./calendar-grid.js";
import { areaAddress, nationalCoverage } from "./holiday-coverage-text.js";
import {
  dateAroundDay,
  format,
  formatLongDate,
  formatMonthName,
  formatShortDate,
  formatWeekday,
} from "./hours-view.js";
import { seasonOn } from "../season-rules.js";
import { seasonTints, seasonTintStyles } from "./season-tint.js";
import { DayPicker } from "./day-picking.js";
import {
  calendarSelection,
  calendarSelectionStyles,
  calendarDateControl,
  calendarTickStyles,
  type CalendarTicks,
} from "./calendar-selection.js";
import type { CalendarDayOpen, CalendarDaysOpen } from "./opening-hours-month.js";
import type { SpecialDaysApi } from "./special-days-client.js";
import { t } from "./strings.js";

type Key = Parameters<typeof t>[0];

export type HolidayAreaWrites = Pick<SpecialDaysApi, "saveHolidayArea" | "rereadWatches">;

/** The year as it begins a date: four digits, so year 100 is `0100`. */
const yearKey = (year: number) => String(year).padStart(4, "0");

/** A Monday, so its week names the columns Monday first. */
const A_MONDAY = "2024-01-01";

/** A year of the venue's days in twelve months, tinted by season and marked for public holidays,
 *  special days and closed days, drawn from the server's year read alone. A date sends
 *  `calendar-day-open`, and an editor's opened run `calendar-days-open`; ‹ › send `year-change`
 *  and a month's name `year-month-open`. */
@customElement("opening-hours-year")
export class OpeningHoursYearView extends LitElement {
  static override styles = [
    calendarSelectionStyles,
    calendarTickStyles,
    baseStyles,
    seasonTintStyles,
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
      .today-line {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-1);
        align-items: baseline;
      }
      .today-line span,
      .key,
      .mark-detail {
        color: var(--wt-color-text-muted);
      }
      .head h2,
      .today-line strong {
        font-size: calc((var(--wt-font-size-lg) + var(--wt-font-size-xl)) / 2);
      }
      .head h2 {
        margin: 0;
        font-variant-numeric: tabular-nums;
      }
      .note {
        margin: 0 0 var(--wt-space-2);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .notes {
        margin: 0 0 var(--wt-space-2);
        padding: 0;
        list-style: none;
      }
      .warning {
        color: var(--wt-color-text);
      }
      .months {
        display: grid;
        grid-template-columns: repeat(
          auto-fill,
          minmax(
            min(
              100%,
              max(calc(var(--wt-modal-compact-width) / 2), calc((100% - 3 * var(--wt-space-3)) / 4))
            ),
            1fr
          )
        );
        gap: var(--wt-space-3);
      }
      .month {
        min-width: 0;
        border: var(--wt-field-line-width-active) solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        padding: var(--wt-space-2);
        background: var(--wt-color-surface);
      }
      .month[data-current-month] {
        border-color: var(--wt-color-primary);
      }
      .month-heading {
        min-block-size: calc(var(--wt-space-4) + var(--wt-space-2));
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-2);
      }
      .current-month {
        padding: var(--wt-space-1) var(--wt-space-2);
        border-radius: var(--wt-radius-full);
        background: var(--wt-color-row-selected);
        color: var(--wt-color-primary-text);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
      }
      .marks,
      .key {
        margin: 0;
        list-style: none;
        padding: 0;
      }
      .marks {
        min-block-size: calc(3lh + var(--wt-space-2) + 1px);
        border-block-start: 1px solid var(--wt-color-border);
        padding-block-start: var(--wt-space-2);
        margin-block-start: var(--wt-space-2);
        font-size: var(--wt-font-size-sm);
      }
      .key {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-2) var(--wt-space-4);
        margin-block: var(--wt-space-2);
      }
      .key li,
      .marks li {
        display: flex;
        align-items: baseline;
        gap: var(--wt-space-1);
      }
      .marks strong {
        margin-inline-end: var(--wt-space-1);
        white-space: nowrap;
      }
      .sample {
        display: inline-block;
        flex: none;
        position: relative;
        width: calc(var(--wt-space-2) + 1px);
        height: calc(var(--wt-space-2) + 1px);
        color: var(--wt-color-palette-red);
      }
      .sample.special {
        border: 1px solid var(--wt-color-palette-purple);
        border-radius: calc(var(--wt-radius-sm) / 4);
      }
      .key .sample.special {
        border-width: var(--wt-field-line-width-active);
        border-radius: var(--wt-radius-sm);
      }
      .key .sample.holiday {
        border-radius: var(--wt-radius-sm);
        background: var(--wt-color-day-standard);
        overflow: hidden;
      }
      .key .sample {
        width: calc(var(--wt-space-4) + var(--wt-field-line-width-active));
        height: calc(var(--wt-space-4) + var(--wt-field-line-width-active));
        align-self: center;
      }
      .sample.closed {
        border-radius: var(--wt-radius-sm);
        background: var(--wt-color-day-closed);
      }
      .sample.today {
        border: var(--wt-field-line-width-active) solid var(--wt-color-primary);
        border-radius: var(--wt-radius-sm);
        background: var(--wt-color-surface);
      }
      .month-list {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: var(--wt-space-2);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .month-list .month-name {
        min-height: var(--wt-tap-min);
      }
      .month-name {
        padding: 0;
        border: 0;
        background: transparent;
        color: var(--wt-color-primary-text);
        font: inherit;
        font-weight: var(--wt-font-weight-bold);
        cursor: pointer;
      }
      .month-name::first-letter {
        text-transform: uppercase;
      }
      .month-name::after {
        content: " ›" / "";
      }
      .month-name:focus-visible,
      .day:focus-visible {
        outline: var(--wt-field-line-width-active) solid var(--wt-color-focus);
        outline-offset: var(--wt-focus-offset);
      }
      table {
        width: 100%;
        border-collapse: separate;
        border-spacing: var(--wt-space-1);
        table-layout: fixed;
        user-select: none;
        -webkit-touch-callout: none;
        touch-action: manipulation;
      }
      tbody tr {
        height: var(--wt-tap-min);
      }
      th {
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-normal);
        color: var(--wt-color-text-muted);
        text-align: center;
      }
      td {
        padding: 0;
      }
      .calendar-tick.day {
        display: grid;
        place-items: end start;
        padding: var(--wt-space-1);
      }
      .day {
        display: block;
        width: 100%;
        min-height: var(--wt-tap-min);
        padding: 0;
        border: var(--wt-field-line-width-active) solid transparent;
        border-radius: var(--wt-radius-sm);
        background: var(--wt-color-day-standard);
        color: var(--wt-color-on-day-standard);
        font: inherit;
        font-size: var(--wt-font-size-sm);
        text-align: center;
        cursor: pointer;
        touch-action: manipulation;
        -webkit-touch-callout: none;
      }
      td[data-tint] .day {
        background: var(--season-tint);
        color: var(--season-on-tint);
      }
      td.mark-special .day {
        border-color: var(--wt-color-palette-purple);
        font-weight: var(--wt-font-weight-bold);
      }
      td[data-closed] .day {
        background: var(--wt-color-day-closed);
        color: var(--wt-color-on-day-closed);
        font-weight: var(--wt-font-weight-bold);
      }
      td.mark-holiday .day {
        position: relative;
        color: var(--wt-color-holiday-text);
        font-weight: var(--wt-font-weight-bold);
      }
      td.mark-holiday[data-closed] .day {
        color: var(--wt-color-holiday-on-closed);
      }
      td[data-date] .day[aria-current="date"] {
        box-shadow: inset 0 0 0 var(--wt-field-line-width-active) var(--wt-color-primary);
        background: var(--wt-color-surface);
        color: var(--wt-color-primary-text);
        font-weight: var(--wt-font-weight-bold);
      }
      td.mark-holiday .day[aria-current="date"] {
        color: var(--wt-color-holiday-text);
      }
      td[data-date] .day[aria-pressed="true"] {
        background: var(--wt-color-primary);
        color: var(--wt-color-on-primary);
      }
      td.mark-holiday .day::after,
      .sample.holiday::after {
        content: "";
        position: absolute;
        inset-block-start: 0;
        inset-inline-end: 0;
        width: 100%;
        height: 100%;
        background: currentColor;
        clip-path: polygon(0 0, 100% 0, 100% 100%);
      }
      .key .sample.holiday::after {
        width: calc(var(--wt-space-2) + 1px);
        height: calc(var(--wt-space-2) + 1px);
      }
      td.mark-holiday .day::after {
        background: var(--wt-color-palette-red);
        width: calc(var(--wt-space-3) + var(--wt-field-line-width-active));
        height: calc(var(--wt-space-3) + var(--wt-field-line-width-active));
        border-start-end-radius: var(--wt-radius-sm);
      }
      td.mark-holiday[data-closed] .day:not([aria-current="date"])::after {
        background: var(--wt-color-holiday-on-closed);
      }
      @media (forced-colors: active) {
        td[data-date] .day[aria-current="date"] {
          border-color: Highlight;
        }
        td.mark-holiday .day::after,
        .sample.holiday::after {
          forced-color-adjust: none;
          background: CanvasText;
        }
      }
    `,
  ];

  /** The year as the server reads it; the host fetches a new one on `year-change`. */
  @property({ attribute: false }) model?: OpeningHoursYear;
  /** The year the host asked for, ahead of `model` while its read is pending; ‹ › step from it so
   *  presses during the wait add up. 0 steps from `model`. */
  @property({ type: Number }) year = 0;
  /** Set by the host when the year read failed: with no `model`, the month names are still drawn,
   *  as the only way left to a month. */
  @property({ type: Boolean }) readFailed = false;
  @property({ attribute: false }) areaApi?: HolidayAreaWrites;
  @property({ type: Boolean }) readOnly = false;
  @property({ attribute: false }) selection?: CalendarTicks;
  @state() private areaError = "";
  @state() private areaBusy = false;

  @property({ type: Boolean }) scrollOnEntry = false;
  @property() scrollMonth = "";
  @property() today: LocalDate = "";
  #firstRead = true;
  #scrollToday = false;

  get #today(): LocalDate | null {
    return this.today || this.model?.today || null;
  }

  scrollToToday(): void {
    this.#scrollToday = true;
    this.requestUpdate();
  }

  protected override updated(): void {
    if (!this.model || (this.year && this.year !== this.model.year)) return;
    const shouldScroll = this.#scrollToday || (this.#firstRead && this.scrollOnEntry);
    if (this.#scrollToday && this.#today && !this.#today.startsWith(`${yearKey(this.model.year)}-`))
      return;
    const goToToday = this.#scrollToday;
    this.#firstRead = false;
    this.#scrollToday = false;
    if (shouldScroll) {
      const month = this.#today?.slice(0, 7);
      const target =
        !goToToday &&
        this.scrollMonth &&
        this.scrollMonth.startsWith(`${yearKey(this.model.year)}-`)
          ? this.scrollMonth
          : month;
      this.renderRoot
        .querySelector(`[data-month="${target}"]`)
        ?.scrollIntoView({ block: "nearest" });
    }
  }

  #connection = {};
  #dayPicker = new DayPicker(this, {
    button: (date) => this.#dayButton(date),
    canPick: () => !this.readOnly,
    multiple: true,
    ranged: (run) => this.selection?.add(run),
    choose: (date) =>
      this.#emit<CalendarDayOpen>("calendar-day-open", {
        date,
        returnTo: () => this.#dayButton(date),
      }),
    open: (date, _run, _trigger, dates) =>
      this.#emit<CalendarDaysOpen>("calendar-days-open", { date, dates }),
  });
  #areaRequest = {};

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#connection = {};
    this.areaBusy = false;
  }

  protected override willUpdate(changes: PropertyValues<this>): void {
    if (changes.has("selection")) this.#dayPicker.clear();
    if (!changes.has("model")) return;
    const before = changes.get("model") as OpeningHoursYear | undefined;
    if (before?.year !== this.model?.year) {
      this.#dayPicker.clear();
      this.#dayPicker.forgetFocus();
    }
    if (before?.area.addressKey !== this.model?.area.addressKey) {
      this.#areaRequest = {};
      this.areaBusy = false;
      this.areaError = "";
    }
  }

  #emit<T>(name: string, detail: T): void {
    this.dispatchEvent(new CustomEvent<T>(name, { detail, bubbles: true, composed: true }));
  }

  #dayButton(date: LocalDate): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>(`td[data-date="${date}"] :is(button, input)`);
  }

  #month(
    model: OpeningHoursYear,
    month: string,
    days: Map<LocalDate, OpeningHoursYearDay>,
    tints: Map<string, string>,
    stop: LocalDate,
    header: TemplateResult,
  ) {
    const key = `${yearKey(model.year)}-${month}`;
    const grid = monthGrid(key);
    const headingId = `month-${month}`;
    const handlers = this.#dayPicker.handlers;
    const current = key === this.#today?.slice(0, 7);
    return html`<section class="month" data-month=${key} ?data-current-month=${current}>
      <div class="month-heading">
        ${this.#monthName(key, headingId)}
        ${current ? html`<span class="current-month" data-test="current-month">${t("year.this_month")}</span>` : nothing}
      </div>
      <table
        aria-labelledby=${headingId}
        @pointerdown=${handlers.pointerdown}
        @click=${handlers.click}
        @dblclick=${handlers.dblclick}
        @keydown=${handlers.keydown}
        @contextmenu=${handlers.contextmenu}
      >
        <thead>
          ${header}
        </thead>
        <tbody>
          ${Array.from({ length: 6 }, (_, row) => {
            return html`<tr>
              ${Array.from({ length: 7 }, (_, col) => {
                const date = grid[row * 7 + col];
                if (!date?.startsWith(key)) return html`<td></td>`;
                const day = days.get(date);
                const holidayName = holidayDateName(
                  [...(day?.holidays ?? [])],
                  date,
                  "",
                  currentLocale(),
                );
                const name = [
                  formatLongDate(date),
                  day?.specialDay?.name,
                  holidayName,
                  date === this.#today ? t("hours.today") : "",
                  day?.closed ? t("hours.closed") : "",
                ]
                  .filter(Boolean)
                  .join(", ");
                return html`<td
                  class=${
                    [
                      day?.tone === "public_holiday" ? "mark-holiday" : "",
                      day?.specialDay ? "mark-special" : "",
                    ]
                      .filter(Boolean)
                      .join(" ") || nothing
                  }
                  data-date=${date}
                  data-tint=${(day?.seasonId && tints.get(day.seasonId)) || nothing}
                  data-tone=${day?.tone ?? "standard"}
                  ?data-closed=${day?.closed ?? false}
                >
                  ${calendarDateControl(this.selection, this.#dayPicker, {
                    date,
                    body: String(Number(date.slice(8))),
                    name,
                    stop: date === stop,
                    title: day?.specialDay?.name || holidayName,
                    today: date === this.#today,
                  })}
                </td>`;
              })}
            </tr>`;
          })}
        </tbody>
      </table>
      ${this.#marks(
        grid.filter((date) => date.startsWith(key)),
        days,
      )}
    </section>`;
  }

  #marks(dates: readonly LocalDate[], days: ReadonlyMap<LocalDate, OpeningHoursYearDay>) {
    const line = (kind: "holiday" | "special", date: LocalDate, name: string, detail: string) =>
      html`<li>
        <span class="sample ${kind}" aria-hidden="true"></span
        ><span>
          <strong>${formatShortDate(date, false)}</strong> ${name}
          ${detail ? html`<span class="mark-detail"> · ${detail}</span>` : nothing}
        </span>
      </li>`;
    const rows = dates.flatMap((date) => {
      const day = days.get(date);
      if (!day) return [];
      const holidays = new Set(
        [...day.holidays]
          .sort(compareHolidayFacts)
          .map((fact) => holidayDisplayName(fact, currentLocale())),
      );
      const closed = day.closed ? t("hours.closed") : "";
      const special = day.specialDay;
      if (!special) return [...holidays].map((name) => line("holiday", date, name, closed));
      const detail = closed || this.#closing(special);
      if (!holidays.size) return [line("special", date, special.name, detail)];
      const linked = holidays.has(special.name) ? special.name : holidays.values().next().value;
      return [...holidays].map((name) =>
        name === linked
          ? line(
              "holiday",
              date,
              name === special.name ? name : `${name} · ${special.name}`,
              detail,
            )
          : line("holiday", date, name, closed),
      );
    });
    return html`<ul class="marks" data-test="month-marks" role="list">
      ${rows.length ? rows : html`<li class="mark-detail">${t("year.no_marks")}</li>`}
    </ul>`;
  }

  #closing({
    closing,
    partialDepartmentClosing,
  }: NonNullable<OpeningHoursYearDay["specialDay"]>): string {
    if (!closing?.length) return "";
    const label = (endsAt: string | null) =>
      endsAt === null ? t("hours.closed") : format("year.closes", { time: endsAt });
    const first = closing[0]!.endsAt;
    if (
      !partialDepartmentClosing &&
      first !== null &&
      closing.every(({ endsAt }) => endsAt === first)
    )
      return label(first);
    return closing.map(({ department, endsAt }) => `${department} · ${label(endsAt)}`).join(", ");
  }

  #key() {
    const item = (kind: string, label: Key) =>
      html`<li><span class="sample ${kind}" aria-hidden="true"></span>${t(label)}</li>`;
    return html`<ul class="key" role="list">
      ${item("holiday", "year.public_holiday")} ${item("special", "calendar.special_day")}
      ${item("closed", "year.closed_all_day")} ${item("today", "hours.today")}
      <li>${t("year.day_colours")}</li>
    </ul>`;
  }

  #area(model: OpeningHoursYear) {
    const explanation =
      model.area.readiness === "ready"
        ? nothing
        : html`<p class="note" data-test="area-address">${areaAddress(model.area.readiness)}</p>`;
    if (!model.area.options.length) return explanation;
    const chosen = model.area.options.find((item) => item.key === model.area.chosen);
    if (this.readOnly)
      return html`${explanation}
        <p class="note" data-test="area-chosen">
          ${chosen === undefined ? t("holidays.area_none") : holidayDisplayName(chosen, currentLocale())}
        </p>`;
    return html`${explanation}<wt-combobox
        name="holidayArea"
        label=${t("holidays.area")}
        hint=${t("holidays.area_hint")}
        search="never"
        ?required=${model.area.required}
        .value=${model.area.chosen ?? ""}
        .options=${model.area.options.map((option) => ({ value: option.key, label: holidayDisplayName(option, currentLocale()) }))}
        ?disabled=${this.areaBusy || model.area.readiness !== "ready"}
        error=${this.areaError}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          const chooser = event.currentTarget as HTMLElementTagNameMap["wt-combobox"];
          chooser.value = this.model?.area.chosen ?? "";
          const value = event.detail.value;
          if (
            !this.isConnected ||
            this.readOnly ||
            this.areaBusy ||
            !this.areaApi ||
            this.model?.area.readiness !== "ready" ||
            chooser !== this.shadowRoot?.querySelector("[name=holidayArea]") ||
            value === this.model.area.chosen ||
            !this.model.area.options.some((item) => item.key === value)
          )
            return;
          void this.#saveArea(this.areaApi, value);
        }}
      ></wt-combobox>`;
  }

  async #saveArea(api: HolidayAreaWrites, value: string) {
    const connection = this.#connection;
    const request = (this.#areaRequest = {});
    const current = () =>
      this.isConnected && connection === this.#connection && request === this.#areaRequest;
    this.areaBusy = true;
    this.areaError = "";
    try {
      await api.saveHolidayArea(value);
    } catch (error) {
      if (current()) {
        const refusal = error as { code?: string; params?: { field?: string } } | null;
        this.areaError =
          refusal?.code === "holiday.invalid" && refusal.params?.field === "geography"
            ? t("holidays.area_needs_address")
            : refusal?.code === "holiday.invalid" && refusal.params?.field === "areaKey"
              ? t("holidays.area_refused")
              : t("hours.save_error");
      }
      return;
    } finally {
      if (current()) this.areaBusy = false;
    }
    if (current()) api.rereadWatches();
  }

  #notes(model: OpeningHoursYear) {
    const year = String(model.year);
    const state =
      model.holidayCoverage.find((item) => item.year === model.year)?.nationalRegional ?? "unknown";
    if (!model.publicHolidaysAvailable || state === "complete") return nothing;
    const national =
      state === "area_required"
        ? format("calendar.area_required", { year })
        : nationalCoverage(model.year, state);
    return html`<ul class="note notes">
      <li data-test="coverage">${national}</li>
    </ul>`;
  }

  override render() {
    const model = this.model;
    const shown = model?.year ?? this.year;
    if (!shown) return nothing;
    const step = (by: number, test: string, label: Key, glyph: string) =>
      html`<wt-button
        variant="secondary"
        data-test=${test}
        aria-label=${t(label)}
        @click=${() => this.#emit("year-change", { year: (this.year || shown) + by })}
        >${glyph}</wt-button
      >`;
    const head = html`<div class="head" data-calendar-toolbar>
      ${step(-1, "previous-year", "hours.calendar.previous_year", "‹")}
      <h2 data-test="year" aria-live="polite">${shown}</h2>
      ${step(1, "next-year", "hours.calendar.next_year", "›")}
      <wt-button
        variant="secondary"
        data-test="year-today"
        @click=${() => this.#emit("year-today", undefined)}
        >${t("hours.today")}</wt-button
      >
      <slot name="calendar-selection"></slot>
      ${model && this.#today ? this.#todayLine(model, this.#today) : nothing}
    </div>`;
    return html`${head}<slot name="calendar-header"></slot>${
        model ? this.#body(model) : this.readFailed ? this.#monthList(shown) : nothing
      }${
        model && !this.readOnly && !this.selection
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

  #monthName(key: string, id?: string) {
    return html`<button
      type="button"
      class="month-name"
      id=${id ?? nothing}
      data-test="month-name"
      @click=${() => this.#emit("year-month-open", { date: `${key}-01` })}
    >
      ${formatMonthName(Number(key.slice(5)))}
    </button>`;
  }

  #monthList(year: number) {
    return html`<ul class="month-list">
      ${MONTHS.map((month) => {
        const key = `${yearKey(year)}-${month}`;
        return html`<li data-month=${key}>${this.#monthName(key)}</li>`;
      })}
    </ul>`;
  }

  #todayLine(model: OpeningHoursYear, today: LocalDate) {
    const date = dateAroundDay(today, { weekday: "long", day: "numeric", month: "long" });
    const season = seasonOn(model.seasons, today);
    const label = `${date.before}${Number(today.slice(8))}${date.after}`.replace(",", "");
    return html`<div class="today-line">
      <strong>${format("year.today_is", { date: label })}</strong>
      ${season ? html`<span>· ${season.name}</span>` : nothing}
    </div>`;
  }

  #body(model: OpeningHoursYear) {
    const days = new Map(model.days.map((day) => [day.date, day]));
    const tints = seasonTints(model.seasons);
    const header = html`<tr>
      ${Array.from({ length: 7 }, (_, index) => {
        const date = addDays(A_MONDAY, index);
        return html`<th scope="col" abbr=${formatWeekday(date, "long")}>
          ${formatWeekday(date, "narrow")}
        </th>`;
      })}
    </tr>`;
    const prefix = `${yearKey(model.year)}-`;
    const stop =
      [this.#dayPicker.focusDate, this.#today].find(
        (date): date is LocalDate => date != null && date.startsWith(prefix),
      ) ?? `${prefix}01-01`;
    return html` ${
        model.publicHolidaysAvailable
          ? nothing
          : html`<p class="note warning" data-test="holidays-unavailable">
              ${format("year.holidays_unavailable", { year: String(model.year) })}
            </p>`
      }
      ${this.#area(model)} ${this.#notes(model)} ${this.#key()}
      <div class="months">
        ${MONTHS.map((month) => this.#month(model, month, days, tints, stop, header))}
      </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "opening-hours-year": OpeningHoursYearView;
  }
}
