import type { LocalDate } from "../hours-types.js";
import { addDays, weekdayOf } from "../hours-rules.js";

/** The year's months, "01" to "12". */
export const MONTHS = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, "0"));

/** A month, `YYYY-MM`. */
export type Month = string;

/** The months the month read serves: its first week must start in year 0100 or later. */
export const FIRST_MONTH = "0100-02";
export const LAST_MONTH = "9998-12";

const ARROW_OFFSETS: Readonly<Record<string, number>> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -7,
  ArrowDown: 7,
};

export function calendarArrowOffset(key: string): number | undefined {
  return Object.hasOwn(ARROW_OFFSETS, key) ? ARROW_OFFSETS[key] : undefined;
}

export function addMonths(month: Month, months: number): Month {
  const [year, number] = month.split("-").map(Number) as [number, number];
  const total = year * 12 + number - 1 + months;
  const resultYear = Math.floor(total / 12);
  const resultMonth = total - resultYear * 12 + 1;
  return `${String(resultYear).padStart(4, "0")}-${String(resultMonth).padStart(2, "0")}`;
}

export function mondayOf(date: LocalDate): LocalDate {
  return addDays(date, -((weekdayOf(date) + 6) % 7));
}

/** Every date of the weeks that hold `month`, Monday first: the month and its real neighbours. */
export function monthGrid(month: Month): LocalDate[] {
  const first = `${month}-01`;
  const start = mondayOf(first);
  const last = addDays(`${addMonths(month, 1)}-01`, -1);
  const end = addDays(last, (7 - weekdayOf(last)) % 7);
  const dates: LocalDate[] = [];
  for (let date = start; date <= end; date = addDays(date, 1)) dates.push(date);
  return dates;
}
