import { businessDayAt, cutoverForBusinessDay, type BusinessDayClock } from "@waitron/shared";

/** The start in force at `at`; the venue's first start when `at`'s business day cannot be read. */
export function calendarCutAnchor(clock: BusinessDayClock, at: Date): string {
  try {
    return cutoverForBusinessDay(clock, businessDayAt(clock, at));
  } catch {
    return clock.dayCutover;
  }
}
