import { matchesClocked, canKeepHours } from "./attendance-contract.js";
import { and, eq } from "drizzle-orm";
import { type Transaction } from "@waitron/db";
import { persons, holds, readPersonAuthority } from "@waitron/identity";
import { businessDayAt, AppError, type Origin } from "@waitron/shared";
import type {
  AttendanceChange,
  AttendanceCommand,
  AttendanceCommandPayload,
  AttendanceCommandResult,
  CorrectionItem,
} from "./attendance-contract.js";
import { attendanceAnswers } from "./schema/attendance-responses.js";
import { attendanceDays, attendanceQuestions } from "./schema/attendance.js";
import { confirmAutomaticEntry } from "./automatic-entries.js";
import {
  decideCorrectionGroup,
  maySelfApproveAttendance,
  recordInstant,
  requestCorrectionGroup,
} from "./corrections.js";
import {
  projectCorrectionItems,
  proposedArrivals,
  readAttendanceRevision,
  commandDate,
} from "./attendance-responses.js";
import { comparisonsForPerson } from "./attendance-comparison.js";
import { readRecordedEntries } from "./record-reads.js";
import { approvalsForPerson, writeAttendanceDayApproval } from "./day-approvals.js";
import { isRecordDate, nextDate } from "./record-dates.js";
import {
  attendanceEditDateInRange,
  effectiveClockEntries,
  keepsRequestedArrival,
} from "./attendance-day-edit.js";
import { openShiftEntriesAfterDay } from "./open-shift-context.js";
import { tipAssignments } from "./schema/tip-sharing.js";
import { readVenueClock } from "@waitron/db";
import {
  correctionDepartments,
  savedTipAssignments,
  saveTipAssignments,
} from "./tip-assignments.js";
import { projectWorkSessions, type TimeEntryRecord } from "./projection.js";
import { entryDate, recordInPeriod } from "./record-period.js";
import { projectTimeRecord } from "./record-projection.js";
import {
  answerForQuestion,
  reconcileAttendanceResponses,
} from "./attendance-question-responses.js";
import {
  answerTillUseByRequest,
  closeNotWorking,
  mayAnswerNotWorking,
} from "./attendance-not-working.js";
import { readRotaSubjects } from "./attendance-subjects.js";
import { isTillUseQuestion, notWorkingTarget } from "./attendance-keys.js";
import { recheckAttendanceDay } from "./end-of-day.js";
import "./errors.js";

