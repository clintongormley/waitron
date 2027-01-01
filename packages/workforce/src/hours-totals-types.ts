import type { ManagerHours } from "./attendance-contract.js";
import type { LeaveDay } from "./contract-hours.js";
import type { HoursOwed, PayrollHours } from "./hours-owed.js";
import type { HolidayYear, PaidYear, YearHours } from "./hours-year.js";

interface YearDays {
  year: number;
  days: number;
}
export interface HolidayBooking {
  absenceId: string;
  startsOn: string;
  endsOn: string;
}

/** What came in, was corrected since and the year's own lines add up to `left`. */
export interface RunHolidays extends HolidayYear {
  /** Of each earlier year, as it stood without the corrections made since 1 January. */
  cameIn: YearDays[];
  bookings?: (HolidayBooking & { from: string; through: string; days: number })[];
  /** What those corrections changed: less than their days where the year had too many taken. */
  correctedSince: YearDays[];
  correctionChanges?: { id: string; days: number }[];
}

/** An unbroken run of contracts: each starts no later than the day after the one before ends. */
export interface RunTotals {
  payrollChanges?: { month: string; minutes: number; partTime?: true }[];
  paidYear?: PaidYear;
  payrollFullTime?: boolean;
  removable?: {
    id: string;
    month: string;
    minutes: number | null;
    days: number | null;
    holidayYear: number | null;
  }[];
  prices?: { extraHourCents: number | null; holidayDayCents: number | null };
  employmentIds: string[];
  startsOn: string;
  /** The run's last day. */
  ending: string | null;
  countFrom: string;
  owed: HoursOwed;
  /**
   * What the month asked for gives payroll: once closed, what its closing gave. Only the oldest open
   * month has the changes to earlier ones.
   */
  payroll: { extra: PayrollHours; changes: PayrollHours };
  /** Days of holiday on the payroll of the month asked for. */
  payrollHolidayDays: number;
  /** The year of the month asked for. */
  year: YearHours;
  /** The year under way or, for a run that ended or is still to come, its last or first. */
  holidays: RunHolidays;
  holidayCorrectionDays: Record<number, number>;
}
/**
 * worked + rota - contract + public holidays + leave - before - excluded work and shifts = difference.
 * The contract, public holidays and leave are those of the days that count.
 */
export interface PersonMonth {
  payrollChanges?: RunTotals["payrollChanges"];
  rotaUntil: string | null;
  payrollMinutes: number;
  partTimePayrollMinutes?: number;
  payrollDays: number;
  month: string;
  /** Every hour of the month, as is `rotaMinutes`. */
  workedMinutes: number;
  nightWorkedMinutes: number;
  publicHolidayWorkedMinutes: number;
  /** Still to be worked; 0 once the month is closed. */
  rotaMinutes: number;
  /** Before public holidays and leave are taken off. */
  contractMinutes: number;
  publicHolidays: { days: number; minutes: number };
  leave: { kind: LeaveDay["kind"]; days: number; minutes: number }[];
  /** `null` when no day that counts has contract hours. */
  differenceMinutes: number | null;
  /** Under a contract with hours, before the day counting starts. */
  beforeCountFromMinutes: number;
  /** Without a contract, or with 0 hours a week. */
  withoutHoursMinutes: number;
  withoutHoursRotaMinutes: number;
}
export interface PersonTotals {
  yearWorkedMinutes: number;
  hasContract: boolean;
  personId: string;
  month: PersonMonth;
  /** The running one first, then those that ended, the latest first, then those still to come. */
  runs: RunTotals[];
}

export interface PersonHoursTotals extends Omit<PersonTotals, "runs"> {
  payroll?: { month: string; payableDuringContract: boolean };
  today: string;
  canOpenContract: boolean;
  displayName: string;
  tips?: number;
  runs: (Omit<RunTotals, "owed" | "payroll" | "holidayCorrectionDays" | "year"> & {
    year: YearHours | null;
    correctionDays?: Record<number, number>;
    corrections?: {
      id: string;
      on: string;
      by: string | null;
      reason: string;
      side: "time_off" | "make_up" | "holidays";
      holidayYear: number | null;
      fromAmount: number;
      toAmount: number;
    }[];
    owed: Omit<HoursOwed, "overdueByYear" | "extraByMonth" | "givenByPayroll" | "paid">;
  })[];
}

export interface HoursTotals {
  monthClose?: ManagerHours["monthClose"];
  today: string;
  people: {
    payrollChanges?: RunTotals["payrollChanges"];
    personId: string;
    name: string;
    workedMinutes: number;
    nightWorkedMinutes: number;
    publicHolidayWorkedMinutes: number;
    rotaMinutes: number;
    hasContract: boolean;
    contractMinutes: number;
    differenceMinutes: number | null;
    tips?: number;
    balance:
      | (Pick<HoursOwed, "totalMinutes" | "owed" | "makeUp"> & {
          ended?: boolean;
          endedDue?: string[];
          payChoice?: boolean;
          payrollHolidayDays: number;
          payrollExtraMinutes: number;
          yearMinutes: number | null;
          pastLimit: boolean;
          holidays: Pick<HolidayYear, "year" | "by" | "left" | "earlier" | "unknown">;
        })
      | null;
  }[];
}
