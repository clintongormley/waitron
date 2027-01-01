import { addDay } from "@waitron/shared";
import { countDays, contractParts, earliest, latest } from "./contract-hours.js";
import type { ContractPart, LeaveDay } from "./contract-hours.js";
import type { MonthlyExtras, OwedMonth } from "./hours-owed.js";
import type { CountedRun, Person, RunMonth, Venue } from "./hours-totals.js";
import { earlierPart, holidayYear, monthsInYear, sum, yearHours } from "./hours-year.js";
import type { RunTotals } from "./hours-totals-types.js";
import type { RulesOn } from "./work-rules.js";
import type { Period } from "./projection.js";

const yearOf = (day: string) => Number(day.slice(0, 4));
const january = (year: number) => `${year}-01-01`;

/** `day`, or the day of the run, or of the contract, nearest to it. */
export const dayInRun = (
  { startsOn, ending }: Pick<CountedRun, "startsOn" | "ending">,
  day: string,
) => latest(startsOn, earliest(day, ending ?? day));

// A part has only one set of figures, so cut where any profile's change.
export function yearParts(
  data: Venue["data"],
  personId: string,
  { start, end }: Period,
): ContractPart[] {
  const changes = data.profiles.flatMap(({ versions }) => versions.map((row) => row.startsOn));
  const inside = changes.filter((day) => start < day && day < end).sort();
  return [...new Set([...inside, end])].flatMap((end, index, ends) =>
    contractParts(data, personId, { start: ends[index - 1] ?? start, end }),
  );
}

export function holidayCalculation(
  { data, country, publicHolidays, today }: Venue,
  { personId, leave }: { personId: string; leave: readonly LeaveDay[] },
  run: CountedRun,
  forecast = false,
) {
  const { contracts, countFrom, before } = run;
  const partsIn = (period: Period) => yearParts({ ...data, contracts }, personId, period);
  const opening =
    before?.countFrom && (before.workedMinutes !== null || before.holidayDays !== null)
      ? latest(before.countFrom, run.startsOn)
      : countFrom;
  const first = yearOf(opening);
  const until = first === yearOf(countFrom) ? countFrom : opening;
  const earlier = partsIn({ start: january(first), end: until });
  const holidayDays = before?.holidayDays ?? null;
  const taken = leave.flatMap(({ date, kind }) => (kind === "holiday" ? date : []));
  const ofHolidays = run.corrections.filter(({ side }) => side === "holidays");

  /** With the days each earlier year brought to `last`: `null` where they are not known. */
  const holidaysOf = (last: number, corrected = ofHolidays, isAlwaysKnown = false) => {
    const holidayCorrectionDays: Record<number, number> = {};
    let brought: { year: number; days: number | null }[] = [];
    // Future years assume no carry until the year closes, even if today's balance cannot fit.
    const start = forecast && last > yearOf(today) ? last : Math.min(first, last);
    for (let year = start; ; year++) {
      const own = corrected.filter((row) => row.holidayYear === year);
      const result = holidayYear({
        year,
        today,
        parts: year < first ? [] : partsIn({ start: january(year), end: january(year + 1) }),
        holidays: taken,
        publicHolidays,
        before:
          year === first && earlier.length > 0
            ? { until: addDay(until, -1), days: holidayDays }
            : null,
        earlier: brought,
        payroll: sum(run.payroll, (row) =>
          row.holidayYear === year && row.removedAt === null ? row.days! : 0,
        ),
        corrected: own.length > 0 ? sum(own, (row) => row.toAmount - row.fromAmount) : null,
        country,
      });
      const ownDays = result.left - sum(result.earlier, ({ days }) => days);
      if (year === last) {
        holidayCorrectionDays[year] = ownDays;
        // Only unused days can be taken away. A deficit still has to be made good in its own year.
        for (const row of result.earlier) holidayCorrectionDays[row.year] = row.days;
        return { result, brought, holidayCorrectionDays };
      }
      const isKnown = isAlwaysKnown || result.unknown !== year;
      holidayCorrectionDays[year] = isKnown ? Math.min(0, ownDays) : ownDays;
      brought = [
        ...brought.filter(({ days }) => days === null),
        ...result.earlier,
        { year, days: isKnown ? ownDays : null },
      ];
    }
  };

  const byYear = (dates: Person["leave"]) => {
    return [...new Set(dates.map(({ date }) => yearOf(date)))].map((year) => {
      const part = dates.filter(({ date }) => yearOf(date) === year);
      const from = part[0]!.date;
      const through = part.at(-1)!.date;
      const days = sum(
        partsIn({ start: from, end: addDay(through, 1) }),
        (contract) => countDays(contract, part, publicHolidays, country).leave.get("holiday") ?? 0,
      );
      return { from, through, days };
    });
  };
  return { holidaysOf, ofHolidays, earlier, holidayDays, first, until, byYear };
}

