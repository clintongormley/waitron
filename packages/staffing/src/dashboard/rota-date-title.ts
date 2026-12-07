import { formatMonthTitle, formatDateRange } from "@waitron/shared";
import { currentLocale } from "@waitron/dashboard-kit";

import { DAY_MS, utc } from "./format.js";
import { STAFFING_STRINGS } from "./strings.js";

export function rotaWeekTitle(monday: string, language = currentLocale()): string {
  const sunday = new Date(utc(monday).getTime() + 6 * DAY_MS).toISOString().slice(0, 10);
  return formatDateRange(monday, sunday, language);
}

let titles: string[] | undefined;

/** Sharing the same widest title keeps the neighbouring buttons in place across views. */
export function rotaTitleCandidates(): readonly string[] {
  return (titles ??= Object.keys(STAFFING_STRINGS).flatMap((language) => [
    ...Array.from({ length: 52 }, (_, index) =>
      rotaWeekTitle(
        new Date(Date.UTC(2026, 0, 5 + index * 7)).toISOString().slice(0, 10),
        language,
      ),
    ),
    ...Array.from({ length: 12 }, (_, index) =>
      formatMonthTitle(`2026-${String(index + 1).padStart(2, "0")}`, language),
    ),
  ]));
}
