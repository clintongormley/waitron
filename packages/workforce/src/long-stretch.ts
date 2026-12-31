import type { PlannedShift } from "./roster-validation.js";
import type { RulesOn } from "./work-rules.js";
type Shift = Pick<PlannedShift, "shiftId" | "startsAt" | "endsAt"> & { businessDay: string };
type Lookup = (
  day: string,
) => { figures: { maxStretchMinutes: number | null } | null; source: RulesOn["source"] } | null;

// Start order across all areas. Only a gap in the rota ends a stretch.
export function longStretches(personId: string, shifts: readonly Shift[], lookup: Lookup) {
  const warnings = [];
  for (let i = 0; i < shifts.length;) {
    const first = shifts[i++]!;
    let end = Date.parse(first.endsAt);
    while (i < shifts.length && Date.parse(shifts[i]!.startsAt) <= end) {
      end = Math.max(end, Date.parse(shifts[i++]!.endsAt));
    }
    const { businessDay, shiftId } = first;
    const rules = lookup(businessDay);
    const mostMinutes = rules?.figures?.maxStretchMinutes;
    const minutes = (end - Date.parse(first.startsAt)) / 60000;
    if (rules && mostMinutes != null && minutes > mostMinutes)
      warnings.push({
        kind: "stretch_too_long" as const,
        personId,
        businessDay,
        shiftId,
        minutes,
        mostMinutes,
        source: rules.source("maxStretchMinutes"),
      });
  }
  return warnings;
}
