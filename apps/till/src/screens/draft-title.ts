import { type TemplateResult, html } from "lit";
import { t } from "../i18n/t.js";

export function draftTitle(payFirst: boolean): TemplateResult {
  return html`<h2 class="draft-title" id="draft-title" tabindex="-1" ?data-pay-first=${payFirst}>
    ${t(payFirst ? "table.draft_not_sent" : "table.draft_title")}
  </h2>`;
}
