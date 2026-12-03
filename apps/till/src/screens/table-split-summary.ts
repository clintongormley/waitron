import { html, nothing, type TemplateResult } from "lit";
import { conjunctionList } from "@waitron/shared";
import { currentLocale, fill, t } from "../i18n/t.js";
import { billLabel } from "../state/bill-state.js";
import {
  anywayNote,
  leftWithNothingToPay,
  splitSummary,
  type SplitPicks,
  type SplitSource,
} from "../state/split-selection.js";

export function splitSummaryLines(
  sources: readonly SplitSource[],
  leaving: string,
  kept: string,
  splitPicks: SplitPicks,
  anyBillPaid: () => boolean,
  money: (amount: string) => string,
): TemplateResult {
  const { takes, keeps } = splitSummary(sources, splitPicks);
  const list = (parts: string[]) => conjunctionList(parts, currentLocale());
  const takesParts = [
    ...takes.whole.map(({ bill }) => billLabel(bill)),
    ...takes.loose.map(({ source: { bill }, count }) =>
      count === 1
        ? fill(t("table.split_dish_from"), { bill: billLabel(bill) })
        : fill(t("table.split_dishes_from"), { count: String(count), bill: billLabel(bill) }),
    ),
  ];
  const keepsParts = [
    ...keeps.whole.map(({ bill }) => billLabel(bill)),
    ...keeps.rest.map(({ bill }) => fill(t("table.split_rest_of"), { bill: billLabel(bill) })),
  ];
  const keepsLine =
    sources.length === 0 || leftWithNothingToPay(sources, splitPicks, anyBillPaid())
      ? fill(t("table.split_nothing_to_pay"), { table: kept })
      : fill(t("table.split_keeps"), {
          table: kept,
          what: keepsParts.length > 0 ? list(keepsParts) : t("table.split_empty_bill"),
          amount: money(keeps.amount),
        });
  return html`<div class="split-lines">
    <p class="split-summary" data-split-takes>
      ${fill(t("table.split_takes"), {
        table: leaving,
        what: takesParts.length > 0 ? list(takesParts) : t("table.split_empty_bill"),
        amount: money(takes.amount),
      })}
    </p>
    <p class="split-summary" data-split-keeps>${keepsLine}</p>
    ${
      takes.loose.length > 0
        ? html`<p class="split-note" data-split-new-bill-note>
            ${fill(t("table.split_new_bill_note"), { table: leaving })}
          </p>`
        : nothing
    }
  </div>`;
}

export function splitQuestion(
  sources: readonly SplitSource[],
  leaving: string,
  kept: string,
  splitPicks: SplitPicks,
  anyBillPaid: () => boolean,
): TemplateResult {
  const note =
    anywayNote(sources, splitPicks, anyBillPaid()) === "paid"
      ? t("table.split_anyway_note_paid")
      : t("table.split_anyway_note");
  return html`<div class="split-lines" role="alert">
    <p class="split-summary" data-split-question>
      ${fill(t("table.split_nothing_stays"), { kept, table: leaving })}
    </p>
    <p class="split-note" data-split-anyway-note>${fill(note, { kept })}</p>
  </div>`;
}
