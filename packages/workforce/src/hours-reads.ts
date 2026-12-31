import { addRequestDepartments } from "./attendance-approval-queue.js";
import {
  correctionDepartments,
  forgottenShiftChoices,
  rotaAssignments,
  savedTipAssignments,
} from "./tip-assignments.js";
import { readVenueClock, departments as venueDepartments } from "@waitron/db";
import { publishedShifts, type PersonShiftRow } from "./schedule-reads.js";
import { tipMembers, tipOpenings } from "./schema/tip-sharing.js";
import { serviceMomentAt } from "@waitron/venue-service";
import type { PaidBreakPolicy } from "./ruleset.js";
import { attendanceDays, attendanceQuestions } from "./schema/attendance.js";
import { and, eq, gte, lt, asc, or, gt, isNull } from "drizzle-orm";
import { type Transaction } from "@waitron/db";
import { persons } from "@waitron/identity";
import {
  AppError,
  addDay,
  businessDayAt,
  businessDayBounds,
  type BusinessDayClock,
} from "@waitron/shared";
import type {
  AttendanceDayView,
  HoursDay,
  HoursSelection,
  ManagerHours,
  PersonHours,
  RotaShift,
} from "./attendance-contract.js";
import {
  readAttendanceDay as readDay,
  projectAttendanceInboxWork,
  readAttendanceInboxInputs,
} from "./attendance-reads.js";
import { dayApprovalsForPerson } from "./day-approvals.js";
import {
  originalEntry,
  compareEvents,
  compareRecording,
  effectiveClockEntries,
} from "./effective-entries.js";
import {
  readClosedPeriodContaining,
  readClosures,
  readLatestPayrollEnd,
} from "./pay-period-reads.js";
import type { PayPeriodClosure } from "./record-types.js";
import { plannedMinutes } from "./contract-hours.js";
import { readBreakRule, readPayPeriodSettings, resolvePayPeriod } from "./pay-periods.js";
import { hoursDifferences } from "./hours-differences.js";
import { entryDate } from "./record-period.js";
import { absences } from "./schema/absences.js";
import {
  groupByPerson,
  projectWorkSessions,
  type TimeEntryRecord,
  type Period,
} from "./projection.js";
import { isRecordDate, nextDate } from "./record-dates.js";
import { entriesFromOpenShift, openShiftsFor } from "./open-shift-context.js";
import { monthlyIssues } from "./hours-monthly-issues.js";
import { breakPolicyForDate, projectTimeRecord, recordRoot } from "./record-projection.js";
import {
  readRecordedEntries,
  readPeriodEntries,
  readOutstandingHoursEntries,
  readTimeRecord,
} from "./record-reads.js";
import "./errors.js";

interface HoursInput {
  selection: HoursSelection;
  clock: BusinessDayClock;
  now: Date;
}
const invalid = () => new AppError("attendance.invalid", { reason: "record_scope_or_period" });
function recordDate(value: string): string {
  if (!isRecordDate(value)) throw invalid();
  return value;
}
function dateString(date: Date): string {
  return recordDate(date.toISOString().slice(0, 10));
}
async function windowFor(
  tx: Transaction,
  input: HoursInput,
): Promise<{ period: Period; businessDay: string }> {
  if (
    input.selection === null ||
    typeof input.selection !== "object" ||
    !["week", "month", "pay-period"].includes(input.selection.kind) ||
    (input.selection.date !== undefined && !isRecordDate(input.selection.date))
  )
    throw invalid();
  const businessDay = businessDayAt(input.clock, input.now);
  const date = input.selection.date === undefined ? businessDay : input.selection.date;
  if (!isRecordDate(date)) throw invalid();
  if (input.selection.kind === "pay-period") {
    const saved = await readClosedPeriodContaining(tx, date);
    return {
      businessDay,
      period: saved ?? resolvePayPeriod(await readPayPeriodSettings(tx), date),
    };
  }
  const start = new Date(`${date}T00:00:00Z`);
  const end = new Date(start);
  if (input.selection.kind === "week") {
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
    end.setTime(start.getTime());
    end.setUTCDate(end.getUTCDate() + 7);
  } else {
    start.setUTCDate(1);
    end.setUTCDate(1);
    end.setUTCMonth(end.getUTCMonth() + 1);
  }
  return { businessDay, period: { start: dateString(start), end: dateString(end) } };
}
async function hoursInbox(tx: Transaction, personId: string, monthly: boolean) {
  const inputs = await readAttendanceInboxInputs(tx, personId, "possible-prompts");
  const questionIds = new Set(inputs.questions.map((q) => q.id));
  const questionEntryIds = inputs.questions
    .flatMap((q) => [q.openEntryId, q.automaticEntryId, q.resolvedByEntryId])
    .filter((id) => id !== null);
  for (const command of inputs.commands) {
    if (command.questionId !== null && questionIds.has(command.questionId))
      questionEntryIds.push(...command.entryIds);
  }
  const entries = await readOutstandingHoursEntries(tx, {
    personId,
    questionWindows: inputs.questions.map((q) => [q.startAt, q.endAt]),
    questionEntryIds,
    includeShiftContext: monthly,
  });
  return { inputs, entries, inbox: projectAttendanceInboxWork(personId, entries, inputs) };
}

