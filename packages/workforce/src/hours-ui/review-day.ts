import { canApproveDay } from "../approval-count.js";
import type {
  AttendanceDayApprovalTarget,
  AttendanceDayView,
  AttendanceLookups,
  AttendanceManagerQueue,
  FinishedAttendanceDay,
} from "../attendance-contract.js";

export function reviewDay(
  queue: AttendanceManagerQueue | null,
  lookups: AttendanceLookups | null,
  personId: string,
  date: string,
) {
  return lookups && canApproveDay(lookups.viewer.personId, lookups, personId)
    ? queue?.finishedDays.find(
        (day) =>
          day.personId === personId &&
          day.date === date &&
          day.reviewDifferenceMinutes !== undefined,
      )
    : undefined;
}

export function approvalTargets(days: AttendanceDayApprovalTarget[], openedDay: boolean) {
  return days.map(({ personId, date, digest }) => ({
    personId,
    date,
    digest,
    ...(openedDay && { openedDay }),
  }));
}

export function reviewView(view: AttendanceDayView, day: FinishedAttendanceDay) {
  if (view.rotaShifts?.length) return view;
  const rotaShifts = day.reviewShifts?.flatMap(({ rota, adjoining }) =>
    rota ? [rota, ...(adjoining ?? [])] : [],
  );
  return rotaShifts?.length ? { ...view, rotaShifts } : view;
}
