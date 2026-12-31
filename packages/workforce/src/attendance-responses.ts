import { requestDay } from "./attendance-comparison.js";
import type {
  AttendanceCommandPayload,
  AttendanceResponseReceipt,
  CorrectionItem,
} from "./attendance-contract.js";
import { groupByPerson, type TimeEntryRecord } from "./projection.js";
import {
  compareEvents,
  compareRecording,
  effectiveClockEntries,
  sameSubject,
} from "./effective-entries.js";
import { entryDate } from "./record-period.js";
import { recordRoot } from "./record-projection.js";
import { correctionGroupCanApply } from "./corrections.js";
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { readBusinessDayRevision, readVenueClock, type Transaction } from "@waitron/db";
import { readRecordedEntries } from "./record-reads.js";
import { attendanceQuestions } from "./schema/attendance.js";
import { attendanceAnswers } from "./schema/attendance-responses.js";

export async function readAttendanceRevision(tx: Transaction, personId: string): Promise<string> {
  const entries = (await readRecordedEntries(tx, { personId }))
    .filter((entry) => entry.entryKind !== "day_approval")
    .sort(compareRecording);
  const questions = await tx
    .select()
    .from(attendanceQuestions)
    .where(eq(attendanceQuestions.personId, personId))
    .orderBy(attendanceQuestions.id);
  const commands = await tx
    .select()
    .from(attendanceAnswers)
    .where(eq(attendanceAnswers.personId, personId))
    .orderBy(attendanceAnswers.id);
  const clock = await readVenueClock(tx);
  const settings = await readBusinessDayRevision(tx);
  return createHash("sha256")
    .update(JSON.stringify({ personId, entries, questions, commands, clock, settings }))
    .digest("hex");
}

function responses(
  entries: readonly TimeEntryRecord[],
  request: TimeEntryRecord,
): TimeEntryRecord[] {
  return entries
    .filter(
      (e) =>
        sameSubject(e, request) &&
        e.entryKind === "correction" &&
        e.correctionStatus !== "requested" &&
        e.extension?.respondsToEntryId === request.entryId,
    )
    .sort(compareRecording);
}

export function commandDate(input: AttendanceCommandPayload): string | undefined {
  return input.action === "propose" || input.action === "request" ? input.date : undefined;
}

function isWorkerTime(time: TimeEntryRecord): boolean {
  return (
    time.recordedByPersonId === time.personId || time.extension?.direction === "worker_request"
  );
}

/** The day editor reopens added shifts in clock order, even when dinner was entered first. */
export function proposedArrivals(item: CorrectionItem) {
  const arrivals = item.changes
    .flatMap(({ target, at }, i) =>
      "missingKind" in target && target.missingKind === "in"
        ? [{ at: Date.parse(at), id: item.requestEntryIds[i]! }]
        : [],
    )
    .sort((a, b) => a.at - b.at);
  if (item.status !== "disputed") return arrivals;
  const asked =
    item.workerVersion?.changes.filter(
      ({ target }) => "missingKind" in target && target.missingKind === "in",
    ) ?? [];
  return asked.flatMap(({ at }) => {
    const same = arrivals.findIndex((row) => row.at === Date.parse(at));
    return arrivals.splice(Math.max(0, same), 1);
  });
}

