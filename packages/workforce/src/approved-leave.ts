import type { Transaction } from "@waitron/db";
import { addDay } from "@waitron/shared";
import { and, asc, eq, gte, inArray, lt } from "drizzle-orm";
import { latest, type LeaveDay } from "./contract-hours.js";
import { groupByPerson, type Period } from "./projection.js";
import { absences } from "./schema/absences.js";

/** Each person's approved days of leave in `period`, each day once. */
export async function readApprovedLeave(
  tx: Transaction,
  { start, end }: Period,
  personIds?: readonly string[],
): Promise<Map<string, LeaveDay[]>> {
  const rows = await tx
    .select()
    .from(absences)
    .where(
      and(
        eq(absences.status, "approved"),
        lt(absences.startsOn, end),
        gte(absences.endsOn, start),
        personIds && inArray(absences.personId, [...personIds]),
      ),
    )
    .orderBy(asc(absences.startsOn), asc(absences.createdAt), asc(absences.id));
  const people = new Map<string, LeaveDay[]>();
  for (const [personId, own] of groupByPerson(rows)) {
    const days = new Map<string, LeaveDay>();
    for (const { kind, startsOn, endsOn } of own) {
      for (let date = latest(startsOn, start); date <= endsOn && date < end; date = addDay(date, 1))
        if (!days.has(date)) days.set(date, { date, kind });
    }
    people.set(personId, [...days.values()]);
  }
  return people;
}
