import { html, nothing } from "lit";
import "@waitron/ui/src/components/wt-course-heading.js";
import "./fired-ago.js";
import { t } from "../i18n/t.js";

type CounterRow = { at: string | null; counterSent: boolean };

export function counterBasketRows<T extends CounterRow>(rows: T[], round: boolean) {
  const sentRows = rows.filter((row) => row.counterSent);
  if (round) sentRows.sort((a, b) => (a.at ?? "").localeCompare(b.at ?? ""));
  return {
    sentRows,
    ordered:
      sentRows.length === 0 ? rows : [...sentRows, ...rows.filter((row) => !row.counterSent)],
  };
}

export function counterRoundHeading(rows: CounterRow[], position: number) {
  const { counterSent, at } = rows[position]!;
  const previous = rows[position - 1];
  if (previous?.counterSent === counterSent && previous.at === at) return nothing;
  return html`<wt-course-heading
    mark=${counterSent ? "sent" : nothing}
    mark-label=${counterSent ? t("table.sent_title") : nothing}
  >
    ${at !== null ? html`<till-fired-ago .firedAt=${at} sent></till-fired-ago>` : t(counterSent ? "table.sent_title" : "table.draft_not_sent")}
  </wt-course-heading>`;
}
