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
export function yearMinutes(
  { includePlan, usedMinutes }: { includePlan: boolean; usedMinutes: number },
  {
    plannedMinutes,
    contractedMinutes,
  }: { plannedMinutes: number; contractedMinutes: number | null },
) {
  const extra =
    includePlan && contractedMinutes ? Math.max(0, plannedMinutes - contractedMinutes) : 0;
  return usedMinutes + extra;
}

export function yearHours(minutes: number, limit: number | null) {
  const { format } = numberFormat(currentLocale(), {});
  const hours = (value: number) => format(Math.round(value / 60));
  return hours(minutes) + (limit === null ? "" : " / " + hours(limit)) + " h";
}

export function yearTone(minutes: number, limit: number | null) {
  if (limit === null) return undefined;
  if (minutes > limit) return "danger";
  return limit > 0 && minutes >= limit * 0.9 ? "warning" : undefined;
}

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
