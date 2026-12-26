import { shiftFor } from "./shift-for.js";
import { listShiftsForPerson, type PersonShiftRow } from "./schedule-reads.js";
import { tipAssignments } from "./schema/tip-sharing.js";
import { nextDate } from "./record-dates.js";
import { businessDayAt, type BusinessDayClock } from "@waitron/shared";
import type { Transaction } from "@waitron/db";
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

export async function saveRotaAssignments(
  tx: Transaction,
  entryId: string,
  input: ClockEventInput,
  clock: BusinessDayClock,
) {
  const from = businessDayAt(clock, new Date(input.at));
  const shifts = await listShiftsForPerson(tx, {
    personId: input.personId,
    from,
    to: nextDate(nextDate(from)),
  });
  const assignments = rotaAssignments(
    shifts.filter((s) => businessDayAt(clock, new Date(s.startsAt)) === from),
    Date.parse(input.at),
  );
  if (assignments.length)
    await tx.insert(tipAssignments).values({
      entryId,
      changes: assignments.map((a) => ({
        ...a,
        by: input.recordedByPersonId ?? input.personId,
        recordedAt: input.at,
      })),
    });
}
