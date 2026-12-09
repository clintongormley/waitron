import { t } from "../i18n/t.js";

interface NumberedGroup {
  displayNumber: number | null;
  numberPartyLabel?: string;
}

export function groupNumberText(group: NumberedGroup): string {
  if (group.displayNumber === null) return "";
  const number = String(group.displayNumber);
  return group.numberPartyLabel === undefined ? number : `${number} · ${group.numberPartyLabel}`;
}

export function groupName(group: NumberedGroup): string {
  return group.displayNumber === null
    ? ""
    : t("table.group_n").replace("{n}", () => groupNumberText(group));
}

/** A fire group's courses as its heading names them; one with no known name reads No course. */
export function courseNamesText(names: readonly (string | undefined)[]): string {
  return names.map((name) => name ?? t("table.course_none")).join(", ");
}
