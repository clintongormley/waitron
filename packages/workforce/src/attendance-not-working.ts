import { and, desc, eq, inArray } from "drizzle-orm";
import { type Transaction } from "@waitron/db";
import { cancelUnclaimedAttendanceMail, reopenAttendanceMail } from "./attendance-mail.js";
import { readRotaSubjects } from "./attendance-subjects.js";
import { attendanceQuestions } from "./schema/attendance.js";
import { attendanceAnswers } from "./schema/attendance-responses.js";
import { commandDate } from "./attendance-responses.js";
import type { AttendanceFact, PlannedAttendanceShift } from "./attendance-types.js";
import {
  compareFacts,
  factEvidence,
  followUpGap,
  followUpKey,
  isTillUseQuestion,
  isTillUseQuestionKey,
  namedTillUse,
  notWorkingTarget,
  rotaQuestionKey,
  rotaShiftIdOf,
  tillUseOf,
} from "./attendance-keys.js";

export const NOT_WORKING = "not_working";

type QuestionRow = typeof attendanceQuestions.$inferSelect;

function closedNotWorking(question: Pick<QuestionRow, "active" | "inactiveReason">) {
  return !question.active && question.inactiveReason === NOT_WORKING;
}

/** The question a row was merged into, following merges; the row itself when it was not merged. */
function rootIn(byId: ReadonlyMap<string, QuestionRow>, row: QuestionRow): QuestionRow {
  const seen = new Set<string>();
  for (let next = row; ;) {
    const parent = next.canonicalQuestionId && byId.get(next.canonicalQuestionId);
    if (!parent || seen.has(parent.id)) return next;
    seen.add(parent.id);
    next = parent;
  }
}

/** The same rule as the card's: it offers the answer only when it can name what it closes. */
export async function mayAnswerNotWorking(
  tx: Transaction,
  question: QuestionRow,
): Promise<boolean> {
  const target = notWorkingTarget(question);
  if (target?.kind !== "rota-shift") return target !== undefined;
  return (await readRotaSubjects(tx, [question])).has(target.shiftId);
}

/**
 * The answer covers only what the card named: for a till use, that record's use at that time, which
 * the closed question keeps as its evidence; for a rota shift, the shift alone.
 */
export async function closeNotWorking(
  tx: Transaction,
  question: QuestionRow,
  at: Date,
): Promise<void> {
  const named = isTillUseQuestionKey(question.shiftKey)
    ? namedTillUse(question.evidenceKeys)
    : undefined;
  await tx
    .update(attendanceQuestions)
    .set({
      active: false,
      inactiveReason: NOT_WORKING,
      ...(named && {
        evidenceKeys: question.evidenceKeys.filter(
          (key) => tillUseOf(key) === tillUseOf(named.key),
        ),
      }),
    })
    .where(eq(attendanceQuestions.id, question.id));
  await cancelUnclaimedAttendanceMail(tx, question.id);
  if (named) await releaseMergedRotaShifts(tx, question, named.key, at);
}

/** The answer covers the till use only; a rota shift merged into its card is asked on its own. */
async function releaseMergedRotaShifts(
  tx: Transaction,
  question: QuestionRow,
  named: string,
  at: Date,
): Promise<void> {
  const rows = await tx
    .select()
    .from(attendanceQuestions)
    .where(
      and(
        eq(attendanceQuestions.personId, question.personId),
        eq(attendanceQuestions.attendanceDayId, question.attendanceDayId),
      ),
    );
  const byId = new Map(rows.map((row) => [row.id, row]));
  for (const row of rows) {
    if (rotaShiftIdOf(row.shiftKey) === null || rootIn(byId, row).id !== question.id) continue;
    await tx
      .update(attendanceQuestions)
      .set({
        active: true,
        inactiveReason: null,
        canonicalQuestionId: null,
        evidenceKeys: row.evidenceKeys.filter((key) => tillUseOf(key) !== tillUseOf(named)),
      })
      .where(eq(attendanceQuestions.id, row.id));
    await reopenAttendanceMail(tx, row.id, at);
  }
}

/** Whether a till use's card was answered by a whole-day request: one that names its date. */
async function readWholeDayRequestAnswers(
  tx: Transaction,
  rows: readonly QuestionRow[],
): Promise<(row: QuestionRow) => boolean> {
  const resolvedTillUse = rows.filter(
    (row) => isTillUseQuestionKey(row.shiftKey) && row.resolvedByEntryId !== null,
  );
  const answers =
    resolvedTillUse.length === 0
      ? []
      : await tx
          .select({
            questionId: attendanceAnswers.questionId,
            input: attendanceAnswers.input,
            entryIds: attendanceAnswers.entryIds,
          })
          .from(attendanceAnswers)
          .where(
            and(
              inArray(attendanceAnswers.personId, [
                ...new Set(resolvedTillUse.map((row) => row.personId)),
              ]),
              eq(attendanceAnswers.action, "request"),
              inArray(
                attendanceAnswers.questionId,
                resolvedTillUse.map((row) => row.id),
              ),
            ),
          );
  const requested = new Set(
    answers
      .filter(({ input }) => commandDate(input) !== undefined)
      .flatMap(({ questionId, entryIds }) => entryIds.map((id) => `${questionId}/${id}`)),
  );
  return (row) => requested.has(`${row.id}/${row.resolvedByEntryId}`);
}

