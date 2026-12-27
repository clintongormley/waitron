import { timeEntries } from "./schema/time-entries.js";
import { shiftFor } from "./shift-for.js";
import { listShiftsForPerson, type PersonShiftRow } from "./schedule-reads.js";
import { tipAssignments, tipMembers, tipOpenings } from "./schema/tip-sharing.js";
import { nextDate } from "./record-dates.js";
import {
  addDay,
  businessDayBounds,
  AppError,
  businessDayAt,
  type BusinessDayClock,
} from "@waitron/shared";
import { inArray, and, asc, desc, sql, eq, gt, isNull, lte, or } from "drizzle-orm";
import { statementChunks, readVenueClock, departments, type Transaction } from "@waitron/db";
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

async function tradingDayShifts(
  tx: Transaction,
  personId: string,
  from: string,
  clock: BusinessDayClock,
) {
  const shifts = await listShiftsForPerson(tx, {
    personId,
    from,
    to: nextDate(nextDate(from)),
  }).catch(() => []);
  return shifts.filter((s) => businessDayAt(clock, new Date(s.startsAt)) === from);
}

export async function forgottenShiftChoices(
  tx: Transaction,
  personId: string,
  date: string,
  defaults?: NonNullable<import("./attendance-contract.js").AttendanceDayView["tipDefaults"]>,
) {
  const choices = [];
  let clock: BusinessDayClock | undefined;
  // A start before the venue's cutover belongs to the previous trading day.
  for (const day of [addDay(date, -1), date]) {
    const departments = await listedDepartments(tx, personId, day);
    if (!defaults && departments.length < 2) continue;
    clock ??= await readVenueClock(tx);
    const bounds = businessDayBounds(clock, day);
    const shifts = await tradingDayShifts(tx, personId, day, clock);
    // The current or next rota shift changes only when a shift ends.
    const end = Date.parse(bounds.endAt);
    const starts = new Set([
      Date.parse(bounds.startAt),
      ...shifts.map((s) => Date.parse(s.endsAt)).filter((at) => at < end),
    ]);
    const times = [...starts].sort((a, b) => a - b);
    for (const [i, start] of times.entries()) {
      const rota = rotaAssignments(shifts, start);
      if (defaults) {
        const listed = departments.map((d) => d.id);
        const changes = rota.map((row) => ({ at: row.at, departments: row.departments ?? listed }));
        if (changes[0]?.at !== 0) changes.unshift({ at: 0, departments: listed });
        defaults.push({ start, end: times[i + 1] ?? end, changes });
      } else if (rota[0]?.at !== 0) choices.push({ start, end: times[i + 1] ?? end, departments });
    }
  }
  return choices;
}

export async function clockTipOptions(
  tx: Transaction,
  personId: string,
  at: Date,
  clock: BusinessDayClock,
) {
  const from = businessDayAt(clock, at);
  const assignments = rotaAssignments(
    await tradingDayShifts(tx, personId, from, clock),
    at.getTime(),
  );
  if (assignments[0]?.at === 0) return { assignments };
  const lists = await listedDepartments(tx, personId, from);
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
  correctionTime?: Date,
) {
  const { assignments, tipDepartments } = await clockTipOptions(
    tx,
    input.personId,
    new Date(input.at),
    clock,
  );
  const choice = input.tipDepartment;
  if (tipDepartments && (!correctionTime || input.recordedByPersonId === input.personId)) {
    if (choice === undefined || (choice !== null && !tipDepartments.some((d) => d.id === choice)))
      throw new AppError("attendance.state_changed", {});
    assignments.unshift({
      at: 0,
      departments: choice === null ? tipDepartments.map((d) => d.id) : [choice],
    });
  } else if (choice !== undefined) throw new AppError("attendance.state_changed", {});
  // An empty list keeps a rota published later out of this shift. Dated membership still applies.
  await tx.insert(tipAssignments).values({
    entryId,
    changes: assignments.map((a) => ({
      ...a,
      ...(!correctionTime && a.at === 0 && tipDepartments ? { chosen: true } : {}),
      by: input.recordedByPersonId ?? input.personId,
      recordedAt: correctionTime?.toISOString() ?? input.at,
    })),
  });
}

async function availableDepartments(tx: Transaction, day: string) {
  const saved = await tx
    .select({ id: tipOpenings.departmentId })
    .from(tipOpenings)
    .where(eq(tipOpenings.businessDay, day));
  return saved.length
    ? inArray(
        departments.id,
        saved.map((d) => d.id),
      )
    : eq(departments.active, true);
}

export async function correctionDepartments(tx: Transaction, day: string) {
  return tx
    .select({ id: departments.id, name: departments.name })
    .from(departments)
    .where(await availableDepartments(tx, day))
    .orderBy(asc(departments.name), asc(departments.id));
}

async function listedDepartments(tx: Transaction, personId: string, from: string) {
  return tx
    .select({ id: departments.id, name: departments.name })
    .from(tipMembers)
    .innerJoin(departments, eq(departments.id, tipMembers.departmentId))
    .where(
      and(
        await availableDepartments(tx, from),
        eq(tipMembers.personId, personId),
        lte(tipMembers.from, from),
        or(isNull(tipMembers.until), gt(tipMembers.until, from)),
      ),
    )
    .orderBy(asc(departments.name), asc(departments.id));
}

export async function workingTipOptions(
  tx: Transaction,
  personId: string,
  { entryId, eventAt }: { entryId: string; eventAt: string },
  at: Date,
  choice?: string | null,
) {
  const lists = await listedDepartments(
    tx,
    personId,
    businessDayAt(await readVenueClock(tx), new Date(eventAt)),
  );
  if (lists.length < 2) return;
  const [saved] = await tx.select().from(tipAssignments).where(eq(tipAssignments.entryId, entryId));
  const changes = saved?.changes ?? [];
  if (choice !== undefined) {
    if (choice !== null && !lists.some((d) => d.id === choice)) return;
    const minute = Math.floor(at.getTime() / 60000) * 60000;
    changes.push({
      at: minute,
      departments: choice === null ? lists.map((d) => d.id) : [choice],
      by: personId,
      recordedAt: at.toISOString(),
    });
    changes.sort((a, b) => a.at - b.at);
    await tx
      .insert(tipAssignments)
      .values({ entryId, changes })
      .onConflictDoUpdate({ target: tipAssignments.entryId, set: { changes } });
  }
  const ids = changes.filter((c) => c.at <= at.getTime()).at(-1)?.departments;
  const currentTipDepartment = ids?.length === 1 ? ids[0]! : null;
  const options = { tipDepartments: lists, currentTipDepartment };
  if (currentTipDepartment === null || lists.some((d) => d.id === currentTipDepartment))
    return options;
  const [assigned] = await tx
    .select({ name: departments.name })
    .from(departments)
    .where(eq(departments.id, currentTipDepartment));
  return { ...options, currentTipDepartmentName: assigned?.name };
}

export async function savedTipAssignments(tx: Transaction, entryIds: string[]) {
  const saved = new Map<string, (typeof tipAssignments.$inferSelect)["changes"]>();
  for (const ids of statementChunks(tipAssignments, entryIds)) {
    for (const row of await tx
      .select()
      .from(tipAssignments)
      .where(inArray(tipAssignments.entryId, ids)))
      saved.set(row.entryId, row.changes);
  }
  return saved;
}
