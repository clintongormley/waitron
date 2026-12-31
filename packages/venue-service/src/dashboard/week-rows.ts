import { formatTimeRange } from "@waitron/shared";
import type { LocalDate } from "../hours-types.js";
import { addDays } from "../hours-rules.js";
import type { ClosedRange } from "../service-day.js";
import type { OpeningHoursMonth } from "../opening-hours-calendar.js";
import { joinPlacedRanges, placeOnDay, zoneOwnHours, type Placed } from "../zone-own-hours.js";
import { FIRST_MONTH, LAST_MONTH, mondayOf } from "./calendar-grid.js";
import { format } from "./hours-view.js";
import { chosenDepartment, type MonthNames } from "./opening-hours-day.js";
import { t } from "./strings.js";
import { placedStationRanges } from "./station-show.js";

type Day = OpeningHoursMonth["days"][number];

/** Monday to Sunday of the week holding `date`. */
export function weekDates(date: LocalDate): LocalDate[] {
  const monday = mondayOf(date);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** The `YYYY-MM` of that week's Monday: the month read that holds the whole week. */
export function weekMonth(date: LocalDate): string {
  return mondayOf(date).slice(0, 7);
}

/** Whether the month read holding the week of `date` is one the calendar can show. */
export function weekInRange(date: LocalDate): boolean {
  const month = weekMonth(date);
  return month >= FIRST_MONTH && month <= LAST_MONTH;
}

/** `model`'s days at `dates`, in that order, or undefined when the read does not hold every one. */
export function daysAt(model: OpeningHoursMonth, dates: readonly LocalDate[]): Day[] | undefined {
  const byDate = new Map(model.days.map((day) => [day.date, day] as const));
  const days = dates.map((d) => byDate.get(d));
  return days.every((day) => day !== undefined) ? days : undefined;
}

/** The week's seven days from `model`, or undefined when the read does not hold all seven. */
export function weekDays(model: OpeningHoursMonth, date: LocalDate): Day[] | undefined {
  return daysAt(model, weekDates(date));
}

export interface WeekBlock extends Placed {
  detail?: string;
  periodId: string;
  startsAt: string;
  endsAt: string;
  text: string;
}

export interface WeekRow {
  station?: boolean;
  key: string;
  name: string;
  zone: boolean;
  blocks: WeekBlock[];
  closures?: Placed[];
  /** The words inside an empty track: "Closed all day" or "". */
  empty: string;
  /** Period detail for the phone layout and spoken row. */
  words: string;
}

/** Each period keeps its name, colour and times in the detailed Week. */
function departmentBlocks(
  read: Day["departments"][number],
  place: ReturnType<typeof placeOnDay>,
  names: MonthNames,
): WeekBlock[] {
  return read.ranges.map((range) => {
    const text = serviceRangeText(range, names);
    return {
      ...range,
      ...place(range),
      text,
    };
  });
}

export function weekRows(
  day: Day,
  chosen: string,
  names: MonthNames,
  emptyFor?: (date: string, id: string) => string | undefined,
): WeekRow[] {
  const one = chosenDepartment(day, chosen);
  const place = placeOnDay(day);
  return day.departments
    .filter((read) => !one || read.departmentId === one)
    .flatMap((read): WeekRow[] => {
      const name = names.name(read.departmentId);
      const emptyLabel = emptyFor?.(day.date, read.departmentId);
      const department: WeekRow = {
        key: read.departmentId,
        name,
        zone: false,
        blocks: departmentBlocks(read, place, names),
        empty: read.ranges.length ? "" : (emptyLabel ?? t("week.closed_all_day")),
        words: read.ranges.length
          ? read.ranges.map((range) => serviceRangeText(range, names)).join(" · ")
          : (emptyLabel ?? t("hours.closed")),
      };
      const zones = read.zones.flatMap((zone): WeekRow[] => {
        const { ranges, closed } = zoneOwnHours(read.ranges, zone.closed, day);
        if (!closed.length) return [];
        const closures = joinPlacedRanges(closed);
        const blocks = ranges
          .map((piece) => ({ ...piece, text: "" }))
          .sort((a, b) => a.start - b.start);
        const words = ranges.length
          ? [
              ...ranges.map((range) => serviceRangeText(range, names)),
              ...closures.map(({ startsAt, endsAt }) =>
                format("day.closed_range", { range: formatTimeRange(startsAt, endsAt) }),
              ),
            ].join(" · ")
          : t("hours.closed");
        return [
          {
            key: zone.zoneId,
            name: names.name(zone.zoneId),
            zone: true,
            blocks,
            closures,
            empty: "",
            words,
          },
        ];
      });
      return [department, ...zones];
    });
}

export function weekStationRows(day: Day, names: MonthNames): WeekRow[] {
  return day.departments.map(({ departmentId, ranges }) => {
    const blocks = placedStationRanges(day, ranges, departmentId).map((range) => ({
      ...range,
      text: formatTimeRange(range.startsAt, range.endsAt),
    }));
    return {
      key: departmentId,
      name: names.name(departmentId),
      station: true,
      zone: false,
      blocks,
      empty: t("month.no_orders"),
      words: blocks.length ? blocks.map((block) => block.text).join(" · ") : t("month.no_orders"),
    };
  });
}

export function serviceRangeText(
  range: ClosedRange & { periodId?: string; detail?: string },
  names: MonthNames,
): string {
  return format("month.range", {
    name: names.period(range.periodId ?? "").name,
    range: range.detail ?? formatTimeRange(range.startsAt, range.endsAt),
  }).trim();
}
