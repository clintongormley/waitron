import { formatBusinessDate } from "@waitron/dashboard-kit";
import { formatAbsoluteDate, formatMonthTitle, formatDateRange } from "@waitron/shared";

import type { ManagerHours, PersonHours } from "@waitron/dashboard-modules";
import { localTimeOccurrences } from "@waitron/venue-service/hours-occurrences";
import { attendanceDaySuffix } from "@waitron/dashboard-modules";
import { MS_PER_DAY, wallClock } from "./date-utils.js";
import { currentLocale } from "./i18n/t.js";

type Period = ManagerHours["period"];
const utc = (date: string) => new Date(date);
const dateOf = (date: Date) => date.toISOString().slice(0, 10);
const previousDay = (date: string) => new Date(utc(date).getTime() - MS_PER_DAY);

// The approval sentence supplies the final full stop even when the month is abbreviated.
export function approvalMessageDate(date: string): string {
  return formatBusinessDate(date, currentLocale()).replace(/\.$/, "");
}

export function wholeMonth(period: Period): boolean {
  return (
    period.start.endsWith("-01") &&
    period.end.endsWith("-01") &&
    dateOf(previousDay(period.end)).slice(0, 7) === period.start.slice(0, 7)
  );
}

export function periodLabel(period: Period): string {
  return wholeMonth(period)
    ? formatMonthTitle(period.start.slice(0, 7), currentLocale())
    : formatDateRange(period.start, dateOf(previousDay(period.end)), currentLocale());
}

export function periodStep(period: Period, direction: -1 | 1): string {
  return direction === -1 ? dateOf(previousDay(period.start)) : period.end;
}

export function requestedPeriodLabel(from: Period, date: string): string {
  if (date === from.start) return periodLabel(from);
  if (!wholeMonth(from)) return formatAbsoluteDate(date, currentLocale());
  const at = utc(date);
  at.setUTCDate(1);
  const start = dateOf(at);
  at.setUTCMonth(at.getUTCMonth() + 1);
  return periodLabel({ start, end: dateOf(at) });
}

const labelCandidates = new Map<string, readonly string[]>();

/** One sample year's labels from `periodLabel` and `requestedPeriodLabel` for monthly, weekly and
 *  fortnightly pay periods in the current language, so ‹ › and Today stay put while stepping. */
export function periodLabelCandidates(monthly = false): readonly string[] {
  const locale = currentLocale();
  const key = monthly ? locale + "-month" : locale;
  let labels = labelCandidates.get(key);
  if (!labels) {
    const day = (date: string, days: number) =>
      dateOf(new Date(utc(date).getTime() + days * MS_PER_DAY));
    const firstOfMonth = (index: number) => dateOf(new Date(Date.UTC(2026, index, 1)));
    const week = { start: "2026-01-05", end: "2026-01-12" };
    const months = Array.from({ length: 12 }, (_, index) =>
      periodLabel({ start: firstOfMonth(index), end: firstOfMonth(index + 1) }),
    );
    labels = monthly
      ? months
      : [
          ...new Set([
            ...months,
            ...months.map((_, index) => requestedPeriodLabel(week, day(firstOfMonth(index), 27))),
            ...Array.from({ length: 53 }, (_, index) => {
              const start = day("2025-12-29", index * 7);
              return [7, 14].map((length) => periodLabel({ start, end: day(start, length) }));
            }).flat(),
          ]),
        ];
    labelCandidates.set(key, labels);
  }
  return labels;
}

export function hoursZone(view: PersonHours, date: string): string {
  const saved = view.closures.find(({ period }) => period.start <= date && date < period.end);
  return saved?.clock.timeZone ?? view.clock.timeZone;
}

export function hoursDate(date: string, periodStart?: string): string {
  const label = formatBusinessDate(date);
  return periodStart && date.slice(0, 4) !== periodStart.slice(0, 4)
    ? `${label} ${date.slice(0, 4)}`
    : label;
}

export function hoursTime(
  at: string,
  offset: number,
  timeZone: string,
  workDate?: string,
  periodStart?: string,
): string {
  const { date, time } = wallClock(at, offset);
  const label = workDate === undefined ? `${hoursDate(date, periodStart)}, ${time}` : time;
  const daySuffix = workDate === undefined ? "" : attendanceDaySuffix(date, workDate);
  if (localTimeOccurrences(date, time, timeZone).length < 2) return label + daySuffix;
  const abs = Math.abs(offset);
  const hours = String(Math.floor(abs / 60)).padStart(2, "0");
  const minutes = String(abs % 60).padStart(2, "0");
  return `${label} ${offset < 0 ? "-" : "+"}${hours}:${minutes}${daySuffix}`;
}
