import { hoursInYear, type PayRules } from "./work-cost.js";
import type { RulesOn } from "./work-rules.js";
import type { CountryWorkRules } from "@waitron/country";
import { calendarDays, countDays, earliest, unroundedMinutes } from "./contract-hours.js";
import type { ContractPart, LeaveDay } from "./contract-hours.js";
import { difference, lastDay } from "./hours-owed.js";
import type { MonthPart, MonthlyExtras, OwedMonth } from "./hours-owed.js";

/** A partial month contributes the fraction of its calendar days under contract. */
export function monthsInYear(year: number, from: string, before: string | null) {
  const offset = (day: string) => {
    if (day < year + "-01-01") return 0;
    if (day >= year + 1 + "-01-01") return 12;
    const days = Number(lastDay(day.slice(0, 7)).slice(8));
    return Number(day.slice(5, 7)) - 1 + (Number(day.slice(8)) - 1) / days;
  };
  return (before === null ? 12 : offset(before)) - offset(from);
}

export function partTimeMonths(
  country: CountryWorkRules,
  minutesByMonth: ReadonlyMap<string, number>,
) {
  if (country.partTimeFullTimePeriod !== "month") return [];
  return [...minutesByMonth]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, minutes]) => {
      const days = Number(lastDay(month).slice(8));
      const fullTimeMinutes = Math.round(
        unroundedMinutes(country.fullTimeWeekMinutes, days, 0, country),
      );
      return { month, minutes, fullTimeMinutes };
    });
}

export function fullTimeMonths<T extends { minutes: number; fullTimeMinutes: number }>(
  months: T[],
) {
  return months.filter(({ minutes, fullTimeMinutes }) => minutes >= fullTimeMinutes);
}

export function profileAllowance(
  fullTime: boolean,
  { allowanceEnabled, extraHours, yearToleranceBasisPoints }: CountryWorkRules["noProfile"],
  country: CountryWorkRules,
) {
  const scope = country.allowanceDefault;
  const byDefault =
    (fullTime ? scope.fullTime : scope.partTime) && (extraHours.kind !== "paid" || scope.paid);
  const canEnable = byDefault || (fullTime && extraHours.kind !== "paid");
  return {
    byDefault,
    canEnable,
    enabled: canEnable && yearToleranceBasisPoints !== null && (allowanceEnabled ?? byDefault),
  };
}

export function hasAllowance(rules: RulesOn, country: CountryWorkRules) {
  const figures = rules.figures ?? country.noProfile;
  return (
    profileAllowance(rules.fullTime, figures, country).enabled ||
    (figures.yearToleranceBasisPoints !== null &&
      figures.allowanceEnabled === true &&
      rules.source("allowanceEnabled").kind === "person")
  );
}

export function yearLimits(
  rules: RulesOn,
  country: CountryWorkRules,
  contractMonths = 12,
  allowanceMonths = contractMonths,
) {
  return limits(rules, country, hasAllowance(rules, country), contractMonths, allowanceMonths);
}

export function profileYearLimits(rules: PayRules, country: CountryWorkRules) {
  const allowance = profileAllowance(rules.fullTime, rules.figures ?? country.noProfile, country);
  return { ...allowance, ...limits(rules, country, allowance.enabled, 12, 12) };
}

function limits(
  rules: PayRules,
  country: CountryWorkRules,
  enabled: boolean,
  contractMonths: number,
  allowanceMonths: number,
) {
  const { yearToleranceBasisPoints } = rules.figures ?? country.noProfile;
  const minutes = hoursInYear(rules, country);
  if (minutes === null || yearToleranceBasisPoints === null)
    return { allowanceMinutes: 0, shortfallMinutes: null };
  const share = (months: number) => {
    const hours = (minutes * yearToleranceBasisPoints * months) / (600_000 * 12);
    // A fractional month can put an exact hour just below its boundary.
    return Math.floor(Number(hours.toPrecision(14))) * 60;
  };
  return {
    allowanceMinutes: enabled ? share(allowanceMonths) : 0,
    shortfallMinutes: share(contractMonths),
  };
}

export interface PaidYear {
  profile?: string;
  custom?: boolean;
  year: number;
  minutes: number;
  limitMinutes: number;
}