export async function countMonthlyHoursIssues(tx: Transaction, period: Period) {
  return (await hoursIssues(tx, period, false)).count;
}

export function readMissingTimes(tx: Transaction, period: Period) {
  return hoursIssues(tx, period, true);
}

async function hoursIssues(tx: Transaction, period: Period, tradingDays: boolean) {
  let first: { personId: string; date: string } | undefined;
  const people = tradingDays
    ? await tx
        .selectDistinct({ id: attendanceQuestions.personId })
        .from(attendanceQuestions)
        .innerJoin(attendanceDays, eq(attendanceDays.id, attendanceQuestions.attendanceDayId))
        .where(
          and(
            eq(attendanceQuestions.kind, "missing-times"),
            gte(attendanceDays.businessDay, period.start),
            lt(attendanceDays.businessDay, period.end),
          ),
        )
    : await tx.select({ id: persons.id }).from(persons);
  let count = 0;
  for (const { id } of people) {
    const { inputs, entries, inbox } = await hoursInbox(tx, id, true);
    // Sales selects by trading day. Hours opens the calendar day the shift began.
    const prompts = inbox.prompts.filter(
      ({ kind, businessDay }) =>
        kind === "missing-times" &&
        (!tradingDays ||
          (businessDay !== null && period.start <= businessDay && businessDay < period.end)),
    );
    if (tradingDays && !prompts.length) continue;
    const pending: PersonHours["pending"] = {
      prompts,
      items: tradingDays ? [] : inbox.items.filter((item) => item.status === "waiting-manager"),
      automaticEntryIds: [],
    };
    monthlyIssues(
      tradingDays ? { ...period, end: nextDate(period.end) } : period,
      effectiveClockEntries(entries).sort(compareEvents),
      new Map(entries.map((entry) => [entry.entryId, entry])),
      inputs,
      pending,
      [],
    );
    if (tradingDays) {
      count += prompts.length;
      for (const { workDate } of pending.prompts)
        if (workDate && (!first || workDate < first.date)) first = { personId: id, date: workDate };
      continue;
    }
    count += pending.prompts.length + pending.items.length;
  }
  return { count, first };
}

