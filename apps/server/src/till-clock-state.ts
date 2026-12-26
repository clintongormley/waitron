import { readVenueClock, type Transaction } from "@waitron/db";
import { businessDayAt, businessDayBounds } from "@waitron/shared";
import { readLatestLiveEntry, timeEntries } from "@waitron/workforce";
import { and, eq, gte, lt, sql } from "drizzle-orm";

export type TillClockStatus = "out" | "working" | "on_break";

export interface TillClockState {
  personId: string;
  businessDay: string;
  state: TillClockStatus;
  lastEntryId: string | null;
  firstClockIn: boolean;
  currentTipDepartmentName?: string;
  currentTipDepartment?: string | null;
  lastTipDepartment?: string | null;
  tipDepartments?: { id: string; name: string }[];
  shiftStart: { eventAt: string; offsetMinutes: number } | null;
  breakStart: { eventAt: string; offsetMinutes: number } | null;
}

type LiveKind = "in" | "out" | "break_start" | "break_end";
const stateAfter: Record<LiveKind, TillClockStatus> = {
  in: "working",
  out: "out",
  break_start: "on_break",
  break_end: "working",
};

// Live admission excludes targeted retimes; the hours projection applies those separately.
const liveEntry = sql`(${timeEntries.entryKind} in ('in','out','break_start','break_end')
  or (${timeEntries.entryKind} = 'correction' and ${timeEntries.correctionStatus} = 'approved'
    and ${timeEntries.correctsEntryId} is null and ${timeEntries.missingEntryKind} is not null))`;
const liveKind = sql<LiveKind>`case when ${timeEntries.entryKind} = 'correction'
  then ${timeEntries.missingEntryKind} else ${timeEntries.entryKind} end`;

export interface ClockRead {
  state: TillClockState;
  clockIn?: { entryId: string; eventAt: string };
}
export async function readTillClockState(
  tx: Transaction,
  scope: { personId: string },
  at: Date,
): Promise<ClockRead> {
  const clock = await readVenueClock(tx);
  const businessDay = businessDayAt(clock, at);
  const bounds = businessDayBounds(clock, businessDay);
  const latest = await readLatestLiveEntry(tx, scope.personId);
  const [clockedIn] = await tx
    .select({ id: timeEntries.id })
    .from(timeEntries)
    .where(
      and(
        eq(timeEntries.personId, scope.personId),
        liveEntry,
        sql`${liveKind} = 'in'`,
        gte(timeEntries.eventAt, bounds.startAt),
        lt(timeEntries.eventAt, bounds.endAt),
      ),
    )
    .limit(1);
  const status = latest === undefined ? "out" : stateAfter[latest.entryKind as LiveKind];
  const clockIn =
    status === "out" ? undefined : await readLatestLiveEntry(tx, scope.personId, { kind: "in" });
  // Reconciliation still uses the filtered clock-in. A later-dated correction from
  // an earlier shift can win that read without belonging to the shift shown here.
  let start = latest?.entryKind === "in" ? latest : undefined;
  if (start === undefined && latest && clockIn) {
    const precedes =
      clockIn.nodeId === latest.nodeId
        ? clockIn.sequenceNo < latest.sequenceNo
        : clockIn.eventAt < latest.eventAt;
    if (precedes) start = clockIn;
  }
  return {
    state: {
      personId: scope.personId,
      businessDay,
      state: status,
      lastEntryId: latest?.entryId ?? null,
      firstClockIn: clockedIn === undefined,
      shiftStart: start ? { eventAt: start.eventAt, offsetMinutes: start.offsetMinutes } : null,
      breakStart:
        latest?.entryKind === "break_start"
          ? { eventAt: latest.eventAt, offsetMinutes: latest.offsetMinutes }
          : null,
    },
    clockIn,
  };
}