export interface HolidayChange {
  absenceId: string;
  startsOn: string;
  endsOn: string;
  lastDay: string | null;
}

export function previewHoliday(venue: Venue, people: Person[], change: HolidayChange) {
  return people.flatMap((person) => {
    const released = new Set(
      person.leave.filter(
        (day) =>
          day.absenceId === change.absenceId &&
          (change.lastDay === null || day.date > change.lastDay),
      ),
    );
    if (!released.size) return [];
    const remaining = person.leave.filter((day) => !released.has(day));
    return person.runs.flatMap((run) => {
      const dates = [...released].filter(({ date }) => dayInRun(run, date) === date);
      if (!dates.length) return [];
      const before = holidayCalculation(venue, person, run);
      const after = holidayCalculation(venue, { ...person, leave: remaining }, run);
      return before.byYear(dates).map((part) => {
        const year = yearOf(part.from);
        const start = before.holidaysOf(year).result;
        const end = after.holidaysOf(year).result;
        return {
          year,
          ...part,
          days: start.taken + start.booked - end.taken - end.booked,
          before: start.unknown === year ? null : start.left,
          after: end.unknown === year ? null : end.left,
        };
      });
    });
  });
}

export function runYear(
  venue: Venue,
  person: Person,
  run: CountedRun,
  input: {
    /** The month on screen. */
    asked: string;
    extraWorked: MonthlyExtras;
    allowanceMonths: number;
    /** From the month counting starts to the month under way. */
    counted: readonly OwedMonth[];
    /** Those and the whole of the year of `asked`. */
    months: readonly RunMonth[];
    rulesAt: (day: string) => RulesOn | null;
  },
): Pick<RunTotals, "year" | "holidays" | "holidayCorrectionDays"> {
  const { country, publicHolidays, today, rotaUntil } = venue;
  const { leave } = person;
  const { countFrom, before } = run;
  const { holidaysOf, ofHolidays, earlier, holidayDays, first, until, byYear } = holidayCalculation(
    venue,
    person,
    run,
  );
  const bookings = venue.bookings?.flatMap((booking) => {
    const dates = leave.filter(
      ({ absenceId, date }) =>
        absenceId === booking.absenceId &&
        date > today &&
        date >= countFrom &&
        dayInRun(run, date) === date,
    );
    return byYear(dates).map((part) => ({ ...booking, ...part }));
  });
  const shown = yearOf(dayInRun(run, today));
  const { result, brought, holidayCorrectionDays } = holidaysOf(shown);
  const early = ofHolidays.filter((row) => row.on < january(shown));
  // One of the corrections since can be what made the first year known.
  const { brought: stood } =
    early.length === ofHolidays.length
      ? { brought }
      : holidaysOf(shown, early, result.unknown === null);
  const daysOf = (list: typeof brought, year: number) =>
    Math.max(0, list.find((row) => row.year === year)?.days ?? 0);
  const years = [...new Set([...stood, ...brought].map(({ year }) => year))].sort();
  const lines = (days: (year: number) => number) =>
    years.map((year) => ({ year, days: days(year) })).filter((line) => line.days !== 0);

  // An earlier deficit can absorb part of an increase. Attribute only the change in
  // days brought forward, in the order the corrections were made.
  const recent = ofHolidays.filter((row) => row.on >= january(shown));
  const carried = (rows: typeof brought) => sum(rows, (row) => Math.max(0, row.days ?? 0));
  let previous = carried(stood);
  const correctionChanges = recent.map(({ id, holidayYear, toAmount, fromAmount }, i) => {
    if (holidayYear === shown) return { id, days: toAmount - fromAmount };
    const next = carried(
      i === recent.length - 1
        ? brought
        : holidaysOf(shown, early.concat(recent.slice(0, i + 1)), result.unknown === null).brought,
    );
    const days = next - previous;
    previous = next;
    return { id, days };
  });

  const { asked, counted, months, rulesAt } = input;
  const year = yearOf(asked);
  const isOfYear = ({ month }: OwedMonth) => yearOf(month) === year;
  return {
    holidayCorrectionDays,
    year: yearHours({
      extraWorked: input.extraWorked,
      allowanceMonths: input.allowanceMonths,
      contractMonths: monthsInYear(year, run.startsOn, run.ending && addDay(run.ending, 1)),
      year,
      until: asked,
      rotaUntil,
      before:
        year === first && earlier.length > 0
          ? {
              workedMinutes: before?.workedMinutes ?? null,
              contractMinutes: earlierPart({
                parts: earlier,
                publicHolidays,
                country,
                leave,
                holidayDays,
              }),
            }
          : year === yearOf(countFrom) && year > first
            ? { workedMinutes: null, contractMinutes: 0 }
            : null,
      countFrom: year === first ? until : countFrom,
      months: counted.filter(isOfYear),
      later: months
        .filter((month) => isOfYear(month) && !counted.includes(month))
        .flatMap(({ parts }) => parts),
      countedHolidayDays: sum(months.filter(isOfYear), ({ hours }) =>
        sum(hours.parts, ({ leave }) => leave.find(({ kind }) => kind === "holiday")?.days ?? 0),
      ),
      holidays: year === shown ? result : holidaysOf(year).result,
      rules: rulesAt(latest(january(year), earliest(today, `${year}-12-31`))),
      country,
    }),
    holidays: {
      ...result,
      ...(bookings && { bookings }),
      ...(correctionChanges.length ? { correctionChanges } : {}),
      cameIn: lines((year) => daysOf(stood, year)),
      correctedSince: lines((year) => daysOf(brought, year) - daysOf(stood, year)),
    },
  };
}

