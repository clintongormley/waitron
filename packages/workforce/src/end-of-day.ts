import {
  cancelUnclaimedAttendanceMail as cancelReminder,
  reopenAttendanceMail,
  attendanceMailAttempted,
} from "./attendance-mail.js";
import { and, eq, gte, lt, sql } from "drizzle-orm";
import { readVenueClock, type Transaction } from "@waitron/db";
import { AppError, businessDayAt, businessDayBounds, jobOrigin } from "@waitron/shared";
import type {
  AttendanceDayInput,
  AttendanceDayResult,
  AttendanceFact,
  AttendanceQuestion,
} from "./attendance-types.js";
import { assertAttendanceDay, enqueueAttendanceDay } from "./attendance-state.js";
import { readStaffActivityFacts } from "./staff-activity.js";
import { readPlannedAttendanceShifts, retireObsoleteRotaQuestions } from "./attendance-rota.js";
import { mergeAttendanceQuestions, upsertAttendanceQuestion } from "./attendance-questions.js";
import { readNotWorkingAnswers } from "./attendance-not-working.js";
import { compareFacts, factEvidence, isStaffEvidence, staffEndpoint } from "./attendance-keys.js";
import { attendanceDays, attendanceQuestions } from "./schema/attendance.js";
import { timeEntries } from "./schema/time-entries.js";
import { WorkforceBackend } from "./clocking.js";
import { readRecordedEntries } from "./record-reads.js";
import { recordInstant } from "./corrections.js";
import {
  compareEvents,
  effectiveClockEntries,
  liveClockEntries,
  originalEntry,
} from "./effective-entries.js";
import type { TimeEntryRecord } from "./projection.js";
import "./errors.js";

type Interval = {
  start: TimeEntryRecord;
  effectiveStart: TimeEntryRecord;
  next?: TimeEntryRecord;
  effectiveEnd?: TimeEntryRecord;
};
const invalid = (reason: string) => new AppError("attendance.invalid", { reason });
const evidence = (facts: readonly AttendanceFact[]) => facts.map(factEvidence);
const instant = (at: string) => Date.parse(at);

function intervalsFor(entries: readonly TimeEntryRecord[]): Interval[] {
  const live = liveClockEntries(entries).sort(compareEvents);
  const byId = new Map(entries.map((e) => [e.entryId, e]));
  const effective = new Map(
    effectiveClockEntries(entries).map((e) => [originalEntry(e, byId).entryId, e]),
  );
  return live
    .filter((e) => e.entryKind === "in")
    .map((start) => {
      const next = live
        .slice(live.indexOf(start) + 1)
        .find((e) => e.entryKind === "in" || e.entryKind === "out");
      return {
        start,
        effectiveStart: effective.get(start.entryId)!,
        next,
        effectiveEnd: next === undefined ? undefined : effective.get(next.entryId),
      };
    });
}

async function retainQuestion(
  tx: Transaction,
  input: Omit<AttendanceQuestion, "id" | "createdAt">,
  at: Date,
  attendanceDayId: string,
): Promise<string> {
  const [old] = await tx
    .select()
    .from(attendanceQuestions)
    .where(
      and(
        eq(attendanceQuestions.personId, input.personId),
        eq(attendanceQuestions.shiftKey, input.shiftKey),
      ),
    );
  if (old?.inactiveReason === "rota_superseded" && old.resolvedByEntryId === null) {
    await tx
      .update(attendanceQuestions)
      .set({ active: true, inactiveReason: null })
      .where(eq(attendanceQuestions.id, old.id));
    // Ambiguous or accepted delivery must not be retried when an obligation returns.
    await reopenAttendanceMail(tx, old.id, at);
  }
  return upsertAttendanceQuestion(tx, input, at, attendanceDayId);
}

