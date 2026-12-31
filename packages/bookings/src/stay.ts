import type { Transaction } from "@waitron/db";
import { keptFrom, keptUntil } from "./online/arrival-times.js";
import { readPaintedDay, type DepartmentDay } from "./online/painted-day.js";

const USUAL_STAY_MINUTES = 120;

export function usualStay(instant: Date) {
  return {
    arrivesAt: instant.toISOString(),
    untilAt: new Date(instant.getTime() + USUAL_STAY_MINUTES * 60_000).toISOString(),
  };
}

/** The usual stay of an arrival on `day`, at `time` on the venue's clock. */
export function stayOn(day: DepartmentDay | null, time: string, arrival: Date) {
  const kept = day && keptFrom(day, time);
  if (!kept) return { untilAt: usualStay(arrival).untilAt, openEnded: false };
  const { until, openEnded } = keptUntil(kept, arrival, day.businessDay, day.clock);
  return { untilAt: until.toISOString(), openEnded };
}

export async function usualStayAt(
  tx: Transaction,
  at: { departmentId: string; businessDay: string; time: string; arrival: Date },
): Promise<{ untilAt: string; openEnded: boolean }> {
  return stayOn(await readPaintedDay(tx, at.departmentId, at.businessDay), at.time, at.arrival);
}
