import {
  calendarDateKey,
  formatBusinessDate,
  formatClockTime,
  formatMonthName,
  formatWeekdayDate,
  type BusinessDayClock,
} from "@waitron/shared";
import { currentLocale } from "@waitron/dashboard-kit";
import { openDates, type Opens } from "../../online/opens.js";
import { tf } from "../strings.js";

export function openingPreview(opens: Opens, now: Date, clock: BusinessDayClock) {
  const locale = currentLocale();
  const { furthest, next } = openDates(opens, now, clock);
  if (opens.kind === "daily")
    return tf("booking.until_day", { date: formatWeekdayDate(furthest, locale) });
  const opening = {
    date: formatWeekdayDate(calendarDateKey(next.at, clock.timeZone), locale),
    time: formatClockTime(next.at, clock.timeZone),
  };
  return opens.kind === "weekly"
    ? tf("booking.next_week", { ...opening, week: formatBusinessDate(next.from, locale) })
    : tf("booking.next_month", {
        ...opening,
        month: formatMonthName(Number(next.from.slice(5, 7)), locale),
      });
}
