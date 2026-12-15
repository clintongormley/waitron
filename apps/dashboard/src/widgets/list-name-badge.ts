import { css, html, type TemplateResult } from "lit";

export const listNameBadgeStyles = css`
  wt-data-table::part(name-cell) {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: baseline;
    column-gap: var(--wt-space-2);
    row-gap: calc(var(--wt-space-2) + var(--wt-space-1));
    min-width: 0;
    max-width: 100%;
  }
  wt-data-table::part(row-badge) {
    /* The badge's padding fits within the line height, with the full gap when it wraps. */
    margin-block: calc(-1 * var(--wt-space-1));
  }
  wt-data-table::part(name) {
    min-width: 0;
    overflow-wrap: anywhere;
  }
`;

export function listNameWithBadge(name: TemplateResult, badge: TemplateResult | symbol) {
  return html`<span part="name-cell">${name} ${badge}</span>`;
}
