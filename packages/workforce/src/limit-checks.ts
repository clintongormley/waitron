import {
  addDay,
  businessDayAt,
  businessDayBounds,
  cutoverForBusinessDay,
  timeZoneOffsetMinutes,
  type BusinessDayClock,
} from "@waitron/shared";
import { rangeSpan } from "@waitron/venue-service/service-range";
import type { PersonLimit } from "./person-limits.js";
import type { PlannedShift } from "./roster-validation.js";

type Span = { start: number; end: number };
type Shift = Pick<PlannedShift, "personId" | "shiftId" | "startsAt" | "endsAt">;

export interface LimitBreach {
  kind: "limit";
  source: { kind: "limit" };
  personId: string;
  shiftId: string;
  businessDay: string;
  limits: PersonLimit[];
  preference: boolean;
}

// Split at the clock change so a skipped hour contributes no time and both copies of a repeated hour count.
function wallSpans(start: number, end: number, zone: string, origin: number): Span[] {
  const offset = (at: number) => timeZoneOffsetMinutes(zone, new Date(at));
  const first = offset(start);
  const last = offset(end - 1);
  const span = (a: number, b: number, minutes: number) => ({
    start: (a - origin) / 60000 + minutes,
    end: (b - origin) / 60000 + minutes,
  });
  if (first === last) return [span(start, end, first)];
  let low = start,
    high = end - 1;
  while (high - low > 1) {
    const mid = Math.floor((high + low) / 2);
    if (offset(mid) === first) low = mid;
    else high = mid;
  }
  return [span(start, high, first), span(high, end, last)];
}

function covered(shift: Span, allowed: Span[]): boolean {
  let through = shift.start;
  for (const window of allowed) {
    if (window.start > through) break;
    through = Math.max(through, window.end);
  }
  return through >= shift.end;
}

export function limitBreaches(
  shift: Shift,
  limits: readonly PersonLimit[],
  clock: BusinessDayClock,
  includeDay?: (day: string) => boolean,
): LimitBreach[] {
  const { personId, shiftId } = shift;
  const personal = limits.filter((l) => l.personId === personId);
  if (!personal.length) return [];
  const start = Date.parse(shift.startsAt),
    end = Date.parse(shift.endsAt);
  const breaches: LimitBreach[] = [];
  const warned = new Set<string>();
  for (let day = businessDayAt(clock, new Date(start)); ; day = addDay(day, 1)) {
    const { startAt, endAt } = businessDayBounds(clock, day);
    const cutover = cutoverForBusinessDay(clock, day);
    const weekday = new Date(day).getUTCDay();
    const parts = wallSpans(
      Math.max(start, Date.parse(startAt)),
      Math.min(end, Date.parse(endAt)),
      clock.timeZone,
      Date.parse(day + "T" + cutover + ":00Z"),
    );
    const active = personal.filter(
      (l) => (!l.fromDate || l.fromDate <= day) && (!l.untilDate || l.untilDate >= day),
    );
    function warn(entries: PersonLimit[], preference: boolean) {
      if (includeDay && !includeDay(day)) return;
      const key = entries[0]!.kind;
      const group = key === "works_only" || key === "prefers" ? key : "limit:" + entries[0]!.id;
      if (warned.has(group)) return;
      warned.add(group);
      breaches.push({
        kind: "limit",
        source: { kind: "limit" },
        personId,
        shiftId,
        businessDay: day,
        limits: entries,
        preference,
      });
    }
    function window({ startsAt, endsAt }: PersonLimit): Span {
      if (!startsAt || !endsAt) return { start: 0, end: Infinity };
      const span = rangeSpan({ startsAt, endsAt }, cutover);
      if (span.end <= span.start) span.end = 1440;
      return span;
    }
    const today = active.filter((l) => l.weekdays.includes(weekday));
    for (const limit of today) {
      if (limit.kind !== "cannot" && limit.kind !== "prefers_not") continue;
      const blocked = window(limit);
      if (parts.some((p) => p.start < blocked.end && p.end > blocked.start))
        warn([limit], limit.kind === "prefers_not");
    }
    for (const kind of ["works_only", "prefers"] as const) {
      const entries =
        kind === "works_only"
          ? active.filter((l) => l.kind === kind)
          : today.filter((l) => l.kind === kind && l.startsAt !== null);
      if (!entries.length) continue;
      const allowed = entries
        .filter((l) => l.weekdays.includes(weekday))
        .map(window)
        .sort((a, b) => a.start - b.start);
      if (parts.some((p) => !covered(p, allowed))) warn(entries, kind === "prefers");
    }
    if (end <= Date.parse(endAt)) return breaches;
  }
}
