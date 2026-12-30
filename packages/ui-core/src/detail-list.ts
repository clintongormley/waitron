import { css, html } from "lit";

/** One row of a `<dl class="details">`: the label, then its value. */
export const detailRow = (label: string, value: unknown) =>
  html`<div>
    <dt>${label}</dt>
    <dd>${value}</dd>
  </div>`;

export const detailListStyles = css`
  dl.details {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    column-gap: var(--wt-space-4);
    row-gap: var(--wt-space-2);
    margin-block: var(--wt-space-3);
  }
  dl.details > div {
    display: contents;
  }
  dl.details dt {
    color: var(--wt-color-text-muted);
  }
  dl.details dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
`;
