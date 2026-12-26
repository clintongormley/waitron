import { civilDateOf } from "@waitron/reporting";
import { firstSkippedEnd } from "./special-days.js";
import { NO_HOLIDAY_DATES } from "./repeat-rules.js";
import { AppError } from "@waitron/shared";
import { scheduleDay } from "./business-day-schedule.js";
import { addDays } from "./hours-rules.js";
import { SERVICE_STEP_MINUTES } from "./service-day.js";
import { newId } from "@waitron/db";
import { storedTime, wireTime } from "./operations.js";
import { joinTouching } from "./season-weeks.js";
import { clockMinutes, minuteOfServiceDay, rangeSpan } from "./service-range.js";

type Row = Record<string, unknown>;
type Tables = Readonly<Record<string, readonly Row[]>>;
type Piece = { row: Row; startsAt: string; endsAt: string };

export function importHours(
  tables: Tables,
  from: string,
  to: string,
  context?: { timeZone: string; createdAt: string },
): Row[] {
  const hours = tables.opening_hours ?? [];
  if (from === to) return [...hours];
  const split = minuteOfServiceDay(to, from);
  const days = new Map<string, Piece[]>();
  const dates = tables.special_day_dates ?? [];
  const seasons = tables.seasons ?? [];
  const moved = new Map<string, Set<unknown>>();
  const repeats = new Set(
    tables.special_days?.filter((d) => d.repeats_yearly === 1).map((d) => d.id),
  );
  function refuse(row: Row): never {
    const date = dates.find((d) => d.id === row.special_day_date_id)?.date as string | undefined;
    const name = seasons.find((s) => s.id === row.season_id)?.name as string | undefined;
    throw new AppError(
      "setup.import_hours",
      scheduleDay({ weekday: row.weekday as number | null, date: date ?? null }, name),
    );
  }
  function place(row: Row, offset: number, startsAt: string, endsAt: string) {
    const weekday = row.weekday === null ? null : ((row.weekday as number) + offset + 7) % 7;
    if (offset && weekday === null) {
      const source = dates.find((d) => d.id === row.special_day_date_id)!;
      const next = addDays(source.date as string, offset);
      const yearly = repeats.has(source.special_day_id);
      const target = dates.find((d) =>
        yearly
          ? repeats.has(d.special_day_id) && (d.date as string).slice(5) === next.slice(5)
          : !repeats.has(d.special_day_id) && d.date === next,
      );
      if (
        !target ||
        target.closed_all_day === 1 ||
        (yearly &&
          (source.holiday_name ||
            target.holiday_name ||
            /-(02-28|02-29)$/.test((offset > 0 ? source : target).date as string)))
      )
        refuse(row);
      row = { ...row, special_day_date_id: target.id };
    } else if (offset && seasons.length > 1) {
      // A season can start on any weekday. Its moved strip must agree with the adjoining season.
      const strip = JSON.stringify([
        row.department_id,
        row.zone_id,
        weekday,
        startsAt,
        endsAt,
        row.kind,
        row.period_id,
      ]);
      const seen = moved.get(strip) ?? new Set();
      seen.add(row.season_id);
      moved.set(strip, seen);
    }
    const key = JSON.stringify([
      row.department_id,
      row.zone_id,
      row.season_id,
      weekday,
      row.special_day_date_id,
    ]);
    const day = days.get(key) ?? [];
    day.push({ row: { ...row, weekday }, startsAt, endsAt });
    days.set(key, day);
  }
  for (const row of hours) {
    const startsAt = wireTime(row.starts_at as string);
    const endsAt = wireTime(row.ends_at as string);
    if (startsAt === endsAt) {
      place(row, 0, to, to);
      continue;
    }
    const { start, end } = rangeSpan({ startsAt, endsAt }, from);
    const before = from < to ? -1 : 0;
    if (start < split) place(row, before, startsAt, end > split ? to : endsAt);
    if (end > split) place(row, before + 1, start < split ? to : startsAt, endsAt);
  }
  for (const [strip, seen] of moved)
    if (seen.size !== seasons.length) {
      const [, , weekday] = JSON.parse(strip) as unknown[];
      refuse({ weekday, season_id: seen.values().next().value });
    }
  const used = new Set<unknown>();
  const result: Row[] = [];
  for (const day of days.values()) {
    day.sort((a, b) => minuteOfServiceDay(a.startsAt, to) - minuteOfServiceDay(b.startsAt, to));
    const same = (a: Piece, b: Piece) =>
      a.row.kind === b.row.kind && a.row.period_id === b.row.period_id;
    const whole = day.find((p) => p.startsAt === p.endsAt);
    if (whole && day.some((p) => !same(whole, p))) refuse(whole.row);
    const joined = whole ? [whole] : joinTouching(day, same);
    const first = joined[0]!.row;
    if (context && first.special_day_date_id) {
      const d = dates.find((d) => d.id === first.special_day_date_id)!;
      const clock = { timeZone: context.timeZone, dayCutover: to, cutoverChanges: [] };
      const rule = {
        date: d.date as string,
        repeats: repeats.has(d.special_day_id),
        holidayName: (d.holiday_name ?? null) as string | null,
      };
      const since = civilDateOf(new Date(context.createdAt), clock.timeZone);
      if (firstSkippedEnd(clock, rule, since, joined, NO_HOLIDAY_DATES)) refuse(first);
    }
    for (const { row, startsAt, endsAt } of joined) {
      if ([startsAt, endsAt].some((t) => t !== to && clockMinutes(t) % SERVICE_STEP_MINUTES !== 0))
        refuse(row);
      const id = used.has(row.id) ? newId() : row.id;
      used.add(id);
      result.push({ ...row, id, starts_at: storedTime(startsAt), ends_at: storedTime(endsAt) });
    }
  }
  return result.sort(
    (a, b) =>
      minuteOfServiceDay(a.starts_at as string, to) - minuteOfServiceDay(b.starts_at as string, to),
  );
}
