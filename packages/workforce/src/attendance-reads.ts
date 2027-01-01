import {
  approvalTimes,
  comparisonsForPerson,
  indexedDays,
  requestDay,
} from "./attendance-comparison.js";
import { approvalsForPerson } from "./day-approvals.js";
import type { PaidBreakPolicy } from "./ruleset.js";
import { and, eq, getTableColumns, inArray, isNull, sql } from "drizzle-orm";
import { readVenue, type Transaction } from "@waitron/db";
import { persons } from "@waitron/identity";
import { AppError } from "@waitron/shared";
import type {
  AttendanceDayView,
  AttendanceInbox,
  AttendancePrompt,
} from "./attendance-contract.js";
import { readRecordedEntries, readTimeRecord } from "./record-reads.js";
import { compareRecording } from "./effective-entries.js";
import { breakPolicyForDate, recordRoot } from "./record-projection.js";
import { entryDate } from "./record-period.js";
import { isRecordDate } from "./record-dates.js";
import type { TimeEntryRecord } from "./projection.js";
import { nextClockInAfter, openShiftEntriesAfterDay } from "./open-shift-context.js";
import { readAttendanceRevision, projectCorrectionItems } from "./attendance-responses.js";
import { listShiftsForPerson } from "./schedule-reads.js";
import { answerForQuestion } from "./attendance-question-responses.js";
import { attendanceDays, attendanceQuestions } from "./schema/attendance.js";
import { attendanceAnswers } from "./schema/attendance-responses.js";
import { timeEntries } from "./schema/time-entries.js";
import { attendanceSubject, questionEventAt, readRotaSubjects } from "./attendance-subjects.js";
import "./errors.js";

const invalid = () => new AppError("attendance.invalid", { reason: "record_scope_or_period" });
function requireId(id: string) {
  if (typeof id !== "string" || id.length === 0) throw invalid();
}
export async function readAttendanceInbox(
  tx: Transaction,
  personId: string,
): Promise<AttendanceInbox> {
  requireId(personId);
  const entries = await readRecordedEntries(tx, { personId });
  const inputs = await readAttendanceInboxInputs(tx, personId);
  const work = projectAttendanceInboxWork(personId, entries, inputs);
  // Manager counts still need unresolved shifts until the worker answers.
  const proposed = new Set(
    work.items.filter((item) => item.status === "waiting-worker").map(requestDay),
  );
  const prompts = work.prompts.filter(
    ({ subject }) =>
      subject?.kind !== "rota-shift" ||
      !proposed.has(
        entryDate({ eventAt: subject.startsAt, offsetMinutes: subject.startsOffsetMinutes }),
      ),
  );
  return { ...work, prompts, revision: await readAttendanceRevision(tx, personId) };
}

export async function readAttendanceInboxInputs(
  tx: Transaction,
  personId: string,
  scope: "all" | "possible-prompts" = "all",
) {
  const commands = await tx
    .select()
    .from(attendanceAnswers)
    .where(eq(attendanceAnswers.personId, personId));
  const questions = await tx
    .select({
      ...getTableColumns(attendanceQuestions),
      businessDay: attendanceDays.businessDay,
      startAt: attendanceDays.startAt,
      endAt: attendanceDays.endAt,
    })
    .from(attendanceQuestions)
    .innerJoin(attendanceDays, eq(attendanceDays.id, attendanceQuestions.attendanceDayId))
    .where(
      and(
        eq(attendanceQuestions.personId, personId),
        eq(attendanceQuestions.active, true),
        isNull(attendanceQuestions.canonicalQuestionId),
        // With no linked command, answerForQuestion can reopen a saved automatic-out
        // resolution only when its resolving entry is a correction request.
        scope === "all"
          ? undefined
          : sql`(
              ${attendanceQuestions.resolvedByEntryId} is null
              or exists (
                select 1 from ${attendanceAnswers}
                where ${attendanceAnswers.personId} = ${personId}
                  and ${attendanceAnswers.questionId} = ${attendanceQuestions.id}
              )
              or (
                ${attendanceQuestions.kind} = 'automatic-out'
                and exists (
                  select 1 from ${timeEntries}
                  where ${timeEntries.id} = ${attendanceQuestions.resolvedByEntryId}
                    and ${timeEntries.personId} = ${personId}
                    and ${timeEntries.correctionStatus} = 'requested'
                )
              )
            )`,
      ),
    );
  const { timeZone } = await readVenue(tx);
  return { commands, questions, timeZone, rotaShifts: await readRotaSubjects(tx, questions) };
}

