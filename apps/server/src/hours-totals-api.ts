import { inArray } from "drizzle-orm";
import { readVenueClock, type Transaction } from "@waitron/db";
import { type PersonAuthority, holds, persons, resolveManagementSession } from "@waitron/identity";
import { requirePeriod } from "@waitron/server-kit";
import { addDay, AppError, businessDayAt, type BusinessDayClock } from "@waitron/shared";
import {
  type HoursTotals,
  type Period,
  type PayPeriodClosure,
  readNextMonthlyPayPeriod,
  readPayPeriodCloseGraceDays,
  readPayPeriodClosures,
  hasToSettle,
  readHoursHistory,
  type closePayPeriod,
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
  const { month, authority } = await totalsRequest(tx, token, query, now);
  const { rows, names, tips, showTips, today, monthClose, saved } = await monthlyTotals(
    tx,
    authority,
    month,
    now,
  );
  return {
    today,
    monthClose,
    people: rows.map(({ personId, hasContract, month: figures, runs }) => {
      const run = runs[0];
      const original = saved ? saved.people.find((p) => p.personId === personId)?.runs[0] : run;
      const endedDue = runs
        .filter((r) => hasToSettle(r, today, "outstanding"))
        .map((r) => r.ending!);
      return {
        personId,
        name: names.get(personId)!,
        payrollChanges: figures.payrollChanges,
        workedMinutes: figures.workedMinutes,
        nightWorkedMinutes: figures.nightWorkedMinutes,
        publicHolidayWorkedMinutes: figures.publicHolidayWorkedMinutes,
        rotaMinutes: figures.rotaMinutes,
        hasContract,
        contractMinutes: netContractMinutes(figures),
        differenceMinutes: figures.differenceMinutes,
        balance: run
          ? {
              ...(run.ending && run.ending < today && { ended: true }),
              ...(endedDue.length > 0 && { endedDue }),
              ...(run.owed.question && { payChoice: true }),
              payrollHolidayDays: original?.payrollHolidayDays ?? 0,
              payrollExtraMinutes: original
                ? original.payroll.extra.fullTimeMinutes + original.payroll.extra.partTimeMinutes
                : 0,
              yearMinutes: original?.year.differenceMinutes ?? null,
              pastLimit: original?.year.past ?? false,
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

export function netContractMinutes(figures: import("@waitron/workforce").PersonMonth) {
  return (
    figures.contractMinutes -
    figures.publicHolidays.minutes -
    figures.leave.reduce((sum, line) => sum + line.minutes, 0)
  );
}

export function canReadTotals(authority: PersonAuthority) {
  return holds(authority, "workforce.correct") || holds(authority, "schedule.manage");
}

export function canReadTotalsTips(authority: PersonAuthority) {
  return holds(authority, "report.view") && holds(authority, "report.export");
}

export async function totalsRequest(
  tx: Transaction,
  token: string,
  query: URLSearchParams,
  now?: Date,
) {
  const { authority, personId } = await resolveManagementSession(tx, token);
  if (!canReadTotals(authority))
    throw new AppError("authorization.not_permitted", { permission: "workforce.correct" });
  if (now && !query.size)
    return { authority, personId, month: businessDayAt(await readVenueClock(tx), now).slice(0, 7) };
  const month = query.get("month");
  if (!month || query.size !== 1)
    throw new AppError("management.request_invalid", { field: "month" });
  return { authority, personId, month };
}

export async function monthlyTotals(
  tx: Transaction,
  authority: PersonAuthority,
  month: string,
  now: Date,
) {
  const businessDay = requirePeriod(month + "-01", "month");
  const clock = await readVenueClock(tx);
  const policy = await readPaidBreakPolicy(tx);
  const history = await readHoursHistory(tx, { month, now, policy });
  const rows = history.totals(month);
  const saved = history.saved.get(month);
  const names = await totalsNames(
    tx,
    rows.map((row) => row.personId),
  );
  const showTips = canReadTotalsTips(authority);
  const period = resolvePayPeriod({ frequency: "monthly", anchorDate: null }, businessDay);
  const tips =
    saved && showTips
      ? new Map(saved.people.map((p) => [p.personId, p.tips ?? 0]))
      : totalsTips(
          showTips
            ? await readDailyTips(tx, { ...clock, businessDay }, policy, addDay(period.end, -1))
            : [],
        );
  return {
    saved: saved as PayPeriodClosure["snapshot"]["payroll"],
    today: businessDayAt(clock, now),
    monthClose: await hoursMonthClose(
      tx,
      clock,
      period,
      await readPayPeriodClosures(tx, { period }),
      holds(authority, "system.manage"),
    ),
    rows,
    names,
    tips,
    showTips,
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

export async function totalsNames(tx: Transaction, ids: string[]) {
  return new Map(
    (
      await tx
        .select({ id: persons.id, name: persons.displayName })
        .from(persons)
        .where(inArray(persons.id, ids))
    ).map((row) => [row.id, row.name]),
  );
}

export function totalsTips(daily: Awaited<ReturnType<typeof readDailyTips>>) {
  const tips = new Map<string, number>();
  for (const { personId, cents } of tipTotals(daily)) {
    if (personId !== null) tips.set(personId, (tips.get(personId) ?? 0) + cents);
  }
  return tips;
}

export const payrollDetails: NonNullable<
  Parameters<typeof closePayPeriod>[1]["payrollDetails"]
> = async (tx, payroll, period, clock, policy) => {
  const names = await totalsNames(
    tx,
    payroll.people.map((p) => p.personId),
  );
  const tips = totalsTips(
    await readDailyTips(
      tx,
      { ...clock, businessDay: period.start },
      policy,
      addDay(period.end, -1),
    ),
  );
  for (const person of payroll.people) {
    person.name = names.get(person.personId)!;
    person.tips = tips.get(person.personId) ?? 0;
  }
};
