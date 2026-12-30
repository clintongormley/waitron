import { html } from "lit";
import "@waitron/ui/src/components/wt-segmented-control.js";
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
  return html`<wt-segmented-control
    name="calendarSpan"
    hide-label
    label=${t("calendar.span")}
    data-test="view-switch"
    .options=${[
      { value: "year", label: t("calendar.year") },
      { value: "month", label: t("calendar.month") },
      { value: "week", label: t("calendar.week") },
    ]}
    .value=${live(view)}
    ?disabled=${disabled}
    @wt-change=${(event: CustomEvent<{ value: CalendarSpan }>) => {
      event.stopPropagation();
      select(event.detail.value);
    }}
  ></wt-segmented-control>`;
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

/** Keep the request only while the matching read is still on its way. */
export function scrollCalendarToToday(root: ParentNode, date: LocalDate): LocalDate | undefined {
  const year = root.querySelector("opening-hours-year");
  const month = root.querySelector("opening-hours-month");
  const key = date.slice(0, 7);
  const view = year ?? month;
  if (!view) return;
  if (year) {
    if (year.year !== Number(date.slice(0, 4)) || year.readFailed) return;
    if (year.model?.year !== year.year) return date;
  } else if (month) {
    if (month.month !== key) return;
    if (month.model?.month !== key) return date;
  }
  const selector = year ? `[data-month="${key}"]` : `td[data-date="${date}"]`;
  void view.updateComplete.then(() => {
    view.shadowRoot?.querySelector(selector)?.scrollIntoView({ block: "nearest" });
  });
}