async function personInWindow(
  tx: Transaction,
  input: HoursInput & { personId: string },
  window: { period: Period; businessDay: string },
  policy: PaidBreakPolicy | null,
  saved: readonly PayPeriodClosure[],
  waiting?: Set<string>,
): Promise<PersonHours> {
  const { personId } = input;
  if (typeof personId !== "string" || !personId) throw invalid();
  const { period, businessDay } = window;
  const monthly =
    waiting !== undefined && period.start.endsWith("-01") && period.end.endsWith("-01");
  const { inputs, entries, inbox } = await hoursInbox(tx, personId, monthly);
  const record = await readTimeRecord(tx, { personId, period }, policy, saved);
  const approvals = dayApprovalsForPerson(record.entries.map(({ entry }) => entry));
  const fullRecord = projectTimeRecord(entries);
  const effective = effectiveClockEntries(entries).sort(compareEvents);
  let openShifts = openShiftsFor(effective);
  const pending = {
    prompts: inbox.prompts,
    items: inbox.items.filter((i) =>
      ["waiting-manager", "waiting-worker", "disputed"].includes(i.status),
    ),
    automaticEntryIds: fullRecord.entries
      .filter(
        (row) =>
          row.effective &&
          row.author.kind === "automatic" &&
          !row.confirmedByWorker &&
          row.entry.entryKind === "out",
      )
      .map((row) => row.entry.entryId),
  };
  const byId = new Map(entries.map((e) => [e.entryId, e]));
  // The business day that owns a question may be in the preceding month.
  if (waiting) {
    for (const { subject } of inbox.prompts) {
      if (subject?.kind === "rota-shift")
        waiting.add(
          entryDate({ eventAt: subject.startsAt, offsetMinutes: subject.startsOffsetMinutes }),
        );
    }
  }
  if (monthly) {
    openShifts = monthlyIssues(period, effective, byId, inputs, pending, openShifts);
  }
  const extraRoots = new Set(
    [
      ...pending.prompts.flatMap((p) => p.history),
      ...pending.items.flatMap((i) => i.history),
      ...entries.filter((e) => pending.automaticEntryIds.includes(e.entryId)),
      ...openShifts.flatMap((shift) => entriesFromOpenShift(entries, shift)),
    ].map((e) => recordRoot(e, byId).entryId),
  );
  const shown = new Set(record.entries.map((e) => e.entry.entryId));
  record.entries.push(
    ...fullRecord.entries.filter(
      (e) => !shown.has(e.entry.entryId) && extraRoots.has(recordRoot(e.entry, byId).entryId),
    ),
  );
  record.entries = record.entries
    .filter(({ entry }) => entry.entryKind !== "day_approval")
    .sort((a, b) => compareRecording(a.entry, b.entry));
  const days: HoursDay[] = [];
  for (let date = period.start; date < period.end; date = recordDate(nextDate(date))) {
    const sessions = record.sessions.filter((s) => s.workDate === date);
    const approval = approvals.get(date);
    days.push({
      date,
      sessions,
      ...(approval && { approval }),
      workedMinutes: sessions.reduce((sum, s) => sum + s.workedMinutes, 0),
    });
  }
  const closures = record.closures.map((view) => {
    const closure = saved.find((row) => row.id === view.closureId)!;
    return {
      closureId: view.closureId,
      period: closure.period,
      clock: closure.clock,
      scheduledCloseAt: closure.scheduledCloseAt,
      closedAt: closure.closedAt,
      closureHash: closure.closureHash,
      frozenWorkedMinutes: view.snapshot.sessions.reduce((sum, s) => sum + s.workedMinutes, 0),
    };
  });
  return {
    personId,
    selection: { ...input.selection },
    period,
    businessDay,
    clock: input.clock,
    asOf: input.now.toISOString(),
    days,
    workedMinutes: days.reduce((sum, d) => sum + d.workedMinutes, 0),
    record,
    openShifts,
    pending,
    closures,
  };
}
export async function readPersonHours(
  tx: Transaction,
  input: HoursInput & { personId: string },
  policy: PaidBreakPolicy | null = null,
): Promise<PersonHours> {
  const window = await windowFor(tx, input);
  const saved = await readClosures(tx, { period: window.period });
  const hours = await personInWindow(tx, input, window, policy, saved);
  return { ...hours, payrollClosedBefore: await readLatestPayrollEnd(tx) };
}
export async function readManagerHours(
  tx: Transaction,
  input: HoursInput & { canManageLeave?: boolean },
  policy: PaidBreakPolicy | null = null,
): Promise<ManagerHours> {
  const window = await windowFor(tx, input);
  const rows = await tx
    .select({ personId: persons.id, displayName: persons.displayName })
    .from(persons)
    .orderBy(asc(persons.displayName), asc(persons.id));
  const saved = await readClosures(tx, { period: window.period });
  const { period } = window;
  // A shift can cross the boundary in either direction. Only its clock-in day owns the comparison.
  const around = { start: addDay(period.start, -1), end: addDay(period.end, 1) };
  const month = { frequency: "monthly", anchorDate: null } as const;
  const first = resolvePayPeriod(month, period.start).start;
  const last = resolvePayPeriod(month, addDay(period.end, -1)).end;
  const rota = groupByPerson(
    await publishedShifts(
      tx,
      {
        from: first < around.start ? first : around.start,
        to: last > around.end ? last : around.end,
      },
      null,
    ),
  );
  const entries = groupByPerson(await readPeriodEntries(tx, { period: around }));
  const leave = groupByPerson(
    await tx
      .select({
        personId: absences.personId,
        startsOn: absences.startsOn,
        endsOn: absences.endsOn,
        kind: absences.kind,
        status: absences.status,
      })
      .from(absences)
      .where(and(lt(absences.startsOn, period.end), gte(absences.endsOn, period.start))),
  );
  const breakRule = await readBreakRule(tx);
  const people: ManagerHours["people"] = [];
  for (const row of rows) {
    const { personId } = row;
    const waiting = new Set<string>();
    const hours = await personInWindow(tx, { ...input, personId }, window, policy, saved, waiting);
    people.push({ ...row, hours });
    for (const prompt of hours.pending.prompts) {
      if (prompt.subject?.kind === "rota-shift") continue;
      const date = prompt.workDate ?? prompt.businessDay;
      if (date) waiting.add(date);
    }
    for (const item of hours.pending.items) {
      const first = item.changes[0]!;
      waiting.add(
        item.date ?? entryDate({ eventAt: first.at, offsetMinutes: first.offsetMinutes }),
      );
    }
    const away = new Set<string>();
    for (const absence of leave.get(personId) ?? []) {
      if (absence.status !== "requested" && absence.status !== "approved") continue;
      for (const day of hours.days) {
        if (day.date < absence.startsOn || day.date > absence.endsOn) continue;
        away.add(day.date);
        if (input.canManageLeave) day.leave = { kind: absence.kind, status: absence.status };
      }
    }
    const times = entries.get(personId) ?? [];
    const published = rota.get(personId) ?? [];
    const planned = plannedMinutes(
      published.map(({ shift }) => ({ ...shift, shiftId: shift.id, personId })),
      breakRule,
    );
    const ended = new Map<RotaShift, number>();
    for (const { shift } of published) {
      const { startsAt, endsAt, startsOffsetMinutes, endsOffsetMinutes } = shift;
      ended.set(
        { startsAt, endsAt, startsOffsetMinutes, endsOffsetMinutes },
        Date.parse(endsAt) <= input.now.getTime() ? planned.get(shift.id)! : 0,
      );
    }
    const comparisons = hoursDifferences({
      rota: [...ended.keys()],
      ended,
      sessions: projectWorkSessions(times),
      open: openShiftsFor(effectiveClockEntries(times).sort(compareEvents)).map((s) => s.start),
      now: input.now.getTime(),
      waiting,
      leave: away,
    });
    for (const day of hours.days) {
      const comparison = comparisons[day.date];
      if (comparison) day.comparison = comparison;
    }
  }
  return {
    selection: { ...input.selection },
    ...window,
    asOf: input.now.toISOString(),
    people,
  };
}