export async function processAttendanceDay(
  tx: Transaction,
  input: AttendanceDayInput,
): Promise<AttendanceDayResult> {
  const { day, nodeId, now } = input;
  assertAttendanceDay(day);
  const startAt = new Date(day.startAt).toISOString(),
    endAt = new Date(day.endAt).toISOString();
  if (!nodeId || !Number.isFinite(now.getTime()) || now.getTime() < instant(endAt))
    throw invalid("attendance day not due");
  const [work] = await tx
    .select()
    .from(attendanceDays)
    .where(eq(attendanceDays.businessDay, day.businessDay));
  if (!work || work.startAt !== startAt || work.endAt !== endAt)
    throw invalid("saved attendance day mismatch");
  const planned = input.planned
    .filter((p) => instant(p.startsAt) >= instant(startAt) && instant(p.startsAt) < instant(endAt))
    .sort(
      (a, b) =>
        instant(a.startsAt) - instant(b.startsAt) ||
        instant(a.endsAt) - instant(b.endsAt) ||
        a.id.localeCompare(b.id),
    );
  const clock = await readVenueClock(tx);
  const overnightEnd = businessDayBounds(clock, businessDayAt(clock, new Date(endAt))).endAt;
  const facts = input.facts
    .map((f) => ({ ...f, at: recordInstant(f.at, f.offsetMinutes, "attendance") }))
    .filter(
      (f) =>
        (f.at >= startAt && f.at < endAt) ||
        f.key.startsWith("staff:") ||
        planned.some(
          (p) =>
            p.personId === f.personId &&
            instant(f.at) >= instant(p.startsAt) &&
            instant(f.at) < instant(instant(p.endsAt) > instant(endAt) ? overnightEnd : p.endsAt),
        ),
    );
  const currentEndpoints = new Set(
    facts.map((f) => `${f.personId}:${staffEndpoint(factEvidence(f))}`),
  );
  const gapsToCheck = await tx
    .select()
    .from(attendanceQuestions)
    .where(
      and(
        eq(attendanceQuestions.attendanceDayId, work.id),
        eq(attendanceQuestions.active, true),
        sql`${attendanceQuestions.resolvedByEntryId} is null`,
        sql`${attendanceQuestions.shiftKey} like 'activity:%'`,
        input.personId === undefined ? undefined : eq(attendanceQuestions.personId, input.personId),
      ),
    );
  for (const question of gapsToCheck) {
    if (
      question.evidenceKeys.length &&
      question.evidenceKeys.every(
        (key) =>
          isStaffEvidence(key) &&
          !currentEndpoints.has(`${question.personId}:${staffEndpoint(key)}`),
      )
    ) {
      await tx
        .update(attendanceQuestions)
        .set({ active: false, inactiveReason: "rota_superseded" })
        .where(eq(attendanceQuestions.id, question.id));
      await cancelReminder(tx, question.id);
    }
  }
  const subjects = await tx
    .selectDistinct({ personId: timeEntries.personId })
    .from(timeEntries)
    .where(and(gte(timeEntries.eventAt, startAt), lt(timeEntries.eventAt, endAt)));
  const people =
    input.personId === undefined
      ? [
          ...new Set([
            ...subjects.map((s) => s.personId),
            ...facts.map((f) => f.personId),
            ...planned.map((p) => p.personId),
          ]),
        ].sort()
      : [input.personId];
  const notWorkingFor = await readNotWorkingAnswers(tx, work.id, input.personId);
  const result: AttendanceDayResult = { automaticEntryIds: [], questionIds: [] };
  const deferred: { id: string; at: string }[] = [];
  const backend = new WorkforceBackend();
  const mergeResult = async (canonical: string, duplicate: string) => {
    if (canonical === duplicate) return;
    await mergeAttendanceQuestions(tx, canonical, duplicate);
    result.questionIds = [
      ...new Set(result.questionIds.map((id) => (id === duplicate ? canonical : id))),
    ];
  };
  const addQuestion = async (
    personId: string,
    shiftKey: string,
    ownFacts: readonly AttendanceFact[],
    openEntryId: string | null = null,
    automaticEntryId: string | null = null,
  ) => {
    const prior = await tx
      .select()
      .from(attendanceQuestions)
      .where(
        and(
          eq(attendanceQuestions.personId, personId),
          sql`${attendanceQuestions.resolvedByEntryId} is null`,
        ),
      );
    const keys = new Set(evidence(ownFacts));
    const retired = prior.filter(
      (q) =>
        q.attendanceDayId === work.id &&
        q.inactiveReason === "rota_superseded" &&
        q.evidenceKeys.some((key) => keys.has(key)),
    );
    let id = await retainQuestion(
      tx,
      {
        personId,
        day,
        shiftKey,
        kind: automaticEntryId === null ? "missing-times" : "automatic-out",
        missingKinds:
          automaticEntryId !== null ? [] : openEntryId === null ? ["in", "out"] : ["out"],
        openEntryId,
        automaticEntryId,
        evidenceKeys: [...new Set([...keys, ...retired.flatMap((q) => q.evidenceKeys)])],
      },
      now,
      work.id,
    );
    const related = prior.filter(
      (q) =>
        q.attendanceDayId === work.id &&
        q.active &&
        q.id !== id &&
        q.openEntryId === null &&
        q.shiftKey.startsWith("activity:") &&
        q.evidenceKeys.some((key) => keys.has(key)),
    );
    for (const q of related) {
      await mergeResult(q.id, id);
      id = q.id;
    }
    const identities = new Set([...keys].map(staffEndpoint));
    const displaced = prior.filter(
      (q) =>
        q.attendanceDayId !== work.id &&
        q.evidenceKeys.some((key) => isStaffEvidence(key) && identities.has(staffEndpoint(key))),
    );
    for (const q of [...retired, ...displaced]) {
      const attempted = await attendanceMailAttempted(tx, q.id);
      if (attempted) await cancelReminder(tx, id);
    }
    if (!result.questionIds.includes(id)) result.questionIds.push(id);
    return id;
  };
  for (const personId of people) {
    const entries = await readRecordedEntries(tx, { personId });
    const live = liveClockEntries(entries).sort(compareEvents);
    const effective = effectiveClockEntries(entries).sort(compareEvents);
    const intervals = intervalsFor(entries);
    const notWorking = notWorkingFor(personId);
    const ownFacts = facts.filter((f) => f.personId === personId && !notWorking.notWorkingFact(f));
    const asked = await tx
      .select({
        attendanceDayId: attendanceQuestions.attendanceDayId,
        shiftKey: attendanceQuestions.shiftKey,
        automaticEntryId: attendanceQuestions.automaticEntryId,
        resolvedByEntryId: attendanceQuestions.resolvedByEntryId,
      })
      .from(attendanceQuestions)
      .where(eq(attendanceQuestions.personId, personId));
    const answered = new Set(
      asked.filter((q) => q.resolvedByEntryId !== null).map((q) => q.automaticEntryId),
    );
    const askedOnOtherDays = new Set(
      asked.filter((q) => q.attendanceDayId !== work.id).map((q) => q.shiftKey),
    );
    const unansweredAutomaticOut = (e: TimeEntryRecord) =>
      e.entryKind === "out" && e.extension?.authorKind === "automatic" && !answered.has(e.entryId);
    // A clock-in another day asks about covers no shift of this day until somebody has clocked it
    // out or answered the clock-out Waitron wrote.
    const belongsToOtherDay = ({ start, next }: Interval) =>
      askedOnOtherDays.has(`in:${start.entryId}`) &&
      (next?.entryKind !== "out" || unansweredAutomaticOut(next));
    const covered = new Set<AttendanceFact>();
    const askable = (f: AttendanceFact) => !covered.has(f) && !notWorking.answeredFact(f);
    const ownPlans = planned.filter((p) => p.personId === personId);
    const matches = new Map<string, Interval>();
    for (const p of ownPlans) {
      const match = intervals.find(
        (i) =>
          ![...matches.values()].includes(i) &&
          !belongsToOtherDay(i) &&
          instant(i.effectiveStart.eventAt) < instant(p.endsAt) &&
          instant(i.effectiveEnd?.eventAt ?? p.endsAt) > instant(p.startsAt),
      );
      if (match) matches.set(p.id, match);
    }
    for (const interval of intervals) {
      const { start, next } = interval;
      const plan = ownPlans.find((p) => matches.get(p.id) === interval);
      if (plan && now.getTime() < instant(plan.endsAt)) {
        for (const fact of ownFacts)
          if (instant(fact.at) >= instant(start.eventAt) && instant(fact.at) < instant(plan.endsAt))
            covered.add(fact);
        deferred.push({ id: plan.id, at: new Date(plan.endsAt).toISOString() });
        continue;
      }
      const automatic = next !== undefined && unansweredAutomaticOut(next);
      const dayLimit = new Date(
        Math.max(
          instant(plan && instant(plan.endsAt) > instant(endAt) ? overnightEnd : endAt),
          ...ownFacts.filter((f) => f.key.startsWith("staff:")).map((f) => instant(f.at) + 1),
        ),
      ).toISOString();
      const laterPlan = plan && ownPlans.find((p) => instant(p.startsAt) > instant(plan.startsAt));
      // Later evidence can extend this day's question, but later days remain separate gaps.
      const clockLimit =
        automatic && (plan !== undefined || (start.eventAt >= startAt && start.eventAt < endAt))
          ? (intervals.find((i) => compareEvents(i.start, next) > 0)?.start.eventAt ?? dayLimit)
          : (next?.eventAt ?? dayLimit);
      const limit =
        laterPlan && instant(laterPlan.startsAt) < instant(clockLimit)
          ? laterPlan.startsAt
          : clockLimit;
      const outsideDay =
        belongsToOtherDay(interval) ||
        (!plan && (start.eventAt < startAt || start.eventAt >= endAt));
      const intervalFacts = ownFacts.filter(
        (f) =>
          instant(f.at) >= instant(start.eventAt) &&
          (instant(f.at) < instant(limit) ||
            (next?.entryKind === "out" &&
              (!automatic || outsideDay) &&
              instant(f.at) === instant(next.eventAt))),
      );
      if (!outsideDay || next?.entryKind === "out") for (const f of intervalFacts) covered.add(f);
      const key = `in:${start.entryId}`;
      if (next?.entryKind === "out" && !automatic) {
        const existing = await tx
          .select()
          .from(attendanceQuestions)
          .where(
            and(
              eq(attendanceQuestions.personId, personId),
              eq(attendanceQuestions.attendanceDayId, work.id),
              eq(attendanceQuestions.active, true),
              eq(attendanceQuestions.kind, "missing-times"),
              sql`${attendanceQuestions.resolvedByEntryId} is null`,
            ),
          );
        const keys = new Set(evidence(intervalFacts));
        for (const q of existing.filter(
          (q) =>
            q.openEntryId === start.entryId ||
            (q.shiftKey.startsWith("activity:") &&
              q.evidenceKeys.length > 0 &&
              q.evidenceKeys.every((k) => keys.has(k))),
        )) {
          await tx
            .update(attendanceQuestions)
            .set({ resolvedByEntryId: next.entryId })
            .where(eq(attendanceQuestions.id, q.id));
          await cancelReminder(tx, q.id);
        }
        continue;
      }
      if (outsideDay) continue;
      const breaks: AttendanceFact[] = live
        .filter(
          (e) =>
            (e.entryKind === "break_start" || e.entryKind === "break_end") &&
            compareEvents(e, start) > 0 &&
            instant(e.eventAt) < instant(limit) &&
            (next === undefined || compareEvents(e, next) < 0),
        )
        .map((e) => ({
          source: "clock",
          kind: "break",
          key: e.entryId,
          personId,
          at: e.eventAt,
          offsetMinutes: e.offsetMinutes,
        }));
      const eligible = [...intervalFacts, ...breaks];
      if (automatic) {
        await addQuestion(personId, key, eligible, start.entryId, next.entryId);
        continue;
      }
      const last = eligible
        .filter((f) => f.at > start.eventAt)
        .sort(compareFacts)
        .at(-1);
      const effectiveLatest = effective.at(-1),
        liveLatest = live.at(-1);
      // Historical conflicts stay questions: the existing writer admits only the current live interval.
      const canClose =
        next === undefined &&
        last !== undefined &&
        effectiveLatest !== undefined &&
        liveLatest !== undefined &&
        last.at > interval.effectiveStart.eventAt &&
        (effectiveLatest.entryKind === "in"
          ? last.at > effectiveLatest.eventAt
          : last.at >= effectiveLatest.eventAt) &&
        last.at >= liveLatest.eventAt;
      let end: string | null = null;
      if (canClose) {
        end = await backend.recordAutomaticClose(tx, {
          nodeId,
          personId,
          openEntryId: start.entryId,
          at: last.at,
          offsetMinutes: last.offsetMinutes,
          origin: jobOrigin("dashboard"),
        });
        result.automaticEntryIds.push(end);
      }
      await addQuestion(personId, key, eligible, start.entryId, end);
    }
    for (const p of ownPlans) {
      const match = matches.get(p.id);
      if (match) {
        const [rotaQuestion] = await tx
          .select()
          .from(attendanceQuestions)
          .where(
            and(
              eq(attendanceQuestions.personId, personId),
              eq(attendanceQuestions.shiftKey, `rota:${p.id}`),
              eq(attendanceQuestions.active, true),
              sql`${attendanceQuestions.resolvedByEntryId} is null`,
            ),
          );
        if (rotaQuestion) {
          const [clockQuestion] = await tx
            .select()
            .from(attendanceQuestions)
            .where(
              and(
                eq(attendanceQuestions.personId, personId),
                eq(attendanceQuestions.shiftKey, `in:${match.start.entryId}`),
                eq(attendanceQuestions.attendanceDayId, work.id),
              ),
            );
          if (clockQuestion)
            await mergeResult(
              rotaQuestion.id,
              clockQuestion.canonicalQuestionId ?? clockQuestion.id,
            );
          else if (match.next?.entryKind === "out") {
            await tx
              .update(attendanceQuestions)
              .set({ resolvedByEntryId: match.next.entryId })
              .where(eq(attendanceQuestions.id, rotaQuestion.id));
            await cancelReminder(tx, rotaQuestion.id);
          }
        }
        continue;
      }
      // Its till uses fall to the gaps below.
      if (notWorking.answeredShift(p)) continue;
      const rotaFacts = ownFacts.filter(
        (f) =>
          askable(f) && instant(f.at) >= instant(p.startsAt) && instant(f.at) < instant(p.endsAt),
      );
      for (const f of rotaFacts) covered.add(f);
      if (now.getTime() < instant(p.endsAt)) {
        deferred.push({ id: p.id, at: new Date(p.endsAt).toISOString() });
        continue;
      }
      await addQuestion(personId, `rota:${p.id}`, rotaFacts);
    }
    const gaps = new Map<string, AttendanceFact[]>();
    for (const f of ownFacts.filter(askable)) {
      const preceding = intervals
        .filter((i) => i.next !== undefined && instant(i.next.eventAt) <= instant(f.at))
        .sort((a, b) => compareEvents(a.next!, b.next!))
        .at(-1);
      const key = `activity:${day.businessDay}:after:${preceding?.next?.entryId ?? "start"}`;
      const group = gaps.get(key) ?? [];
      group.push(f);
      gaps.set(key, group);
    }
    for (const [key, gapFacts] of gaps)
      await addQuestion(personId, notWorking.keyFor(key, gapFacts), gapFacts);
  }
  if (input.personId === undefined)
    await tx
      .update(attendanceDays)
      .set({
        evaluatedRevision: work.dirtyRevision,
        nextDueAt: deferred.map((d) => d.at).sort()[0] ?? endAt,
      })
      .where(eq(attendanceDays.id, work.id));
  return result;
}

/** Checks one person's day again now, so what an answer left unasked is asked straight away. */
export async function recheckAttendanceDay(
  tx: Transaction,
  scope: { nodeId: string; personId: string; attendanceDayId: string; now: Date },
): Promise<void> {
  const [work] = await tx
    .select()
    .from(attendanceDays)
    .where(eq(attendanceDays.id, scope.attendanceDayId));
  const day = { businessDay: work!.businessDay, startAt: work!.startAt, endAt: work!.endAt };
  // An answer can reopen a rota question merged into its card after that shift left the rota.
  await retireObsoleteRotaQuestions(tx, day);
  // The day cannot be checked before it ends; marking it changed leaves it to the end-of-day check.
  if (scope.now.getTime() < instant(day.endAt)) return enqueueAttendanceDay(tx, day);
  await processAttendanceDay(tx, {
    day,
    nodeId: scope.nodeId,
    personId: scope.personId,
    now: scope.now,
    facts: await readStaffActivityFacts(tx, day),
    planned: await readPlannedAttendanceShifts(tx, day),
  });
}