/** A whole-day request (one naming its date) on a till use's card answers that till use alone; `false` when it answers none. */
export async function answerTillUseByRequest(
  tx: Transaction,
  questionId: string,
  at: Date,
): Promise<boolean> {
  const [question] = await tx
    .select()
    .from(attendanceQuestions)
    .where(eq(attendanceQuestions.id, questionId));
  if (
    !isTillUseQuestion(question!) ||
    !(await readWholeDayRequestAnswers(tx, [question!]))(question!)
  )
    return false;
  await releaseMergedRotaShifts(tx, question!, namedTillUse(question!.evidenceKeys)!.key, at);
  return true;
}

export interface NotWorkingAnswers {
  /** A till use the person said they were not working at: no evidence of work. */
  notWorkingFact(fact: AttendanceFact): boolean;
  /** A till use whose card was answered, by "I wasn't working" or a whole-day request: not asked again. */
  answeredFact(fact: AttendanceFact): boolean;
  answeredShift(plan: Pick<PlannedAttendanceShift, "id" | "startsAt" | "endsAt">): boolean;
  /** The key a gap's question takes, given the facts left to ask about. */
  keyFor(gapKey: string, facts: readonly AttendanceFact[]): string;
}

const shiftTimes = (shift: { startsAt: string; endsAt: string }) =>
  `${Date.parse(shift.startsAt)}/${Date.parse(shift.endsAt)}`;

/** What each person answered not working for on one day, and what their requests answered. */
export async function readNotWorkingAnswers(
  tx: Transaction,
  attendanceDayId: string,
  personId?: string,
): Promise<(personId: string) => NotWorkingAnswers> {
  const rows = await tx
    .select()
    .from(attendanceQuestions)
    .where(
      and(
        eq(attendanceQuestions.attendanceDayId, attendanceDayId),
        personId === undefined ? undefined : eq(attendanceQuestions.personId, personId),
      ),
    )
    .orderBy(desc(attendanceQuestions.shiftKey));
  const byId = new Map(rows.map((row) => [row.id, row]));
  const answeredByRequest = await readWholeDayRequestAnswers(tx, rows);
  const closed = rows.filter((row) => {
    const root = rootIn(byId, row);
    return (
      closedNotWorking(root) ||
      (!root.active &&
        root.inactiveReason === "manager_decided" &&
        root.kind === "missing-times") ||
      answeredByRequest(root)
    );
  });
  const rotaShifts = await readRotaSubjects(tx, closed);
  const people = new Map<
    string,
    {
      closedKeys: Set<string>;
      notWorkingUses: Set<string>;
      requestedUses: Set<string>;
      shifts: Set<string>;
      followUps: Map<string, string>;
    }
  >();
  const person = (id: string) => {
    let found = people.get(id);
    if (!found) {
      found = {
        closedKeys: new Set(),
        notWorkingUses: new Set(),
        requestedUses: new Set(),
        shifts: new Set(),
        followUps: new Map(),
      };
      people.set(id, found);
    }
    return found;
  };
  for (const row of closed) {
    const own = person(row.personId);
    own.closedKeys.add(row.shiftKey);
    const shift = rotaShifts.get(rotaShiftIdOf(row.shiftKey) ?? "");
    if (shift) own.shifts.add(shiftTimes(shift));
    if (rootIn(byId, row).inactiveReason === "manager_decided") {
      for (const key of row.evidenceKeys) own.requestedUses.add(tillUseOf(key));
      continue;
    }
    const named = isTillUseQuestionKey(row.shiftKey) ? namedTillUse(row.evidenceKeys) : undefined;
    if (named && closedNotWorking(row)) own.notWorkingUses.add(tillUseOf(named.key));
    else if (named && answeredByRequest(row)) own.requestedUses.add(tillUseOf(named.key));
  }
  for (const row of rows) {
    const gap = followUpGap(row.shiftKey);
    if (gap === null || !row.active || row.resolvedByEntryId !== null) continue;
    // Rows come in descending key order, so the first key in text order asking about a gap is kept.
    person(row.personId).followUps.set(gap, row.shiftKey);
  }
  return (id) => {
    const { closedKeys, notWorkingUses, requestedUses, shifts, followUps } = person(id);
    const notWorkingFact = (fact: AttendanceFact) =>
      notWorkingUses.has(tillUseOf(factEvidence(fact)));
    return {
      notWorkingFact,
      answeredFact: (fact) =>
        notWorkingFact(fact) || requestedUses.has(tillUseOf(factEvidence(fact))),
      answeredShift: (plan) =>
        closedKeys.has(rotaQuestionKey(plan.id)) || shifts.has(shiftTimes(plan)),
      keyFor: (gapKey, facts) => {
        if (!closedKeys.has(gapKey)) return gapKey;
        // An open question already asking about this gap keeps following its till record.
        const asking = followUps.get(gapKey);
        if (asking) return asking;
        const earliest = facts.reduce((a, b) => (compareFacts(b, a) < 0 ? b : a));
        let key = gapKey;
        do key = followUpKey(key, earliest);
        while (closedKeys.has(key));
        return key;
      },
    };
  };
}
