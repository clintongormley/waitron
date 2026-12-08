import { currentLocale } from "@waitron/dashboard-kit";
import {
  formatBusinessDate,
  formatDayNumber,
  formatTimeRange,
  formatWeekday,
} from "@waitron/shared";
import type { StaffingBlock } from "../slots.js";
import { peopleNeeded } from "./strings.js";

/** A Monday, so its week names the columns Monday first. */
const A_MONDAY = Date.UTC(2024, 0, 1);
export const DAY_MS = 86_400_000;

export const utc = (date: string) => new Date(`${date}T00:00:00Z`);

/** The `index`-th day of a week, Monday 0. */
export const mondayFirst = (index: number) => new Date(A_MONDAY + index * DAY_MS);

/** A day of a week by its JavaScript weekday, Sunday 0. */
export const weekdayDate = (weekday: number) => mondayFirst((weekday + 6) % 7);

export const dateLabel = (date: string) => formatBusinessDate(date, currentLocale());

export function gridDayLabel(date: string): string {
  const locale = currentLocale();
  return `${formatWeekday(date, locale, "short")} ${formatDayNumber(date, locale)}`;
}

export function formatStaffingBlock(
  { headcount, startsAt, endsAt }: Pick<StaffingBlock, "headcount" | "startsAt" | "endsAt">,
  roleName: string | undefined,
  { keepTimeTogether = false }: { keepTimeTogether?: boolean } = {},
) {
  const time = formatTimeRange(startsAt, endsAt);
  const count = `×${headcount}`;
  const countAndTime = keepTimeTogether
    ? `${count}\u00a0${formatTimeRange(startsAt, `\u2060${endsAt}`)}`
    : `${count} ${time}`;
  return {
    text: [roleName, countAndTime].filter(Boolean).join(" "),
    spokenText: [roleName, peopleNeeded(headcount), time].filter(Boolean).join(", "),
  };
}
