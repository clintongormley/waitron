import { html, type TemplateResult } from "lit";
import { currentLocale } from "@waitron/dashboard-kit";
import type { AdjustmentReport, AdjustmentTotals, EntriesOf, PersonRef } from "./client.js";
import { entryKey } from "./adjustment-report-address.js";
import { perLocale } from "./per-locale.js";
import { t } from "./strings.js";

/** Shown where a value does not apply: a guest's sales, a rate without sales, a missing note. */
export const NONE = "—";

/** A row of the per-person table: a person, or the guests, who have no sales of their own. */
export interface PersonRow {
  key: string;
  of: EntriesOf;
  name: string;
  totals: AdjustmentTotals;
  sales: string | null;
  ratePercent: string | null;
  approvers: (PersonRef & { count: number })[];
  approvalsGiven: number | null;
}

const countFormat = perLocale((locale) => new Intl.NumberFormat(locale));
export const count = (value: number): string => countFormat(currentLocale()).format(value);

export function personName(ref: PersonRef): string {
  return ref.name ?? t("adjustment_report.unknown_person");
}

/** One line per person with their count, then the guests' count when there is one. */
export function peopleCell(
  people: (PersonRef & { count: number })[],
  guests = 0,
): TemplateResult[] | string {
  const lines = people.map(
    (person) => html`<div>${personName(person)} (${count(person.count)})</div>`,
  );
  if (guests > 0) lines.push(html`<div>${t("adjustment_report.guests")} (${count(guests)})</div>`);
  return lines.length === 0 ? NONE : lines;
}

export function personRows(report: AdjustmentReport): PersonRow[] {
  return [
    ...report.people.map((person) => ({
      key: person.personId,
      of: { personId: person.personId },
      name: personName(person),
      totals: person,
      sales: person.sales,
      ratePercent: person.ratePercent,
      approvers: person.approvers,
      approvalsGiven: person.approvalsGiven,
    })),
    {
      key: "guests",
      of: "guests" as const,
      name: t("adjustment_report.guests"),
      totals: report.guests,
      sales: null,
      ratePercent: null,
      approvers: [],
      approvalsGiven: null,
    },
  ];
}

export function focusEntryOpener(report: HTMLElement | DocumentFragment, of: EntriesOf): void {
  const opener =
    of === "everyone"
      ? report.querySelector<HTMLElement>('[data-test="show-all"]')
      : report
          .querySelector('[data-test="people"]')
          ?.shadowRoot?.querySelector<HTMLElement>(
            `tr[data-row-key="${CSS.escape(entryKey(of))}"] .row-activate`,
          );
  opener?.focus();
}
