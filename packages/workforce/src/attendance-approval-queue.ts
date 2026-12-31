import { compareEvents, effectiveClockEntries } from "./effective-entries.js";
import { openShiftsFor } from "./open-shift-context.js";
import { hoursDifferences } from "./hours-differences.js";
import { approvalTimes, comparisonsForPerson, requestDay } from "./attendance-comparison.js";
import { publishedShifts } from "./schedule-reads.js";
import { readPaidBreakPolicy } from "./pay-periods.js";
import { nextDate } from "./record-dates.js";
import type { RotaShift } from "./attendance-contract.js";
import { savedTipAssignments } from "./tip-assignments.js";
import { departments, type Transaction } from "@waitron/db";
import { holds, readPersonAuthority } from "@waitron/identity";
import { AppError, type Origin } from "@waitron/shared";
import type { AttendanceDayApprovalTarget, AttendanceManagerQueue } from "./attendance-contract.js";
import { projectCorrectionItems, proposedArrivals } from "./attendance-responses.js";
import { maySelfApproveAttendance } from "./corrections.js";
import { approvalsForPerson, writeAttendanceDayApproval } from "./day-approvals.js";
import { groupByPerson, projectWorkSessions } from "./projection.js";
import type { PaidBreakPolicy } from "./ruleset.js";
import { entryDate } from "./record-period.js";
import { readClosures } from "./pay-period-reads.js";
import { breakPolicyForDate, recordRoot } from "./record-projection.js";
import { readRecordedEntries } from "./record-reads.js";
import { attendanceAnswers } from "./schema/attendance-responses.js";
import "./errors.js";

async function readManagerQueue(tx: Transaction) {
  const entries = await readRecordedEntries(tx, {});
  const commands = await tx.select().from(attendanceAnswers);
  const items = projectCorrectionItems(entries, commands).filter(
    (item) =>
      item.status === "waiting-manager" ||
      item.status === "waiting-worker" ||
      item.status === "disputed",
  );
  const pendingByPerson = groupByPerson(items);
  const byId = new Map(entries.map((entry) => [entry.entryId, entry]));
  const entriesByPerson = groupByPerson(entries);
  const days = new Map(
    Array.from(entriesByPerson, ([personId, own]) => {
      const openChanges = pendingByPerson.get(personId)?.flatMap((item) => item.history) ?? [];
      const days = approvalsForPerson(own);
      if (openChanges.length === 0) return [personId, days];
      const dateByRoot = new Map<string, string>();
      for (const [date, { times }] of days) {
        for (const time of times) dateByRoot.set(recordRoot(time, byId).entryId, date);
      }
      const workDays = [...days];
      for (const entry of openChanges) {
        const linkedDate = dateByRoot.get(recordRoot(entry, byId).entryId);
        // A missing time can fall inside an overnight shift without being linked to an entry.
        const enclosingDate =
          linkedDate ??
          workDays.find(
            ([, { times }]) =>
              entry.eventAt >= times[0]!.eventAt && entry.eventAt <= times.at(-1)!.eventAt,
          )?.[0];
        days.delete(enclosingDate ?? entryDate(entry));
      }
      return [personId, days];
    }),
  );
  return { items, days, entriesByPerson };
}

export async function addRequestDepartments(
  tx: Transaction,
  items: AttendanceManagerQueue["items"],
) {
  const requests = items.filter(
    (item) =>
      item.tipDepartment !== undefined ||
      item.status === "disputed" ||
      item.status === "waiting-worker",
  );
  if (requests.length) {
    const saved = await savedTipAssignments(
      tx,
      requests.flatMap((item) => item.requestEntryIds),
    );
    const names = new Map(
      (await tx.select({ id: departments.id, name: departments.name }).from(departments)).map(
        ({ id, name }) => [id, name],
      ),
    );
    for (const item of requests) {
      if (item.status === "disputed" || item.status === "waiting-worker") {
        item.proposedTips = proposedArrivals(item).map(({ id }) =>
          (saved.get(id) ?? []).map(({ at, departments }) => ({
            at,
            departments: departments ?? [],
          })),
        );
        continue;
      }
      item.tipDepartmentNames = item.requestEntryIds.flatMap(
        (id) => saved.get(id)?.[0]?.departments?.map((dept) => names.get(dept) ?? dept) ?? [],
      );
    }
  }
}

