import type { ServiceDayContext } from "./service-day-context.js";

export interface ServiceRange {
  periodId: string;
  startsAt: string;
  endsAt: string;
}

export function clockMinutes(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

export function minuteOfServiceDay(time: string, cutover: string): number {
  return (clockMinutes(time) - clockMinutes(cutover) + 1440) % 1440;
}

type Times = Pick<ServiceRange, "startsAt" | "endsAt">;

/** Equal ends mean the whole business day, whichever day start they were saved under. */
export function isWholeDay({ startsAt, endsAt }: Times): boolean {
  return startsAt.slice(0, 5) === endsAt.slice(0, 5);
}

/** A whole day written from `cutover`; any other range as it is. */
export function onDay<T extends Times>(range: T, cutover: string): T {
  const time = cutover.slice(0, 5);
  return isWholeDay(range) ? { ...range, startsAt: time, endsAt: time } : range;
}

export function rangeSpan(range: Times, cutover: string): { start: number; end: number } {
  if (isWholeDay(range)) return { start: 0, end: 1440 };
  return {
    start: minuteOfServiceDay(range.startsAt, cutover),
    // The changeover is the exclusive end, allowing one range to fill the whole day.
    end: minuteOfServiceDay(range.endsAt, cutover) || 1440,
  };
}

export function rangeSpanInDay(
  range: Times,
  context: Pick<ServiceDayContext, "dayCutover" | "endMinute">,
): { start: number; end: number } {
  const span = rangeSpan(range, context.dayCutover);
  // A chronological moment is still inside this day's boundary during a repeated/skipped hour.
  if (
    isWholeDay(range) ||
    (range.endsAt.slice(0, 5) === context.dayCutover && context.endMinute === 1440)
  )
    span.end = Infinity;
  else span.end = Math.min(span.end, context.endMinute);
  return span;
}

export function rangeInForce(
  ranges: readonly ServiceRange[],
  minute: number,
  cutover: string,
  context?: Pick<ServiceDayContext, "dayCutover" | "endMinute">,
): ServiceRange | null {
  return (
    ranges.find((range) => {
      const { start, end } =
        context === undefined ? rangeSpan(range, cutover) : rangeSpanInDay(range, context);
      return start <= minute && minute < end;
    }) ?? null
  );
}
