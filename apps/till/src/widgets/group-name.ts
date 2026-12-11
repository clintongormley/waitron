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

/** `name` as a heading draws it, with no-break spaces before each "·" and before a number after one. */
export function headingName(name: string): string {
  return name.replace(/ ·/g, "\u00a0·").replace(/· (?=\d+(\s|$))/g, "·\u00a0");
}

/** A fire group's courses as its heading names them; one with no known name reads No course. */
export function courseNamesText(names: readonly (string | undefined)[]): string {
  return names.map((name) => name ?? t("table.course_none")).join(", ");
}