async function reviewFacts(
  tx: Transaction,
  dates: string[],
  entries: Awaited<ReturnType<typeof readManagerQueue>>["entriesByPerson"],
  paidBreakPolicy: PaidBreakPolicy | null,
) {
  // A shift and its clock-ins can start on opposite sides of midnight.
  const from = new Date(Date.parse(dates[0]!) - 86400000).toISOString().slice(0, 10);
  const to = nextDate(nextDate(dates.at(-1)!));
  const policy = breakPolicyForDate(
    await readClosures(tx, { period: { start: from, end: to } }),
    paidBreakPolicy,
  );
  const shifts = groupByPerson(
    (await publishedShifts(tx, { from, to }, null)).map(
      ({ personId, shift: { startsAt, startsOffsetMinutes, endsAt, endsOffsetMinutes } }) => ({
        personId,
        shift: { startsAt, startsOffsetMinutes, endsAt, endsOffsetMinutes },
      }),
    ),
  );
  function forPerson(personId: string) {
    const sessions = projectWorkSessions(entries.get(personId)!, policy);
    const rota = (shifts.get(personId) ?? []).map((row) => row.shift);
    const open = openShiftsFor(
      effectiveClockEntries(entries.get(personId)!).sort(compareEvents),
    ).map((s) => s.start);
    const comparisons = hoursDifferences({ sessions, rota, open, now: Date.now() });
    const totals = new Map<string, { workedMinutes: number; breakMinutes: number }>();
    for (const session of sessions) {
      const row = totals.get(session.workDate) ?? { workedMinutes: 0, breakMinutes: 0 };
      row.workedMinutes += session.workedMinutes;
      row.breakMinutes += session.breakMinutes;
      totals.set(session.workDate, row);
    }
    function difference(date: string) {
      const day = comparisons[date];
      if (totals.get(date)?.workedMinutes === 0)
        return day?.plannedMinutes ? -day.plannedMinutes : 0;
      if (!day?.plannedMinutes) return undefined;
      const minutes = day.clockedMinutes - day.plannedMinutes;
      return Math.abs(minutes) >= 60 ? minutes : undefined;
    }
    return { difference, totals, comparisons };
  }
  function planned(personId: string, date: string): RotaShift[] {
    return (shifts.get(personId) ?? [])
      .map((row) => row.shift)
      .filter(
        (s) => entryDate({ eventAt: s.startsAt, offsetMinutes: s.startsOffsetMinutes }) === date,
      );
  }
  return { policy, forPerson, planned };
}

export async function readAttendanceManagerQueue(
  tx: Transaction,
  totalsOptions?: { paidBreakPolicy: PaidBreakPolicy | null },
): Promise<AttendanceManagerQueue> {
  const { items, days, entriesByPerson } = await readManagerQueue(tx);
  await addRequestDepartments(tx, items);
  const finishedDays: AttendanceManagerQueue["finishedDays"] = [];
  for (const [personId, own] of days) {
    const pending = [...own].filter(([, day]) => day.approval.status === "pending");
    if (pending.length === 0) continue;
    for (const [date, { approval, times }] of pending) {
      finishedDays.push({
        personId,
        date,
        digest: approval.digest,
        times: approvalTimes(times),
      });
    }
  }
  finishedDays.sort((a, b) => b.date.localeCompare(a.date) || a.personId.localeCompare(b.personId));
  const dates = [...items.map(requestDay), ...finishedDays.map((day) => day.date)].sort();
  if (dates.length) {
    const { policy, forPerson, planned } = await reviewFacts(
      tx,
      dates,
      entriesByPerson,
      totalsOptions?.paidBreakPolicy ?? null,
    );
    for (const [personId, pending] of groupByPerson(finishedDays)) {
      const { difference, totals, comparisons } = forPerson(personId);
      for (const day of pending) {
        if (totalsOptions) Object.assign(day, totals.get(day.date));
        const minutes = difference(day.date);
        if (minutes !== undefined) {
          day.reviewDifferenceMinutes = minutes;
          day.reviewShifts = (comparisons[day.date]?.shifts ?? []).map((shift) => ({
            ...shift,
            // Approvals has no leave information to distinguish an absence from a missed shift.
            differences: shift.differences.filter((d) => d.kind !== "no-show"),
          }));
        }
      }
    }
    for (const [personId, requests] of groupByPerson(items)) {
      const compare = comparisonsForPerson(entriesByPerson.get(personId)!, policy);
      for (const item of requests)
        item.comparison = compare(item, planned(personId, requestDay(item)));
    }
    for (const day of finishedDays) {
      const rota = planned(day.personId, day.date);
      if (rota.length)
        day.plannedMinutes = rota.reduce(
          (sum, s) => sum + (Date.parse(s.endsAt) - Date.parse(s.startsAt)) / 60000,
          0,
        );
    }
  }
  return { items, finishedDays };
}

export async function approveAttendanceDays(
  tx: Transaction,
  input: {
    days: AttendanceDayApprovalTarget[];
    actorPersonId: string;
    nodeId: string;
    now: Date;
    origin: Origin;
  },
): Promise<void> {
  const { actorPersonId } = input;
  const allowed = holds(await readPersonAuthority(tx, actorPersonId), "workforce.correct");
  const includesOwnDay = input.days.some(({ personId }) => personId === actorPersonId);
  if (!allowed || (includesOwnDay && !(await maySelfApproveAttendance(tx, actorPersonId))))
    throw new AppError("attendance.not_permitted", { personId: actorPersonId });

  const { days, entriesByPerson } = await readManagerQueue(tx);
  const seen = new Set<string>();
  const confirmed = input.days.map(({ personId, date, digest }) => {
    const key = `${personId}/${date}`;
    if (seen.has(key))
      throw new AppError("attendance.invalid", { reason: "duplicate_approval_day" });
    seen.add(key);
    const day = days.get(personId)?.get(date);
    if (day?.approval.digest !== digest) throw new AppError("attendance.state_changed", {});
    return { ...day, date, personId };
  });
  if (confirmed.length && !(confirmed.length === 1 && input.days[0]!.openedDay)) {
    const dates = confirmed.map((day) => day.date).sort();
    const { forPerson } = await reviewFacts(
      tx,
      dates,
      entriesByPerson,
      await readPaidBreakPolicy(tx),
    );
    for (const [personId, targets] of groupByPerson(confirmed)) {
      const { difference } = forPerson(personId);
      if (targets.some((day) => difference(day.date) !== undefined))
        throw new AppError("attendance.state_changed", { reason: "individual_review" });
    }
  }
  for (const day of confirmed) await writeAttendanceDayApproval(tx, input, day);
}
