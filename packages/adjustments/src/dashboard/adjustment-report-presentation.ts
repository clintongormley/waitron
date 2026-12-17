import { html, type TemplateResult } from "lit";
import { currentLocale } from "@waitron/dashboard-kit";
import { formatMoney, formatPercent } from "@waitron/shared";
import { isFullComp } from "../full-comp.js";
import type {
  AdjustmentEntry,
  AdjustmentReport,
  AdjustmentTotals,
  AdjustmentTally,
  EntriesOf,
  PersonRef,
} from "./client.js";
import { entryKey } from "./adjustment-report-address.js";
import { perLocale } from "./per-locale.js";
import { t, tf } from "./strings.js";

const NO_TALLY: AdjustmentTally = { count: 0, reduction: "0.00", cancelledNominalValue: "0.00" };
/** The breakdowns of a person the range holds no row for. */
export const NO_TOTALS: AdjustmentTotals = {
  ...NO_TALLY,
  byAction: {
    cancel: NO_TALLY,
    comp: NO_TALLY,
    discount_percent: NO_TALLY,
    discount_amount: NO_TALLY,
  },
  byStage: {
    beforeFiring: NO_TALLY,
    afterFiring: NO_TALLY,
    afterServing: NO_TALLY,
    billDiscount: NO_TALLY,
  },
  byReason: [],
};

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
export const money = (value: string): string => formatMoney(value, currentLocale());

export function entryWords(entry: AdjustmentEntry, locale: string): string {
  if (entry.action === "cancel")
    return t(
      entry.chargeKept
        ? "adjustment_report.entries.void_charged"
        : "adjustment_report.entries.void",
    );
  const amount = isFullComp(entry)
    ? formatPercent(100, locale)
    : entry.percentBp !== null
      ? formatPercent(entry.percentBp / 100, locale)
      : money(entry.reduction);
  return tf("adjustment_report.entries.comp", { amount });
}

export function reasonLabel(name: string | null): string {
  return name ?? t("adjustment_report.no_reason");
}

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
