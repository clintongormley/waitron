import type { ServiceDayContext } from "./service-day-context.js";

export interface ServiceRange {
  periodId: string;
  startsAt: string;
  endsAt: string;
}

export function clockMinutes(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

export function clockAt(step: number, cutover: string): string {
  const minute = (((clockMinutes(cutover) + step) % 1440) + 1440) % 1440;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;
}

export function minuteOfServiceDay(time: string, cutover: string): number {
  return (clockMinutes(time) - clockMinutes(cutover) + 1440) % 1440;
}

export function rangeSpan(
  range: Pick<ServiceRange, "startsAt" | "endsAt">,
  cutover: string,
): { start: number; end: number } {
  return {
    start: minuteOfServiceDay(range.startsAt, cutover),
    // The changeover is the exclusive end, allowing one range to fill the whole day.
    end: minuteOfServiceDay(range.endsAt, cutover) || 1440,
  };
}

export function rangeSpanInDay(
  range: Pick<ServiceRange, "startsAt" | "endsAt">,
  context: Pick<ServiceDayContext, "dayCutover" | "endMinute">,
): { start: number; end: number } {
  const span = rangeSpan(range, context.dayCutover);
  // A chronological moment is still inside this day's boundary during a repeated/skipped hour.
  if (range.endsAt.slice(0, 5) === context.dayCutover && context.endMinute === 1440)
    span.end = Infinity;
  else span.end = Math.min(span.end, context.endMinute);
  return span;
}

export function rangeInForce<T extends Pick<ServiceRange, "startsAt" | "endsAt">>(
  ranges: readonly T[],
  minute: number,
  cutover: string,
  context?: Pick<ServiceDayContext, "dayCutover" | "endMinute">,
): T | null {
  return (
    ranges.find((range) => {
      const { start, end } =
        context === undefined ? rangeSpan(range, cutover) : rangeSpanInDay(range, context);
      return start <= minute && minute < end;
    }) ?? null
  );
}
