import { requestDay } from "./attendance-comparison.js";
import { eq, isNull, and } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import type { AttendanceResponseReceipt, CorrectionItem } from "./attendance-contract.js";
import type { TimeEntryRecord } from "./projection.js";
import { compareRecording, effectiveClockEntries } from "./effective-entries.js";
import { recordRoot } from "./record-projection.js";
import { attendanceQuestions } from "./schema/attendance.js";
import { attendanceAnswers } from "./schema/attendance-responses.js";
import { readRecordedEntries } from "./record-reads.js";
import { commandDate, projectCorrectionItems } from "./attendance-responses.js";
import { cancelUnclaimedAttendanceMail } from "./attendance-mail.js";
import { readRotaSubjects } from "./attendance-subjects.js";
import { entryDate } from "./record-period.js";
import { isTillUseQuestion, notWorkingTarget, rotaShiftIdOf } from "./attendance-keys.js";

export function answerForQuestion(
  question: typeof attendanceQuestions.$inferSelect,
  entries: readonly TimeEntryRecord[],
  commands: readonly AttendanceResponseReceipt[],
  items: readonly CorrectionItem[],
): {
  resolvedByEntryId: string | null;
  missingKinds: ("in" | "out")[];
  pendingTime?: TimeEntryRecord;
} {
  const related = commands.filter(
    (c) => c.questionId === question.id && c.personId === question.personId,
  );
  const byId = new Map(entries.map((e) => [e.entryId, e]));
  const itemFor = new Map(
    items.flatMap((item) => item.requestEntryIds.map((id) => [id, item] as const)),
  );
  const standing = (item: CorrectionItem) =>
    item.status === "waiting-manager" || item.status === "approved" || item.replaced;
  const tillUse = isTillUseQuestion(question);
  const wholeDayRequests =
    tillUse || question.kind === "automatic-out"
      ? new Set(
          related
            .filter((c) => c.input.action === "request" && commandDate(c.input) !== undefined)
            .map((c) => c.id),
        )
      : undefined;
  const wholeDay =
    wholeDayRequests && items.find((item) => wholeDayRequests.has(item.id) && standing(item));
  if (wholeDay && tillUse)
    return { resolvedByEntryId: wholeDay.requestEntryIds[0]!, missingKinds: [] };
  if (question.kind === "automatic-out") {
    const confirmation = entries
      .filter(
        (e) =>
          e.personId === question.personId &&
          e.entryKind === "confirmation" &&
          e.extension?.authorKind === "worker" &&
          e.extension.respondsToEntryId === question.automaticEntryId,
      )
      .sort(compareRecording)
      .at(-1);
    const effective = effectiveClockEntries(entries).find(
      (e) =>
        e.personId === question.personId &&
        e.entryId !== question.automaticEntryId &&
        recordRoot(e, byId).entryId === question.automaticEntryId,
    );
    const request = items.find(
      (item) =>
        item.personId === question.personId &&
        item.direction === "worker_request" &&
        standing(item) &&
        item.history.some((e) => e.entryId === question.automaticEntryId),
    );
    return {
      resolvedByEntryId:
        wholeDay?.requestEntryIds[0] ??
        confirmation?.entryId ??
        effective?.entryId ??
        request?.requestEntryIds[0] ??
        (related.length === 0 &&
        byId.get(question.resolvedByEntryId ?? "")?.correctionStatus !== "requested"
          ? question.resolvedByEntryId
          : null),
      missingKinds: [],
    };
  }
  const covered = new Map<string, string>();
  let pendingTime: TimeEntryRecord | undefined;
  for (const command of related) {
    if (command.action !== "request") continue;
    for (const id of command.entryIds) {
      const entry = byId.get(id);
      const item = itemFor.get(id);
      if (!entry || !item || !standing(item)) continue;
      const kind = entry.extension?.missingEntryKind;
      if (kind) covered.set(kind, id);
      if ((kind === "in" || kind === "out") && item.status === "waiting-manager")
        pendingTime = entry;
    }
  }
  const missingKinds = question.missingKinds.filter((kind) => !covered.has(kind));
  return {
    resolvedByEntryId:
      missingKinds.length === 0
        ? [...covered.values()][0]!
        : related.length === 0
          ? question.resolvedByEntryId
          : null,
    missingKinds,
    pendingTime,
  };
}
async function missingShiftQuestion(
  tx: Transaction,
  questions: (typeof attendanceQuestions.$inferSelect)[],
  item: CorrectionItem,
  noHours: boolean,
) {
  const date = requestDay(item);
  const shifts = await readRotaSubjects(tx, questions);
  const sameDay = questions.filter((question) => {
    if (isTillUseQuestion(question)) return question.shiftKey.startsWith(`activity:${date}:`);

    const shift = shifts.get(rotaShiftIdOf(question.shiftKey) ?? "");
    return (
      shift &&
      entryDate({ eventAt: shift.startsAt, offsetMinutes: shift.startsOffsetMinutes }) === date
    );
  });
  if (noHours && sameDay.length <= 1) return sameDay[0]?.id;
  const boundaries = item.changes
    .filter(
      ({ target }) =>
        "missingKind" in target && (target.missingKind === "in" || target.missingKind === "out"),
    )
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const overlaps = sameDay.filter((question) => {
    const shift = shifts.get(rotaShiftIdOf(question.shiftKey) ?? "");
    const target = notWorkingTarget(question);
    const use = target?.kind === "till-use" ? Date.parse(target.at) : undefined;
    return boundaries.some(({ target, at }, index) => {
      const finish = boundaries[index + 1];
      return (
        "missingKind" in target &&
        target.missingKind === "in" &&
        finish &&
        "missingKind" in finish.target &&
        finish.target.missingKind === "out" &&
        (use !== undefined
          ? Date.parse(at) <= use && use < Date.parse(finish.at)
          : shift &&
            Date.parse(at) < Date.parse(shift.endsAt) &&
            Date.parse(finish.at) > Date.parse(shift.startsAt))
      );
    });
  });
  return overlaps.length === 1 ? overlaps[0]!.id : undefined;
}

