import { and, eq } from "drizzle-orm";
import { type Transaction } from "@waitron/db";
import { cancelUnclaimedAttendanceMail } from "./attendance-mail.js";
import { attendanceQuestions } from "./schema/attendance.js";
import type { AttendanceFact } from "./attendance-types.js";

export const NOT_WORKING = "not_working";

type QuestionRow = typeof attendanceQuestions.$inferSelect;

export function closedNotWorking(question: Pick<QuestionRow, "active" | "inactiveReason">) {
  return !question.active && question.inactiveReason === NOT_WORKING;
}

/** A till use outside clocked times, or a rota shift nobody clocked. */
export function mayAnswerNotWorking(question: QuestionRow): boolean {
  return (
    question.kind === "missing-times" &&
    question.openEntryId === null &&
    (question.shiftKey.startsWith("activity:") || question.shiftKey.startsWith("rota:"))
  );
}

export async function closeNotWorking(tx: Transaction, questionId: string): Promise<void> {
  await tx
    .update(attendanceQuestions)
    .set({ active: false, inactiveReason: NOT_WORKING })
    .where(eq(attendanceQuestions.id, questionId));
  await cancelUnclaimedAttendanceMail(tx, questionId);
}

/**
 * What the person said they were not working for on one attendance day: the shift keys whose
 * question is closed that way, and the till-use evidence those questions held.
 */
export async function readNotWorkingAnswers(
  tx: Transaction,
  personId: string,
  attendanceDayId: string,
) {
  const rows = await tx
    .select()
    .from(attendanceQuestions)
    .where(
      and(
        eq(attendanceQuestions.personId, personId),
        eq(attendanceQuestions.attendanceDayId, attendanceDayId),
      ),
    );
  const byId = new Map(rows.map((row) => [row.id, row]));
  const root = (row: QuestionRow) => {
    const seen = new Set<string>();
    for (let next = row; ;) {
      const parent = next.canonicalQuestionId && byId.get(next.canonicalQuestionId);
      if (!parent || seen.has(parent.id)) return next;
      seen.add(parent.id);
      next = parent;
    }
  };
  const closedKeys = new Set(
    rows.filter((row) => closedNotWorking(root(row))).map((r) => r.shiftKey),
  );
  const answered = new Set(rows.filter(closedNotWorking).flatMap((row) => row.evidenceKeys));
  /**
   * A gap whose own question was answered not working asks about what is left under a key of its
   * own; an open one already asking reuses its key so its evidence keeps following the till row.
   */
  const keyFor = (naturalKey: string, remaining: readonly AttendanceFact[]): string => {
    if (!closedKeys.has(naturalKey)) return naturalKey;
    const prefix = `${naturalKey}:from:`;
    const asking = rows
      .filter(
        (row) =>
          row.active &&
          row.resolvedByEntryId === null &&
          row.canonicalQuestionId === null &&
          row.shiftKey.startsWith(prefix),
      )
      .map((row) => row.shiftKey)
      .sort()[0];
    if (asking) return asking;
    const earliest = [...remaining].sort(
      (a, b) =>
        Date.parse(a.at) - Date.parse(b.at) ||
        a.source.localeCompare(b.source) ||
        a.key.localeCompare(b.key),
    )[0]!;
    let key = naturalKey;
    do key = `${key}:from:${earliest.source}:${earliest.key}`;
    while (closedKeys.has(key));
    return key;
  };
  return { closedKeys, answered, keyFor };
}
