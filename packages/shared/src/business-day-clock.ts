import { AppError, type ErrorParams } from "./errors.js";
import { zoneDateFormatter, zoneNameFormatter, zoneOffsetFormatter } from "./zone-formatters.js";

export type CutoverChange = Readonly<{ effectiveBusinessDay: string; dayCutover: string }>;
export type BusinessDayClock = Readonly<{
  timeZone: string;
  dayCutover: string;
  cutoverChanges: readonly CutoverChange[];
}>;
export type BusinessDayBounds = Readonly<{ startAt: string; endAt: string }>;

function invalid(reason: ErrorParams["business_day.clock_invalid"]["reason"]): never {
  throw new AppError("business_day.clock_invalid", { reason });
}

function validateDay(day: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) invalid("invalid_date");
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  const value = new Date(Date.UTC(year, month - 1, date));
  if (
    value.getUTCFullYear() !== year ||
    value.getUTCMonth() !== month - 1 ||
    value.getUTCDate() !== date
  )
    invalid("invalid_date");
}

function validateCutover(value: string): void {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) invalid("invalid_cutover");
}

function validateClock(clock: BusinessDayClock): void {
  let zone: string;
  try {
    zone = zoneNameFormatter(clock.timeZone).resolvedOptions().timeZone;
  } catch {
    invalid("invalid_time_zone");
  }
  if (/^[+-]/.test(zone)) invalid("invalid_named_time_zone");
  validateCutover(clock.dayCutover);
  let previous = "";
  for (const change of clock.cutoverChanges) {
    validateDay(change.effectiveBusinessDay);
    validateCutover(change.dayCutover);
    if (change.effectiveBusinessDay <= previous) invalid("changes_out_of_order");
    previous = change.effectiveBusinessDay;
  }
}

function cutoverAt(clock: BusinessDayClock, day: string): string {
  let cutover = clock.dayCutover;
  for (const change of clock.cutoverChanges) {
    if (change.effectiveBusinessDay > day) break;
    cutover = change.dayCutover;
  }
  return cutover;
}

function offsetMinutes(at: number, timeZone: string): number {
  const rendered = zoneOffsetFormatter(timeZone)
    .formatToParts(new Date(at))
    .find((part) => part.type === "timeZoneName")?.value;
  const match = /^GMT(?:([+-])(\d{2}):(\d{2}))?$/.exec(rendered ?? "");
  if (match === null) invalid("unreadable_offset");
  const magnitude = Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
  return match[1] === "-" ? -magnitude : magnitude;
}

function boundaryAt(clock: BusinessDayClock, day: string): string {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  const [hours, minutes] = cutoverAt(clock, day).split(":").map(Number) as [number, number];
  const wall = Date.UTC(year, month - 1, date, hours, minutes);
  const guess = wall - offsetMinutes(wall, clock.timeZone) * 60_000;
  return new Date(wall - offsetMinutes(guess, clock.timeZone) * 60_000).toISOString();
}

/** The calendar day `delta` whole days from `day`. */
export function addDay(day: string, delta: number): string {
  const value = new Date(`${day}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + delta);
  const result = value.toISOString().slice(0, 10);
  validateDay(result);
  return result;
}

function boundsAt(clock: BusinessDayClock, day: string): BusinessDayBounds {
  const startAt = boundaryAt(clock, day);
  const endAt = boundaryAt(clock, addDay(day, 1));
  if (endAt <= startAt) invalid("non_increasing_boundary");
  return { startAt, endAt };
}

export function cutoverForBusinessDay(clock: BusinessDayClock, day: string): string {
  validateClock(clock);
  validateDay(day);
  return cutoverAt(clock, day);
}

export function businessDayBoundaryAt(clock: BusinessDayClock, day: string): string {
  validateClock(clock);
  validateDay(day);
  return boundaryAt(clock, day);
}

export function businessDayBounds(clock: BusinessDayClock, day: string): BusinessDayBounds {
  validateClock(clock);
  validateDay(day);
  return boundsAt(clock, day);
}

export function businessDayAt(clock: BusinessDayClock, at: Date): string {
  validateClock(clock);
  if (!Number.isFinite(at.getTime())) invalid("invalid_instant");
  const parts = zoneDateFormatter(clock.timeZone).formatToParts(at);
  const civilDay = ["year", "month", "day"]
    .map((key) => parts.find((part) => part.type === key)!.value)
    .join("-");
  const instant = at.toISOString();
  for (let delta = -2; delta <= 2; delta++) {
    const day = addDay(civilDay, delta);
    const { startAt, endAt } = boundsAt(clock, day);
    if (startAt <= instant && instant < endAt) return day;
  }
  return invalid("outside_boundaries");
}

/** The business day of the venue-local `time` (`HH:MM:SS`) on the calendar day `date`. */
export function businessDayOfLocal(clock: BusinessDayClock, date: string, time: string): string {
  return time < cutoverForBusinessDay(clock, date) ? addDay(date, -1) : date;
}

/** Whether a time falls before the trading day running at `now`, that day's start worked out once
 * for every time asked. */
export function earlierBusinessDayCheck(
  clock: BusinessDayClock,
  now: Date,
): (at: string) => boolean {
  const startAt = Date.parse(businessDayBounds(clock, businessDayAt(clock, now)).startAt);
  return (at) => {
    const instant = Date.parse(at);
    if (!Number.isFinite(instant)) invalid("invalid_instant");
    return instant < startAt;
  };
}

export function beforeCurrentBusinessDay(clock: BusinessDayClock, at: string, now: Date): boolean {
  return earlierBusinessDayCheck(clock, now)(at);
}

/** The business day must come from `businessDayAt` on this same clock. */
export function splitBusinessDayChanges(
  clock: BusinessDayClock,
  currentBusinessDay: string,
): { settled: CutoverChange[]; waiting: CutoverChange[] } {
  const changes = clock.cutoverChanges;
  const firstWaiting = changes.findIndex(
    (change) => change.effectiveBusinessDay > currentBusinessDay,
  );
  const splitAt = firstWaiting === -1 ? changes.length : firstWaiting;
  return { settled: changes.slice(0, splitAt), waiting: changes.slice(splitAt) };
}
