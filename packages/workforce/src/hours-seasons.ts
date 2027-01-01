import type { Transaction } from "@waitron/db";
import { addDay } from "@waitron/shared";
import {
  calendarDays,
  contractedWeekMinutes,
  contractHours,
  contractParts,
  earliest,
  latest,
  unroundedMinutes,
} from "./contract-hours.js";
import type { HoursOwed } from "./hours-owed.js";
import { monthOf, periodOf, runTotals, totalsData, type RosterPlan } from "./hours-totals.js";
import { holidayCalculation, yearParts } from "./hours-totals-year.js";
import {
  fullTimeMonths,
  partTimeMonths,
  hasAllowance,
  monthsInYear,
  sum,
  yearLimits,
} from "./hours-year.js";
import { rulesOn } from "./work-rules.js";
import { weekStartOf } from "./roster-validation.js";
import { readPaidBreakPolicy } from "./pay-periods.js";
import { hoursInYear } from "./work-cost.js";

export async function readSeasonContracts(
  tx: Transaction,
  year: number,
  now: Date,
  periods: readonly { start: string; end: string }[],
) {
  const { venue, persons } = await totalsData(tx, {
    month: year + "-12",
    now,
    policy: await readPaidBreakPolicy(tx),
  });
  const { country, publicHolidays, data } = venue;
  const period = { start: year + "-01-01", end: year + 1 + "-01-01" };
  const people = [];
  const contracts = [];
  for (const person of persons) {
    const { personId, leave } = person;
    const holidays = { used: 0, total: 0, carried: 0 };
    let missing: { unknown: number; countFrom: string } | undefined;
    let since: string | null = null;
    const runs = person.runs.filter(
      ({ startsOn, ending, countFrom }) =>
        countFrom < period.end && startsOn < period.end && (!ending || ending >= period.start),
    );
    if (!runs.length) continue;
    let contractMinutes = 0;
    let limitMinutes: number | null = null;
    let ordinaryMinutes = 0;
    let extraMinutes = 0;
    const partTime = new Map<string, number>();
    let paidOnly = true;
    let balance: Pick<HoursOwed, "totalMinutes" | "owed"> | null = null;
    for (const run of runs) {
      const terms = { ...data, contracts: run.contracts };
      const annual = yearParts(terms, personId, period);
      let runMinutes = 0;
      for (const { from, before, rules } of annual) {
        const figures = rules.figures ?? country.noProfile;
        if (figures.extraHours.kind !== "paid" || hasAllowance(rules, country)) paidOnly = false;
        const months = monthsInYear(year, from, before);
        const minutes = ((hoursInYear(rules, country) ?? 0) * months) / 12;
        runMinutes += minutes;
        if (!rules.fullTime) {
          const share = figures.maxAdditionalYearBasisPoints;
          if (share !== null) limitMinutes = (limitMinutes ?? 0) + (minutes * share) / 10000;
        }
      }
      const summary = runTotals(venue, person, run, year + "-12");
      const { year: annualHours, owed } = summary.totals;
      const before = Math.max(0, annualHours.beforeMinutes ?? 0);
      extraMinutes += before;
      ordinaryMinutes += annualHours.workedMinutes - annualHours.withoutHoursMinutes - before;
      for (const { month, parts } of summary.counted) {
        if (!month.startsWith(year + "-")) continue;
        const minutes = sum(parts, (part) => (part.fullTime ? 0 : part.workedMinutes));
        if (minutes) partTime.set(month, (partTime.get(month) ?? 0) + minutes);
        const extras = summary.extraWorked.get(month)!;
        extraMinutes += extras.counted;
        ordinaryMinutes -= extras.over;
      }
      if (run.startsOn <= venue.today && (!run.ending || run.ending >= venue.today)) {
        balance = { totalMinutes: owed.totalMinutes, owed: owed.owed };
      }
      const eligible = annual.filter(({ rules }) => rules.fullTime && hasAllowance(rules, country));
      const last = eligible.at(-1);
      if (last) {
        const months = sum(eligible, ({ from, before }) => monthsInYear(year, from, before));
        const { allowanceMinutes } = yearLimits(last.rules, country, months);
        if (allowanceMinutes) limitMinutes = (limitMinutes ?? 0) + allowanceMinutes;
      }
      const { result, brought } = holidayCalculation(venue, person, run, true).holidaysOf(year);
      if (result.unknown !== null) {
        missing = { unknown: result.unknown, countFrom: run.countFrom };
      }
      holidays.used += result.taken + result.booked;
      holidays.total += result.forYear + result.corrected;
      const carried = sum(brought, ({ days }) => Math.max(0, days ?? 0));
      holidays.carried += carried;
      const weeklyMinutes = contractedWeekMinutes(annual) ?? 0;
      since = annualHours.since ?? since;
      contractMinutes += annualHours.since
        ? annualHours.contractMinutes
        : Math.max(0, runMinutes - unroundedMinutes(weeklyMinutes, carried, 0, country));
      const parts = periods.flatMap(({ start, end }) =>
        contractParts(terms, personId, { start, end: addDay(end, 1) }),
      );
      if (!parts.length) continue;
      const hours = contractHours({ parts, country, publicHolidays, leave });
      const seasons = periods.map(({ start, end }) => {
        const lines = hours.parts.filter(({ part }) => part.from >= start && part.from <= end);
        // Until leave has dates, weight each contract by its days in this season.
        const days = sum(lines, ({ part }) => calendarDays(part));
        const weekly = sum(lines, ({ part }) => part.minutesPerWeek * calendarDays(part));
        return {
          minutes: sum(lines, (line) => line.minutes),
          perDay: days ? unroundedMinutes(weekly / days, 1, 0, country) : 0,
        };
      });
      contracts.push({ personId, seasons, unbooked: Math.max(0, result.left) });
    }
    people.push({
      personId,
      holidays: { ...holidays, ...missing },
      ...(since && { since }),
      fullTimeMonths: fullTimeMonths(partTimeMonths(country, partTime)),
      ordinaryMinutes,
      extraMinutes,
      balance: paidOnly && !balance?.totalMinutes ? null : balance,
      contractMinutes: Math.round(contractMinutes),
      limitMinutes: limitMinutes === null ? null : Math.round(limitMinutes),
    });
  }
  return { contracts, people };
}

