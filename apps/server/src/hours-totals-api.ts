import { inArray } from "drizzle-orm";
import { readVenueClock, type Transaction } from "@waitron/db";
import { holds, persons, resolveManagementSession } from "@waitron/identity";
import { requirePeriod } from "@waitron/server-kit";
import { addDay, AppError, businessDayAt } from "@waitron/shared";
import {
  type HoursTotals,
  readHoursTotals,
  readPaidBreakPolicy,
  resolvePayPeriod,
} from "@waitron/workforce";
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
  const month = query.get("month");
  if (!month || query.size !== 1)
    throw new AppError("management.request_invalid", { field: "month" });
  const businessDay = requirePeriod(month + "-01", "month");
  const clock = await readVenueClock(tx);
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
  const showTips = holds(authority, "report.view");
  const tips = new Map<string, number>();
  if (showTips) {
    const { end } = resolvePayPeriod({ frequency: "monthly", anchorDate: null }, businessDay);
    const daily = await readDailyTips(tx, { ...clock, businessDay }, policy, addDay(end, -1));
    for (const { personId, cents } of tipTotals(daily)) {
      if (personId !== null) tips.set(personId, (tips.get(personId) ?? 0) + cents);
    }
  }
  return {
    today: businessDayAt(clock, now),
    people: rows.map(({ personId, hasContract, month: figures, runs }) => {
      const run = runs[0];
      const extra = run?.owed.extraByMonth.get(month);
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
              payrollExtraMinutes: extra ? extra.fullTimeMinutes + extra.partTimeMinutes : 0,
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
