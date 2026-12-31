import type { Transaction } from "@waitron/db";
import { sql } from "drizzle-orm";
import { compareEvents, effectiveClockEntries } from "./effective-entries.js";
import { openShiftsFor } from "./open-shift-context.js";
import { readClosurePolicies, type readClosureDates } from "./pay-period-reads.js";
import { groupByPerson, projectWorkSessions } from "./projection.js";
import type { TimeEntryRecord, WorkSession } from "./projection.js";
import { breakPolicyForDate } from "./record-projection.js";
import { firstClockInDate, readRecordedEntriesForPeople } from "./record-reads.js";
import type { PaidBreakPolicy } from "./ruleset.js";

export interface WorkedDays {
  sessions: readonly Pick<WorkSession, "startedAt" | "endedAt" | "workDate" | "workedMinutes">[];
  open: readonly Pick<TimeEntryRecord, "eventAt" | "offsetMinutes">[];
  firstClockIn: string | null;
}
interface Kept {
  /** The paid break and the closures the sessions were worked out with. */
  basis: string;
  policyOn: ReturnType<typeof breakPolicyForDate>;
  people: Map<string, { lastId: string; days: WorkedDays }>;
}

/** By database: `withTransaction` hands every body the handle of the open file itself. */
const keptByDatabase = new WeakMap<Transaction, Kept>();

/**
 * Everybody's worked hours. Each person's are kept in memory while their last entry is the same:
 * entries are only ever added.
 */
export async function readWorkedDays(
  tx: Transaction,
  policy: PaidBreakPolicy | null,
  closures: Awaited<ReturnType<typeof readClosureDates>>,
): Promise<ReadonlyMap<string, WorkedDays>> {
  const basis = JSON.stringify([policy, closures.map(({ id }) => id)]);
  const before = keptByDatabase.get(tx);
  const same = before?.basis === basis ? before : undefined;
  const { rows } = await tx.execute<{ person_id: string; last_id: string }>(sql`
    select latest.person_id, latest.id as last_id
    from (select max(rowid) as last from time_entries group by person_id) newest
    join time_entries latest on latest.rowid = newest.last`);

  const people: Kept["people"] = new Map();
  const changed: typeof rows = [];
  for (const row of rows) {
    const old = same?.people.get(row.person_id);
    if (old?.lastId === row.last_id) people.set(row.person_id, old);
    else changed.push(row);
  }
  const policyOn = same?.policyOn ?? breakPolicyForDate(await readClosurePolicies(tx), policy);
  if (changed.length > 0) {
    const read = await readRecordedEntriesForPeople(
      tx,
      changed.map((row) => row.person_id),
    );
    const byPerson = groupByPerson(read);
    for (const { person_id, last_id: lastId } of changed) {
      const days = workedDays(byPerson.get(person_id)!, policyOn);
      people.set(person_id, { lastId, days });
    }
  }
  keptByDatabase.set(tx, { basis, policyOn, people });
  return new Map([...people].map(([personId, { days }]) => [personId, days]));
}

function workedDays(entries: readonly TimeEntryRecord[], policyOn: Kept["policyOn"]): WorkedDays {
  const effective = effectiveClockEntries(entries).sort(compareEvents);
  return {
    sessions: projectWorkSessions(entries, policyOn).map(
      ({ startedAt, endedAt, workDate, workedMinutes }) => ({
        startedAt,
        endedAt,
        workDate,
        workedMinutes,
      }),
    ),
    open: openShiftsFor(effective).map(({ start: { eventAt, offsetMinutes } }) => ({
      eventAt,
      offsetMinutes,
    })),
    firstClockIn: firstClockInDate(effective),
  };
}
