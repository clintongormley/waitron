import { payFields } from "./contract-pay.js";
import { attendanceMailOutcome } from "./attendance-mail.js";
import { statementChunks, outgoingMail, readSettings, BUSINESS_DAY_SETTINGS } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { persons } from "@waitron/identity";
import { jsonFile, type ModulePersonalData, type PersonalDataFile } from "@waitron/module";
import { basisPointsToDecimal, centsToDecimal, timeZoneOffsetMinutes } from "@waitron/shared";
import { asc, eq, inArray, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { localWallClock } from "./projection.js";
import { absences } from "./schema/absences.js";
import { attendanceAnswers } from "./schema/attendance-responses.js";
import { staffActivity, attendanceDays, attendanceQuestions } from "./schema/attendance.js";
import { employments } from "./schema/employments.js";
import {
  balanceCorrections,
  beforeWaitron,
  payrollAdditions,
  timeOffChoices,
} from "./schema/hours-owed.js";
import { personLimits } from "./schema/person-limits.js";
import { rosterVersions } from "./schema/roster-versions.js";
import { shiftSwaps } from "./schema/shift-swaps.js";
import { timeEntries } from "./schema/time-entries.js";
import { shifts } from "./schema/shifts.js";
import { employmentTerms, ruleProfiles } from "./schema/work-rules.js";

const requester = alias(persons, "requester");
const offeredTo = alias(persons, "offered_to");
const decider = alias(persons, "decider");
const authorizer = alias(persons, "authorizer");
const remover = alias(persons, "remover");

/** The rows of one contract, without its id. */
const under = <T extends { employmentId: string }>(rows: readonly T[], id: string) =>
  rows.flatMap(({ employmentId, ...row }) => (employmentId === id ? [row] : []));

/** A file is built only when the person has a row for it. */
export const WORKFORCE_PERSONAL_DATA: ModulePersonalData = {
  files: ["employment.json", "rota.json", "absences.json", "attendance.json", "clock-entries.json"],

  async prepare(tx: Transaction, { personId, includePay }) {
    const employmentRows = await tx
      .select({
        id: employments.id,
        startDate: employments.startDate,
        endDate: employments.endDate,
        createdAt: employments.createdAt,
      })
      .from(employments)
      .where(eq(employments.personId, personId))
      .orderBy(asc(employments.startDate), asc(employments.createdAt), asc(employments.id));

    const termRows = await tx
      .select({
        ...(includePay && { pay: payFields }),
        employmentId: employments.id,
        startsOn: employmentTerms.startsOn,
        fullTime: employmentTerms.fullTime,
        minutesPerWeek: employmentTerms.minutesPerWeek,
        profile: ruleProfiles.name,
        differences: employmentTerms.differences,
        createdBy: persons.displayName,
        createdAt: employmentTerms.createdAt,
      })
      .from(employments)
      .innerJoin(employmentTerms, eq(employmentTerms.employmentId, employments.id))
      .leftJoin(ruleProfiles, eq(ruleProfiles.id, employmentTerms.profileId))
      .leftJoin(persons, eq(persons.id, employmentTerms.createdByPersonId))
      .where(eq(employments.personId, personId))
      .orderBy(asc(employmentTerms.startsOn));

    const beforeRows = await tx
      .select({
        employmentId: employments.id,
        countFrom: beforeWaitron.countFrom,
        workedMinutes: beforeWaitron.workedMinutes,
        holidayDays: beforeWaitron.holidayDays,
        owedMinutes: beforeWaitron.owedMinutes,
        owedBy: beforeWaitron.owedBy,
        createdBy: persons.displayName,
        createdAt: beforeWaitron.createdAt,
      })
      .from(employments)
      .innerJoin(beforeWaitron, eq(beforeWaitron.employmentId, employments.id))
      .leftJoin(persons, eq(persons.id, beforeWaitron.createdByPersonId))
      .where(eq(employments.personId, personId))
      .orderBy(asc(beforeWaitron.createdAt), asc(beforeWaitron.id));

    const keptRows = await tx
      .select({ employmentId: employments.id, month: timeOffChoices.month })
      .from(employments)
      .innerJoin(timeOffChoices, eq(timeOffChoices.employmentId, employments.id))
      .where(eq(employments.personId, personId))
      .orderBy(asc(timeOffChoices.month));

    const additionRows = await tx
      .select({
        employmentId: employments.id,
        month: payrollAdditions.month,
        kind: payrollAdditions.kind,
        minutes: payrollAdditions.minutes,
        days: payrollAdditions.days,
        holidayYear: payrollAdditions.holidayYear,
        answersQuestion: payrollAdditions.answersQuestion,
        removedAt: payrollAdditions.removedAt,
        removedBy: remover.displayName,
        createdBy: persons.displayName,
        createdAt: payrollAdditions.createdAt,
      })
      .from(employments)
      .innerJoin(payrollAdditions, eq(payrollAdditions.employmentId, employments.id))
      .leftJoin(persons, eq(persons.id, payrollAdditions.createdByPersonId))
      .leftJoin(remover, eq(remover.id, payrollAdditions.removedByPersonId))
      .where(eq(employments.personId, personId))
      .orderBy(asc(payrollAdditions.createdAt), asc(payrollAdditions.id));

    const correctionRows = await tx
      .select({
        employmentId: employments.id,
        side: balanceCorrections.side,
        fromAmount: balanceCorrections.fromAmount,
        toAmount: balanceCorrections.toAmount,
        holidayYear: balanceCorrections.holidayYear,
        takeBy: balanceCorrections.takeBy,
        reason: balanceCorrections.reason,
        createdBy: persons.displayName,
        createdAt: balanceCorrections.createdAt,
      })
      .from(employments)
      .innerJoin(balanceCorrections, eq(balanceCorrections.employmentId, employments.id))
      .leftJoin(persons, eq(persons.id, balanceCorrections.createdByPersonId))
      .where(eq(employments.personId, personId))
      .orderBy(asc(balanceCorrections.createdAt), asc(balanceCorrections.id));

    const absenceRows = await tx
      .select({
        kind: absences.kind,
        startsOn: absences.startsOn,
        endsOn: absences.endsOn,
        status: absences.status,
        changes: absences.changes,
        note: absences.note,
        declineReason: absences.declineReason,
        decidedBy: persons.displayName,
        decidedAt: absences.decidedAt,
        createdAt: absences.createdAt,
      })
      .from(absences)
      .leftJoin(persons, eq(persons.id, absences.decidedByPersonId))
      .where(eq(absences.personId, personId))
      .orderBy(asc(absences.startsOn), asc(absences.createdAt), asc(absences.id));

    const editors = new Map<string, string>();
    const editorIds = new Set(
      absenceRows.flatMap((row) => row.changes.map((change) => change.changedByPersonId)),
    );
    for (const ids of statementChunks(persons, [...editorIds])) {
      for (const editor of await tx
        .select({ id: persons.id, name: persons.displayName })
        .from(persons)
        .where(inArray(persons.id, ids)))
        editors.set(editor.id, editor.name);
    }

    const shiftRows = await tx
      .select({
        startsAt: shifts.startsAt,
        startsOffsetMinutes: shifts.startsOffsetMinutes,
        endsAt: shifts.endsAt,
        endsOffsetMinutes: shifts.endsOffsetMinutes,
        setupMinutes: shifts.setupMinutes,
        setupNote: shifts.setupNote,
        cleanupMinutes: shifts.cleanupMinutes,
        cleanupNote: shifts.cleanupNote,
        rota: rosterVersions.status,
        announcedAt: shifts.announcedAt,
        createdAt: shifts.createdAt,
      })
      .from(shifts)
      .innerJoin(rosterVersions, eq(rosterVersions.id, shifts.rosterVersionId))
      .where(eq(shifts.personId, personId))
      .orderBy(asc(shifts.startsAt), asc(shifts.createdAt), asc(shifts.id));

    const limitRows = await tx
      .select({
        kind: personLimits.kind,
        weekdays: personLimits.weekdays,
        startsAt: personLimits.startsAt,
        endsAt: personLimits.endsAt,
        fromDate: personLimits.fromDate,
        untilDate: personLimits.untilDate,
        createdBy: persons.displayName,
        createdAt: personLimits.createdAt,
      })
      .from(personLimits)
      .leftJoin(persons, eq(persons.id, personLimits.createdByPersonId))
      .where(eq(personLimits.personId, personId))
      .orderBy(asc(personLimits.createdAt), asc(personLimits.id));

    const swapRows = await tx
      .select({
        requestedByPersonId: shiftSwaps.requestedByPersonId,
        requester: requester.displayName,
        offeredTo: offeredTo.displayName,
        status: shiftSwaps.status,
        declineReason: shiftSwaps.declineReason,
        decidedBy: decider.displayName,
        decidedAt: shiftSwaps.decidedAt,
        createdAt: shiftSwaps.createdAt,
      })
      .from(shiftSwaps)
      .innerJoin(requester, eq(requester.id, shiftSwaps.requestedByPersonId))
      .innerJoin(offeredTo, eq(offeredTo.id, shiftSwaps.toPersonId))
      .leftJoin(decider, eq(decider.id, shiftSwaps.decidedByPersonId))
      .where(or(eq(shiftSwaps.requestedByPersonId, personId), eq(shiftSwaps.toPersonId, personId)))
      .orderBy(asc(shiftSwaps.createdAt), asc(shiftSwaps.id));

    const hasRota = shiftRows.length + limitRows.length + swapRows.length > 0;

    const questionRows = await tx
      .select({
        businessDay: attendanceDays.businessDay,
        kind: attendanceQuestions.kind,
        missingKinds: attendanceQuestions.missingKinds,
        startAt: attendanceDays.startAt,
        endAt: attendanceDays.endAt,
        createdAt: attendanceQuestions.createdAt,
        active: attendanceQuestions.active,
        inactiveReason: attendanceQuestions.inactiveReason,
        mailId: outgoingMail.id,
        recipient: outgoingMail.recipient,
        status: outgoingMail.status,
        attempts: outgoingMail.attempts,
        claimedAt: outgoingMail.claimedAt,
        nextAttemptAt: outgoingMail.nextAttemptAt,
      })
      .from(attendanceQuestions)
      .innerJoin(attendanceDays, eq(attendanceDays.id, attendanceQuestions.attendanceDayId))
      .leftJoin(
        outgoingMail,
        sql`${outgoingMail.dedupeKey} = 'attendance:' || ${attendanceQuestions.id}`,
      )
      .where(eq(attendanceQuestions.personId, personId))
      .orderBy(
        asc(attendanceDays.businessDay),
        asc(attendanceQuestions.createdAt),
        asc(attendanceQuestions.id),
      );

    const responseRows = await tx
      .select({
        action: attendanceAnswers.action,
        requestedByPersonId: attendanceAnswers.requestedByPersonId,
        authorizedBy: authorizer.displayName,
        input: attendanceAnswers.input,
        createdAt: attendanceAnswers.createdAt,
      })
      .from(attendanceAnswers)
      .innerJoin(authorizer, eq(authorizer.id, attendanceAnswers.authorizedByPersonId))
      .where(eq(attendanceAnswers.personId, personId))
      .orderBy(asc(attendanceAnswers.createdAt), asc(attendanceAnswers.id));

    const activityRows = await tx
      .select({
        businessDay: staffActivity.businessDay,
        shiftStartAt: staffActivity.shiftStartAt,
        shiftEndAt: staffActivity.shiftEndAt,
        firstAt: staffActivity.firstAt,
        lastAt: staffActivity.lastAt,
      })
      .from(staffActivity)
      .where(eq(staffActivity.personId, personId))
      .orderBy(asc(staffActivity.firstAt), asc(staffActivity.id));

    let activity = activityRows;
    if (activity.length) {
      const {
        doc: { timeZone },
      } = await readSettings(tx, BUSINESS_DAY_SETTINGS);
      const localActivityTime = (at: string) =>
        localWallClock(at, timeZoneOffsetMinutes(timeZone, new Date(at)));
      activity = activity.map((row) => ({
        ...row,
        shiftStartAt: row.shiftStartAt === null ? null : localActivityTime(row.shiftStartAt),
        shiftEndAt: row.shiftEndAt === null ? null : localActivityTime(row.shiftEndAt),
        firstAt: localActivityTime(row.firstAt),
        lastAt: localActivityTime(row.lastAt),
      }));
    }

    const clockRows = await tx
      .select({
        id: timeEntries.id,
        personId: timeEntries.personId,
        entryKind: timeEntries.entryKind,
        eventAt: timeEntries.eventAt,
        eventOffsetMinutes: timeEntries.eventOffsetMinutes,
        capturedBySource: timeEntries.capturedBySource,
        recordedByPersonId: timeEntries.recordedByPersonId,
        recordedAt: timeEntries.recordedAt,
        correctsEntryId: timeEntries.correctsEntryId,
        correctionReason: timeEntries.correctionReason,
        correctionStatus: timeEntries.correctionStatus,
        correctionActorId: timeEntries.correctionActorId,
        selfApproved: timeEntries.selfApproved,
        authorKind: timeEntries.authorKind,
        correctionDirection: timeEntries.correctionDirection,
        missingEntryKind: timeEntries.missingEntryKind,
        respondsToEntryId: timeEntries.respondsToEntryId,
        payPeriodClosureId: timeEntries.payPeriodClosureId,
        approvalDigest: timeEntries.approvalDigest,
      })
      .from(timeEntries)
      .where(eq(timeEntries.personId, personId))
      .orderBy(asc(timeEntries.eventAt), asc(timeEntries.recordedAt), asc(timeEntries.id));

    const hasAttendance = questionRows.length + responseRows.length + activityRows.length > 0;

    return async () => {
      const files: PersonalDataFile[] = [];
      if (employmentRows.length > 0)
        files.push(
          jsonFile("employment.json", {
            employments: employmentRows.map(({ id, ...row }) => {
              const before = under(beforeRows, id);
              const additions = under(additionRows, id);
              const keptAsTimeOff = under(keptRows, id).map(({ month }) => month);
              const corrections = under(correctionRows, id);
              const terms = termRows.flatMap(({ employmentId, pay, ...term }) => {
                if (employmentId !== id) return [];
                if (!pay?.unit) return [term];
                return [
                  {
                    ...term,
                    pay: {
                      unit: pay.unit,
                      amount: centsToDecimal(pay.amountCents!),
                      paymentsPerYear: pay.paymentsPerYear,
                      extraHour:
                        pay.extraHourCents === null ? null : centsToDecimal(pay.extraHourCents),
                      socialSecurityPercent:
                        pay.socialSecurityBasisPoints === null
                          ? null
                          : basisPointsToDecimal(pay.socialSecurityBasisPoints),
                    },
                  },
                ];
              });
              return {
                ...row,
                ...(terms.length > 0 && { terms }),
                ...(before.length > 0 && { beforeWaitron: before }),
                ...(additions.length > 0 && { payrollAdditions: additions }),
                ...(keptAsTimeOff.length > 0 && { keptAsTimeOff }),
                ...(corrections.length > 0 && { corrections }),
              };
            }),
          }),
        );
      if (hasRota)
        files.push(
          jsonFile("rota.json", {
            shifts: shiftRows.map((row) => ({
              startsAt: localWallClock(row.startsAt, row.startsOffsetMinutes),
              endsAt: localWallClock(row.endsAt, row.endsOffsetMinutes),
              setupMinutes: row.setupMinutes,
              setupNote: row.setupNote,
              cleanupMinutes: row.cleanupMinutes,
              cleanupNote: row.cleanupNote,
              rota: row.rota,
              announcedAt: row.announcedAt,
              createdAt: row.createdAt,
            })),
            limits: limitRows,
            swaps: swapRows.map((row) => {
              const mine = row.requestedByPersonId === personId;
              return {
                direction: mine ? "requested_by_me" : "offered_to_me",
                otherPerson: mine ? row.offeredTo : row.requester,
                declineReason: row.declineReason,
                status: row.status,
                decidedBy: row.decidedBy,
                decidedAt: row.decidedAt,
                createdAt: row.createdAt,
              };
            }),
          }),
        );
      if (absenceRows.length > 0)
        files.push(
          jsonFile("absences.json", {
            absences: absenceRows.map(({ changes, ...row }) => ({
              ...row,
              ...(changes.length > 0 && {
                changes: changes.map(
                  ({ startsOn, endsOn, lastDay, changedAt, changedByPersonId }) => ({
                    startsOn,
                    endsOn,
                    lastDay,
                    changedAt,
                    changedBy: editors.get(changedByPersonId) ?? null,
                  }),
                ),
              }),
            })),
          }),
        );
      if (hasAttendance)
        files.push(
          jsonFile("attendance.json", {
            questions: questionRows.map((row) => ({
              businessDay: row.businessDay,
              kind: row.kind,
              missingKinds: row.missingKinds,
              startAt: row.startAt,
              endAt: row.endAt,
              createdAt: row.createdAt,
              active: row.active,
              inactiveReason: row.inactiveReason,
              reminderEmail:
                row.mailId === null
                  ? null
                  : {
                      recipient: row.recipient,
                      status: row.status,
                      outcome: attendanceMailOutcome({
                        status: row.status!,
                        attempts: row.attempts!,
                      }),
                      claimedAt: row.claimedAt,
                      nextAttemptAt: row.nextAttemptAt,
                    },
            })),
            responses: responseRows.map((row) => {
              const input = row.input;
              const withdrawn = input.action === "propose" && input.withdraw;
              const reason: string | null = "reason" in input ? (input.reason ?? null) : null;
              return {
                action: withdrawn ? "withdraw" : row.action,
                byYou: row.requestedByPersonId === personId,
                authorizedBy: row.authorizedBy,
                reason: withdrawn ? null : reason,
                changes: ("changes" in input ? input.changes : []).map((change) => ({
                  at: localWallClock(change.at, change.offsetMinutes),
                  missingKind: "missingKind" in change.target ? change.target.missingKind : null,
                })),
                createdAt: row.createdAt,
              };
            }),
            activity,
          }),
        );
      if (clockRows.length > 0)
        files.push(
          jsonFile("clock-entries.json", {
            entries: clockRows.map(({ approvalDigest, ...row }) =>
              approvalDigest === null ? row : { ...row, approvalDigest },
            ),
          }),
        );
      return files;
    };
  },
};