export interface YearHours {
  /** The year on screen when the open payroll belongs to another year. */
  paid?: PaidYear;
  /** The day the year starts on when it leaves out an earlier part whose hours nobody typed. */
  since: string | null;
  workedMinutes: number;
  rotaMinutes: number;
  withoutHoursMinutes: number;
  withoutHoursRotaMinutes: number;
  rotaUntil: string | null;
  /** Of the whole year, whichever month is on screen. */
  contractMinutes: number;
  /** To the end of the month on screen: the three figures below added up. */
  differenceMinutes: number;
  beforeMinutes: number | null;
  closedMinutes: number;
  openMonths: readonly { month: string; minutes: number }[];
  yearClosed: { month: string; minutes: number } | null;
  yearOpenMonths: YearHours["openMonths"];
  toleranceBasisPoints: number | null;
  holidayBalanceKnown: boolean;
  contractHolidayDays: number;
  holidayDays: number;
  /** Of the contract's hours, those that holiday still to take will take off. */
  holidayLeftMinutes: number;
  allowanceMinutes?: number;
  /** `null` when the rule is off. */
  mostMinutes: number | null;
  past: boolean;
}
/** In days, for one unbroken run of contracts. */
export interface HolidayYear {
  year: number;
  forYear: number;
  taken: number;
  booked: number;
  payroll: number;
  corrected: number;
  /** Everything, earlier years included. Below 0 when more was taken than there was. */
  left: number;
  /** What is still left of them, oldest year first. */
  earlier: readonly { year: number; days: number }[];
  /** The year whose days left are not known. When it is this one, `left` may be too high. */
  unknown: number | null;
  by: string;
}

export const sum = <T>(items: readonly T[], amount: (item: T) => number) =>
  items.reduce((total, item) => total + amount(item), 0);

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
  contractMonths: number;
  extraWorked?: MonthlyExtras;
  allowanceMonths?: number;
  year: number;
  /** The month on screen, "2026-12". */
  until: string;
  rotaUntil: string | null;
  /** `null` without an earlier part of this year. */
  before: { workedMinutes: number | null; contractMinutes: number } | null;
  countFrom: string;
  /** Of this year, up to the month under way. */
  months: readonly OwedMonth[];
  /** The rest of the year under contract. */
  later: readonly MonthPart[];
  holidays: HolidayYear;
  countedHolidayDays: number;
  rules: RulesOn | null;
  country: CountryWorkRules;
}): YearHours {
  const { year, until, countFrom, months, later, holidays, rules, country } = input;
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
  const withoutHours = parts.filter((part) => part.minutesPerWeek === 0);
  const contractMinutes =
    earlier.contractMinutes + sum([...parts, ...later], (part) => part.contractMinutes);
  const yearOpenMonths = months
    .filter(({ closedAt }) => closedAt === null)
    .map(({ month, parts }) => ({ month, minutes: sum(parts, difference) }));
  const open = yearOpenMonths.at(-1);
  const openMonths = yearOpenMonths.filter(({ month }) => month <= until);
  const closed = months.filter(({ closedAt }) => closedAt !== null);
  const last = closed.at(-1);
  const balance = (month: OwedMonth) => sum(month.parts, difference);
  const closedMinutes = sum(
    closed.filter(({ month }) => month <= until),
    balance,
  );
  const differenceMinutes =
    (beforeMinutes ?? 0) + closedMinutes + sum(openMonths, ({ minutes }) => minutes);

  const eligibleMinutes =
    (beforeMinutes ?? 0) +
    sum(months, ({ month, parts }) => {
      if (month > until) return 0;
      const eligible = parts.filter((part) => part.allowanceMinutes !== 0);
      if (!eligible.length) return 0;
      const extras = input.extraWorked?.get(month);
      return extras?.projected ?? extras?.counted ?? Math.max(0, sum(eligible, difference));
    });

  const holidayDays = Math.max(0, holidays.left);
  const minutesPerWeek = (parts.at(-1) ?? later[0])?.minutesPerWeek ?? 0;
  const toleranceBasisPoints = (rules?.figures ?? country.noProfile).yearToleranceBasisPoints;
  const limits = rules && yearLimits(rules, country, input.contractMonths, input.allowanceMonths);
  const mostMinutes = limits && limits.shortfallMinutes;
  return {
    since: before !== null && typedMinutes === null ? countFrom : null,
    workedMinutes: earlier.workedMinutes + sum(parts, (part) => part.workedMinutes),
    rotaUntil: open && input.rotaUntil ? earliest(input.rotaUntil, lastDay(open.month)) : null,
    rotaMinutes: sum(parts, (part) => part.rotaMinutes),
    withoutHoursMinutes: sum(withoutHours, (part) => part.workedMinutes),
    withoutHoursRotaMinutes: sum(withoutHours, (part) => part.rotaMinutes),
    contractMinutes,
    differenceMinutes,
    beforeMinutes,
    closedMinutes,
    openMonths,
    yearClosed: last ? { month: last.month, minutes: sum(closed, balance) } : null,
    yearOpenMonths,
    toleranceBasisPoints,
    holidayBalanceKnown: holidays.unknown === null,
    contractHolidayDays:
      before !== null && typedMinutes === null
        ? input.countedHolidayDays
        : holidays.taken + holidays.booked,
    holidayDays,
    holidayLeftMinutes: Math.round(unroundedMinutes(minutesPerWeek, holidayDays, 0, input.country)),
    allowanceMinutes: limits?.allowanceMinutes,
    mostMinutes,
    past:
      mostMinutes !== null &&
      (-differenceMinutes > mostMinutes ||
        (!!limits?.allowanceMinutes && eligibleMinutes > limits.allowanceMinutes)),
  };
}

