import { formatTimeRange } from "@waitron/shared";
import type { OpeningHoursModel } from "../menu-timetable-types.js";
import { weekdayLabel } from "./season-week-view.js";
import { t } from "./strings.js";

type Week = OpeningHoursModel["departments"][number]["seasonWeeks"][number]["week"];

export type PeriodHours = { start: number; end: number; spans: string[] };

export function periodHours(week: Week, periodId: string): PeriodHours[] {
  const spansByDay = new Map(
    week.map(({ weekday, slots }) => [
      weekday,
      slots
        .filter((slot) => slot.periodId === periodId)
        .map(({ startsAt, endsAt }) => formatTimeRange(startsAt, endsAt)),
    ]),
  );
  const runs: PeriodHours[] = [];
  for (let day = 1; day <= 7; day++) {
    const spans = spansByDay.get(day % 7);
    if (!spans?.length) continue;
    const previous = runs.at(-1);
    if (
      previous?.end === day - 1 &&
      previous.spans.length === spans.length &&
      previous.spans.every((span, index) => span === spans[index])
    )
      previous.end = day;
    else runs.push({ start: day, end: day, spans });
  }
  return runs;
}

export function periodHoursDays({ start, end }: PeriodHours): string {
  if (start === 1 && end === 7) return t("period.every_day");
  const day = (value: number) => weekdayLabel(value % 7).slice(0, 3);
  return start === end ? day(start) : `${day(start)}–${day(end)}`;
}
