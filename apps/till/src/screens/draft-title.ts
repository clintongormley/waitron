import { type TemplateResult, html } from "lit";
import { t } from "../i18n/t.js";

export function draftTitle(kind: "order" | "pay-first" | "empty"): TemplateResult {
  return html`<h2
    class="draft-title"
    id="draft-title"
    tabindex="-1"
    ?data-pay-first=${kind === "pay-first"}
    ?data-empty=${kind === "empty"}
  >
    ${t(kind === "pay-first" ? "table.draft_not_sent" : "table.draft_title")}
  </h2>`;
}
