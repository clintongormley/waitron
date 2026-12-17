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

export const signInHeaderStyles = css`
  ${screenMenuIconStyles}
  .screen {
    inline-size: 100%;
    max-width: var(--wt-till-form-column-width);
    margin-inline: auto;
  }

  .roster.names,
  .names-bar wt-row-actions {
    --wt-menu-row-label-size: var(--wt-font-size-md);
    --wt-menu-row-height: calc(var(--wt-tap-min) + var(--wt-space-1));
  }

  .roster.names {
    --wt-menu-row-padding-start: var(--wt-space-4);
    margin-inline: calc(-1 * var(--wt-space-4));
  }

  .names-bar {
    display: flex;
    align-items: center;
    gap: var(--wt-space-2);
    margin-block-end: var(--wt-space-3);
  }

  .names-bar .heading {
    flex: 1;
    margin: 0;
    overflow-wrap: anywhere;
  }

  .names-bar wt-row-actions::part(trigger) {
    background: var(--wt-color-surface);
    border: var(--wt-field-line-width) solid var(--wt-color-border);
  }
`;
