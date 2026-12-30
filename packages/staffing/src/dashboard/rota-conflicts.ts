import { areaKey, type AreaRef } from "../slots.js";
import type { RotaWeek } from "../staffing-types.js";
import { shiftTime } from "./rota-format.js";
import { t, tf } from "./strings.js";

type Assignment = { businessDay: string; start: number; end: number; shiftId?: string };

export function areaName(week: RotaWeek, area: AreaRef | null) {
  return (
    week.areas.find((a) => area && areaKey(a.area) === areaKey(area))?.name ??
    t("staffing.rota.not_in_slot")
  );
}
export function otherShift(week: RotaWeek, shift: RotaWeek["shifts"][number]) {
  return [shiftTime(shift), areaName(week, shift.area)].join(" · ");
}
export function conflicts(week: RotaWeek, personId: string, assignment: Assignment) {
  const { businessDay, shiftId } = assignment;
  const cutover =
    week.days.find((d) => d.businessDay === businessDay)?.cutover ?? week.days[0]!.cutover;
  const dayStart = Date.parse(businessDay + "T" + cutover + ":00Z");
  const start = dayStart + assignment.start * 60000;
  const end = dayStart + assignment.end * 60000;
  const leave = week.absences.some(
    (a) => a.personId === personId && a.startsOn <= businessDay && a.endsOn >= businessDay,
  );
  const overlapping = week.shifts.filter(
    (s) =>
      s.shiftId !== shiftId &&
      s.personId === personId &&
      Date.parse(s.startsAt) + s.startsOffsetMinutes * 60000 < end &&
      Date.parse(s.endsAt) + s.endsOffsetMinutes * 60000 > start,
  );
  return { leave, overlapping };
}

export function conflict(week: RotaWeek, personId: string, assignment: Assignment, picker = false) {
  const { leave, overlapping } = conflicts(week, personId, assignment);
  return [
    leave && t("staffing.rota.leave"),
    overlapping.length > 0 &&
      tf(picker ? "staffing.rota.working" : "staffing.rota.also", {
        times: overlapping.map((s) => (picker ? shiftTime(s) : otherShift(week, s))).join(", "),
      }),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function namedConflict(week: RotaWeek, personId: string, assignment: Assignment) {
  const words = conflict(week, personId, assignment);
  return (
    words &&
    [week.people.find((p) => p.personId === personId)?.name, words].filter(Boolean).join(" · ")
  );
}
