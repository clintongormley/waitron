import { businessDayBounds, cutoverForBusinessDay, type BusinessDayClock } from "@waitron/shared";
import {
  clockAt,
  minuteOfServiceDay,
  rangeInForce,
  rangeSpan,
  serviceMinuteInstant,
  type ServiceRange,
} from "@waitron/venue-service";
import type { BookingBlock } from "./paint.js";
import type { BookingProfile } from "./profile.js";

/** One business day's painted hours, in order, as `resolveBookingPaint` gives them. */
export interface PaintedDay {
  blocks: readonly BookingBlock[];
  /** Holds the profile of every block. */
  profiles: ReadonlyMap<string, BookingProfile>;
  dayCutover: string;
  endMinute: number;
}

export interface ArrivalTime {
  time: string;
  profile: BookingProfile;
}

/**
 * How long a table is kept. People are shown the end that `minutes` or `nextSitting` gives; the
 * other two are open ended.
 */
export type Kept =
  | { kind: "minutes"; minutes: number }
  | { kind: "nextSitting"; time: string }
  | { kind: "nextHours"; time: string }
  | { kind: "dayEnd" };

interface Painted {
  profile: BookingProfile;
  start: number;
  /** The last minute an arrival can have. */
  end: number;
}

/** The day's blocks in its own minutes. */
function paintedHours({ blocks, profiles, dayCutover, endMinute }: PaintedDay): Painted[] {
  const last = endMinute - 1;
  return blocks.flatMap((block) => {
    const { start, end } = rangeSpan(block, dayCutover);
    if (start > last) return [];
    // Hours saved under another start of the day can wrap past this day's end.
    const stop = end <= start ? last : Math.min(end, last);
    return { profile: profiles.get(block.profileId)!, start, end: stop };
  });
}

function rulingAt(hours: readonly Painted[], minute: number): Painted | undefined {
  return hours.find(
    ({ start, end }, i) => start <= minute && minute <= end && hours[i + 1]?.start !== minute,
  );
}

/** The minutes at which guests may arrive in `block`, whether or not the department is open. */
function arrivalMinutes(hours: readonly Painted[], block: Painted, dayCutover: string): number[] {
  const { arrivals } = block.profile;
  const minutes =
    arrivals.kind === "sittings"
      ? arrivals.times.map((time) => minuteOfServiceDay(time, dayCutover)).sort((a, b) => a - b)
      : Array.from(
          { length: Math.floor((block.end - block.start) / arrivals.everyMinutes) + 1 },
          (_, i) => block.start + i * arrivals.everyMinutes,
        );
  return minutes.filter((minute) => rulingAt(hours, minute) === block);
}

/** The day's sittings in order, in its own minutes. */
function sittingMinutes(hours: readonly Painted[], dayCutover: string): number[] {
  return hours
    .filter(({ profile }) => profile.arrivals.kind === "sittings")
    .flatMap((block) => arrivalMinutes(hours, block, dayCutover));
}

/**
 * The sitting a booking at `time` stands with: its own or the one before it. Null before the first,
 * and in hours without sittings. `serviceStart` is when its service period starts: a sitting from
 * before that is another service's. Outside every period it is null, and only a sitting at `time`
 * itself counts.
 */
export function sittingAt(
  day: PaintedDay,
  time: string,
  serviceStart: string | null,
): string | null {
  const minute = minuteOfServiceDay(time, day.dayCutover);
  const from = minuteOfServiceDay(serviceStart ?? time, day.dayCutover);
  const hours = paintedHours(day);
  if (rulingAt(hours, minute)?.profile.arrivals.kind === "any") return null;
  const sitting = sittingMinutes(hours, day.dayCutover)
    .filter((at) => from <= at && at <= minute)
    .at(-1);
  return sitting === undefined ? null : clockAt(sitting, day.dayCutover);
}

/** The profile that rules an arrival at `time`; null where nothing is painted. */
export function profileAt(day: PaintedDay, time: string): BookingProfile | null {
  return rulingAt(paintedHours(day), minuteOfServiceDay(time, day.dayCutover))?.profile ?? null;
}

/** The times guests may choose, given the department's open ranges that day. */
export function arrivalTimes(day: PaintedDay, open: readonly ServiceRange[]): ArrivalTime[] {
  const hours = paintedHours(day);
  return hours.flatMap((block) =>
    arrivalMinutes(hours, block, day.dayCutover)
      .filter((minute) => rangeInForce(open, minute, day.dayCutover) !== null)
      .map((minute) => ({ time: clockAt(minute, day.dayCutover), profile: block.profile })),
  );
}

/** How long a table is kept from an arrival at `time`; null where nothing is painted. */
export function keptFrom(day: PaintedDay, time: string): Kept | null {
  const minute = minuteOfServiceDay(time, day.dayCutover);
  const hours = paintedHours(day);
  const ruling = rulingAt(hours, minute);
  if (ruling === undefined) return null;
  const { arrivals } = ruling.profile;
  if (arrivals.kind === "any") return { kind: "minutes", minutes: arrivals.keptMinutes };
  const sitting = sittingMinutes(hours, day.dayCutover).find((later) => later > minute);
  if (sitting !== undefined) return { kind: "nextSitting", time: clockAt(sitting, day.dayCutover) };
  let { end } = ruling;
  const apart = hours.slice(hours.indexOf(ruling) + 1).find((block) => {
    if (block.start > end) return true;
    end = block.end;
    return false;
  });
  return apart === undefined
    ? { kind: "dayEnd" }
    : { kind: "nextHours", time: clockAt(apart.start, day.dayCutover) };
}

/** The instant until which a table is kept from `arrival`, on `businessDay`. */
export function keptUntil(
  kept: Kept,
  arrival: Date,
  businessDay: string,
  clock: BusinessDayClock,
): { until: Date; openEnded: boolean } {
  if (kept.kind === "minutes")
    return { until: new Date(arrival.getTime() + kept.minutes * 60_000), openEnded: false };
  if (kept.kind === "dayEnd")
    return { until: new Date(businessDayBounds(clock, businessDay).endAt), openEnded: true };
  const cutover = cutoverForBusinessDay(clock, businessDay);
  const minute = minuteOfServiceDay(kept.time, cutover);
  return {
    until: serviceMinuteInstant(clock.timeZone, businessDay, cutover, minute, arrival),
    openEnded: kept.kind === "nextHours",
  };
}
