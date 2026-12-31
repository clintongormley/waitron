import { offsetMinutes } from "@waitron/venue-service/hours-occurrences";
import type { Slot } from "../slots.js";
import type { RotaWeek } from "../staffing-types.js";
import { slotInstants } from "./rota-model.js";
import { validateRoster } from "@waitron/workforce/roster-validation";
import type { PlannedShift, RosterBreach } from "@waitron/workforce/roster-validation";
import { rulesOn, type WorkRulesData } from "@waitron/workforce/work-rules";
import { tf } from "./strings.js";
export function breachText(breach: RosterBreach): string {
  if (breach.kind === "split_gap_too_short" && breach.gapMinutes < 0)
    return tf("staffing.breach.split_gap_overlap", {
      overlapMinutes: String(-breach.gapMinutes),
      requiredMinutes: String(breach.requiredMinutes),
    });
  const values: Record<string, string> = {};
  for (const [key, value] of Object.entries(breach)) {
    const wholeMinutes = breach.kind.startsWith("split_");
    values[key] =
      typeof value === "number" && key.endsWith("Minutes") && !wholeMinutes
        ? String(value / 60)
        : String(value);
  }
  return tf(`staffing.breach.${breach.kind}`, values);
}
export function shiftBreaches(breaches: readonly RosterBreach[], shiftId: string): RosterBreach[] {
  return breaches.filter((b) => "shiftId" in b && b.shiftId === shiftId);
}

/** Whether somebody with a shift in the week has a contract on one of its days. */
export function anyoneUnderContract(week: RotaWeek, rules: WorkRulesData): boolean {
  const people = new Set(week.shifts.map(({ personId }) => personId));
  return [...people].some((personId) =>
    week.days.some(({ businessDay }) => rulesOn(rules, personId, businessDay) !== null),
  );
}

/** The week's warnings before any candidate, which `candidateWarnings` leaves out. */
export function rosterBaseline(week: RotaWeek, rules: WorkRulesData): ReadonlySet<string> {
  const breaches = validateRoster(week.shifts, { data: rules, weeks: [week.week] });
  return new Set(breaches.map((b) => JSON.stringify(b)));
}

/** What filling `slot` with the person would add to their warnings; `baseline` is
 *  `rosterBaseline` of the same week and rules, worked out here when not given. */
export function candidateWarnings(
  week: RotaWeek,
  slot: Slot,
  personId: string,
  rules: WorkRulesData | null,
  baseline?: ReadonlySet<string>,
): RosterBreach[] {
  if (!rules) return [];
  const at = slotInstants(week, slot);
  if (!at) return [];
  const { start, end } = at;
  const candidate: PlannedShift = {
    shiftId: "candidate",
    personId,
    businessDay: slot.businessDay,
    startsAt: start.toISOString(),
    endsAt: end.toISOString(),
    startsOffsetMinutes: offsetMinutes(start.getTime(), week.timeZone),
    endsOffsetMinutes: offsetMinutes(end.getTime(), week.timeZone),
  };
  const before = baseline ?? rosterBaseline(week, rules);
  const shifts = [...week.shifts, candidate];
  return validateRoster(shifts, { data: rules, weeks: [week.week] }).filter(
    (b) => b.personId === personId && !before.has(JSON.stringify(b)),
  );
}
