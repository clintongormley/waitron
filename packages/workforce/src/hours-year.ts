import type { CountryWorkRules } from "@waitron/country";
import { calendarDays, countDays, unroundedMinutes } from "./contract-hours.js";
import type { ContractPart, LeaveDay } from "./contract-hours.js";
import type { MonthPart, OwedMonth } from "./hours-owed.js";

export interface YearHours {
  /** The day the year starts on when it leaves out an earlier part whose hours nobody typed. */
  since: string | null;
  workedMinutes: number;
  rotaMinutes: number;
  /** Of the whole year, whichever month is on screen. */
  contractMinutes: number;
  /** To the end of the month on screen: the three figures below added up. */
  differenceMinutes: number;
  beforeMinutes: number | null;
  closedMinutes: number;
  openMonths: readonly { month: string; minutes: number }[];
  holidayDays: number;
  /** Of the contract's hours, those that holiday still to take will take off. */
  holidayLeftMinutes: number;
  /** `null` when the rule is off. */
  mostMinutes: number | null;
  past: boolean;
}
/** In days, for one unbroken run of contracts. */
export interface HolidayYear {
  year: number;
  forYear: number;
  carriedIn: number;
  taken: number;
  booked: number;
  carriedOut: number;
  payroll: number;
  corrected: number;
  /** Below 0 when more was taken than there was. */
  left: number;
  by: string;
}

const sum = <T>(items: readonly T[], amount: (item: T) => number) =>
  items.reduce((total, item) => total + amount(item), 0);
const difference = (part: MonthPart) =>
  part.minutesPerWeek === 0 ? 0 : part.workedMinutes + part.rotaMinutes - part.contractMinutes;

/** What the contract asked for from the start of the year until counting starts, rounded once. */
export function earlierPart(input: {
  parts: readonly ContractPart[];
  publicHolidays: readonly string[];
  country: CountryWorkRules;
  leave: readonly LeaveDay[];
  /** As typed; `null` counts the holidays in `leave` instead. */
  holidayDays: number | null;
}): number {
  const { parts, publicHolidays, country, holidayDays } = input;
  const leave =
    holidayDays === null ? input.leave : input.leave.filter(({ kind }) => kind !== "holiday");
  const allDays = sum(parts, calendarDays);
  const minutes = sum(parts, (part) => {
    const counted = countDays(part, leave, publicHolidays, country);
    // Nobody typed the dates, so each part takes its share by length.
    const typed = ((holidayDays ?? 0) * calendarDays(part)) / allDays;
    const days = counted.days - sum([...counted.leave.values()], (count) => count) - typed;
    return unroundedMinutes(part.minutesPerWeek, days, counted.publicHolidayDays, country);
  });
  return Math.max(0, Math.round(minutes));
}

export function yearHours(input: {
  year: number;
  /** The month on screen, "2026-12". */
  until: string;
  /** `null` without an earlier part of this year. */
  before: { workedMinutes: number | null; contractMinutes: number } | null;
  countFrom: string;
  /** Of this year, up to the month under way. */
  months: readonly OwedMonth[];
  /** The rest of the year under contract. */
  later: readonly MonthPart[];
  holidays: HolidayYear;
  toleranceBasisPoints: number | null;
  country: CountryWorkRules;
}): YearHours {
  const { year, until, countFrom, months, later, holidays, toleranceBasisPoints } = input;
  const isPartYear = countFrom.startsWith(`${year}-`) && countFrom !== `${year}-01-01`;
  const before = isPartYear ? input.before : null;
  const typedMinutes = before?.workedMinutes ?? null;
  const earlier = {
    workedMinutes: typedMinutes ?? 0,
    contractMinutes: before === null || typedMinutes === null ? 0 : before.contractMinutes,
  };
  const beforeMinutes =
    typedMinutes === null ? null : earlier.workedMinutes - earlier.contractMinutes;

  const parts = months.flatMap((month) => month.parts);
  const contractMinutes =
    earlier.contractMinutes + sum([...parts, ...later], (part) => part.contractMinutes);
  const shown = months.filter(({ month }) => month <= until);
  const openMonths = shown
    .filter(({ closedAt }) => closedAt === null)
    .map(({ month, parts }) => ({ month, minutes: sum(parts, difference) }));
  const closedMinutes = sum(
    shown.filter(({ closedAt }) => closedAt !== null),
    (month) => sum(month.parts, difference),
  );
  const differenceMinutes =
    (beforeMinutes ?? 0) + closedMinutes + sum(openMonths, ({ minutes }) => minutes);

  const holidayDays = Math.max(0, holidays.left);
  const minutesPerWeek = (parts.at(-1) ?? later[0])?.minutesPerWeek ?? 0;
  const mostMinutes =
    toleranceBasisPoints === null
      ? null
      : Math.round((contractMinutes * toleranceBasisPoints) / 10_000);
  return {
    since: before !== null && typedMinutes === null ? countFrom : null,
    workedMinutes: earlier.workedMinutes + sum(parts, (part) => part.workedMinutes),
    rotaMinutes: sum(parts, (part) => part.rotaMinutes),
    contractMinutes,
    differenceMinutes,
    beforeMinutes,
    closedMinutes,
    openMonths,
    holidayDays,
    holidayLeftMinutes: Math.round(unroundedMinutes(minutesPerWeek, holidayDays, 0, input.country)),
    mostMinutes,
    past: mostMinutes !== null && Math.abs(differenceMinutes) > mostMinutes,
  };
}

export function holidayYear(input: {
  year: number;
  today: string;
  /** Of the year, each with its rules. */
  parts: readonly ContractPart[];
  /** Approved days of holiday. */
  holidays: readonly string[];
  publicHolidays: readonly string[];
  /** Holiday taken before Waitron; `until` is the day before counting starts. */
  before: { until: string; days: number } | null;
  carriedIn: number;
  carriedOut: number;
  payroll: number;
  corrected: number;
  country: CountryWorkRules;
}): HolidayYear {
  const { year, today, parts, publicHolidays, before, country } = input;
  const { carriedIn, carriedOut, payroll, corrected } = input;
  const ofYear = sum(
    parts,
    (part) => calendarDays(part) * (part.rules.figures ?? country.noProfile).holidayDays,
  );
  const daysInYear = calendarDays({ from: `${year}-01-01`, before: `${year + 1}-01-01` });
  const forYear = Math.round(ofYear / daysInYear);

  const recorded = input.holidays.filter((date) => before === null || date > before.until);
  const count = (dates: readonly string[]) => {
    const leave = dates.map((date): LeaveDay => ({ date, kind: "holiday" }));
    return sum(
      parts,
      (part) => countDays(part, leave, publicHolidays, country).leave.get("holiday") ?? 0,
    );
  };
  const taken = (before?.days ?? 0) + count(recorded.filter((date) => date <= today));
  const booked = count(recorded.filter((date) => date > today));
  return {
    year,
    forYear,
    carriedIn,
    taken,
    booked,
    carriedOut,
    payroll,
    corrected,
    left: forYear + carriedIn - taken - booked - carriedOut - payroll + corrected,
    by: `${year}-12-31`,
  };
}
