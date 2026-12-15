import { type TemplateResult, css, html } from "lit";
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

export const draftTitleStyles = css`
  .draft-title {
    margin: 0;
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
    letter-spacing: var(--wt-letter-spacing-caps);
    text-transform: uppercase;
  }

  .draft-title:not([data-empty]) {
    display: flex;
    align-items: center;
    min-block-size: calc(3 * var(--wt-space-4));
    padding-inline: var(--order-row-inset, calc(var(--wt-space-3) + var(--wt-space-2)));
    background: var(--wt-color-surface);
  }
`;
