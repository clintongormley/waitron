import type { RuleFigures, RuleKey } from "@waitron/country";

export const SHOWN_RULES: readonly RuleKey[] = [
  "maxDayMinutes",
  "maxWeekMinutes",
  "maxExtraWeekMinutes",
  "yearToleranceBasisPoints",
  "makeUpMonths",
  "maxPaidYearMinutes",
  "maxAdditionalYearBasisPoints",
  "allowanceEnabled",
  "minRestMinutes",
  "daysOff",
  "maxDaysInRow",
  "maxStretchMinutes",
  "split",
  "night",
  "noticeDays",
  "fullTimeYearMinutes",
  "holidayDays",
  "publicHolidaysUseLeave",
  "extraHours",
  "holidayExtraBasisPoints",
];

export const NOT_SWITCHABLE: readonly RuleKey[] = [
  "split",
  "night",
  "extraHours",
  "holidayDays",
  "publicHolidaysUseLeave",
  "fullTimeYearMinutes",
];

export function validNight({
  startMinute,
  endMinute,
  warn,
  extraBasisPoints,
}: RuleFigures["night"]) {
  return startMinute !== endMinute || (startMinute === 0 && !warn && extraBasisPoints === null);
}

export function validStretch(minutes: number) {
  return minutes >= 30 && minutes <= 1440 && minutes % 30 === 0;
}

export function validNoticeDays(days: number) {
  return Number.isInteger(days) && days >= 1 && days <= 60;
}