export function projectCorrectionItems(
  entries: readonly TimeEntryRecord[],
  commands: readonly AttendanceResponseReceipt[],
): CorrectionItem[] {
  const requests = entries
    .filter(
      (e) =>
        e.entryKind === "correction" &&
        e.correctionStatus === "requested" &&
        (e.extension?.direction === "worker_request" ||
          e.extension?.direction === "manager_proposal"),
    )
    .sort(compareRecording);
  const byId = new Map(entries.map((e) => [e.entryId, e]));
  const requestById = new Map(requests.map((r) => [r.entryId, r]));
  const effective = new Map(effectiveClockEntries(entries).map((entry) => [entry.entryId, entry]));
  const openDates = new Map<string, string>();
  const workDates = new Map<string, string>();
  const workerDays = new Set<string>();
  const times = [...effective.values()].sort(compareEvents);
  const timesByPerson = groupByPerson(times);
  for (const time of times) {
    if (time.entryKind === "in") openDates.set(time.personId, entryDate(time));
    const date = openDates.get(time.personId) ?? entryDate(time);
    workDates.set(recordRoot(time, byId).entryId, date);
    if (isWorkerTime(time)) workerDays.add(`${time.personId}/${date}`);
    if (time.entryKind === "out") openDates.delete(time.personId);
  }
  const withdrawn = new Map<string, string>();
  const disputed = new Set<string>();
  const replacements = new Set<string>();
  const declines = new Map<string, string>();
  const approvals = new Map<string, AttendanceResponseReceipt>();
  const receipts = new Map(commands.map((command) => [command.id, command.input]));
  for (const command of commands) {
    const { input } = command;
    if (input.action === "propose" && input.withdraw)
      withdrawn.set(input.replaces!, command.createdAt);
    if (input.action === "disagree") disputed.add(input.itemId);
    if (input.action === "decline" && input.reason) declines.set(input.itemId, input.reason);
    if (input.action === "approve") approvals.set(input.itemId, command);
  }
  // Earlier manager edits stay replaced. Stop at the employee's last unanswered decision.
  for (const id of withdrawn.keys()) {
    let edit = receipts.get(id);
    while (edit?.action === "propose" && edit.replaces && !disputed.has(edit.replaces)) {
      const previous = receipts.get(edit.replaces);
      if (!previous && requestById.get(edit.replaces)?.extension?.direction === "manager_proposal")
        replacements.add(edit.replaces);
      if (previous?.action !== "propose") break;
      replacements.add(edit.replaces);
      edit = previous;
    }
  }
  const retired = new Set([...withdrawn.keys(), ...replacements]);
  for (const { id, input } of commands) {
    if (input.action === "propose" && input.replaces && !input.withdraw && !retired.has(id))
      replacements.add(input.replaces);
  }
  const assigned = new Set<string>();
  const groups: { id: string; requests: TimeEntryRecord[]; fullDay?: boolean }[] = [];
  for (const command of commands) {
    const fullDay = commandDate(command.input) !== undefined;
    if (
      (command.input.action === "propose" && command.input.withdraw) ||
      (command.action !== "request" && command.action !== "propose") ||
      (!fullDay && command.entryIds.length !== 2) ||
      new Set(command.entryIds).size !== command.entryIds.length
    )
      continue;
    const members = command.entryIds.map((id) => requestById.get(id));
    if (members.some((r) => !r || assigned.has(r.entryId) || r.personId !== command.personId))
      continue;
    const pair = members as TimeEntryRecord[];
    const statuses = pair.map((r) => responses(entries, r).at(-1)?.correctionStatus);
    if (new Set(statuses).size !== 1) continue;
    groups.push({ id: command.id, requests: pair, fullDay });
    pair.forEach((r) => assigned.add(r.entryId));
  }
  for (const request of requests) {
    if (!assigned.has(request.entryId)) groups.push({ id: request.entryId, requests: [request] });
  }
  groups.sort((a, b) => compareRecording(a.requests[0]!, b.requests[0]!));
  const items = groups.map((group): CorrectionItem => {
    const first = group.requests[0]!;
    const answers = group.requests.flatMap((r) => responses(entries, r)).sort(compareRecording);
    const lastAnswer = answers.at(-1);
    const overtaken = group.requests.some(
      (r) => r.correctsEntryId && !effective.has(r.correctsEntryId),
    );
    const replaced = replacements.has(group.id);
    const settled = lastAnswer?.correctionStatus === "disputed" && approvals.get(group.id);
    const kept = settled && settled.input.action === "approve" && settled.input.keepAsClocked;
    const status: CorrectionItem["status"] =
      lastAnswer?.correctionStatus === "approved"
        ? "approved"
        : lastAnswer?.correctionStatus === "declined"
          ? "declined"
          : settled
            ? kept
              ? "kept"
              : "settled"
            : replaced
              ? "overtaken"
              : lastAnswer?.correctionStatus === "disputed"
                ? "disputed"
                : overtaken
                  ? "overtaken"
                  : first.extension!.direction === "manager_proposal"
                    ? "waiting-worker"
                    : "waiting-manager";
    const roots = new Set(group.requests.map((r) => recordRoot(r, byId).entryId));
    const input = receipts.get(group.id);
    let workDate = workDates.get(recordRoot(first, byId).entryId);
    const missingKind = first.extension?.missingEntryKind;
    if (workDate === undefined && missingKind && missingKind !== "in") {
      const previous = timesByPerson
        .get(first.personId)
        ?.filter((time) => time.eventAt <= first.eventAt)
        .at(-1);
      if (previous && previous.entryKind !== "out")
        workDate = workDates.get(recordRoot(previous, byId).entryId);
    }
    const date =
      (input && commandDate(input)) || (workDate !== entryDate(first) ? workDate : undefined);
    return {
      id: group.id,
      ...(input?.action === "request" &&
        input.tipDepartment !== undefined && { tipDepartment: input.tipDepartment }),
      requestEntryIds: group.requests.map((r) => r.entryId),
      personId: first.personId,
      direction: first.extension!.direction!,
      status: withdrawn.has(group.id) ? "withdrawn" : status,
      ...(withdrawn.has(group.id) && { withdrawnAt: withdrawn.get(group.id) }),
      readyToApply:
        !withdrawn.has(group.id) &&
        !lastAnswer &&
        !overtaken &&
        !replaced &&
        correctionGroupCanApply(entries, group.requests, group.fullDay),
      ...(kept && {
        keptByPersonId: settled.authorizedByPersonId,
        workerAgreed: settled.input.workerAgreed,
        noHours: settled.input.noHours,
      }),
      responseEntryIds: answers.map((e) => e.entryId),
      changes: group.requests.map((r) => ({
        target: r.correctsEntryId
          ? { entryId: r.correctsEntryId }
          : { missingKind: r.extension!.missingEntryKind! },
        at: r.eventAt,
        offsetMinutes: r.offsetMinutes,
      })),
      reason: first.correctionReason!,
      ...(status === "declined" &&
        declines.has(group.id) && { declineReason: declines.get(group.id) }),
      requestedByPersonId: first.recordedByPersonId!,
      ...(date !== undefined && { date }),
      ...(replaced && { replaced: true }),
      selfApproved: answers.some((e) => e.extension?.selfApproved === true),
      history: entries
        .filter((e) => sameSubject(e, first) && roots.has(recordRoot(e, byId).entryId))
        .sort(compareRecording),
    };
  });
  const decision = (item: CorrectionItem) => {
    const answer = byId.get(item.responseEntryIds.at(-1)!)!;
    return { at: approvals.get(item.id)?.createdAt ?? answer.recordedAt, answer };
  };
  const decisions = items.filter(
    (item) =>
      item.status === "kept" ||
      item.status === "settled" ||
      (item.status === "approved" && !item.selfApproved),
  );
  decisions.sort((a, b) => {
    const left = decision(a);
    const right = decision(b);
    return right.at.localeCompare(left.at) || compareRecording(right.answer, left.answer);
  });
  const agreed = new Set<string>();
  for (const item of decisions) {
    const day = `${item.personId}/${requestDay(item)}`;
    if (item.status !== "kept") agreed.add(day);
    else if (agreed.has(day)) item.status = "overtaken";
  }
  const byItemId = new Map(items.map((item) => [item.id, item]));
  const wholeDayItems = new Set(groups.filter((group) => group.fullDay).map((group) => group.id));
  for (const item of items) {
    if (item.status !== "disputed" && item.status !== "waiting-worker") continue;
    let previous = receipts.get(item.id);
    while (previous?.action === "propose" && previous.replaces) {
      const request = byItemId.get(previous.replaces);
      if (request?.direction === "worker_request") {
        const requests = request.requestEntryIds.map((id) => requestById.get(id)!);
        if (correctionGroupCanApply(entries, requests, wholeDayItems.has(request.id)))
          item.workerVersion = { itemId: request.id, changes: request.changes };
        break;
      }
      previous = receipts.get(previous.replaces);
    }
    if (item.workerVersion || item.status === "waiting-worker") continue;
    const retimes = item.changes.filter(({ target }) => "entryId" in target);
    const changes = retimes.flatMap(({ target }) => {
      const time = "entryId" in target ? effective.get(target.entryId) : undefined;
      return time && isWorkerTime(time)
        ? [{ target, at: time.eventAt, offsetMinutes: time.offsetMinutes }]
        : [];
    });
    const first = item.changes[0]!;
    const date = item.date ?? entryDate({ eventAt: first.at, offsetMinutes: first.offsetMinutes });
    if (
      changes.length === retimes.length &&
      (changes.length > 0 || workerDays.has(`${item.personId}/${date}`))
    )
      item.workerVersion = { changes };
  }
  return items;
}