interface TipDepartment {
  departmentId: string;
  openings: ReadonlyMap<string, readonly { start: number; end: number }[]>;
}

async function tipResolver(
  tx: Transaction,
  period: Period,
  clock: BusinessDayClock,
  entries: TimeEntryRecord[],
  person: string | null,
) {
  const archived = new Set(
    (
      await tx
        .select({ id: venueDepartments.id })
        .from(venueDepartments)
        .where(eq(venueDepartments.active, false))
    ).map((d) => d.id),
  );
  const savedDays = new Map<string, Set<string>>();
  for (const { businessDay, departmentId } of await tx
    .select({ businessDay: tipOpenings.businessDay, departmentId: tipOpenings.departmentId })
    .from(tipOpenings)
    .where(
      and(gte(tipOpenings.businessDay, period.start), lt(tipOpenings.businessDay, period.end)),
    )) {
    const ids = savedDays.get(businessDay) ?? new Set<string>();
    ids.add(departmentId);
    savedDays.set(businessDay, ids);
  }
  const members = await tx
    .select()
    .from(tipMembers)
    .where(
      and(
        person === null ? undefined : eq(tipMembers.personId, person),
        lt(tipMembers.from, period.end),
        or(isNull(tipMembers.until), gt(tipMembers.until, period.start)),
      ),
    );
  const saved = await savedTipAssignments(
    tx,
    entries
      .filter((e) => e.entryKind === "in" || e.extension?.missingEntryKind === "in")
      .map((e) => e.entryId),
  );
  const rota = new Map<string, PersonShiftRow[]>();
  for (const { personId, shift } of await publishedShifts(
    tx,
    {
      from: period.start,
      to: nextDate(period.end),
    },
    person,
  )) {
    const key = businessDayAt(clock, new Date(shift.startsAt)) + personId;
    const dayShifts = rota.get(key) ?? [];
    dayShifts.push(shift);
    rota.set(key, dayShifts);
  }

  return (personId: string, startedAt: string, entryId: string, day: string) => {
    // With neither a saved day nor a clock-in assignment, today's archive status cannot date the closure.
    const available = (id: string) =>
      savedDays.get(day)?.has(id) ?? (!saved.has(entryId) || !archived.has(id));
    const listed = members
      .filter((m) => available(m.departmentId))
      .filter((m) => m.personId === personId && m.from <= day && (!m.until || day < m.until))
      .map((m) => m.departmentId);
    const changes = (
      saved.get(entryId) ?? rotaAssignments(rota.get(day + personId) ?? [], Date.parse(startedAt))
    ).map(({ at, departments }) => ({
      at,
      departments: departments ? departments.filter(available) : listed,
    }));
    if (changes[0]?.at !== 0) changes.unshift({ at: 0, departments: listed });

    return changes;
  };
}

