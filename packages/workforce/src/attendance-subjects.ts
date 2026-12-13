import { inArray } from "drizzle-orm";
import { type Transaction } from "@waitron/db";
import { timeZoneOffsetMinutes } from "@waitron/shared";
import type { AttendanceSubject, RotaShift } from "./attendance-contract.js";
import type { TimeEntryRecord } from "./projection.js";
import { shifts } from "./schema/shifts.js";

type SubjectQuestion = {
  shiftKey: string;
  kind: "automatic-out" | "missing-times";
  openEntryId: string | null;
  automaticEntryId: string | null;
  evidenceKeys: string[];
  startAt: string;
};

const rotaShiftId = (question: Pick<SubjectQuestion, "shiftKey" | "openEntryId">) =>
  question.openEntryId === null && question.shiftKey.startsWith("rota:")
    ? question.shiftKey.slice("rota:".length)
    : null;

export async function readRotaSubjects(
  tx: Transaction,
  questions: readonly SubjectQuestion[],
): Promise<Map<string, RotaShift>> {
  const ids = questions.map(rotaShiftId).filter((id) => id !== null);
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

export function attendanceSubject(
  question: SubjectQuestion,
  rotaShifts: ReadonlyMap<string, RotaShift>,
  timeZone: string,
): AttendanceSubject | undefined {
  if (question.kind !== "missing-times" || question.openEntryId !== null) return undefined;
  if (question.shiftKey.startsWith("activity:")) {
    const at = question.evidenceKeys
      .map((key) => /^order:staff:[^:]+:(?:first|latest):(.+)$/.exec(key)?.[1])
      .filter((time) => time !== undefined && Number.isFinite(Date.parse(time)))
      .sort((a, b) => Date.parse(a!) - Date.parse(b!))[0];
    return at === undefined
      ? undefined
      : { kind: "till-use", at, offsetMinutes: timeZoneOffsetMinutes(timeZone, new Date(at)) };
  }
  const id = rotaShiftId(question);
  const shift = id === null ? undefined : rotaShifts.get(id);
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