export async function readWeekRules(
  tx: Transaction,
  week: string,
  personIds: string[],
  now: Date,
  planning: RosterPlan,
) {
  const year = Number(week.slice(0, 4));
  const month = year + "-12";
  const { venue, persons } = await totalsData(
    tx,
    {
      month,
      personIds,
      now,
      policy: await readPaidBreakPolicy(tx),
    },
    false,
    planning,
  );
  const { data, country, closedAt } = venue;
  const left: Record<string, number> = {};
  for (const person of persons) {
    const { personId, worked, rota } = person;
    const run = person.runs.find(
      ({ startsOn, ending }) => startsOn < addDay(week, 7) && (!ending || ending >= week),
    );
    if (!run) continue;
    const terms = { ...data, contracts: run.contracts };
    const parts = (start: string) =>
      contractParts(terms, personId, { start, end: addDay(start, 7) });
    const rules = parts(week).at(-1)?.rules;
    const partTime = new Map<string, number>();
    for (let i = 0; i < 7; i++) {
      const date = addDay(week, i);
      if (rulesOn(terms, personId, date)?.fullTime === false) partTime.set(monthOf(date), 0);
    }
    if (partTime.size) {
      for (const { date, minutes } of [...worked, ...rota]) {
        const key = monthOf(date);
        if (
          partTime.has(key) &&
          weekStartOf(date) !== week &&
          rulesOn(terms, personId, date)?.fullTime === false
        )
          partTime.set(key, partTime.get(key)! + minutes);
      }
      const months = partTimeMonths(country, partTime);
      if (months.length)
        (data.partTimeMonths ??= {})[personId] = months.map((row) => ({ ...row, weekStart: week }));
    }
    if (!rules || !hasAllowance(rules, country)) continue;
    const eligible = yearParts(terms, personId, {
      start: year + "-01-01",
      end: year + 1 + "-01-01",
    });
    const months = sum(eligible, ({ rules, from, before }) =>
      hasAllowance(rules, country) ? monthsInYear(year, from, before) : 0,
    );
    const { allowanceMinutes } = yearLimits(rules, country, months);
    const summary = runTotals(venue, person, run, month);
    let used = Math.max(0, summary.totals.year.beforeMinutes ?? 0);
    // A finished month already includes the hours that made up an earlier shortfall,
    // even while its payroll is still open.
    const finished = (key: string) => closedAt.has(key) || key < venue.today.slice(0, 7);
    for (const [key, extra] of summary.extraWorked) {
      if (key.startsWith(year + "-") && finished(key)) used += extra.counted;
    }
    // A blank week has no plan yet and cannot offset a busy week.
    const planned = new Map<string, { minutes: number; weeks: Set<string> }>();
    for (const { date, minutes } of [...worked, ...rota]) {
      const key = monthOf(date);
      const monday = weekStartOf(date);
      if (
        monday === week ||
        !date.startsWith(year + "-") ||
        finished(key) ||
        date < run.countFrom ||
        (run.ending && date > run.ending)
      )
        continue;
      const entry = planned.get(key) ?? { minutes: 0, weeks: new Set<string>() };
      entry.minutes += minutes;
      entry.weeks.add(monday);
      planned.set(key, entry);
    }
    for (const [key, { minutes, weeks }] of planned) {
      const { start, end } = periodOf(key);
      const covered = [...weeks].sort().flatMap((monday) =>
        contractParts(terms, personId, {
          start: latest(start, monday, run.countFrom),
          end: earliest(end, addDay(monday, 7)),
        }),
      );
      if (!covered.length || !hasAllowance(covered.at(-1)!.rules, country)) continue;
      const asked = contractHours({
        parts: covered,
        country,
        leave: person.leave,
        publicHolidays: venue.publicHolidays,
      });
      used += Math.max(0, minutes - asked.minutes);
    }
    left[personId] = Math.max(0, allowanceMinutes - used);
  }
  if (Object.keys(left).length) data.weekAllowanceMinutes = { [week]: left };
  return data;
}
