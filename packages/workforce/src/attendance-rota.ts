import { cancelUnclaimedAttendanceMail } from "./attendance-mail.js";
import type { Transaction } from "@waitron/db";
import { and, asc, eq, gte, isNull, lt, sql } from "drizzle-orm";
import type { AttendanceDay, PlannedAttendanceShift } from "./attendance-types.js";
import { assertAttendanceDay } from "./attendance-state.js";
import { attendanceDays, attendanceQuestions } from "./schema/attendance.js";
import { rosterVersions } from "./schema/roster-versions.js";
import { shifts } from "./schema/shifts.js";

export async function readObsoleteRotaQuestions(tx: Transaction, day: AttendanceDay) {
  assertAttendanceDay(day);
  return tx
    .select({ id: attendanceQuestions.id })
    .from(attendanceQuestions)
    .innerJoin(attendanceDays, eq(attendanceDays.id, attendanceQuestions.attendanceDayId))
    .leftJoin(
      shifts,
      and(
        sql`${attendanceQuestions.shiftKey} = 'rota:' || ${shifts.id}`,
        eq(shifts.personId, attendanceQuestions.personId),
        gte(shifts.startsAt, new Date(day.startAt).toISOString()),
        lt(shifts.startsAt, new Date(day.endAt).toISOString()),
      ),
    )
    .leftJoin(
      rosterVersions,
      and(eq(rosterVersions.id, shifts.rosterVersionId), eq(rosterVersions.status, "published")),
    )
    .where(
      and(
        eq(attendanceDays.businessDay, day.businessDay),
        eq(attendanceQuestions.active, true),
        eq(attendanceQuestions.kind, "missing-times"),
        isNull(attendanceQuestions.openEntryId),
        isNull(attendanceQuestions.resolvedByEntryId),
        sql`${attendanceQuestions.shiftKey} like 'rota:%'`,
        isNull(rosterVersions.id),
      ),
    );
}

export async function retireObsoleteRotaQuestions(
  tx: Transaction,
  day: AttendanceDay,
): Promise<void> {
  const obsolete = await readObsoleteRotaQuestions(tx, day);
  for (const { id } of obsolete) {
    await tx
      .update(attendanceQuestions)
      .set({ active: false, inactiveReason: "rota_superseded" })
      .where(eq(attendanceQuestions.id, id));
    // An in-flight send cannot be recalled; its outcome still belongs to the original question.
    await cancelUnclaimedAttendanceMail(tx, id);
  }
}

export async function readPlannedAttendanceShifts(
  tx: Transaction,
  day: AttendanceDay,
): Promise<PlannedAttendanceShift[]> {
  return tx
    .select({
      id: shifts.id,
      personId: shifts.personId,
      startsAt: shifts.startsAt,
      endsAt: shifts.endsAt,
      rosterVersionId: rosterVersions.id,
    })
    .from(shifts)
    .innerJoin(rosterVersions, eq(shifts.rosterVersionId, rosterVersions.id))
    .where(
      and(
        eq(rosterVersions.status, "published"),
        gte(shifts.startsAt, day.startAt),
        lt(shifts.startsAt, day.endAt),
      ),
    )
    .orderBy(asc(shifts.startsAt), asc(shifts.endsAt), asc(shifts.id));
}
