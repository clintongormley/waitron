import type { RuleKey } from "@waitron/country";

export const SHOWN_RULES: readonly RuleKey[] = [
  "maxDayMinutes",
  "maxWeekMinutes",
  "maxExtraWeekMinutes",
  "minRestMinutes",
  "split",
];

export const NOT_SWITCHABLE: readonly RuleKey[] = ["split"];
