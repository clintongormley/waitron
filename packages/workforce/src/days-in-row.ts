import { addDay } from "@waitron/shared";
import type { RulesOn } from "./work-rules.js";

type Day = { businessDay: string; shiftId: string };
type Lookup = (
  day: string,
) => { figures: { maxDaysInRow: number | null } | null; source: RulesOn["source"] } | null;

// One person's shifts in start order, including the weeks on either side.
export function daysInRow(
  personId: string,
  shifts: readonly Day[],
  weeks: readonly string[],
  lookup: Lookup,
) {
  const runs: Day[][] = [];
  for (const shift of shifts) {
    const run = runs.at(-1),
      last = run?.at(-1);
    if (last?.businessDay === shift.businessDay) continue;
    if (run && last && addDay(last.businessDay, 1) === shift.businessDay) run.push(shift);
    else runs.push([shift]);
  }
  const warnings = [];
  for (const run of runs) {
    const warned = new Set<string>();
    for (const [index, { businessDay, shiftId }] of run.entries()) {
      const rules = lookup(businessDay);
      const mostDays = rules?.figures?.maxDaysInRow;
      if (!rules || mostDays == null || index < mostDays) continue;
      const week = weeks.find((w) => w <= businessDay && businessDay < addDay(w, 7));
      if (!week || warned.has(week)) continue;
      warned.add(week);
      warnings.push({
        kind: "days_in_row" as const,
        personId,
        businessDay,
        shiftId,
        days: run.length,
        mostDays,
        source: rules.source("maxDaysInRow"),
      });
    }
  }
  return warnings;
}
