import { readVenueClock, type Transaction } from "@waitron/db";
import { resolveDepartmentDays } from "./day-resolver.js";
import { occurrenceKey } from "./floor-layout-due.js";
import { addDays } from "./hours-rules.js";
import { HOURS_RANGE_MAX_DAYS } from "./hours-types.js";
import { departmentDay, periodMainMenus, serviceForDay, serviceRuns } from "./menu-timetable.js";
import { resolveZoneContext } from "./operations.js";
import { rangeSpanInDay, serviceMomentAt } from "./service-day.js";
import { serviceDayContext } from "./service-day-context.js";

export async function closedOrderMenus(
  tx: Transaction,
  zoneId: string,
  at: Date,
  previous?: Map<
    string,
    { day: string; checkedAt: number; run: { periodId: string; occurrenceKey: string } | null }
  >,
) {
  const { departmentId, serviceMode } = await resolveZoneContext(tx, zoneId);
  const zone = { zoneId, counter: serviceMode !== "table_tab" };
  const clock = await readVenueClock(tx);
  const moment = serviceMomentAt(at, clock);
  if (!moment) return;
  const day = await departmentDay(tx, departmentId, moment, clock);
  const service = serviceForDay(departmentId, at, clock, moment, day, false, zone);
  if (service.open || !day.periods.length) return;
  const runs = service.lastOrders!.runs.filter((run) => run.start < run.end);
  const today = runs.find((run) => run.start > moment.minute) ?? runs.at(-1);
  if (today) return { occurrenceKey: today.occurrenceKey, menuIds: today.menuIds };

  // Keep only the previous service identity so menu edits remain visible on each poll.
  const cached = previous?.get(departmentId);
  const elapsed = at.getTime() - (cached?.checkedAt ?? 0);
  let run =
    cached?.day === moment.businessDay && elapsed >= 0 && elapsed < 60_000 ? cached.run : undefined;
  if (run === undefined) {
    run = null;
    for (const [offset, count] of [
      [1, 7],
      [8, HOURS_RANGE_MAX_DAYS - 7],
    ] as const) {
      const dates = Array.from({ length: count }, (_, i) =>
        addDays(moment.businessDay, -offset - i),
      );
      const days = await resolveDepartmentDays(tx, departmentId, dates, clock);
      for (const date of dates) {
        const context = serviceDayContext(clock, date);
        const last = serviceRuns(days.get(date)!.ranges)
          .reverse()
          .find((range) => {
            const { start, end } = rangeSpanInDay(range, context);
            return start < end;
          });
        if (last) {
          run = { periodId: last.periodId, occurrenceKey: occurrenceKey(departmentId, date, last) };
          break;
        }
      }
      if (run) break;
    }
    previous?.set(departmentId, { day: moment.businessDay, checkedAt: at.getTime(), run });
  }
  const period = day.periods.find((p) => p.id === run?.periodId);
  if (period && run)
    return {
      occurrenceKey: run.occurrenceKey,
      menuIds: [
        ...periodMainMenus(period, zone),
        ...day.staff.filter((s) => s.periodId === period.id).map((s) => s.menuId),
      ],
    };
}
