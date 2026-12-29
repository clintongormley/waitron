import { addDay, businessDayAt, businessDayBounds, type BusinessDayClock } from "@waitron/shared";
import type { SystemReading } from "./box-host-client.js";

const STEPS = { copy: 1, fetch: 2, install: 3, key: 4 } as const;

/** What Box status shows of the box's own system; `date` is the day its fixes go up to. */
export type SystemRow = { date: string } & (
  | { state: "available" | "ready" | "restarting" | "checking" | "updated" }
  | { state: "preparing"; step?: (typeof STEPS)[keyof typeof STEPS] }
  | { state: "failed"; reason: string | null; wentBack: boolean }
);

/** `tested` is the day this Waitron was tested with; undefined when there is nothing to show. */
export function systemRow(
  { date: running, state, step, target, reason, wentBack, at }: SystemReading,
  tested: string,
  now: Date,
  clock: BusinessDayClock,
): SystemRow | undefined {
  if (target !== null) {
    if (state === "preparing")
      return { state, date: target, ...(step === null ? {} : { step: STEPS[step] }) };
    if (state === "restarting" || state === "checking") return { state, date: target };
    if (state === "updated" && target === running && at !== null) {
      const nextDay = addDay(businessDayAt(clock, new Date(at)), 1);
      if (now.toISOString() < businessDayBounds(clock, nextDay).endAt)
        return { state, date: target };
    }
  }
  if (tested <= running) return undefined;
  if (target === tested && state === "ready") return { state, date: tested };
  if (target === tested && state === "failed") return { state, date: tested, reason, wentBack };
  return { state: "available", date: tested };
}
