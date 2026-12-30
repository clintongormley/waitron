import { formatTimeRange } from "@waitron/shared";
import { clockAt, stepSpan } from "../day-paint.js";
import { paintStretch, type Paint } from "../paint-model.js";
import type { PaintPot } from "./paint-row.js";
import { closedGap, type PainterDayRow } from "./painter-day-list.js";
import { t } from "./strings.js";

export const byStart = (cutover: string) => (a: Paint, b: Paint) =>
  stepSpan(a, cutover)[0] - stepSpan(b, cutover)[0];

export function inheritedHours(
  season: readonly Paint[],
  changes: readonly Paint[],
  cutover: string,
) {
  // Keep the boundary even when a change names the same period as the season.
  return changes.reduce<readonly Paint[]>(
    (remaining, change) => paintStretch(remaining, { ...change, periodId: null }, cutover, true),
    season,
  );
}

export function reopenClosure(
  rest: Paint[],
  original: Paint,
  season: readonly Paint[],
  cutover: string,
) {
  const [from, to] = stepSpan(original, cutover);
  for (const block of season) {
    if (block.periodId !== null) continue;
    const [start, end] = stepSpan(block, cutover);
    if (start >= to || end <= from) continue;
    rest = paintStretch(
      rest,
      {
        periodId: "open",
        startsAt: clockAt(Math.max(from, start), cutover),
        endsAt: clockAt(Math.min(to, end), cutover),
      },
      cutover,
      false,
    );
  }
  return rest;
}

export function specialRows(
  season: readonly Paint[],
  changes: readonly Paint[],
  cutover: string,
  periods: readonly PaintPot[],
  zone: boolean,
  edit?: (hour: Paint) => void,
  add?: (start: string, end: string) => void,
): PainterDayRow[] {
  const inherited = inheritedHours(season, changes, cutover);
  const hours = [...inherited, ...changes].sort(byStart(cutover));
  const rows: PainterDayRow[] = [];
  for (const [index, hour] of hours.entries()) {
    const previous = hours[index - 1];
    if (previous && previous.endsAt !== hour.startsAt)
      rows.push(
        closedGap(
          previous.endsAt,
          hour.startsAt,
          add && !zone ? () => add(previous.endsAt, hour.startsAt) : undefined,
        ),
      );
    const period = periods.find(({ id }) => id === hour.periodId);
    rows.push({
      name: period?.name ?? t("hours.closed"),
      colour: period?.colour,
      striped: hour.periodId === null,
      times: formatTimeRange(hour.startsAt, hour.endsAt),
      inherited: inherited.includes(hour),
      startsAt: hour.startsAt,
      open:
        edit && (!zone || hour.periodId === null || !inherited.includes(hour))
          ? () => edit(hour)
          : undefined,
    });
  }
  return rows.length ? rows : [{ name: t("hours.closed"), muted: true }];
}

export function joinedHours(day: readonly Paint[], cutover: string) {
  return day.reduce<Paint[]>((ranges, block) => paintStretch(ranges, block, cutover, false), []);
}
