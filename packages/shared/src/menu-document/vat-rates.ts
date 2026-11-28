import { AppError } from "../errors.js";
import { compareDecimal, decimal, toScale } from "../money.js";
import type { Decimal } from "../money.js";
import { RATE_SCALE } from "../scales.js";

export const VAT_CLASSES = ["general", "reduced", "super_reduced", "zero"] as const;
export type VatClass = (typeof VAT_CLASSES)[number];

/**
 * One VAT rate and the local calendar date (`YYYY-MM-DD`, inclusive) it takes effect. `from:
 * null` is the first entry only, and covers every date before the next entry's.
 */
export interface DatedRate {
  from: string | null;
  rate: string;
}

/** The earliest date {@link isCalendarDate} accepts. */
const EARLIEST_DATE = "0000-01-01";
const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Whether `value` is a real calendar day written `YYYY-MM-DD`. */
export function isCalendarDate(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return (
    CALENDAR_DATE.test(value) &&
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

function assertCalendarDate(value: string): void {
  if (!isCalendarDate(value))
    throw new AppError("vat_rate.date_invalid", { caller: "rateOn", value });
}

type ScheduleFault = "first_entry_missing_or_dated" | "not_oldest_first";

function scheduleFault(entries: readonly DatedRate[]): ScheduleFault | undefined {
  if (entries[0]?.from !== null) return "first_entry_missing_or_dated";
  for (let i = 1; i < entries.length; i += 1) {
    const from = entries[i]!.from;
    const previous = entries[i - 1]!.from;
    if (from === null || (previous !== null && from <= previous)) return "not_oldest_first";
    assertCalendarDate(from);
  }
  return undefined;
}

function rateIn(entries: readonly DatedRate[], date: string): Decimal {
  let rate = entries[0]!.rate;
  for (const entry of entries.slice(1)) {
    if (entry.from! <= date) rate = entry.rate;
  }
  return decimal(rate);
}

/** The rate in force on the local calendar date `date` (`YYYY-MM-DD`), at two places. */
export function rateOn(schedule: readonly DatedRate[], date: string): Decimal {
  assertCalendarDate(date);
  const reason = scheduleFault(schedule);
  if (reason !== undefined) {
    throw new AppError("vat_rate.schedule_invalid", { caller: "rateOn", reason });
  }
  return toScale(rateIn(schedule, date), RATE_SCALE);
}

/** Each day's highest rate, as one dated list. Empty when there are no lists or one is empty. */
export function highestRates(schedules: readonly (readonly DatedRate[])[]): readonly DatedRate[] {
  if (schedules.length === 0 || schedules.some((schedule) => schedule.length === 0)) return [];
  const starts = new Set(schedules.flat().flatMap(({ from }) => from ?? []));
  return [null, ...[...starts].sort()].map((from) => ({
    from,
    rate: schedules
      .map((schedule) => rateOn(schedule, from ?? EARLIEST_DATE))
      .reduce((highest, rate) => (compareDecimal(rate, highest) > 0 ? rate : highest)),
  }));
}

/** The calendar date of `instant` at `offsetMinutes` east of UTC, as `YYYY-MM-DD`. */
export function localCalendarDate(instant: Date, offsetMinutes: number): string {
  return new Date(instant.getTime() + offsetMinutes * 60_000).toISOString().slice(0, 10);
}

/** This process's local calendar date today. */
export function localToday(): string {
  const now = new Date();
  return localCalendarDate(now, -now.getTimezoneOffset());
}
