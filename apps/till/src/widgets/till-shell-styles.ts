import { css, unsafeCSS } from "lit";
import { choiceGroupStyles, visuallyHiddenStyles } from "@waitron/ui";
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
  /* Kept in the page so it keeps its loaded image and its own retry while it has no room. */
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

  .tabs {
    display: flex;
    flex: 0 1 auto;
    min-width: 0;
    flex-wrap: nowrap;
    overflow-x: auto;
    align-items: center;
    gap: var(--wt-space-2);
  }

  .head > .tabs {
    flex: 1 1 auto;
  }

  .bar-tables {
    display: flex;
    flex: 0 1 auto;
    min-width: 0;
    overflow-x: auto;
    align-items: center;
    gap: var(--wt-space-2);
  }

  .head:has(.till-strip) .operator,
  :is([data-counter-controls], [data-wide-floor-controls]) .floor-bar .operator {
    max-width: calc(var(--wt-tap-min) * 6);
  }
  .head.phone:has(.till-strip) .operator {
    max-width: calc(var(--wt-tap-min) * 3);
  }
  .head:has(.till-strip) .operator-label,
  :is([data-counter-controls], [data-wide-floor-controls]) .floor-bar .operator-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .head:has(.till-strip) .clock-dot,
  [data-counter-controls] .floor-bar .clock-dot {
    flex: none;
  }
  [data-testing]::part(section) {
    padding: 0;
  }
  [data-testing]::part(header) {
    padding: var(--wt-space-2) var(--wt-space-4);
  }
  .tab,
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

  .tab:hover,
  .bar-table:hover {
    background: var(--wt-color-surface-raised);
  }

  .tab[aria-selected="true"],
  .tab[aria-pressed="true"],
  .bar-table[aria-selected="true"] {
    background: var(--wt-color-surface-raised);
    border-color: var(--wt-color-border);
  }

  .till-strip .tab:focus-visible,
  .till-strip wt-button::part(button):focus-visible {
    outline-offset: calc(-1 * var(--wt-focus-offset));
  }

  .till-strip wt-row-actions::part(trigger):focus-visible {
    outline-offset: calc(-1 * var(--wt-focus-offset));
  }

  .session {
    display: flex;
    flex: none;
    flex-wrap: nowrap;
    white-space: nowrap;
    align-items: center;
    gap: var(--wt-space-3);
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

  .head.phone {
    gap: var(--wt-space-2);
    padding: var(--wt-space-2) var(--wt-space-3);
  }

  .head.phone .tabs {
    flex: 1;
  }

  .head.phone .tab,
  .head.phone .bar-table {
    padding: var(--wt-space-2) var(--wt-space-3);
  }

  .head.phone .session {
    gap: var(--wt-space-2);
  }

  ${choiceGroupStyles}

  .settings-group {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-1);
  }

  .settings-group > wt-language-chooser + .choice-group {
    margin-block-start: var(--wt-space-1);
  }

  .press-buzz-switch {
    padding-inline-start: var(--wt-space-4);
  }

  .settings-heading {
    padding: var(--wt-space-1) var(--wt-space-4);
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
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

  /* A max-height set through ::part outranks the one wt-row-actions sets on its own popup, so
     it must never be taller than the room the menu places the popup in. A handheld's More opens
     under ☰ and scrolls rather than moving up over the bar. */
  .head wt-row-actions[data-test="more-menu"]:not([data-till-menu])::part(popup) {
    max-height: calc(
      100dvh - var(--more-top, var(--wt-space-2)) - var(--wt-space-1) - var(--wt-space-2)
    );
  }

  /* A ::part() takes no attribute selector after it, so the mark sits on the host. An overlay
     rather than a mask, which would also fade the popup's border and shadow. Its negative margin
     keeps it out of the scroll height; a sticky box stops at its scroller's padding, so it
     reaches past the --wt-space-1 that wt-row-actions pads its popup with. */
  .head wt-row-actions[data-test="more-menu"][data-overflow="end"]::part(popup)::after {
    content: "";
    display: block;
    position: sticky;
    bottom: calc(-1 * var(--wt-space-2));
    height: var(--wt-space-6);
    margin-block-start: calc(-1 * var(--wt-space-6));
    pointer-events: none;
    background: linear-gradient(to bottom, transparent, var(--wt-color-surface));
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
