import { civilDateOf } from "@waitron/reporting";
import { firstSkippedEnd } from "./special-days.js";
import { NO_HOLIDAY_DATES } from "./repeat-rules.js";
import { AppError, businessDayAt } from "@waitron/shared";
import { scheduleDay } from "./business-day-schedule.js";
import { addDays, weekdayOf } from "./hours-rules.js";
import { SERVICE_STEP_MINUTES } from "./service-day.js";
import { newId } from "@waitron/db";
import { storedTime, wireTime } from "./operations.js";
import { joinTouching } from "./season-weeks.js";
import { clockMinutes, minuteOfServiceDay, rangeSpan } from "./service-range.js";

type Row = Record<string, unknown>;
type Tables = Readonly<Record<string, readonly Row[]>>;
type Piece = { source: Row; row: Row; startsAt: string; endsAt: string };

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
  const moved = new Map<string, Map<unknown, Row>>();
  const repeats = new Set(
    tables.special_days?.filter((d) => d.repeats_yearly === 1).map((d) => d.id),
  );
  function refuse(row: Row): never {
    const special = dates.find((d) => d.id === row.special_day_date_id);
    const date = special?.date as string | undefined;
    const name = seasons.find((s) => s.id === row.season_id)?.name as string | undefined;
    throw new AppError("setup.import_hours", {
      ...scheduleDay({ weekday: row.weekday as number | null, date: date ?? null }, name),
      ...(special && repeats.has(special.special_day_id) ? { repeats: true } : {}),
    });
  }
  const since = context
    ? businessDayAt(
        { timeZone: context.timeZone, dayCutover: from, cutoverChanges: [] },
        new Date(context.createdAt),
      )
    : null;
  const expired = new Set(
    dates
      .filter((d) => since && !repeats.has(d.special_day_id) && (d.date as string) < since)
      .map((d) => d.id),
  );
  const closures = dates.filter((d) => d.closed_all_day === 1 && !expired.has(d.id));
  function checkClosure(source: Row, offset: number) {
    for (const d of closures) {
      const date = d.date as string;
      const yearly = repeats.has(d.special_day_id);
      for (const shift of [offset, -offset]) {
        const neighbour = addDays(date, shift);
        const origin = shift === offset ? date : neighbour;
        if (!yearly && weekdayOf(origin) !== source.weekday) continue;
        if (!yearly && closures.some((c) => c.date === neighbour)) continue;
        refuse({ weekday: null, special_day_date_id: d.id });
      }
    }
  }
  function place(source: Row, offset: number, startsAt: string, endsAt: string) {
    let row = source;
    const weekday = row.weekday === null ? null : ((row.weekday as number) + offset + 7) % 7;
    if (offset && weekday === null) {
      const sourceDate = dates.find((d) => d.id === row.special_day_date_id)!;
      const next = addDays(sourceDate.date as string, offset);
      const yearly = repeats.has(sourceDate.special_day_id);
      const target = dates.find((d) =>
        yearly
          ? repeats.has(d.special_day_id) && (d.date as string).slice(5) === next.slice(5)
          : !repeats.has(d.special_day_id) && d.date === next,
      );
      if (
        !target ||
        target.closed_all_day === 1 ||
        (yearly &&
          (target.date !== next ||
            sourceDate.holiday_name ||
            target.holiday_name ||
            /-(02-28|02-29)$/.test((offset > 0 ? sourceDate : target).date as string)))
      )
        refuse(row);
      row = { ...row, special_day_date_id: target.id };
    } else if (offset) {
      if (row.department_id) checkClosure(row, offset);
    }
    const key = JSON.stringify([
      row.department_id,
      row.zone_id,
      row.season_id,
      weekday,
      row.special_day_date_id,
    ]);
    const day = days.get(key) ?? [];
    day.push({ source, row: { ...row, weekday }, startsAt, endsAt });
    days.set(key, day);
  }
  for (const row of hours) {
    if (expired.has(row.special_day_date_id)) continue;
    const startsAt = wireTime(row.starts_at as string);
    const endsAt = wireTime(row.ends_at as string);
    const { start, end } = rangeSpan({ startsAt, endsAt }, from);
    const before = from < to ? -1 : 0;
    if (start < split) place(row, before, startsAt, end > split ? to : endsAt);
    if (end > split) place(row, before + 1, start < split ? to : startsAt, endsAt);
  }
  const used = new Set<unknown>();
  const result: Row[] = [];
  for (const day of days.values()) {
    day.sort((a, b) => minuteOfServiceDay(a.startsAt, to) - minuteOfServiceDay(b.startsAt, to));
    const same = (a: Piece, b: Piece) =>
      a.row.kind === b.row.kind && a.row.period_id === b.row.period_id;
    // Every weekday can fall on a season boundary. Compare the hours crossing it,
    // independent of how each season divided the same period into rows.
    const shifted = day.filter((p) => p.source.weekday !== p.row.weekday && p.row.weekday !== null);
    for (const { source, startsAt, endsAt } of joinTouching(shifted, same)) {
      const strip = JSON.stringify([
        source.department_id,
        source.zone_id,
        source.weekday,
        startsAt,
        endsAt,
        source.kind,
        source.period_id,
      ]);
      const seen = moved.get(strip) ?? new Map();
      seen.set(source.season_id, source);
      moved.set(strip, seen);
    }
    const joined = joinTouching(day, same);
    const first = joined[0]!.row;
    if (context && first.special_day_date_id) {
      const d = dates.find((d) => d.id === first.special_day_date_id)!;
      const clock = { timeZone: context.timeZone, dayCutover: to, cutoverChanges: [] };
      const rule = {
        date: d.date as string,
        repeats: repeats.has(d.special_day_id),
        holidayName: (d.holiday_name ?? null) as string | null,
      };
      const civilDate = civilDateOf(new Date(context.createdAt), clock.timeZone);
      const skipped = firstSkippedEnd(clock, rule, civilDate, joined, NO_HOLIDAY_DATES);
      if (skipped) refuse(skipped.range.source);
    }
    for (const { source, row, startsAt, endsAt } of joined) {
      if ([startsAt, endsAt].some((t) => t !== to && clockMinutes(t) % SERVICE_STEP_MINUTES !== 0))
        refuse(source);
      const id = used.has(row.id) ? newId() : row.id;
      used.add(id);
      result.push({ ...row, id, starts_at: storedTime(startsAt), ends_at: storedTime(endsAt) });
    }
  }
  for (const seen of [...moved.values()].sort((a, b) => a.size - b.size))
    if (seen.size < seasons.length) refuse(seen.values().next().value!);
  return result.sort(
    (a, b) =>
      minuteOfServiceDay(a.starts_at as string, to) - minuteOfServiceDay(b.starts_at as string, to),
  );
}
