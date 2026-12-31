import { setImmediate } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import type { Database, Transaction } from "@waitron/db";
import { sql } from "drizzle-orm";
import { compareEvents, effectiveClockEntries } from "./effective-entries.js";
import { openShiftsFor } from "./open-shift-context.js";
import { readClosureDates, readClosurePolicies } from "./pay-period-reads.js";
import { readPaidBreakPolicy } from "./pay-periods.js";
import { groupByPerson, projectWorkSessions } from "./projection.js";
import type { TimeEntryRecord, WorkSession } from "./projection.js";
import { breakPolicyForDate } from "./record-projection.js";
import { firstClockInDate, readRecordedEntriesForPeople } from "./record-reads.js";
import type { PaidBreakPolicy } from "./ruleset.js";
import { timeEntries } from "./schema/time-entries.js";

interface WorkedSession extends Pick<
  WorkSession,
  "startedAt" | "endedAt" | "workDate" | "workedMinutes"
> {
  pauses: readonly { start: number; end: number }[];
}
export interface WorkedDays {
  sessions: readonly WorkedSession[];
  open: readonly Pick<TimeEntryRecord, "eventAt" | "offsetMinutes">[];
  firstClockIn: string | null;
}
type Closures = Awaited<ReturnType<typeof readClosureDates>>;
interface Kept {
  closed: Awaited<ReturnType<typeof readClosurePolicies>>;
  /** The paid break the sessions were worked out with, and the closed periods that had another. */
  basis: string;
  people: Map<string, { lastId: string; days: WorkedDays }>;
}

/** By database: `withTransaction` hands every body the handle of the open file itself. */
const keptByDatabase = new WeakMap<Transaction, Kept>();

/** Everybody's worked hours. */
export function readWorkedDays(
  tx: Transaction,
  policy: PaidBreakPolicy | null,
  closures: Closures,
): Promise<ReadonlyMap<string, WorkedDays>> {
  return keepWorkedDays(tx, policy, closures);
}

/** Fills the memory of `readWorkedDays` one person at a time, outside a transaction. */
export async function prepareWorkedDays(db: Database): Promise<void> {
  const people = await db.selectDistinct({ personId: timeEntries.personId }).from(timeEntries);
  for (const { personId } of people) {
    await setImmediate();
    await keepWorkedDays(db, await readPaidBreakPolicy(db), await readClosureDates(db), personId);
  }
}

/**
 * Each person's hours are kept in memory while their last entry is the same: entries are only ever
 * added. Another read can change the memory during an `await`, so the answer is a map of its own.
 */
async function keepWorkedDays(
  tx: Transaction,
  policy: PaidBreakPolicy | null,
  closures: Closures,
  onlyPersonId?: string,
): Promise<Map<string, WorkedDays>> {
  const before = keptByDatabase.get(tx);
  const newIds = new Set(closures.map(({ id }) => id));
  // A closing's saved rule never changes, and reading one goes through all its month's entries.
  const closed = before?.closed.filter(({ id }) => newIds.delete(id)) ?? [];
  if (newIds.size > 0) closed.push(...(await readClosurePolicies(tx, [...newIds])));
  const others = closed.filter(
    ({ snapshot }) => !isDeepStrictEqual(snapshot.paidBreakPolicy ?? null, policy),
  );
  const basis = JSON.stringify([
    policy,
    others.map(({ period, snapshot }) => [period.start, period.end, snapshot]),
  ]);
  const people: Kept["people"] = before?.basis === basis ? before.people : new Map();
  keptByDatabase.set(tx, { closed, basis, people });

  const ofPerson = onlyPersonId === undefined ? sql`` : sql`where person_id = ${onlyPersonId}`;
  const { rows } = await tx.execute<{ person_id: string; last_id: string }>(sql`
    select latest.person_id, latest.id as last_id
    from (select max(rowid) as last from time_entries ${ofPerson} group by person_id) newest
    join time_entries latest on latest.rowid = newest.last`);
  const result = new Map<string, WorkedDays>();
  const changed = new Map<string, string>();
  for (const { person_id: personId, last_id: lastId } of rows) {
    const old = people.get(personId);
    if (old?.lastId === lastId) result.set(personId, old.days);
    else changed.set(personId, lastId);
  }
  if (changed.size > 0) {
    const policyOn = breakPolicyForDate(closed, policy);
    const byPerson = groupByPerson(await readRecordedEntriesForPeople(tx, [...changed.keys()]));
    for (const [personId, lastId] of changed) {
      const days = workedDays(byPerson.get(personId)!, policyOn);
      people.set(personId, { lastId, days });
      result.set(personId, days);
    }
  }
  return result;
}

function workedDays(
  entries: readonly TimeEntryRecord[],
  policyOn: ReturnType<typeof breakPolicyForDate>,
): WorkedDays {
  const effective = effectiveClockEntries(entries).sort(compareEvents);
  const sessions: WorkedSession[] = [];
  projectWorkSessions(
    entries,
    policyOn,
    ({ startedAt, endedAt, workDate, workedMinutes }, _, pauses) => {
      sessions.push({ startedAt, endedAt, workDate, workedMinutes, pauses });
    },
  );
  return {
    sessions,
    open: openShiftsFor(effective).map(({ start: { eventAt, offsetMinutes } }) => ({
      eventAt,
      offsetMinutes,
    })),
    firstClockIn: firstClockInDate(effective),
  };
}
