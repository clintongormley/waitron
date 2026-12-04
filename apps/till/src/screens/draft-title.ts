import { type TemplateResult, html } from "lit";
import { t } from "../i18n/t.js";

/** The order's heading: it names the order's section and takes focus after the bin or Send these.
 * A pay-first table draws it as "New · Not sent". An ordinary table's is hidden: its new dishes sit
 * under their course headings, and its heading goes inside their sections, so that focusing it
 * scrolls to the first course rather than to the order's top. */
export function draftTitle(payFirst: boolean): TemplateResult {
  return html`<h2 class="draft-title" id="draft-title" tabindex="-1" ?data-pay-first=${payFirst}>
    ${t(payFirst ? "table.draft_not_sent" : "table.draft_title")}
  </h2>`;
}