export function projectAttendanceInboxWork(
  personId: string,
  recorded: TimeEntryRecord[],
  {
    commands,
    questions,
    timeZone,
    rotaShifts,
  }: Awaited<ReturnType<typeof readAttendanceInboxInputs>>,
): Omit<AttendanceInbox, "revision"> {
  const entries = recorded.filter((entry) => entry.entryKind !== "day_approval");
  const items = projectCorrectionItems(entries, commands);
  const byId = new Map(entries.map((e) => [e.entryId, e]));
  const prompts: { at: string; prompt: AttendancePrompt }[] = [];
  for (const question of questions) {
    const answer = answerForQuestion(question, entries, commands, items);
    if (answer.resolvedByEntryId !== null) continue;
    const related = new Set(
      commands.filter((c) => c.questionId === question.id).flatMap((c) => c.entryIds),
    );
    const roots = new Set(
      entries
        .filter(
          (e) =>
            (e.eventAt >= question.startAt && e.eventAt < question.endAt) ||
            e.entryId === question.openEntryId ||
            e.entryId === question.automaticEntryId ||
            related.has(e.entryId),
        )
        .map((e) => recordRoot(e, byId).entryId),
    );
    const subject = attendanceSubject(question, rotaShifts, timeZone);
    prompts.push({
      at: questionEventAt(question, subject, byId),
      prompt: {
        id: question.id,
        questionId: question.id,
        itemId: null,
        personId,
        businessDay: question.businessDay,
        day: {
          businessDay: question.businessDay,
          startAt: question.startAt,
          endAt: question.endAt,
        },
        kind: question.kind,
        automaticEntryId: question.automaticEntryId,
        missingKinds: answer.missingKinds,
        timeZone,
        history: entries
          .filter((e) => roots.has(recordRoot(e, byId).entryId))
          .sort(compareRecording),
        ...(subject && { subject }),
      },
    });
  }
  for (const item of items) {
    if (item.status !== "waiting-worker") continue;
    prompts.push({
      at: item.history.map((e) => e.eventAt).sort((a, b) => Date.parse(a) - Date.parse(b))[0]!,
      prompt: {
        id: item.id,
        questionId: null,
        itemId: item.id,
        personId,
        businessDay: null,
        day: null,
        kind: "proposal",
        automaticEntryId: null,
        missingKinds: [],
        timeZone,
        history: item.history,
      },
    });
  }
  prompts.sort(
    (a, b) => Date.parse(a.at) - Date.parse(b.at) || a.prompt.id.localeCompare(b.prompt.id),
  );
  return {
    personId,
    prompts: prompts.map((p) => p.prompt),
    items,
    timeZone,
  };
}
export async function readAttendanceDay(
  tx: Transaction,
  scope: { personId: string; date: string; manager?: boolean },
  policy: PaidBreakPolicy | null = null,
): Promise<AttendanceDayView> {
  requireId(scope.personId);
  if (!isRecordDate(scope.date)) throw invalid();
  const next = new Date(`${scope.date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const end = next.toISOString().slice(0, 10);
  if (!isRecordDate(end)) throw invalid();
  const { timeZone } = await readVenue(tx);
  const entries = await readRecordedEntries(tx, { personId: scope.personId });
  const commands = await tx
    .select({ ...getTableColumns(attendanceAnswers), decidedBy: persons.displayName })
    .from(attendanceAnswers)
    .innerJoin(persons, eq(persons.id, attendanceAnswers.authorizedByPersonId))
    .where(eq(attendanceAnswers.personId, scope.personId));
  const record = await readTimeRecord(
    tx,
    {
      personId: scope.personId,
      period: { start: scope.date, end },
    },
    policy,
  );
  const dayPolicy = breakPolicyForDate(record.closures, policy)(scope.date);
  const finished = approvalsForPerson(record.entries.map(({ entry }) => entry)).get(scope.date);
  const approval = finished?.approval;
  // Period records include events by calendar date. The day editor owns a shift on its start date.
  const {
    source: { byId },
    days,
  } = indexedDays(entries);
  const shiftDates = new Map<string, string>();
  for (const [date, times] of days)
    for (const time of times) shiftDates.set(recordRoot(time, byId).entryId, date);
  const corrections = projectCorrectionItems(
    entries.filter((entry) => entry.entryKind !== "day_approval"),
    commands,
  );
  // An approved arrival can precede the rota day the worker was asked about.
  const items = corrections.filter((item) => {
    const roots = item.history.map((entry) => recordRoot(entry, byId).entryId);
    const date =
      roots.map((id) => shiftDates.get(id)).find((day) => day !== undefined) ?? requestDay(item);
    for (const id of roots) if (!shiftDates.has(id)) shiftDates.set(id, date);
    return date === scope.date;
  });
  record.entries = record.entries.filter(
    ({ entry }) =>
      entry.entryKind !== "day_approval" &&
      (shiftDates.get(recordRoot(entry, byId).entryId) ?? scope.date) === scope.date,
  );
  const shown = new Set(record.entries.map((e) => e.entry.entryId));
  const clockOutPreviewEntries = openShiftEntriesAfterDay(entries, scope.date, shown);
  const nextIn = nextClockInAfter(entries, shown);
  const managers = items.flatMap((item) =>
    item.status === "withdrawn" ? item.requestedByPersonId : (item.keptByPersonId ?? []),
  );
  if (managers.length) {
    const names = await tx
      .select({ id: persons.id, name: persons.displayName })
      .from(persons)
      .where(inArray(persons.id, managers));
    for (const item of items) {
      if (item.status === "withdrawn") {
        item.requestedByName = names.find(({ id }) => id === item.requestedByPersonId)?.name;
        continue;
      }
      const manager = names.find(({ id }) => id === item.keptByPersonId);
      if (manager) item.keptByName = manager.name;
    }
  }
  if (scope.manager) {
    const byId = new Map(items.map((item) => [item.id, item]));
    for (const { input, decidedBy } of commands) {
      if (input.action !== "approve" && input.action !== "decline") continue;
      const item = byId.get(input.itemId);
      if (!item) continue;
      item.decidedBy = decidedBy;
      if (item.status === "settled") item.decidedTimes = approvalTimes(finished?.times ?? []);
    }
  }
  const rotaShifts = (
    await listShiftsForPerson(tx, { personId: scope.personId, from: scope.date, to: end })
  ).map(({ startsAt, startsOffsetMinutes, endsAt, endsOffsetMinutes }) => ({
    startsAt,
    startsOffsetMinutes,
    endsAt,
    endsOffsetMinutes,
  }));
  const pending = items.filter(
    (item) =>
      requestDay(item) === scope.date &&
      (item.status === "waiting-manager" ||
        item.status === "disputed" ||
        (scope.manager && item.status === "waiting-worker")),
  );
  if (pending.length) {
    const compare = comparisonsForPerson(entries, dayPolicy);
    for (const item of pending) item.comparison = compare(item, rotaShifts);
  }
  return {
    personId: scope.personId,
    date: scope.date,
    timeZone,
    revision: await readAttendanceRevision(tx, scope.personId),
    record,
    ...(clockOutPreviewEntries.length > 0 && { clockOutPreviewEntries }),
    ...(nextIn && { nextClockIn: { at: nextIn.eventAt, offsetMinutes: nextIn.offsetMinutes } }),
    ...(dayPolicy && { paidBreakPolicy: dayPolicy }),
    ...(approval && { approval }),
    ...(rotaShifts.length > 0 && { rotaShifts }),
    items,
  };
}
