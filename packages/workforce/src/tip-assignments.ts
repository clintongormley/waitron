import { timeEntries } from "./schema/time-entries.js";
import { shiftFor } from "./shift-for.js";
import { listShiftsForPerson, type PersonShiftRow } from "./schedule-reads.js";
import { tipAssignments, tipMembers } from "./schema/tip-sharing.js";
import { nextDate } from "./record-dates.js";
import { AppError, businessDayAt, type BusinessDayClock } from "@waitron/shared";
import { and, asc, desc, sql, eq, gt, isNull, lte, or } from "drizzle-orm";
import { departments, type Transaction } from "@waitron/db";
import type { ClockEventInput } from "./clocking.js";

export function rotaAssignments(shifts: readonly PersonShiftRow[], start: number) {
  const current = shiftFor(shifts, start);
  if (!current) return [];
  return shifts.slice(shifts.indexOf(current)).flatMap((shift) => {
    const departments = shift.departmentId
      ? [shift.departmentId]
      : shift.stationId
        ? null
        : undefined;
    return departments !== undefined
      ? [{ at: shift === current ? 0 : Date.parse(shift.startsAt), departments }]
      : [];
  });
}

export async function clockTipOptions(
  tx: Transaction,
  personId: string,
  at: Date,
  clock: BusinessDayClock,
) {
  const from = businessDayAt(clock, at);
  const shifts = await listShiftsForPerson(tx, {
    personId,
    from,
    to: nextDate(nextDate(from)),
  }).catch(() => []);
  const assignments = rotaAssignments(
    shifts.filter((s) => businessDayAt(clock, new Date(s.startsAt)) === from),
    at.getTime(),
  );

  if (assignments[0]?.at === 0) return { assignments };
  const lists = await tx
    .select({ id: departments.id, name: departments.name })
    .from(tipMembers)
    .innerJoin(departments, eq(departments.id, tipMembers.departmentId))
    .where(
      and(
        eq(departments.active, true),
        eq(tipMembers.personId, personId),
        lte(tipMembers.from, from),
        or(isNull(tipMembers.until), gt(tipMembers.until, from)),
      ),
    )
    .orderBy(asc(departments.name), asc(departments.id));
  if (lists.length < 2) return { assignments };
  const [last] = await tx
    .select({ changes: tipAssignments.changes })
    .from(timeEntries)
    .innerJoin(tipAssignments, eq(timeEntries.id, tipAssignments.entryId))
    .where(
      and(
        eq(timeEntries.personId, personId),
        sql`json_extract(${tipAssignments.changes}, '$[0].chosen') = 1`,
      ),
    )
    .orderBy(desc(timeEntries.eventAt), desc(timeEntries.sequenceNo))
    .limit(1);
  const ids = last?.changes[0]?.departments;

  if (!ids || !ids.every((id) => lists.some((d) => d.id === id)))
    return { assignments, tipDepartments: lists };
  return {
    assignments,
    tipDepartments: lists,
    lastTipDepartment: ids.length === 1 ? ids[0] : ids.length === lists.length ? null : undefined,
  };
}

export async function saveTipAssignments(
  tx: Transaction,
  entryId: string,
  input: ClockEventInput & { tipDepartment?: string | null },
  clock: BusinessDayClock,
) {
  const { assignments, tipDepartments } = await clockTipOptions(
    tx,
    input.personId,
    new Date(input.at),
    clock,
  );
  const choice = input.tipDepartment;
  if (tipDepartments) {
    if (choice === undefined || (choice !== null && !tipDepartments.some((d) => d.id === choice)))
      throw new AppError("attendance.state_changed", {});
    assignments.unshift({
      at: 0,
      departments: choice === null ? tipDepartments.map((d) => d.id) : [choice],
    });
  } else if (choice !== undefined) throw new AppError("attendance.state_changed", {});
  if (assignments.length)
    await tx.insert(tipAssignments).values({
      entryId,
      changes: assignments.map((a) => ({
        ...a,
        ...(a.at === 0 && tipDepartments ? { chosen: true } : {}),
        by: input.recordedByPersonId ?? input.personId,
        recordedAt: input.at,
      })),
    });
}
