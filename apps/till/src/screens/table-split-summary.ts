import { html, type TemplateResult } from "lit";
import { fill, t } from "../i18n/t.js";
import { anywayNote, type SplitPicks, type SplitSource } from "../state/split-selection.js";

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
