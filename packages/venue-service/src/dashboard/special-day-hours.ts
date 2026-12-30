import { formatTimeRange } from "@waitron/shared";
import { stepSpan } from "../day-paint.js";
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
