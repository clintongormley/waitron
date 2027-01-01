import { currentLocale } from "@waitron/dashboard-kit";
import {
  numberFormat,
  formatMonthName,
  businessDayAt,
  formatDayLength,
  formatTimeRange,
} from "@waitron/shared";
import { shortAttendanceLabel, storedAttendanceTime } from "@waitron/workforce/hours-time";
import type { RotaWeek } from "../staffing-types.js";
import { tf } from "./strings.js";
export function fullMonthText({
  month,
  minutes,
  fullTimeMinutes,
}: {
  month: string;
  minutes: number;
  fullTimeMinutes: number;
}) {
  const locale = currentLocale();
  const { format } = numberFormat(locale, {});
  const hours = (value: number) => format(Math.round(value / 60)) + " h";
  return tf("staffing.year.full_month", {
    time: hours(minutes),
    month: formatMonthName(Number(month.slice(5)), locale),
    full: hours(fullTimeMinutes),
  });
}
export const wallTime = (instant: string, offset: number): string =>
  new Date(Date.parse(instant) + offset * 60000).toISOString().slice(11, 16);
export function shiftTime(s: RotaWeek["shifts"][number]): string {
  const start = storedAttendanceTime(s.startsAt, s.startsOffsetMinutes);
  const end = storedAttendanceTime(s.endsAt, s.endsOffsetMinutes);
  return formatTimeRange(
    shortAttendanceLabel(start, s.businessDay),
    shortAttendanceLabel(end, s.businessDay),
  );
}
export function hours(
  person: Pick<RotaWeek["people"][number], "plannedMinutes" | "contractedMinutes">,
): string {
  const { plannedMinutes, contractedMinutes } = person;
  if (!contractedMinutes) return formatDayLength(plannedMinutes);
  return tf("staffing.rota.hours", {
    planned:
      plannedMinutes % 60 === 0 && contractedMinutes > 0 && contractedMinutes % 60 === 0
        ? String(plannedMinutes / 60)
        : formatDayLength(plannedMinutes),
    contract: formatDayLength(contractedMinutes),
  });
}

/** The venue's business day now. The read gives only its own week's changeovers, so a day just
 *  outside the week is taken to change over as its nearest day in the week does. */
export function businessDayNow(read: RotaWeek): string {
  const [first, ...rest] = read.days;
  const cutoverChanges = rest
    .filter((d, i) => d.cutover !== read.days[i]!.cutover)
    .map((d) => ({ effectiveBusinessDay: d.businessDay, dayCutover: d.cutover }));
  return businessDayAt(
    { timeZone: read.timeZone, dayCutover: first!.cutover, cutoverChanges },
    new Date(),
  );
}
