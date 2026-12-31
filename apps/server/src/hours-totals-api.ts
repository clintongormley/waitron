import { inArray } from "drizzle-orm";
import { readVenueClock, type Transaction } from "@waitron/db";
import { holds, persons, resolveManagementSession } from "@waitron/identity";
import { requirePeriod } from "@waitron/server-kit";
import { addDay, AppError, businessDayAt, type BusinessDayClock } from "@waitron/shared";
import {
  type HoursTotals,
  type Period,
  type PayPeriodClosure,
  readNextMonthlyPayPeriod,
  readPayPeriodCloseGraceDays,
  readPayPeriodClosures,
  readHoursTotals,
  readPaidBreakPolicy,
  resolvePayPeriod,
} from "@waitron/workforce";
import { monthlyHoursCloseSchedule } from "./monthly-hours-close.js";
import { readDailyTips, tipTotals } from "./tip-shares.js";

export async function hoursTotals(
  tx: Transaction,
  token: string,
  query: URLSearchParams,
  now: Date,
): Promise<HoursTotals> {
  const { authority } = await resolveManagementSession(tx, token);
  if (!holds(authority, "workforce.correct") && !holds(authority, "schedule.manage"))
    throw new AppError("authorization.not_permitted", { permission: "workforce.correct" });
  if (query.size && (query.size !== 1 || !query.get("month")))
    throw new AppError("management.request_invalid", { field: "month" });
  const clock = await readVenueClock(tx);
  const today = businessDayAt(clock, now);
  const month = query.get("month") ?? today.slice(0, 7);
  const businessDay = requirePeriod(month + "-01", "month");
  const policy = await readPaidBreakPolicy(tx);
  const rows = await readHoursTotals(tx, { month, now, policy });
  const names = new Map(
    (
      await tx
        .select({ id: persons.id, name: persons.displayName })
        .from(persons)
        .where(
          inArray(
            persons.id,
            rows.map((row) => row.personId),
          ),
        )
    ).map((row) => [row.id, row.name]),
  );
  const showTips = holds(authority, "report.view") && holds(authority, "report.export");
  const tips = new Map<string, number>();
  const period = resolvePayPeriod({ frequency: "monthly", anchorDate: null }, businessDay);
  if (showTips) {
    const daily = await readDailyTips(
      tx,
      { ...clock, businessDay },
      policy,
      addDay(period.end, -1),
    );
    for (const { personId, cents } of tipTotals(daily)) {
      if (personId !== null) tips.set(personId, (tips.get(personId) ?? 0) + cents);
    }
  }
  return {
    today,
    monthClose: await hoursMonthClose(
      tx,
      clock,
      period,
      await readPayPeriodClosures(tx, { period }),
      holds(authority, "system.manage"),
    ),
    people: rows.map(({ personId, hasContract, month: figures, runs }) => {
      const run = runs[0];
      return {
        personId,
        name: names.get(personId)!,
        workedMinutes: figures.workedMinutes,
        nightWorkedMinutes: figures.nightWorkedMinutes,
        publicHolidayWorkedMinutes: figures.publicHolidayWorkedMinutes,
        rotaMinutes: figures.rotaMinutes,
        hasContract,
        contractMinutes:
          figures.contractMinutes -
          figures.publicHolidays.minutes -
          figures.leave.reduce((sum, line) => sum + line.minutes, 0),
        differenceMinutes: figures.differenceMinutes,
        balance: run
          ? {
              payrollHolidayDays: run.payrollHolidayDays,
              payrollExtraMinutes:
                run.payroll.extra.fullTimeMinutes + run.payroll.extra.partTimeMinutes,
              yearMinutes: run.year.differenceMinutes,
              pastLimit: run.year.past,
              totalMinutes: run.owed.totalMinutes,
              owed: run.owed.owed,
              makeUp: run.owed.makeUp,
              holidays: {
                year: run.holidays.year,
                by: run.holidays.by,
                left: run.holidays.left,
                earlier: run.holidays.earlier,
                unknown: run.holidays.unknown,
              },
            }
          : null,
        ...(showTips ? { tips: tips.get(personId) ?? 0 } : {}),
      };
    }),
  };
}

export async function hoursMonthClose(
  tx: Transaction,
  clock: BusinessDayClock,
  period: Period,
  closures: Pick<PayPeriodClosure, "period" | "clock" | "closedAt" | "scheduledCloseAt">[],
  canEdit: boolean,
) {
  const graceDays = await readPayPeriodCloseGraceDays(tx);
  const closed = closures.find(
    (closure) => closure.period.start === period.start && closure.period.end === period.end,
  );
  const next = closed ? null : await readNextMonthlyPayPeriod(tx);
  const schedule =
    next !== null && next.start <= period.start
      ? await monthlyHoursCloseSchedule(tx, clock, period.end, graceDays)
      : {
          scheduledCloseAt: closed?.scheduledCloseAt ?? null,
          holidayCoverageComplete: true,
        };
  return {
    ...schedule,
    graceDays,
    canEdit,
    closedAt: closed?.closedAt ?? null,
    timeZone: closed?.clock.timeZone ?? clock.timeZone,
  };
}
