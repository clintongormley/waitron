import { currentLocale } from "@waitron/dashboard-kit";
import { formatDateRange } from "@waitron/shared";
import { css, html, nothing, type LitElement, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import { togglePillTick } from "@waitron/ui";
import { HOURS_RANGE_MAX_DAYS, type LocalDate } from "../hours-types.js";
import { addDays } from "../hours-rules.js";
import { format } from "./hours-view.js";
import { datesIn, type DayPicker, type DayRun } from "./day-picking.js";
import type { OpeningHoursApi } from "./opening-hours-client.js";
import type { OpeningHoursMonth, OpeningHoursYear } from "../opening-hours-calendar.js";
import { t } from "./strings.js";

export const calendarSelectionStyles = css`
  .calendar-selection {
    position: sticky;
    inset-block-end: 0;
    z-index: 1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2);
    margin-block-start: var(--wt-space-2);
    padding: var(--wt-space-3);
    border: var(--wt-field-line-width) solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface-raised);
    box-shadow: var(--wt-shadow-1);
  }
  .calendar-selection .summary {
    flex: 1 1 auto;
    overflow-wrap: anywhere;
  }
`;

export const calendarSelectModeStyles = css`
  .select-days {
    min-height: var(--wt-tap-min);
    padding: var(--wt-space-2) var(--wt-space-4);
    border: var(--wt-field-line-width-active) solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
    color: var(--wt-color-text);
    --wt-action-native-icon-color: currentColor;
    font: inherit;
    font-weight: var(--wt-font-weight-bold);
    cursor: pointer;
  }
  .select-days[aria-pressed="true"] {
    display: inline-flex;
    align-items: center;
    gap: var(--wt-space-1);
    background: var(--wt-color-text);
    color: var(--wt-color-surface);
    border-color: var(--wt-color-text);
  }
  .select-days > .toggle-pill-tick {
    flex: none;
  }
  @media (forced-colors: active) {
    .select-days[aria-pressed="true"] {
      forced-color-adjust: none;
      background: Highlight;
      color: HighlightText;
      border-color: Highlight;
    }
    .select-days:focus-visible {
      outline-color: Highlight;
    }
  }
  .selection-hint {
    margin: var(--wt-space-2) 0 0;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .calendar-selection[data-mode] {
    box-shadow: var(--wt-shadow-2);
  }
`;

export const calendarTickStyles = css`
  .calendar-tick {
    position: relative;
    min-block-size: var(--wt-tap-min);
    cursor: pointer;
    -webkit-touch-callout: none;
  }
  label.calendar-tick:is(.day, .week-tick):has(input:checked) {
    --calendar-tick-outline: var(--wt-color-primary);
    background: var(--wt-color-row-selected);
    box-shadow: inset 0 0 0 var(--wt-field-line-width-active) var(--wt-color-primary);
  }
  .calendar-tick input {
    z-index: 1;
    inline-size: calc(var(--wt-space-4) + var(--wt-field-line-width-active));
    aspect-ratio: 1;
    margin: 0;
    accent-color: var(--wt-color-primary);
    cursor: inherit;
  }
  .calendar-tick.day input {
    position: absolute;
    inset-block-start: calc(var(--wt-space-1) / 2);
    inset-inline-end: calc(var(--wt-space-1) / 2);
  }
  .calendar-tick:has(input:focus-visible) {
    outline: var(
      --pointer-focus-ring,
      var(--wt-field-line-width-active) solid var(--wt-color-focus)
    );
    outline-offset: calc(-1 * var(--wt-field-line-width-active));
  }
`;

export interface CalendarTicks {
  dates: readonly LocalDate[];
  change(date: LocalDate, checked: boolean): void;
  add(run: DayRun): void;
}

export class CalendarSelectMode {
  #ticks?: CalendarTicks;

  constructor(private readonly host: LitElement) {}

  get ticks() {
    return this.#ticks;
  }

  #set(dates?: readonly LocalDate[]) {
    this.#ticks = dates && { dates, change: this.#change, add: this.#add };
    this.host.requestUpdate();
  }

  #change = (date: LocalDate, checked: boolean) => {
    const dates = this.ticks?.dates;
    if (dates)
      this.#set(checked ? [...new Set([...dates, date])].sort() : dates.filter((d) => d !== date));
  };

  #add = (run: DayRun) => {
    if (this.ticks) this.#set([...new Set([...this.ticks.dates, ...datesIn(run)])].sort());
  };

  clear() {
    if (this.ticks) this.#set([]);
  }

  toggle(closeBox: () => void) {
    return html`<button
      slot="calendar-selection"
      class="select-days"
      data-test="select-days"
      type="button"
      aria-pressed=${Boolean(this.ticks)}
      @click=${() => {
        if (!this.ticks) closeBox();
        this.#set(this.ticks ? undefined : []);
      }}
    >
      ${this.ticks ? togglePillTick() : nothing}${t(
        this.ticks ? "calendar.selecting_days" : "calendar.select_days",
      )}
    </button>`;
  }

  hint() {
    return this.ticks
      ? html`<p class="selection-hint">${t("calendar.selection_hint")}</p>`
      : nothing;
  }

  bar(open: (dates: readonly LocalDate[]) => void, failure?: readonly LocalDate[]) {
    const ticks = this.ticks;
    if (!ticks) return nothing;
    const resetAndFocus = (dates?: readonly LocalDate[]) => {
      this.#set(dates);
      this.host.renderRoot.querySelector<HTMLElement>(".select-days")?.focus();
    };
    return calendarSelection({
      dates: ticks.dates,
      failed: failure === ticks.dates,
      clear: () => resetAndFocus([]),
      done: () => resetAndFocus(),
      open: () => open(ticks.dates),
    });
  }
}

