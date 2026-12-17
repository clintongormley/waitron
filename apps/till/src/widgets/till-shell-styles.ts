import { css, unsafeCSS } from "lit";
import { visuallyHiddenStyles } from "@waitron/ui";
import { actionDividerStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import { PHONE_WIDTH } from "./chooser-styles.js";

export const tillShellStyles = css`
  :host {
    display: flex;
    flex-direction: column;
    height: calc(100dvh - var(--wt-till-page-bottom, 0px));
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
  .operator {
    font-weight: var(--wt-font-weight-bold);
    display: inline-flex;
    align-items: center;
    gap: var(--wt-space-2);
  }

  .floor-menu:has(.clock-message)::part(sheet) {
    anchor-name: --clock-menu-start;
  }
  section:has(.clock-message) {
    anchor-name: --clock-menu-rows;
  }
  .clock-message wt-banner {
    position-anchor: --clock-menu-start;
    --wt-floating-refusal-position: fixed;
    --wt-floating-refusal-offset: auto;
    bottom: calc(anchor(top) + var(--wt-space-2));
    inset-inline: auto;
    left: calc(anchor(--clock-menu-rows left) + var(--wt-menu-row-padding-start));
    right: calc(anchor(--clock-menu-rows right) + var(--wt-menu-row-padding-start));
    --wt-floating-refusal-font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
  }

  .floor-menu [data-clock-retry]:last-child {
    --wt-sheet-row-divider-width: 0px;
    --wt-menu-row-outer-divider: var(--wt-field-line-width);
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
    scrollbar-gutter: var(--till-body-scrollbar-gutter, auto);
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
