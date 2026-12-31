import type { RuleFigures, RuleKey } from "@waitron/country";

export const SHOWN_RULES: readonly RuleKey[] = [
  "maxDayMinutes",
  "maxWeekMinutes",
  "maxExtraWeekMinutes",
  "minRestMinutes",
  "daysOff",
  "maxDaysInRow",
  "maxStretchMinutes",
  "split",
  "night",
];

export const NOT_SWITCHABLE: readonly RuleKey[] = ["split", "night"];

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