export async function reconcileAttendanceResponses(
  tx: Transaction,
  personId: string,
  kept?: { item: CorrectionItem; noHours: boolean },
  accepted?: CorrectionItem,
): Promise<string | undefined> {
  const entries = await readRecordedEntries(tx, { personId });
  const commands = await tx
    .select()
    .from(attendanceAnswers)
    .where(eq(attendanceAnswers.personId, personId));
  const items = projectCorrectionItems(entries, commands);
  const questions = await tx
    .select()
    .from(attendanceQuestions)
    .where(
      and(
        eq(attendanceQuestions.personId, personId),
        isNull(attendanceQuestions.canonicalQuestionId),
      ),
    );
  const missingId =
    kept &&
    (kept.noHours ||
      kept.item.changes.some(
        ({ target }) => "missingKind" in target && target.missingKind === "in",
      ))
      ? await missingShiftQuestion(
          tx,
          questions.filter((q) => q.active && q.resolvedByEntryId === null),
          kept.item,
          kept.noHours,
        )
      : undefined;
  for (const question of questions) {
    const answer = answerForQuestion(question, entries, commands, items);
    if (
      question.active &&
      answer.resolvedByEntryId === null &&
      (question.id === missingId ||
        (question.kind === "automatic-out" &&
          kept?.item.changes.some(
            ({ target }) => "entryId" in target && target.entryId === question.automaticEntryId,
          )))
    ) {
      await tx
        .update(attendanceQuestions)
        .set({ active: false, inactiveReason: "manager_decided" })
        .where(eq(attendanceQuestions.id, question.id));
      await cancelUnclaimedAttendanceMail(tx, question.id);
      continue;
    }
    if (answer.resolvedByEntryId !== question.resolvedByEntryId)
      await tx
        .update(attendanceQuestions)
        .set({ resolvedByEntryId: answer.resolvedByEntryId })
        .where(eq(attendanceQuestions.id, question.id));
    if (!question.active || answer.resolvedByEntryId !== null)
      await cancelUnclaimedAttendanceMail(tx, question.id);
  }
  if (!accepted) return;
  const open = questions.filter(
    (q) => q.active && q.resolvedByEntryId === null && rotaShiftIdOf(q.shiftKey),
  );
  const matched = await missingShiftQuestion(tx, open, accepted, false);
  return open.find((q) => q.id === matched)?.attendanceDayId;
}