function invalid(reason: string): never {
  throw new AppError("correction.invalid", { reason });
}
function targetOf({ target }: AttendanceChange): string {
  return "entryId" in target ? target.entryId : target.missingKind;
}
export async function readAttendanceCommand(
  tx: Transaction,
  scope: { commandId: string; requestedByPersonId: string },
): Promise<AttendanceCommandResult | null> {
  const [row] = await tx
    .select()
    .from(attendanceAnswers)
    .where(
      and(
        eq(attendanceAnswers.id, scope.commandId),
        eq(attendanceAnswers.requestedByPersonId, scope.requestedByPersonId),
      ),
    );
  return row ? { commandId: row.id, entryIds: row.entryIds, replayed: true } : null;
}
async function canonicalQuestion(tx: Transaction, id: string) {
  const visited = new Set<string>();
  for (;;) {
    if (visited.has(id)) invalid("question_cycle");
    visited.add(id);
    const [row] = await tx
      .select({
        question: attendanceQuestions,
        businessDay: attendanceDays.businessDay,
        startAt: attendanceDays.startAt,
      })
      .from(attendanceQuestions)
      .innerJoin(attendanceDays, eq(attendanceDays.id, attendanceQuestions.attendanceDayId))
      .where(eq(attendanceQuestions.id, id));
    if (!row) invalid("question_missing");
    if (!row.question.canonicalQuestionId) return row;
    id = row.question.canonicalQuestionId;
  }
}
async function normalize(
  tx: Transaction,
  command: AttendanceCommand,
): Promise<AttendanceCommandPayload> {
  if (command.action === "confirm" || command.action === "not-working")
    return {
      action: command.action,
      questionId: (await canonicalQuestion(tx, command.questionId)).question.id,
    };
  if (command.action === "request" || command.action === "propose") {
    if (command.action === "propose" && command.withdraw) {
      if (
        !command.replaces ||
        !command.date ||
        command.changes.length ||
        command.reason ||
        command.tipEdits
      )
        invalid("withdraw");
      return {
        action: "propose",
        personId: command.personId,
        date: command.date,
        replaces: command.replaces,
        withdraw: true,
        changes: [],
        reason: "",
      };
    }
    const reason = command.reason.trim();
    const edits = command.action === "propose" && command.tipEdits;
    const onlyDepartments = edits && !command.changes.length;
    if (edits && (!edits.length || !command.date || (onlyDepartments && command.replaces)))
      invalid("departments");
    if ((!reason && !onlyDepartments) || reason.length > 500) invalid("reason");
    const changes = command.changes.map((c) => ({
      target:
        "entryId" in c.target
          ? { entryId: c.target.entryId }
          : { missingKind: c.target.missingKind },
      at: recordInstant(c.at, c.offsetMinutes, "correction"),
      offsetMinutes: c.offsetMinutes,
    }));
    if (command.date !== undefined && !isRecordDate(command.date)) invalid("date");
    if (
      command.action === "propose" &&
      command.replaces !== undefined &&
      command.date === undefined
    )
      invalid("date");
    return command.action === "request"
      ? {
          action: "request",
          ...(command.tipDepartment !== undefined && { tipDepartment: command.tipDepartment }),
          questionId:
            command.questionId === null
              ? null
              : (await canonicalQuestion(tx, command.questionId)).question.id,
          changes,
          reason,
          ...(command.date !== undefined && { date: command.date }),
        }
      : {
          action: "propose",
          personId: command.personId,
          ...(edits && { tipEdits: edits }),
          changes,
          reason,
          ...(command.date !== undefined && { date: command.date }),
          ...(command.replaces !== undefined && { replaces: command.replaces }),
        };
  }
  if (command.action === "decline") {
    const reason = command.reason?.trim();
    if (reason && reason.length > 500) invalid("reason");
    return { action: "decline", itemId: command.itemId, ...(reason && { reason }) };
  }
  if (command.action === "disagree") {
    const reason = command.reason.trim();
    if (!reason || reason.length > 500) invalid("reason");
    return { action: "disagree", itemId: command.itemId, reason };
  }
  if (command.action === "approve" && command.keepAsClocked)
    return { action: "approve", itemId: command.itemId, keepAsClocked: true };
  return { action: command.action, itemId: command.itemId };
}
async function findItem(
  tx: Transaction,
  id: string,
  replay: boolean,
): Promise<{ item: CorrectionItem; command: typeof attendanceAnswers.$inferSelect | undefined }> {
  const [command] = await tx.select().from(attendanceAnswers).where(eq(attendanceAnswers.id, id));
  const [entry] = command ? [] : await readRecordedEntries(tx, { entryId: id });
  const personId = command?.personId ?? entry?.personId;
  if (!personId) throw new AppError("correction.target_not_found", { entryId: id });
  const entries = await readRecordedEntries(tx, { personId });
  const receipts = await tx
    .select()
    .from(attendanceAnswers)
    .where(eq(attendanceAnswers.personId, personId));
  const item = projectCorrectionItems(entries, receipts).find(
    (i) => i.id === id || (replay && i.requestEntryIds.includes(id)),
  );
  if (!item) throw new AppError("correction.not_pending", { correctionId: id });
  return { item, command: receipts.find((receipt) => receipt.id === item.id) };
}
async function authority(
  tx: Transaction,
  requester: string,
  authorizer: string,
  payload: AttendanceCommandPayload,
  personId: string,
  item?: CorrectionItem,
) {
  const [actor] = await tx.select().from(persons).where(eq(persons.id, authorizer));
  const [operator] = await tx.select().from(persons).where(eq(persons.id, requester));
  const refuse = () => {
    throw new AppError("correction.not_permitted", { personId: authorizer });
  };
  if (!actor || !operator || actor.status !== "active" || operator.status !== "active") refuse();
  if (
    payload.action === "propose" ||
    payload.action === "approve" ||
    payload.action === "decline"
  ) {
    if (!holds(await readPersonAuthority(tx, authorizer), "workforce.correct")) refuse();
    if (payload.action === "propose") {
      if (requester !== authorizer || authorizer === personId) refuse();
    } else if (payload.action === "approve" && item?.direction === "manager_proposal") {
      if (requester !== authorizer || authorizer === personId) refuse();
    } else if (
      !item ||
      (requester !== personId && requester !== authorizer) ||
      item.direction !== "worker_request" ||
      (authorizer === item.requestedByPersonId &&
        !(
          payload.action === "approve" &&
          (await maySelfApproveAttendance(tx, authorizer)) &&
          authorizer === personId
        ))
    )
      refuse();
  } else {
    if (requester !== personId || authorizer !== requester) refuse();
    if (
      (payload.action === "accept" || payload.action === "disagree") &&
      (!item || item.direction !== "manager_proposal" || item.requestedByPersonId === authorizer)
    )
      refuse();
  }
}
export async function executeAttendanceCommand(
  tx: Transaction,
  input: {
    nodeId: string;
    requestedByPersonId: string;
    authorizedByPersonId: string;
    origin: Origin;
    command: AttendanceCommand;
    now: Date;
  },
): Promise<AttendanceCommandResult> {
  const { command, requestedByPersonId: requester, authorizedByPersonId: authorizer } = input;
  const payload = await normalize(tx, command);
  const [saved] = await tx
    .select()
    .from(attendanceAnswers)
    .where(eq(attendanceAnswers.id, command.commandId));
  const savedPayload = saved && { ...saved.input };
  if (savedPayload) {
    delete savedPayload.reviewedEntries;
    delete savedPayload.workerAgreed;
    delete savedPayload.noHours;
  }
  if (
    saved &&
    (saved.requestedByPersonId !== requester ||
      saved.authorizedByPersonId !== authorizer ||
      JSON.stringify(savedPayload) !== JSON.stringify(payload))
  )
    invalid("command_reused");
  const questionId =
    payload.action === "confirm" || payload.action === "not-working" || payload.action === "request"
      ? payload.questionId
      : null;
  const asked = questionId === null ? undefined : await canonicalQuestion(tx, questionId);
  const question = asked?.question;
  const found =
    "itemId" in payload ? await findItem(tx, payload.itemId, saved !== undefined) : undefined;
  const item = found?.item;
  const personId =
    question?.personId ??
    item?.personId ??
    (payload.action === "propose" ? payload.personId : requester);
  await authority(tx, requester, authorizer, payload, personId, item);
  if (saved) return { commandId: saved.id, entryIds: saved.entryIds, replayed: true };
  if (item?.replaced || item?.status === "withdrawn")
    throw new AppError("correction.not_pending", { correctionId: item.id });
  if (command.expectedRevision !== (await readAttendanceRevision(tx, personId)))
    throw new AppError("attendance.state_changed", {});
  if (question && (!question.active || question.resolvedByEntryId !== null))
    throw new AppError("attendance.not_pending", { entryId: question.id });
  if (payload.action === "not-working" && !(await mayAnswerNotWorking(tx, question!)))
    invalid("not_till_use_or_rota");
  let decision: { noHours: boolean; workerAgreed: boolean } | undefined;
  const proposal = item?.direction === "manager_proposal" ? found!.command : undefined;
  const date = commandDate(payload) ?? (found?.command && commandDate(found.command.input));
  const card = question && notWorkingTarget(question);
  if (asked && date !== undefined && date !== asked.businessDay) {
    const shift =
      card?.kind === "rota-shift" &&
      (await readRotaSubjects(tx, [asked.question])).get(card.shiftId);
    if (
      !shift ||
      date !== entryDate({ eventAt: shift.startsAt, offsetMinutes: shift.startsOffsetMinutes })
    )
      invalid("target_scope");
  }
  let reviewedEntries: string[] | undefined;
  const addedTips = new Map<number, (typeof tipAssignments.$inferInsert)["changes"]>();
  let replacementSource: CorrectionItem | undefined;
  let dayAfter: string | undefined;
  if (date !== undefined) {
    const end = nextDate(date);
    if (!isRecordDate(end)) invalid("date");
    dayAfter = end;
    const recorded = await readRecordedEntries(tx, { personId });
    if (payload.action === "propose" && payload.tipEdits) {
      const shifts = new Map<string | number, { start: number; end: number }>();
      const times = new Map(
        payload.changes.flatMap((change) =>
          "entryId" in change.target ? [[change.target.entryId, change] as const] : [],
        ),
      );
      const proposed = recorded.map((entry) => {
        const time = times.get(entry.entryId);
        return time ? { ...entry, eventAt: time.at, offsetMinutes: time.offsetMinutes } : entry;
      });
      projectWorkSessions(proposed, null, (session, id) => {
        if (session.workDate === date)
          shifts.set(id, {
            start: Date.parse(session.startedAt),
            end: Date.parse(session.endedAt),
          });
      });
      for (const [i, change] of payload.changes.entries()) {
        if (targetOf(change) !== "in") continue;
        const out = payload.changes.slice(i + 1).find((c) => ["in", "out"].includes(targetOf(c)));
        if (!out || targetOf(out) !== "out") continue;
        const start = Date.parse(change.at);
        shifts.set(start, { start, end: Date.parse(out.at) });
      }
      const clock = await readVenueClock(tx);
      const existing = await savedTipAssignments(
        tx,
        payload.tipEdits.flatMap(({ entryId }) => (typeof entryId === "string" ? [entryId] : [])),
      );
      for (const { entryId, changes } of payload.tipEdits) {
        const shift = shifts.get(entryId);
        if (!shift || changes[0]?.at !== 0) invalid("departments");
        shifts.delete(entryId);
        const day = businessDayAt(clock, new Date(shift.start));
        const active = new Set((await correctionDepartments(tx, day)).map((d) => d.id));
        let previous = shift.start;
        for (const [index, { at, departments: ids }] of changes.entries()) {
          if (
            !ids.length ||
            new Set(ids).size !== ids.length ||
            ids.some((id) => !active.has(id)) ||
            (index && (!Number.isSafeInteger(at) || at <= previous || at >= shift.end))
          )
            invalid("departments");
          if (index) previous = at;
        }
        const savedChanges = changes.map(({ at, departments }) => {
          const prior =
            typeof entryId === "string" && existing.get(entryId)?.find((row) => row.at === at);
          if (
            prior &&
            prior.departments?.length === departments.length &&
            departments.every((id) => prior.departments?.includes(id))
          )
            return prior;
          return { at, departments, by: authorizer, recordedAt: input.now.toISOString() };
        });
        if (typeof entryId === "number") {
          addedTips.set(entryId, savedChanges);
          continue;
        }
        await tx
          .insert(tipAssignments)
          .values({ entryId, changes: savedChanges })
          .onConflictDoUpdate({ target: tipAssignments.entryId, set: { changes: savedChanges } });
      }
    }
    const rows = recordInPeriod(projectTimeRecord(recorded), { start: date, end }).entries;
    const effective = new Set(effectiveClockEntries(recorded).map(({ entryId }) => entryId));
    reviewedEntries = [
      ...rows.filter((row) => row.effective).map((row) => row.entry.entryId),
      ...openShiftEntriesAfterDay(recorded, date, new Set(rows.map((row) => row.entry.entryId)))
        .map(({ entryId }) => entryId)
        .filter((entryId) => effective.has(entryId)),
    ].sort();
    if (payload.action === "propose" && payload.replaces !== undefined) {
      const { item: replaced } = await findItem(tx, payload.replaces, false);
      const first = replaced.changes[0]!;
      const replacedDate =
        replaced.date ?? entryDate({ eventAt: first.at, offsetMinutes: first.offsetMinutes });
      if (
        replaced.personId !== personId ||
        (payload.withdraw && replaced.status !== "waiting-worker") ||
        (replaced.status !== "waiting-manager" &&
          replaced.status !== "disputed" &&
          !(replaced.status === "waiting-worker" && replaced.requestedByPersonId === authorizer)) ||
        replacedDate !== date
      )
        throw new AppError("correction.not_pending", { correctionId: payload.replaces });
      replacementSource = replaced;
      const original =
        replaced.direction === "worker_request"
          ? replaced
          : replaced.workerVersion?.itemId
            ? replaced.workerVersion
            : undefined;
      if (original && !payload.withdraw) {
        const targets = new Set(payload.changes.map(targetOf));
        if (original.changes.some((change) => !targets.has(targetOf(change))))
          invalid("target_scope");
      }
    }
  }
  let entryIds: string[];
  if (payload.action === "not-working") {
    await closeNotWorking(tx, question!, input.now);
    entryIds = [];
  } else if (payload.action === "confirm") {
    if (!question || question.kind !== "automatic-out") invalid("not_automatic");
    entryIds = [
      await confirmAutomaticEntry(tx, {
        nodeId: input.nodeId,
        entryId: question.automaticEntryId!,
        workerPersonId: requester,
        origin: input.origin,
      }),
    ];
  } else if (payload.action === "propose" && payload.withdraw) {
    entryIds = replacementSource!.requestEntryIds;
  } else if (payload.action === "propose" && payload.tipEdits && !payload.changes.length) {
    entryIds = payload.tipEdits.flatMap(({ entryId }) =>
      typeof entryId === "string" ? [entryId] : [],
    );
  } else if (payload.action === "request" || payload.action === "propose") {
    let missingKinds = question?.missingKinds;
    let pendingTime: TimeEntryRecord | undefined;
    if (question) {
      const entries = await readRecordedEntries(tx, { personId });
      const commands = await tx
        .select()
        .from(attendanceAnswers)
        .where(eq(attendanceAnswers.personId, personId));
      const answer = answerForQuestion(
        question,
        entries,
        commands,
        projectCorrectionItems(entries, commands),
      );
      missingKinds = answer.missingKinds;
      if (date && card?.kind === "rota-shift" && missingKinds.length === 1)
        pendingTime = answer.pendingTime;
    }
    const rotaArrival =
      card?.kind === "rota-shift" &&
      missingKinds?.includes("in") &&
      payload.changes.filter(({ target }) => "missingKind" in target && target.missingKind === "in")
        .length === 1;
    for (const change of payload.changes) {
      const editedDate =
        date && entryDate({ eventAt: change.at, offsetMinutes: change.offsetMinutes });
      if ("entryId" in change.target) {
        const [target] = await readRecordedEntries(tx, { entryId: change.target.entryId });
        if (!target || target.personId !== personId) invalid("target_scope");
        if (reviewedEntries && !reviewedEntries.includes(target.entryId)) invalid("target_scope");
        if (
          editedDate &&
          !attendanceEditDateInRange(editedDate, date, dayAfter) &&
          editedDate !== entryDate(target)
        )
          invalid("target_scope");
        if (question && date === undefined && question.automaticEntryId !== target.entryId)
          invalid("question_target");
      } else {
        const kind = change.target.missingKind;
        if (
          editedDate &&
          !attendanceEditDateInRange(
            editedDate,
            date,
            dayAfter,
            kind === "in",
            rotaArrival && asked && Date.parse(change.at) >= Date.parse(asked.startAt)
              ? asked.businessDay
              : undefined,
          ) &&
          !keepsRequestedArrival(change, replacementSource?.changes)
        )
          invalid("target_scope");
        if (
          question &&
          date === undefined &&
          (question.kind !== "missing-times" || !missingKinds!.includes(kind as "in" | "out"))
        )
          invalid("question_kind");
      }
    }
    if (
      question?.kind === "missing-times" &&
      date !== undefined &&
      !isTillUseQuestion(question) &&
      missingKinds!.some(
        (kind) =>
          !payload.changes.some((c) => "missingKind" in c.target && c.target.missingKind === kind),
      )
    )
      invalid("question_kind");
    entryIds = await requestCorrectionGroup(
      tx,
      payload.changes.map((change) => ({
        ...("entryId" in change.target
          ? { correctsEntryId: change.target.entryId }
          : { personId, missingEntryKind: change.target.missingKind }),
        nodeId: input.nodeId,
        actorPersonId: authorizer,
        origin: input.origin,
        at: change.at,
        offsetMinutes: change.offsetMinutes,
        reason: payload.reason,
      })),
      payload.action,
      date !== undefined,
      pendingTime,
    );
    if (date) {
      const arrivals = replacementSource ? proposedArrivals(replacementSource) : [];
      const savedAssignments = await savedTipAssignments(
        tx,
        arrivals.map(({ id }) => id),
      );
      for (const [index, change] of payload.changes.entries()) {
        if (!("missingKind" in change.target) || change.target.missingKind !== "in") continue;
        const same = arrivals.findIndex(({ at }) => at === Date.parse(change.at));
        const [source] = arrivals.splice(Math.max(0, same), 1);
        const prior = source ? savedAssignments.get(source.id) : undefined;
        let changes = addedTips.get(Date.parse(change.at));
        if (prior && changes) {
          changes = changes.map(
            (row) =>
              prior.find(
                (p) =>
                  p.at === row.at &&
                  p.departments?.length === row.departments?.length &&
                  row.departments?.every((id) => p.departments?.includes(id)),
              ) ?? row,
          );
        } else if (prior) {
          const day = businessDayAt(await readVenueClock(tx), new Date(change.at));
          const active = new Set((await correctionDepartments(tx, day)).map((d) => d.id));
          if (prior.every((row) => row.departments?.every((id) => active.has(id)) ?? true))
            changes = prior;
        }
        if (changes) {
          // Keep the original assignment for the worker's version if they disagree.
          await tx.insert(tipAssignments).values({ entryId: entryIds[index]!, changes });
          continue;
        }
        await saveTipAssignments(
          tx,
          entryIds[index]!,
          {
            ...change,
            nodeId: input.nodeId,
            personId,
            origin: input.origin,
            recordedByPersonId: authorizer,
            ...(payload.action === "request" &&
              payload.tipDepartment !== undefined && { tipDepartment: payload.tipDepartment }),
          },
          await readVenueClock(tx),
          input.now,
        );
      }
    }
  } else {
    const keep = payload.action === "approve" && payload.keepAsClocked === true;
    if (keep && item!.status !== "disputed")
      throw new AppError("correction.not_pending", { correctionId: item!.id });
    const takingWorkerTime =
      !keep && payload.action === "approve" && item!.direction === "manager_proposal";
    const workerVersion = takingWorkerTime ? item!.workerVersion : undefined;
    if (takingWorkerTime && (item!.status !== "disputed" || !workerVersion))
      throw new AppError("correction.not_pending", { correctionId: item!.id });
    const previousFound = workerVersion?.itemId
      ? await findItem(tx, workerVersion.itemId, false)
      : undefined;
    const previous = previousFound?.item;
    const keepRecorded = keep || (workerVersion && !previous);
    const actor = { nodeId: input.nodeId, actorPersonId: authorizer, origin: input.origin };
    if (keepRecorded) entryIds = item!.responseEntryIds;
    else
      entryIds = await decideCorrectionGroup(
        tx,
        {
          ...actor,
          correctionIds: (previous ?? item!).requestEntryIds,
          ...(payload.action === "disagree" ? { reason: payload.reason } : {}),
        },
        payload.action,
        previousFound
          ? previousFound.command !== undefined &&
              commandDate(previousFound.command.input) !== undefined
          : date !== undefined,
      );
    if (!keepRecorded && (payload.action === "approve" || payload.action === "accept")) {
      // A missing clock-in starts its own correction chain at approval.
      const source = previous ?? item!;
      for (const [index, { target }] of source.changes.entries()) {
        if ("missingKind" in target && target.missingKind === "in")
          await tx
            .update(tipAssignments)
            .set({ entryId: entryIds[index]! })
            .where(eq(tipAssignments.entryId, source.requestEntryIds[index]!));
      }
    }
    const reviewedProposal =
      payload.action === "accept" &&
      proposal &&
      reviewedEntries &&
      JSON.stringify(reviewedEntries) === JSON.stringify(proposal.input.reviewedEntries);
    if (payload.action === "approve" || reviewedProposal) {
      const entries = await readRecordedEntries(tx, { personId });
      const days = approvalsForPerson(entries);
      if (keep) {
        const { clocked, worker } = comparisonsForPerson(entries, null)(item!, []);
        if (!canKeepHours(clocked))
          throw new AppError("correction.not_pending", { correctionId: item!.id });
        decision = {
          noHours: !clocked.times.length,
          workerAgreed: matchesClocked(clocked, worker),
        };
      }
      const firstChange = item!.changes[0]!;
      const reviewedDate =
        date ??
        item!.date ??
        entryDate({ eventAt: firstChange.at, offsetMinutes: firstChange.offsetMinutes });
      const timeIds = keep
        ? []
        : keepRecorded && workerVersion
          ? workerVersion.changes.flatMap(({ target }) =>
              "entryId" in target ? [target.entryId] : [],
            )
          : entryIds;
      const day = [...days].find(
        ([dayDate, { times }]) =>
          reviewedDate === dayDate &&
          timeIds.every((id) => times.some((time) => time.entryId === id)),
      )?.[1];
      if (day)
        await writeAttendanceDayApproval(
          tx,
          {
            ...input,
            actorPersonId: reviewedProposal ? proposal!.authorizedByPersonId : authorizer,
          },
          day,
        );
    }
  }
  await tx.insert(attendanceAnswers).values({
    id: command.commandId,
    requestedByPersonId: requester,
    authorizedByPersonId: authorizer,
    personId,
    questionId,
    action: payload.action,
    input:
      payload.action === "propose" && reviewedEntries
        ? { ...payload, reviewedEntries }
        : { ...payload, ...decision },
    entryIds,
    createdAt: input.now.toISOString(),
  });
  const acceptedDay = await reconcileAttendanceResponses(
    tx,
    personId,
    decision ? { item: item!, noHours: decision.noHours } : undefined,
    payload.action === "accept" ? item : undefined,
  );
  if (
    acceptedDay ||
    payload.action === "not-working" ||
    (payload.action === "request" &&
      question !== undefined &&
      isTillUseQuestion(question) &&
      (await answerTillUseByRequest(tx, question.id, input.now)))
  )
    await recheckAttendanceDay(tx, {
      nodeId: input.nodeId,
      personId,
      attendanceDayId: acceptedDay ?? question!.attendanceDayId,
      now: input.now,
    });
  return { commandId: command.commandId, entryIds, replayed: false };
}
