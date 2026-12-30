import type { RotaWeek } from "../staffing-types.js";
import { shiftTime } from "./rota-format.js";
import { t, tf } from "./strings.js";

type Assignment = { businessDay: string; start: number; end: number; shiftId?: string };

export function conflict(week: RotaWeek, personId: string, assignment: Assignment): string {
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
  return [
    leave && t("staffing.rota.leave"),
    overlapping.length > 0 &&
      tf("staffing.rota.working", { times: overlapping.map(shiftTime).join(", ") }),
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
