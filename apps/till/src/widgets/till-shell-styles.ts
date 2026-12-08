import { css, unsafeCSS } from "lit";
import { visuallyHiddenStyles } from "@waitron/ui";
import { actionDividerStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import { PHONE_WIDTH } from "./chooser-styles.js";

export const tillShellStyles = css`
  :host {
    display: flex;
    flex-direction: column;
    height: 100dvh;
    --wt-help-badge-target: 32px;
    --wt-help-badge-size: 24px;
  }

  .shell {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
  }

  .head {
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--wt-space-3);
    padding: var(--wt-space-3) var(--wt-space-4);
    border-bottom: 1px solid var(--wt-color-border);
  }

  .head > wt-venue-logo {
    flex: none;
  }
  /* Keep its load and retry running while the header is collapsed. */
  .head > wt-venue-logo.counter-logo:not([data-room]) {
    position: absolute;
    visibility: hidden;
  }

  .head[data-logo-header]:not(:has(> .counter-logo[data-room])) {
    padding-block: 0;
    border-block-end: 0;
  }

  .brand {
    flex: none;
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-font-weight-bold);
  }

  .table-shortcuts {
    flex: 1 1 auto;
    min-width: 0;
  }

  .bar-tables {
    display: flex;
    flex: 0 1 auto;
    min-width: 0;
    overflow-x: auto;
    align-items: center;
    gap: var(--wt-space-2);
  }

  :is([data-counter-controls], [data-wide-floor-controls]) .floor-bar .operator {
    max-width: calc(var(--wt-tap-min) * 6);
  }
  :is([data-counter-controls], [data-wide-floor-controls]) .floor-bar .operator-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  [data-counter-controls] .floor-bar .clock-dot {
    flex: none;
  }
  .bar-table {
    flex: none;
    white-space: nowrap;
    min-height: var(--wt-tap-min);
    padding: var(--wt-space-2) var(--wt-space-4);
    border: 1px solid transparent;
    border-radius: var(--wt-radius-md);
    background: transparent;
    color: var(--wt-color-text);
    font: inherit;
    font-weight: var(--wt-font-weight-bold);
    cursor: pointer;
  }

  .bar-table[aria-disabled="true"] {
    color: var(--wt-color-text-muted);
    cursor: default;
  }

  .bar-table > wt-icon {
    color: inherit;
  }

  .bar-table:not([aria-disabled="true"]):hover {
    background: var(--wt-color-surface-raised);
  }

  .bar-table[aria-current="true"] {
    background: var(--wt-color-surface-raised);
    border-color: var(--wt-color-border);
  }

  .bar-table:focus-visible {
    outline-offset: calc(-1 * var(--wt-focus-offset));
  }

  .operator {
    font-weight: var(--wt-font-weight-bold);
    display: inline-flex;
    align-items: center;
    gap: var(--wt-space-2);
  }

  .clock-dot {
    width: var(--wt-space-2);
    height: var(--wt-space-2);
    border-radius: var(--wt-radius-full);
    background: var(--wt-color-text-muted);
  }

  .clock-dot.working {
    background: var(--wt-color-success);
  }
  .clock-dot.on_break {
    background: var(--wt-color-warning);
  }

  .clock-message {
    white-space: normal;
    max-width: calc(var(--wt-tap-min) * 6);
  }

  .press-buzz-switch {
    padding-inline-start: var(--wt-space-4);
  }

  .menu-rule {
    ${actionDividerStyles}
  }

  wt-row-actions > span:not(.floor-zone-trigger) {
    padding: var(--wt-space-2) var(--wt-space-4);
  }

  .powered-by {
    padding: var(--wt-space-2) var(--wt-space-4);
  }

  .visually-hidden {
    ${visuallyHiddenStyles}
  }

  .region {
    position: relative;
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
  }

  .body {
    flex: 1;
    min-height: 0;
    overflow: auto;
  }

  /* Stands in for the bar, so the chooser sits where the bar's trailing end would put it. */
  .language-corner {
    padding: var(--wt-space-3) var(--wt-space-4);
  }

  .switch-row {
    display: flex;
  }

  /* At phone width the page's own padding is the side margin, as for the kitchen screens below the
     corner (kitchen-screen-layout.ts), and Choose another device takes its own row at the start, so
     the icons never push it off screen. */
  @media ${unsafeCSS(PHONE_WIDTH)} {
    .language-corner {
      padding-inline: 0;
    }

    .language-corner:has(.switch-row) {
      flex-wrap: wrap;
      row-gap: var(--wt-space-2);
    }

    .switch-row {
      flex-basis: 100%;
    }
  }
`;
