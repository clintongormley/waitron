export type DaysOffPattern = "two_together" | "day_and_half" | "two_days" | "day_and_half_day";
export interface RuleFigures {
  maxDayMinutes: number | null;
  maxWeekMinutes: number | null;
  maxExtraWeekMinutes: number | null;
  fullTimeYearMinutes: number | null;
  minRestMinutes: number | null;
  daysOff: DaysOffPattern | null;
  maxDaysInRow: number | null;
  maxStretchMinutes: number | null;
  split: {
    allowed: boolean;
    minPartMinutes: number | null;
    maxPartMinutes: number | null;
    minGapMinutes: number | null;
    maxGapMinutes: number | null;
  };
  night: { startMinute: number; endMinute: number; extraBasisPoints: number | null; warn: boolean };
  holidayExtraBasisPoints: number | null;
  noticeDays: number | null;
  extraHours: { kind: "paid" | "time_off" | "either"; backMinutesPerHour: number; months: number };
  makeUpMonths: number | null;
  yearToleranceBasisPoints: number | null;
  /** null follows the pack for this contract and method of compensation. */
  allowanceEnabled: boolean | null;
  maxPaidYearMinutes: number | null;
  maxAdditionalYearBasisPoints: number | null;
  holidayDays: number;
  publicHolidaysUseLeave: boolean;
}
export type RuleKey = keyof RuleFigures;
export interface CountryWorkRules {
  readonly allowanceDefault: { partTime: boolean; fullTime: boolean; paid: boolean };
  readonly profileStart: RuleFigures;
  readonly noProfile: Pick<
    RuleFigures,
    | "extraHours"
    | "makeUpMonths"
    | "yearToleranceBasisPoints"
    | "allowanceEnabled"
    | "maxPaidYearMinutes"
    | "maxAdditionalYearBasisPoints"
    | "holidayDays"
    | "publicHolidaysUseLeave"
  >;
  readonly socialSecurityBasisPoints: number;
  readonly breakRule: { minutes: number; overMinutes: number; counts: boolean };
  readonly partTimeFullTimePeriod: "month" | null;
  readonly fullTimeWeekMinutes: number;
  readonly leave: {
    countedIn: "calendar_days" | "working_days";
    weekdays: readonly number[];
    weekDivisor: number;
    yearDays: number;
    payableDuringContract: boolean;
  };
  readonly publicHolidays: { perYear: number; weekDivisor: number };
  readonly publicHolidayMinimumBasisPoints: number | null;
  readonly timeOffMonths: number;
}

const noProfile: CountryWorkRules["noProfile"] = {
  extraHours: { kind: "paid", backMinutesPerHour: 60, months: 0 },
  makeUpMonths: null,
  yearToleranceBasisPoints: null,
  allowanceEnabled: null,
  maxPaidYearMinutes: null,
  maxAdditionalYearBasisPoints: null,
  holidayDays: 0,
  publicHolidaysUseLeave: false,
};

export const NEUTRAL_WORK_RULES: CountryWorkRules = {
  noProfile,
  allowanceDefault: { partTime: false, fullTime: false, paid: false },
  profileStart: {
    ...noProfile,
    maxDayMinutes: null,
    maxWeekMinutes: null,
    maxExtraWeekMinutes: null,
    fullTimeYearMinutes: null,
    minRestMinutes: null,
    daysOff: null,
    maxDaysInRow: null,
    maxStretchMinutes: null,
    split: {
      allowed: true,
      minPartMinutes: null,
      maxPartMinutes: null,
      minGapMinutes: null,
      maxGapMinutes: null,
    },
    night: { startMinute: 0, endMinute: 0, extraBasisPoints: null, warn: false },
    holidayExtraBasisPoints: null,
    noticeDays: null,
  },
  socialSecurityBasisPoints: 0,
  breakRule: { minutes: 0, overMinutes: 0, counts: false },
  partTimeFullTimePeriod: null,
  fullTimeWeekMinutes: 0,
  leave: {
    countedIn: "calendar_days",
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    weekDivisor: 7,
    yearDays: 365,
    payableDuringContract: false,
  },
  publicHolidays: { perYear: 0, weekDivisor: 7 },
  publicHolidayMinimumBasisPoints: null,
  timeOffMonths: 0,
};