export async function readAttendanceDay(
  tx: Transaction,
  scope: { personId: string; date: string; manager?: boolean },
  policy: PaidBreakPolicy | null = null,
): Promise<AttendanceDayView> {
  const view = await readDay(tx, scope, policy);
  if (!scope.manager) {
    const tipChoices = await forgottenShiftChoices(tx, scope.personId, scope.date);
    return tipChoices.length ? { ...view, tipChoices } : view;
  }
  await addRequestDepartments(
    tx,
    view.items.filter((item) => item.status === "disputed" || item.status === "waiting-worker"),
  );
  const entries = view.record.entries.map(({ entry }) => entry);
  const clock = await readVenueClock(tx);
  const shifts: NonNullable<AttendanceDayView["tipShifts"]> = [];
  projectWorkSessions(entries, policy, (session, entryId) => {
    if (session.workDate === scope.date)
      shifts.push({
        entryId,
        start: Date.parse(session.startedAt),
        end: Date.parse(session.endedAt),
        changes: [],
      });
  });
  const previous = addDay(scope.date, -1);
  const tipDepartments = await correctionDepartments(tx, scope.date);
  const beforeCutover = {
    end: Date.parse(businessDayBounds(clock, scope.date).startAt),
    departments: await correctionDepartments(tx, previous),
  };
  if (tipDepartments.length < 2 && beforeCutover.departments.length < 2) return view;
  const tipDefaults: NonNullable<AttendanceDayView["tipDefaults"]> = [];
  await forgottenShiftChoices(tx, scope.personId, scope.date, tipDefaults);
  const result = { ...view, tipDepartments, beforeCutover, tipShifts: shifts, tipDefaults };
  if (!shifts.length) return result;
  const resolve = await tipResolver(
    tx,
    { start: previous, end: nextDate(scope.date) },
    clock,
    entries,
    scope.personId,
  );
  for (const shift of shifts) {
    const start = new Date(shift.start);
    shift.changes = resolve(
      scope.personId,
      start.toISOString(),
      shift.entryId,
      businessDayAt(clock, start),
    ).filter((change) => change.at < shift.end);
    let first = 0;
    while (shift.changes[first + 1] && shift.changes[first + 1]!.at <= shift.start) first++;
    if (first > 0) shift.changes.splice(0, first + 1, { ...shift.changes[first]!, at: 0 });
  }
  return result;
}

