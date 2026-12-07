import { css } from "lit";
import { periodStepperStyles } from "@waitron/ui";
import { dateFormat } from "@waitron/venue-service/dashboard/hours-view";
import { utc, weekTitleParts } from "./format.js";
import { STAFFING_STRINGS } from "./strings.js";

export const rotaDateTitleStyles = [
  periodStepperStyles,
  css`
    .fixed-title {
      grid-template-columns: minmax(0, 1fr);
    }
    .fixed-title > h2 {
      max-inline-size: 100%;
      text-wrap: balance;
    }
  `,
];

export function staffingMonthTitle(month: string, language?: string): string {
  return `${dateFormat({ month: "long" }, language).format(utc(`${month}-01`))} ${Number(month.slice(0, 4))}`;
}

let titles: string[] | undefined;

/** Sharing the same widest title keeps the neighbouring buttons in place across views. */
export function rotaTitleCandidates(): readonly string[] {
  return (titles ??= Object.keys(STAFFING_STRINGS).flatMap((language) => [
    ...Array.from({ length: 52 }, (_, index) => {
      const monday = new Date(Date.UTC(2026, 0, 5 + index * 7)).toISOString().slice(0, 10);
      return weekTitleParts(monday, language)
        .map(({ text }) => text)
        .join("");
    }),
    ...Array.from({ length: 12 }, (_, index) =>
      staffingMonthTitle(`2026-${String(index + 1).padStart(2, "0")}`, language),
    ),
  ]));
}
