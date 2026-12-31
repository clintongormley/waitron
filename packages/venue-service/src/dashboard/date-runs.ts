import { currentLocale } from "@waitron/dashboard-kit";
import { formatDateRange } from "@waitron/shared";
import type { LocalDate } from "../hours-types.js";
import { addDays } from "../hours-rules.js";
import { formatShortDate } from "./hours-view.js";

/** Sorted dates as runs of consecutive dates, each its first and last date. */
export function runsOf(
  dates: readonly LocalDate[],
  shown?: (date: LocalDate) => LocalDate,
): [LocalDate, LocalDate][] {
  const runs: [LocalDate, LocalDate][] = [];
  for (const date of dates) {
    const last = runs.at(-1);
    if (
      last &&
      addDays(last[1], 1) === date &&
      (!shown || addDays(shown(last[1]), 1) === shown(date))
    )
      last[1] = date;
    else runs.push([date, date]);
  }
  return runs;
}

export function sameMonthRange(first: string, last: string, years: boolean, joiner = ""): string {
  const locale = currentLocale();
  if (locale === "eu-ES")
    return formatDateRange(first, last, locale, years).replace("–", "–" + joiner);
  return `${Number(first.slice(8))}–${joiner}${formatShortDate(last, years)}`;
}

/** The dates as runs, "14–⁠15 Dec, 25 Dec", in the dashboard's language; "" for none. A run inside
 *  one month joins its day numbers with an en dash and a word joiner so a line never breaks after the dash. */
export function formatDateRuns(dates: readonly LocalDate[]): string {
  const sorted = [...new Set(dates)].sort();
  const years = new Set(sorted.map((date) => date.slice(0, 4))).size > 1;
  const label = (day: LocalDate) => formatDateRange(day, day, currentLocale(), years);
  return runsOf(sorted)
    .map(([first, last]) => {
      if (first === last) return label(first);
      if (first.slice(0, 7) === last.slice(0, 7))
        return sameMonthRange(first, last, years, "\u2060").replaceAll(" ", "\u00a0");
      return `${label(first)} – ${label(last)}`;
    })
    .join(", ");
}
