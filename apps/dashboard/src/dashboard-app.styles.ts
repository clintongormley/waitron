import { css } from "lit";
import { pageTitleStyles, popupSurfaceStyles } from "@waitron/ui";

export const dashboardAppStyles = css`
  ${pageTitleStyles}
  h1 {
    margin-top: 0;
  }
  :host {
    display: block;
    height: 100%;
    --dashboard-sidebar-width: 34ch;
    --dashboard-strip-panel-width: 24ch;
  }

  /* An explicit height lets the sidebar and main column scroll within the viewport. */
  .shell {
    display: flex;
    flex-direction: column;
    height: 100%;
    max-height: 100vh;
  }

  /* Two-column app chrome below the banner: a fixed-width sidebar beside the main column. */
  .layout {
    display: flex;
    position: relative;
    flex: 1 1 auto;
    align-items: stretch;
    min-height: 0;
  }

  .sidebar {
    flex: 0 0 var(--dashboard-sidebar-width);
    box-sizing: border-box;
    max-height: 100%;
    overflow-y: auto;
    padding: var(--wt-space-3);
    border-right: 1px solid var(--wt-color-border);
    box-shadow: var(--wt-shadow-1);
  }

  .sidebar.folded {
    flex-basis: calc(var(--wt-tap-min) + 2 * var(--wt-space-2) + 1px);
    /* The tooltips lie outside the strip, beside its buttons. */
    overflow: visible;
    padding: var(--wt-space-2);
  }

  /* A phone held sideways is wider than the drawer's breakpoint and too short for every icon,
     so there the strip scrolls, and clips its tooltips; each button keeps its name. */
  @media (max-height: 42rem) {
    .sidebar.folded {
      overflow-y: auto;
    }
  }

  .strip {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--wt-space-1);
  }

  .icon-button.strip-button,
  .icon-button.strip-button:is([aria-pressed="true"], [aria-expanded="true"]) {
    border: none;
    border-inline-start: 3px solid transparent;
    border-radius: 0;
    background: transparent;
    color: var(--wt-color-text-muted);
  }

  .nav-item:has(> wt-count-badge) {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--wt-space-1);
  }
  .nav-group-pages .nav-item wt-count-badge {
    margin-inline-end: calc(var(--wt-space-4) + var(--wt-space-1));
  }
  :is(.nav-item, .nav-group) wt-count-badge {
    --wt-count-line-height: calc(var(--wt-font-size-lg) - 2px);
  }
  .account-settings::part(dialog) {
    height: fit-content;
  }
  .main {
    container-type: size;
    --wt-table-body-gutter: var(--wt-space-4);
    --wt-table-max: calc(100cqb - 2 * var(--wt-table-body-gutter));
    --wt-form-actions-surface: var(--wt-color-bg);
    /* Anchor visually hidden field hints inside this scroll box so they cannot grow the page. */
    position: relative;
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
    max-height: 100%;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
  }

  @media (orientation: landscape) and (max-height: 25rem) {
    .main {
      --wt-table-max: none;
    }
  }

  .brand-banner {
    display: flex;
    align-items: center;
    gap: var(--wt-space-2);
    padding: var(--wt-space-3);
    border-bottom: 1px solid var(--wt-color-border);
    background: var(--wt-color-surface);
  }

  .brand-identity {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    min-width: 0;
    gap: var(--wt-space-3);
  }

  .nav-toggle {
    position: relative;
  }
  :is(.nav-toggle, .strip-button) wt-count-badge {
    --wt-count-min-width: var(--wt-space-4);
    --wt-count-line-height: var(--wt-space-3);
    position: absolute;
    inset-block-start: 0;
    inset-inline-end: 0;
    pointer-events: none;
  }

  .nav-toggle wt-count-badge {
    inset-block-start: calc(-1 * var(--wt-space-1));
  }

  .strip-button > wt-icon {
    inline-size: calc(var(--wt-space-4) + var(--wt-space-1));
    block-size: calc(var(--wt-space-4) + var(--wt-space-1));
  }

  .icon-button.strip-button:is(:hover, [aria-expanded="true"]) {
    background: var(--wt-color-surface);
  }

  .icon-button.strip-button:is(:hover, [aria-current]) {
    color: var(--wt-color-text);
  }

  .icon-button.strip-button[aria-current] {
    border-inline-start-color: var(--wt-color-primary);
    background: var(--wt-color-surface-lifted);
  }

  .strip-button > .icon-tooltip {
    inset-block-start: 50%;
    inset-inline-start: calc(100% + var(--wt-space-1));
    transform: translateY(-50%);
  }

  /* As specific as the shared hover rule, which would otherwise show it under the open panel. */
  .icon-button.strip-button[aria-expanded="true"] > .icon-tooltip {
    display: none;
  }

  /* Over the content column, under the phone drawer's layers, which never show with the strip. */
  .strip-panel {
    position: absolute;
    z-index: 10;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    max-height: 100%;
    overflow-y: auto;
    min-width: var(--dashboard-strip-panel-width);
    padding: var(--wt-space-2) 0;
    ${popupSurfaceStyles}
  }

  .strip-panel-label {
    padding: var(--wt-space-1) var(--wt-space-3);
  }

  .strip-panel .nav-item:hover {
    background: var(--wt-color-bg);
  }

  .strip-panel .nav-item[aria-current="page"] {
    background: var(--wt-color-surface-lifted);
  }

  .strip-button > .icon-tooltip::before {
    inset-block: 0;
    inset-inline: auto 100%;
    block-size: auto;
    inline-size: var(--wt-space-1);
  }

  .nav {
    display: flex;
    flex-direction: column;
    gap: 0;
  }

  .nav-pinned + .nav-group {
    margin-block-start: 0;
  }

  .nav-divider {
    margin-block: var(--wt-space-3);
    border-block-start: 1px solid var(--wt-color-border);
  }

  .nav-divider + .nav-group {
    margin-block-start: 0;
  }

  .nav-pinned .nav-item wt-count-badge {
    margin-inline-start: auto;
  }
  .nav-pinned .nav-item:has(> wt-count-badge) {
    gap: 0;
  }
  .nav-pinned .nav-item {
    display: flex;
    align-items: center;
  }

  .group-icon,
  .pinned-icon {
    flex: none;
    margin-inline-end: var(--wt-space-3);
    color: var(--wt-color-text-muted);
  }

  button.nav-group:hover .group-icon,
  .nav-group[data-current] .group-icon,
  .nav-pinned .nav-item:is(:hover, [aria-current="page"]) .pinned-icon {
    color: var(--wt-color-text);
  }

  .nav > wt-input {
    margin-block-end: var(--wt-space-2);
  }

  /* Rendered even while empty, so the live region exists before its message does; with no
     block padding it takes no height then. */
  .nav-search-empty {
    margin: 0;
    padding-inline: var(--wt-space-3);
    color: var(--wt-color-text-muted);
  }

  .nav-item,
  .nav-destination {
    display: block;
    width: 100%;
    min-height: var(--wt-tap-min);
    padding: var(--wt-space-2) var(--wt-space-3);
    border: none;
    border-inline-start: 3px solid transparent;
    background: transparent;
    color: var(--wt-color-text-muted);
    font: inherit;
    font-weight: var(--wt-font-weight-normal);
    text-align: start;
    cursor: pointer;
  }

  @media (pointer: fine) {
    .nav-item,
    .nav-destination {
      min-height: var(--wt-space-6);
      padding-block: var(--wt-space-1);
    }
  }

  .nav-item:hover,
  .nav-destination:hover {
    background: var(--wt-color-surface);
    color: var(--wt-color-text);
  }

  .nav-item[aria-current="page"] {
    border-inline-start-color: var(--wt-color-primary);
    background: var(--wt-color-surface-raised);
    color: var(--wt-color-primary-text);
    font-weight: var(--wt-font-weight-bold);
  }

  .nav-pinned > .nav-item:not([aria-current="page"]) {
    color: var(--wt-color-text);
    font-weight: var(--wt-font-weight-bold);
  }

  @media (forced-colors: active) {
    .nav-pinned > .nav-item:not([aria-current="page"]) {
      font-weight: var(--wt-font-weight-normal);
    }
  }

  .nav-group-pages > .nav-item {
    padding-inline-start: calc(2 * var(--wt-space-3) + var(--wt-font-size-lg));
  }
`;