export function holidayYear(input: {
  year: number;
  today: string;
  /**
   * Of the year, each with its rules. Cut them where the profile's rules change as well: a part has
   * only the rules of its last day, and would give the whole of its time those days of holiday.
   */
  parts: readonly ContractPart[];
  /** Approved days of holiday. */
  holidays: readonly string[];
  publicHolidays: readonly string[];
  /**
   * Holiday taken before Waitron, `null` without an earlier part of this year. `until` is the day
   * before counting starts, and `days` is `null` when the field was left empty.
   */
  before: { until: string; days: number | null } | null;
  /**
   * Each earlier year's own days still left, oldest first: the `earlier` that the last year
   * returned, then that year with its `left` less the sum of its `earlier`. A year whose days are
   * not known is passed as `{ year, days: null }` in every later year.
   */
  earlier: readonly { year: number; days: number | null }[];
  payroll: number;
  /** `null` when no correction of this year counts; any number, 0 too, makes its days known. */
  corrected: number | null;
  country: CountryWorkRules;
}): HolidayYear {
  const { year, today, parts, publicHolidays, before, country } = input;
  const { payroll } = input;
  const corrected = input.corrected ?? 0;
  const ofYear = sum(
    parts,
    (part) => calendarDays(part) * (part.rules.figures ?? country.noProfile).holidayDays,
  );
  const daysInYear = calendarDays({ from: `${year}-01-01`, before: `${year + 1}-01-01` });
  const forYear = Math.round(ofYear / daysInYear);

  const count = (isCounted: (date: string) => boolean) => {
    const dates = input.holidays.filter(isCounted);
    const leave = dates.map((date): LeaveDay => ({ date, kind: "holiday" }));
    return sum(
      parts,
      (part) => countDays(part, leave, publicHolidays, country).leave.get("holiday") ?? 0,
    );
  };
  const isBefore = (date: string) => before !== null && date <= before.until;
  const takenBefore = before?.days ?? count(isBefore);
  const isUnknown =
    input.corrected === null && before !== null && before.days === null && takenBefore === 0;
  const taken = takenBefore + count((date) => !isBefore(date) && date <= today);
  const booked = count((date) => !isBefore(date) && date > today);

  const ofItsOwn = forYear + corrected;
  let used = taken + booked + payroll;
  let left = ofItsOwn - used;
  // Days missing from the year's own come off the earlier ones too, or `earlier` could exceed `left`.
  used += Math.max(0, -ofItsOwn);
  const earlier: { year: number; days: number }[] = [];
  for (const { year, days } of input.earlier) {
    const available = Math.max(0, days ?? 0);
    const usedHere = Math.min(available, used);
    used -= usedHere;
    left += available;
    if (available > usedHere) earlier.push({ year, days: available - usedHere });
  }
  const unknown = input.earlier.find(({ days }) => days === null)?.year;
  return {
    year,
    forYear,
    taken,
    booked,
    payroll,
    corrected,
    left,
    earlier,
    unknown: unknown ?? (isUnknown ? year : null),
    by: `${year}-12-31`,
  };
}
