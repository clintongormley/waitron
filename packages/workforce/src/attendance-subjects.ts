import { inArray } from "drizzle-orm";
import { type Transaction } from "@waitron/db";
import { timeZoneOffsetMinutes } from "@waitron/shared";
import type { AttendanceSubject, RotaShift } from "./attendance-contract.js";
import type { TimeEntryRecord } from "./projection.js";
import { shifts } from "./schema/shifts.js";
import { notWorkingTarget, type NotWorkingQuestion } from "./attendance-keys.js";

type SubjectQuestion = NotWorkingQuestion & {
  automaticEntryId: string | null;
  startAt: string;
};

/** The rota shifts these questions ask about, by id; a shift no longer on the rota is absent. */
export async function readRotaSubjects(
  tx: Transaction,
  questions: readonly NotWorkingQuestion[],
): Promise<Map<string, RotaShift>> {
  const ids = questions.flatMap((question) => {
    const target = notWorkingTarget(question);
    return target?.kind === "rota-shift" ? [target.shiftId] : [];
  });
  if (ids.length === 0) return new Map();
  const rows = await tx
    .select({
      id: shifts.id,
      startsAt: shifts.startsAt,
      startsOffsetMinutes: shifts.startsOffsetMinutes,
      endsAt: shifts.endsAt,
      endsOffsetMinutes: shifts.endsOffsetMinutes,
    })
    .from(shifts)
    .where(inArray(shifts.id, ids));
  return new Map(rows.map(({ id, ...shift }) => [id, shift]));
}

/** What a question's card names, and so whether it offers "I wasn't working". */
export function attendanceSubject(
  question: NotWorkingQuestion,
  rotaShifts: ReadonlyMap<string, RotaShift>,
  timeZone: string,
): AttendanceSubject | undefined {
  const target = notWorkingTarget(question);
  if (target?.kind === "till-use") {
    const offsetMinutes = timeZoneOffsetMinutes(timeZone, new Date(target.at));
    return { kind: "till-use", at: target.at, offsetMinutes };
  }
  const shift = target && rotaShifts.get(target.shiftId);
  return shift && { kind: "rota-shift", ...shift };
}

/** When the thing a question asks about happened, for listing questions in that order. */
export function questionEventAt(
  question: SubjectQuestion,
  subject: AttendanceSubject | undefined,
  byId: ReadonlyMap<string, TimeEntryRecord>,
): string {
  if (subject) return subject.kind === "till-use" ? subject.at : subject.startsAt;
  const entryId =
    question.kind === "automatic-out" ? question.automaticEntryId : question.openEntryId;
  return (entryId === null ? undefined : byId.get(entryId)?.eventAt) ?? question.startAt;
}
