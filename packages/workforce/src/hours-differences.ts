import { entryDate } from "./record-period.js";
import { shiftFor } from "./shift-for.js";

import type { RotaShift } from "./attendance-contract.js";
import type { WorkSession } from "./projection.js";

interface ComparisonInput {
  rota: readonly RotaShift[];
  ended?: ReadonlyMap<RotaShift, number>;
  sessions: readonly Pick<WorkSession, "startedAt" | "endedAt" | "workDate">[];
  open?: readonly { eventAt: string; offsetMinutes: number }[];
  now: number;
  waiting?: ReadonlySet<string>;
  leave?: ReadonlySet<string>;
}

export type HoursDifference =
  | { kind: "late" | "early" | "shorter" | "longer"; minutes: number }
  | { kind: "no-show" | "unplanned" };

interface Span {
  date: string;
  start: number;
  end: number | null;
  rota?: RotaShift;
}

export interface HoursComparison {
  plannedMinutes: number;
  clockedMinutes: number;
  shifts: {
    rota?: RotaShift;
    adjoining?: RotaShift[];
    startedAt: string | null;
    endedAt: string | null;
    plannedMinutes: number;
    clockedMinutes: number;
    differences: HoursDifference[];
  }[];
}

const minutes = (ms: number) => Math.floor(ms / 60000);
const rotaDate = (r: RotaShift) =>
  entryDate({ eventAt: r.startsAt, offsetMinutes: r.startsOffsetMinutes });

function match(rota: readonly RotaShift[], span: Span) {
  const { start, end, date } = span;
  if (end === null)
    return shiftFor(
      rota,
      start,
      (r) => rotaDate(r) === date || Date.parse(r.startsAt) - start <= 10 * 60000,
    );
  if (minutes(end - start) === 0) return shiftFor(rota, start, () => false);
  let best: RotaShift | undefined;
  let overlap = 0;
  for (const r of rota) {
    const shared = Math.min(end, Date.parse(r.endsAt)) - Math.max(start, Date.parse(r.startsAt));
    if (shared > overlap) {
      best = r;
      overlap = shared;
    }
  }
  return best;
}

export function hoursDifferences(input: ComparisonInput): Record<string, HoursComparison> {
  const { rota: published, sessions, open = [], now, waiting, leave } = input;
  const months = new Set(published.map((r) => rotaDate(r).slice(0, 7)));
  const spans: Span[] = [
    ...sessions.map((s) => ({
      date: s.workDate,
      start: Date.parse(s.startedAt),
      end: Date.parse(s.endedAt),
    })),
    ...open.map((e) => ({ date: entryDate(e), start: Date.parse(e.eventAt), end: null })),
  ].sort((a, b) => a.start - b.start);
  function oneClockingAcross(previous: RotaShift, shift: RotaShift) {
    const join = Date.parse(shift.startsAt);
    if (Date.parse(previous.endsAt) !== join) return false;
    const start = Date.parse(previous.startsAt);
    const end = Date.parse(shift.endsAt);
    const overlapping = spans.filter((s) => s.start < end && (s.end ?? now) > start);
    const [only] = overlapping;
    return overlapping.length === 1 && only && only.start < join && (only.end ?? now) > join;
  }

  const rota: RotaShift[] = [];
  const parts = new Map<RotaShift, RotaShift[]>();
  for (const shift of [...published].sort(
    (a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt),
  )) {
    const previous = rota.at(-1);
    if (previous && oneClockingAcross(previous, shift)) {
      parts.get(previous)!.push(shift);
      previous.endsAt = shift.endsAt;
      previous.endsOffsetMinutes = shift.endsOffsetMinutes;
    } else {
      const window = { ...shift };
      parts.set(window, [shift]);
      rota.push(window);
    }
  }
  const matched = new Map<RotaShift, Span>();
  const rows: Span[] = [];
  for (const original of spans) {
    const span = { ...original };
    const r = match(rota, span);
    if (r) {
      const previous = matched.get(r);
      if (previous) {
        previous.end = span.end;
        continue;
      }
      matched.set(r, span);
      span.rota = r;
    }
    rows.push(span);
  }
  for (const r of rota)
    if (!matched.has(r))
      rows.push({ date: rotaDate(r), start: Date.parse(r.startsAt), end: null, rota: r });
  const result: Record<string, HoursComparison> = {};
  for (const { date, start, end, rota: r } of rows.sort((a, b) => a.start - b.start)) {
    const day = (result[date] ??= { plannedMinutes: 0, clockedMinutes: 0, shifts: [] });
    const absent = r !== undefined && !matched.has(r);
    const plannedMinutes = r ? minutes(Date.parse(r.endsAt) - Date.parse(r.startsAt)) : 0;
    const clockedMinutes = absent ? 0 : minutes((end ?? now) - start);
    const differences: HoursDifference[] = [];
    if (!r) {
      if (end !== null && months.has(date.slice(0, 7))) differences.push({ kind: "unplanned" });
    } else if (absent) {
      const covered = spans.some(
        (s) => s.start < Date.parse(r.endsAt) && (s.end ?? now) > Date.parse(r.startsAt),
      );
      if (!covered && now >= Date.parse(r.endsAt) && !waiting?.has(date) && !leave?.has(date))
        differences.push({ kind: "no-show" });
    } else if (end !== null && clockedMinutes === 0) {
      differences.push({ kind: "shorter", minutes: plannedMinutes });
    } else if (end !== null || now < Date.parse(r.endsAt)) {
      const late = minutes(start - Date.parse(r.startsAt));
      if (late >= 10) differences.push({ kind: "late", minutes: late });
      if (end !== null) {
        const early = minutes(Date.parse(r.endsAt) - end);
        if (early >= 10) differences.push({ kind: "early", minutes: early });
        if (clockedMinutes - plannedMinutes >= 10)
          differences.push({ kind: "longer", minutes: clockedMinutes - plannedMinutes });
      }
    }
    // A single clocking may span several shifts. Each enters the Days total at its own end.
    day.plannedMinutes +=
      r && input.ended
        ? parts.get(r)!.reduce((total, shift) => total + input.ended!.get(shift)!, 0)
        : plannedMinutes;
    day.clockedMinutes += clockedMinutes;
    const [first, ...adjoining] = r ? parts.get(r)! : [];
    day.shifts.push({
      ...(first && { rota: first }),
      ...(adjoining.length && { adjoining }),
      startedAt: absent ? null : new Date(start).toISOString(),
      endedAt: end === null ? null : new Date(end).toISOString(),
      plannedMinutes,
      clockedMinutes,
      differences,
    });
  }
  return result;
}