interface CalendarDateControl {
  date: LocalDate;
  body: TemplateResult | string;
  name: string;
  stop: boolean;
  today?: boolean;
  title?: string;
  week?: boolean;
}

export function calendarDateControl(
  ticks: CalendarTicks | undefined,
  picker: DayPicker,
  { date, body, name, stop, today, title, week }: CalendarDateControl,
) {
  if (!ticks)
    return html`<button
      type="button"
      class="day"
      tabindex=${stop ? 0 : -1}
      aria-pressed=${picker.isPicked(date) ? "true" : "false"}
      aria-label=${name || nothing}
      title=${title || nothing}
      aria-current=${today ? "date" : nothing}
    >
      ${body}
    </button>`;
  return html`<label
    class=${week ? "calendar-tick week-tick" : "calendar-tick day"}
    data-date=${date}
    title=${title || nothing}
    aria-current=${today ? "date" : nothing}
  >
    ${body}
    <input
      type="checkbox"
      name="selectedDate"
      value=${date}
      aria-label=${name}
      tabindex=${stop ? 0 : -1}
      .checked=${live(ticks.dates.includes(date) || (picker.dragging && picker.isPicked(date)))}
      @change=${(event: Event) => ticks.change(date, (event.target as HTMLInputElement).checked)}
    />
  </label>`;
}

export async function tickedSpecialDay(
  api: OpeningHoursApi,
  date: LocalDate,
  month?: OpeningHoursMonth,
  year?: OpeningHoursYear,
) {
  const matches = (day: { date: LocalDate }) => day.date === date;
  const shown = month?.days.find(matches) ?? year?.days.find(matches);
  const found = shown ?? (await api.readMonth(date.slice(0, 7))).days.find(matches);
  return found?.specialDay?.id ?? null;
}

export function calendarSelection(options: {
  dates: readonly LocalDate[];
  clear: () => void;
  open: () => void;
  done?: () => void;
  failed?: boolean;
}) {
  const { dates, clear, open, done, failed } = options;
  if (dates.length < (done ? 1 : 2)) return nothing;
  const tooMany = Boolean(done) && dates.length > HOURS_RANGE_MAX_DAYS;
  const count =
    dates.length === 1
      ? t("calendar.selection_count_one")
      : format("calendar.selection_count", { count: String(dates.length) });
  const runs: [LocalDate, LocalDate][] = [];
  for (const date of dates) {
    const last = runs.at(-1);
    if (last && addDays(last[1], 1) === date) last[1] = date;
    else runs.push([date, date]);
  }
  const ranges = runs.map(([from, to]) => formatDateRange(from, to, currentLocale())).join(" · ");
  const summary = done ? ranges.replace(/\s*–\s*/g, "–") : ranges;
  return html`<div
    class="calendar-selection"
    data-test="selection-bar"
    ?data-mode=${done !== undefined}
    role="region"
    aria-label=${t("calendar.selection")}
  >
    <span class="summary" aria-live="polite"
      >${done ? html`<strong>${count}</strong>` : count} ·
      ${tooMany ? format("calendar.selection_limit", { limit: String(HOURS_RANGE_MAX_DAYS) }) : summary}</span
    >
    ${failed ? html`<span role="alert" data-test="special-read-error">${t("calendar.selection_read_error")}</span>` : nothing}
    <wt-button variant="secondary" data-test="clear-selection" @click=${clear}
      >${t("calendar.clear_selection")}</wt-button
    >
    ${
      done
        ? html`<wt-button variant="secondary" data-test="done-selection" @click=${done}
            >${t("calendar.selection_done")}</wt-button
          >`
        : nothing
    }
    <wt-button variant="primary" data-test="open-selection" ?disabled=${tooMany} @click=${open}
      >${t("day.make_special")}</wt-button
    >
  </div>`;
}