export type HolidayBalance = { contract?: Pick<CountedRun, "startsOn" | "ending"> } & (
  | { year: number; left: number; allowance?: number; carried?: { year: number; days: number }[] }
  | { year: number; unknown: number; countFrom: string; left?: number }
);

export function holidayBalances(
  venue: Venue,
  person: Person,
  request: { startsOn: string; endsOn: string },
): HolidayBalance[] {
  const balances: HolidayBalance[] = [];
  for (const run of [...person.runs].sort((a, b) => a.startsOn.localeCompare(b.startsOn))) {
    const start = latest(request.startsOn, run.startsOn);
    const end = earliest(request.endsOn, run.ending ?? request.endsOn);
    if (start > end) continue;
    const leave: LeaveDay[] = [...person.leave];
    for (let date = start; date <= end; date = addDay(date, 1)) {
      leave.push({ date, kind: "holiday" });
    }
    const { holidaysOf } = holidayCalculation(venue, { ...person, leave }, run);
    for (let year = yearOf(start); year <= yearOf(end); year++) {
      const { result, brought } = holidaysOf(year);
      const { left, forYear, corrected } = result;
      const unknown = year < yearOf(run.countFrom) ? year : result.unknown;
      if (unknown !== null) {
        balances.push({
          year,
          unknown,
          countFrom: run.countFrom,
          ...(unknown < year && left >= 0 ? { left } : {}),
        });
      } else if (left >= 0) balances.push({ year, left });
      else {
        const carried = brought.flatMap(({ year, days }) =>
          days !== null && days > 0 ? [{ year, days }] : [],
        );
        balances.push({
          year,
          left,
          allowance: forYear + corrected + sum(carried, (row) => row.days),
          carried,
        });
      }
      balances.at(-1)!.contract = { startsOn: run.startsOn, ending: run.ending };
    }
  }
  balances.forEach((balance, i) => {
    if (balances[i - 1]?.year !== balance.year && balances[i + 1]?.year !== balance.year)
      delete balance.contract;
  });
  return balances;
}
