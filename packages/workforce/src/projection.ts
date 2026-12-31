import type { PaidBreakPolicy } from "./ruleset.js";
import { compareEvents, effectiveClockEntries, originalEntry } from "./effective-entries.js";
import type { RecordAttribution } from "./record-types.js";
/** `correction` supersedes an earlier entry's timestamp rather than mutating it. */
export type WorkforceEntryKind =
  "in" | "out" | "break_start" | "break_end" | "correction" | "confirmation" | "day_approval";

/** Only `approved` corrections affect the projection. */
export type CorrectionStatus = "requested" | "approved" | "declined" | "disputed";

export interface TimeEntryRecord extends RecordAttribution {
  entryId: string;
  personId: string;
  nodeId: string;
  entryKind: WorkforceEntryKind;
  /** On a `correction`, the CORRECTED clock time, not a recording time — that is `recordedAt`. */
  eventAt: string;
  recordedAt: string;
  offsetMinutes: number;
  sequenceNo: number;
  correctsEntryId?: string | null;
  correctionStatus?: CorrectionStatus | null;
}

export interface WorkSession {
  personId: string;
  /** The worker's LOCAL calendar day. */
  workDate: string;
  /** The raw UTC instant; render it with `localWallClock(startedAt, startOffsetMinutes)`. */
  startedAt: string;
  /** May differ from `endOffsetMinutes` across a DST boundary, so both ends are carried. */
  startOffsetMinutes: number;
  endedAt: string;
  endOffsetMinutes: number;
  breakMinutes: number;
  workedMinutes: number;
}

export interface DailyWorkTotal {
  workDate: string;
  /** All the day's sessions summed, so the daily target is compared against the whole day. */
  workedMinutes: number;
  contractedTargetMinutes: number;
  overtimeMinutes: number;
}

export type OvertimeModel = "daily-accrual" | "period-net";

export interface PeriodSummary {
  workedMinutes: number;
  contractedMinutes: number;
  /** `Σ over days of max(0, worked(day) − dailyTarget(day))` — the daily-accrual model (art. 35). */
  dailyAccrualOvertimeMinutes: number;
  /** `max(0, workedMinutes − contractedMinutes)` — the period-net model (art. 34.2). */
  periodNetOvertimeMinutes: number;
  /** The headline selected by `headlineModel`. NOT authoritative. */
  overtimeMinutes: number;
  /** Ascending by `workDate`. */
  days: DailyWorkTotal[];
}

/** A half-open local-date window `[start, end)` — `end` exclusive so adjacent periods never
 * double-count the boundary day. */
export interface Period {
  start: string;
  end: string;
}

const MS_PER_MINUTE = 60_000;

function localDate(eventAt: string, offsetMinutes: number): string {
  return new Date(Date.parse(eventAt) + offsetMinutes * MS_PER_MINUTE).toISOString().slice(0, 10);
}

/**
 * E.g. `2026-01-06T00:30:00+01:00`. The explicit offset keeps the instant recoverable and
 * disambiguates the DST fall-back hour. Mirrors the fiscal `formatDateTime` shape without importing
 * it: `@waitron/workforce` must not depend on the fiscal domain.
 */
export function localWallClock(instant: string, offsetMinutes: number): string {
  const local = new Date(Date.parse(instant) + offsetMinutes * MS_PER_MINUTE)
    .toISOString()
    .slice(0, 19);
  const sign = offsetMinutes < 0 ? "-" : "+";
  const abs = Math.abs(offsetMinutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, "0");
  const mm = String(abs % 60).padStart(2, "0");
  return `${local}${sign}${hh}:${mm}`;
}

interface OpenShift {
  pauses: { start: number; end: number }[];
  start: TimeEntryRecord;
  breakMs: number;
  longestBreakMs: number;
  breakStartedAt: string | undefined;
}

function finishBreak(open: OpenShift, at: string) {
  if (open.breakStartedAt === undefined) return;
  const pauseMs = Date.parse(at) - Date.parse(open.breakStartedAt);
  open.pauses.push({ start: Date.parse(open.breakStartedAt), end: Date.parse(at) });
  open.breakMs += pauseMs;
  open.longestBreakMs = Math.max(open.longestBreakMs, pauseMs);
  open.breakStartedAt = undefined;
}

export type BreakPolicy = PaidBreakPolicy | null | ((workDate: string) => PaidBreakPolicy | null);

function closeShift(personId: string, open: OpenShift, out: TimeEntryRecord, rule: BreakPolicy) {
  const workDate = localDate(open.start.eventAt, open.start.offsetMinutes);
  const policy = typeof rule === "function" ? rule(workDate) : rule;
  const spanMs = Date.parse(out.eventAt) - Date.parse(open.start.eventAt);
  const creditMs =
    policy !== null &&
    spanMs > policy.thresholdMinutes * MS_PER_MINUTE &&
    (policy.splitGapMinutes === undefined ||
      open.longestBreakMs < policy.splitGapMinutes * MS_PER_MINUTE)
      ? Math.min(open.breakMs, policy.allowanceMinutes * MS_PER_MINUTE)
      : 0;
  const session = {
    personId,
    workDate,
    startedAt: open.start.eventAt,
    startOffsetMinutes: open.start.offsetMinutes,
    endedAt: out.eventAt,
    endOffsetMinutes: out.offsetMinutes,
    breakMinutes: Math.round(open.breakMs / MS_PER_MINUTE),
    workedMinutes: Math.round((spanMs - open.breakMs + creditMs) / MS_PER_MINUTE),
  };
  return { session, creditMs };
}

export function groupByPerson<T extends { personId: string }>(
  entries: readonly T[],
): Map<string, T[]> {
  const byPerson = new Map<string, T[]>();
  for (const e of entries) {
    const list = byPerson.get(e.personId) ?? [];
    list.push(e);
    byPerson.set(e.personId, list);
  }
  return byPerson;
}

/**
 * Sorts each person's events by `event_at` BEFORE pairing: offline capture appends in ingest order,
 * which need not be event-time order. A stray event with no matching open shift is dropped rather
 * than throwing, so a projection over historical data stays total.
 */
export function projectWorkSessions(
  entries: readonly TimeEntryRecord[],
  policy: BreakPolicy = null,
  visit?: (
    session: WorkSession,
    entryId: string,
    pauses: OpenShift["pauses"],
    creditMs: number,
  ) => void,
): WorkSession[] {
  const sessions: WorkSession[] = [];
  const byId = new Map(entries.map((e) => [e.entryId, e]));
  for (const [personId, personEntries] of groupByPerson(effectiveClockEntries(entries))) {
    const ordered = [...personEntries].sort(compareEvents);
    let open: OpenShift | undefined;
    for (const e of ordered) {
      switch (e.entryKind) {
        case "in":
          open = { start: e, pauses: [], breakMs: 0, longestBreakMs: 0, breakStartedAt: undefined };
          break;
        case "break_start":
          if (open !== undefined) open.breakStartedAt = e.eventAt;
          break;
        case "break_end":
          if (open) finishBreak(open, e.eventAt);
          break;
        case "out":
          if (open !== undefined) {
            if (originalEntry(e, byId).extension?.authorKind === "automatic") {
              finishBreak(open, e.eventAt);
            }
            const { session, creditMs } = closeShift(personId, open, e, policy);
            sessions.push(session);
            visit?.(session, originalEntry(open.start, byId).entryId, open.pauses, creditMs);
            open = undefined;
          }
          break;
      }
    }
  }
  return sessions;
}
