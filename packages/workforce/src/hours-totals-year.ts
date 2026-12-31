import { addDay } from "@waitron/shared";
import { contractParts, earliest, latest } from "./contract-hours.js";
import type { ContractPart } from "./contract-hours.js";
import type { OwedMonth } from "./hours-owed.js";
import type { CountedRun, Person, RunMonth, Venue } from "./hours-totals.js";
import { earlierPart, holidayYear, sum, yearHours } from "./hours-year.js";
import type { RunTotals } from "./hours-totals-types.js";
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

export function runYear(
  { data, country, publicHolidays, today, rotaUntil }: Venue,
  { personId, leave }: Person,
  run: CountedRun,
  input: {
    /** The month on screen. */
    asked: string;
    /** From the month counting starts to the month under way. */
    counted: readonly OwedMonth[];
    /** Those and the whole of the year of `asked`. */
    months: readonly RunMonth[];
    toleranceOn: (day: string) => number | null;
  },
): Pick<RunTotals, "year" | "holidays" | "holidayCorrectionDays"> {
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
    for (let year = Math.min(first, last); ; year++) {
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

  const { asked, counted, months, toleranceOn } = input;
  const year = yearOf(asked);
  const isOfYear = ({ month }: OwedMonth) => yearOf(month) === year;
  return {
    holidayCorrectionDays,
    year: yearHours({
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
      toleranceBasisPoints: toleranceOn(latest(january(year), earliest(today, `${year}-12-31`))),
      country,
    }),
    holidays: {
      ...result,
      ...(correctionChanges.length ? { correctionChanges } : {}),
      cameIn: lines((year) => daysOf(stood, year)),
      correctedSince: lines((year) => daysOf(brought, year) - daysOf(stood, year)),
    },
  };
}
