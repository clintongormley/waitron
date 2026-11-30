import { html } from "lit";
import { live } from "lit/directives/live.js";
import type { LocalDate } from "../hours-types.js";
import { t } from "./strings.js";
import { weekDates } from "./week-rows.js";

export type CalendarSpan = "year" | "month" | "week";

export function calendarSpanSwitch(
  view: CalendarSpan,
  disabled: boolean,
  select: (span: CalendarSpan) => void,
) {
  const spans = [
    ["year", t("calendar.year")],
    ["month", t("calendar.month")],
    ["week", t("calendar.week")],
  ] as const;
  return html`<div
    class="segmented"
    role="radiogroup"
    aria-label=${t("calendar.span")}
    data-test="view-switch"
  >
    ${spans.map(
      ([span, label]) =>
        html`<label
          ><input
            type="radio"
            name="calendarSpan"
            value=${span}
            .checked=${live(view === span)}
            ?disabled=${disabled}
            @change=${() => select(span)}
          /><span>${label}</span></label
        >`,
    )}
  </div>`;
}

export function dateInSpan(prefix: string, picked: LocalDate, today: LocalDate): LocalDate {
  return (
    [picked, today].find((date) => date.startsWith(`${prefix}-`)) ??
    `${prefix}-${prefix.length === 4 ? "01-01" : "01"}`
  );
}

export function dateFromWeek(
  target: CalendarSpan,
  shown: LocalDate,
  narrow: boolean,
  picked: LocalDate,
  requested: LocalDate,
  today: LocalDate,
): LocalDate {
  if (narrow) return shown;
  const dates = weekDates(shown);
  if (target === "month") return dates[0]!;
  return [picked, requested, today].find((date) => dates.includes(date)) ?? dates[0]!;
}

export function pickedInSpan(span: CalendarSpan, date: LocalDate, picked: LocalDate) {
  if (span === "week") return weekDates(date).includes(picked) ? picked : undefined;
  const prefix = date.slice(0, span === "year" ? 4 : 7);
  return picked.startsWith(`${prefix}-`) ? picked : undefined;
}

export function yearScrollMonth(year: number, picked: LocalDate, openedFrom: string) {
  return pickedInSpan("year", String(year).padStart(4, "0"), picked)?.slice(0, 7) ?? openedFrom;
}
