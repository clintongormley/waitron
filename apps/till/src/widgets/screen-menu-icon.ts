import { css, html } from "lit";

export const screenMenuIcon = html`<wt-icon
  slot="trigger"
  aria-hidden="true"
  name="hamburger"
></wt-icon>`;

export const screenMenuIconStyles = css`
  wt-icon[slot="trigger"][name="hamburger"] {
    inline-size: var(--wt-font-size-xl);
    block-size: var(--wt-font-size-xl);
    shape-rendering: crispEdges;
  }
`;
