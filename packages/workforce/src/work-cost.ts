import type { CountryWorkRules } from "@waitron/country";
import { unroundedMinutes } from "./contract-hours.js";
import type { RulesOn } from "./work-rules.js";

/** Money is in cents. */
export interface PayTerms {
  unit: "hour" | "month" | "year";
  amountCents: number;
  /** 12 to 16 with "month", null otherwise. */
  paymentsPerYear: number | null;
  /** null: an ordinary hour. */
  extraHourCents: number | null;
  /** null: the venue's. 0 is a real 0. */
  socialSecurityBasisPoints: number | null;
}
export type PayRules = Pick<RulesOn, "minutesPerWeek" | "fullTime" | "figures">;

export type CostLine =
  /** `hourCents` null: more than one wage. */
  | { kind: "normal"; minutes: number; hourCents: number | null; cents: number }
  | { kind: "holidays"; cents: number }
  | { kind: "social_security"; basisPoints: number | null; cents: number };
export interface HourCost {
  totalCents: number;
  lines: readonly CostLine[];
}

/** Half up. The first rounding undoes binary error: 1.005 × 100 is 100.49999999999999. */
export function roundCents(value: number): number {
  return Math.round(Number(value.toPrecision(14)));
}

/** In minutes, unrounded; null when there are no hours to divide a year's pay by. */
export function hoursInYear(rules: PayRules, country: CountryWorkRules): number | null {
  const { leave, publicHolidays, fullTimeWeekMinutes, noProfile } = country;
  const { figures, minutesPerWeek, fullTime } = rules;
  if (minutesPerWeek === 0) return null;
  const agreed = figures?.fullTimeYearMinutes ?? null;
  let minutes: number;
  if (agreed === null) {
    const days = leave.yearDays - (figures ?? noProfile).holidayDays;
    minutes = unroundedMinutes(minutesPerWeek, days, publicHolidays.perYear, country);
  } else {
    minutes = fullTime ? agreed : agreed * (minutesPerWeek / fullTimeWeekMinutes);
  }
  return Number.isFinite(minutes) && minutes > 0 ? minutes : null;
}

function paidHours({ minutesPerWeek }: PayRules, country: CountryWorkRules): number | null {
  return minutesPerWeek === 0
    ? null
    : unroundedMinutes(minutesPerWeek, country.leave.yearDays, 0, country) / 60;
}

/** Unrounded, as every amount from here down to `hourCost`. */
export function yearPay(pay: PayTerms, rules: PayRules, country: CountryWorkRules): number | null {
  if (pay.unit === "year") return pay.amountCents;
  const times = pay.unit === "month" ? pay.paymentsPerYear : paidHours(rules, country);
  return times === null ? null : pay.amountCents * times;
}

export function hourlyWage(
  pay: PayTerms,
  rules: PayRules,
  country: CountryWorkRules,
): number | null {
  if (pay.unit === "hour") return pay.amountCents;
  const year = yearPay(pay, rules, country);
  const hours = paidHours(rules, country);
  return year === null || hours === null ? null : year / hours;
}

export function ordinaryHour(
  pay: PayTerms,
  rules: PayRules,
  country: CountryWorkRules,
): number | null {
  const priced =
    pay.unit === "hour" && rules.minutesPerWeek === 0
      ? { ...rules, minutesPerWeek: country.fullTimeWeekMinutes }
      : rules;
  const year = yearPay(pay, priced, country);
  const minutes = hoursInYear(priced, country);
  return year === null || minutes === null ? null : year / (minutes / 60);
}

export function extraHour(
  pay: PayTerms,
  rules: PayRules,
  country: CountryWorkRules,
): number | null {
  return pay.extraHourCents ?? ordinaryHour(pay, rules, country);
}

export function holidayDayPay(
  pay: PayTerms,
  rules: PayRules,
  country: CountryWorkRules,
): number | null {
  const year = yearPay(pay, rules, country);
  return year === null ? null : year / country.leave.yearDays;
}

/** What one hour of work costs; null when it cannot be worked out. */
export function hourCost(
  pay: PayTerms,
  rules: PayRules,
  country: CountryWorkRules,
  venueSocialSecurityBasisPoints: number,
): HourCost | null {
  const wage = hourlyWage(pay, rules, country);
  const hour = ordinaryHour(pay, rules, country);
  if (wage === null || hour === null) return null;
  const basisPoints = pay.socialSecurityBasisPoints ?? venueSocialSecurityBasisPoints;
  const social = (hour * basisPoints) / 10_000;
  const parts: CostLine[] = [
    { kind: "normal", minutes: 60, hourCents: roundCents(wage), cents: wage },
    { kind: "holidays", cents: hour - wage },
    { kind: "social_security", basisPoints, cents: social },
  ];
  const lines = parts.map((line) => ({ ...line, cents: roundCents(line.cents) }));
  const totalCents = roundCents(hour + social);
  const last = lines.reduce((found, line) => (line.cents === 0 ? found : line));
  last.cents += totalCents - lines.reduce((sum, line) => sum + line.cents, 0);
  return { totalCents, lines: lines.filter((line) => line.cents !== 0) };
}