export async function readPersonalTipAssignments(
  tx: Transaction,
  clock: BusinessDayClock,
  personId: string,
) {
  const entries = await readRecordedEntries(tx, { personId });
  const starts = effectiveClockEntries(entries)
    .filter((e) => e.entryKind === "in")
    .sort(compareEvents);
  if (!starts.length) return [];
  const byId = new Map(entries.map((e) => [e.entryId, e]));
  const day = (e: TimeEntryRecord) => businessDayAt(clock, new Date(e.eventAt));
  const resolve = await tipResolver(
    tx,
    { start: day(starts[0]!), end: nextDate(day(starts.at(-1)!)) },
    clock,
    entries,
    personId,
  );
  return starts.flatMap((e) =>
    resolve(personId, e.eventAt, originalEntry(e, byId).entryId, day(e))
      .filter((change) => change.departments.length)
      .map((change) => ({
        from: change.at ? new Date(change.at).toISOString() : e.eventAt,
        departments: change.departments,
      })),
  );
}

export async function readTipMinutes(
  tx: Transaction,
  period: Period,
  clock: BusinessDayClock,
  policy: PaidBreakPolicy | null,
  departments: readonly TipDepartment[],
) {
  // Hours selects by calendar date. A shift before cutover belongs to the previous trading day.
  const window = { start: period.start, end: nextDate(period.end) };
  const entries = await readPeriodEntries(tx, { period: window });
  const resolve = await tipResolver(tx, period, clock, entries, null);
  const totals = new Map<string, Map<string, Map<string, number>>>();
  for (const department of departments) totals.set(department.departmentId, new Map());
  function openTime(
    day: string,
    ranges: readonly { start: number; end: number }[],
    from: number,
    to: number,
  ): number {
    const first = serviceMomentAt(new Date(from), clock);
    const last = serviceMomentAt(new Date(to - 1), clock);
    if (!first || !last || first.businessDay > day || last.businessDay < day) return 0;
    const start = Math.floor(from / 60000);
    const end = Math.floor((to - 1) / 60000);
    // Split at minute boundaries until the segment stays on one trading day and one UTC offset.
    if (first.businessDay !== last.businessDay || last.minute - first.minute !== end - start) {
      const mid = Math.ceil((start + end) / 2) * 60000;
      return openTime(day, ranges, from, mid) + openTime(day, ranges, mid, to);
    }
    const zero = (start - first.minute) * 60000;
    let total = 0;
    for (const range of ranges) {
      const left = Math.max(from, zero + range.start * 60000);
      const right = Math.min(to, zero + range.end * 60000);
      total += Math.max(0, right - left);
    }
    return total;
  }
  projectWorkSessions(
    entries,
    breakPolicyForDate(await readClosures(tx, { period: window }), policy),
    ({ startedAt, endedAt, personId }, entryId, pauses, credit) => {
      const day = businessDayAt(clock, new Date(startedAt));
      if (day < period.start || day >= period.end) return;
      const changes = resolve(personId, startedAt, entryId, day);
      for (const department of departments) {
        const { departmentId } = department;
        const days = totals.get(departmentId)!;
        let remaining = credit;
        const ranges = department.openings.get(day);
        let index = 0;
        let total = 0;
        const count = (from: number, to: number, paidBreak = false) => {
          while (from < to) {
            while (index + 1 < changes.length && changes[index + 1]!.at <= from) index++;
            const change = changes[index]!;
            const end = paidBreak ? to : Math.min(to, changes[index + 1]?.at ?? to);
            if (change.departments.includes(departmentId)) {
              if (change.departments.length === 1 || !ranges) total += end - from;
              else total += openTime(day, ranges, from, end);
            }
            from = end;
          }
        };
        let cursor = Date.parse(startedAt);
        for (const { start, end } of pauses) {
          count(cursor, start);
          const paid = Math.min(end - start, remaining);
          count(start, start + paid, true);
          remaining -= paid;
          cursor = end;
        }
        count(cursor, Date.parse(endedAt));
        const minutes = Math.round(total / 60000);
        if (!minutes) continue;
        const people = days.get(day) ?? new Map<string, number>();
        people.set(personId, (people.get(personId) ?? 0) + minutes);
        days.set(day, people);
      }
    },
  );
  return totals;
}
