import { css, unsafeCSS } from "lit";
import { WIDE_ORDER_INLINE } from "../widgets/row-text.js";

/** `--order-column-width`, 420 px (400 upright), for the boxes `column` names. */
export function orderColumnWidth(column: string) {
  return css`
    ${unsafeCSS(column)} {
      --order-column-width: 420px;
    }

    @media (orientation: portrait) {
      ${unsafeCSS(column)} {
        --order-column-width: 400px;
      }
    }
  `;
}

/** The order column's width, 420 px (400 upright), the frame's 56 px foot buttons with 16 px words, and the keyboard
 * band, for the table order and the Counter alike, so the two cannot drift. `column` names the box
 * whose children read `--order-column-width`; `foot` names the order's `wt-foot-button-bar`; `grid`
 * names `KeyboardBand`’s grid, as specific as the grid's own rules. */
export function orderColumnShared(column: string, foot: string, grid: string) {
  return css`
    ${orderColumnWidth(column)}

    ${unsafeCSS(foot)} {
      --wt-foot-action-height: var(--wt-field-height);
      --wt-foot-padding-bottom: var(--wt-space-3);
      /* 16 px: no font-size token holds it. */
      --wt-foot-action-font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
    }

    /* Held to the band the keyboard leaves, as a full-screen window is. */
    ${unsafeCSS(grid)}[data-keyboard-band] {
      position: fixed;
      inset-block: max(var(--wt-keyboard-top), var(--band-top)) var(--wt-keyboard-inset);
      left: var(--band-left);
      width: var(--band-width);
      margin: 0;
      z-index: 1;
    }
  `;
}

/** The wide order: the menu in one column and the order in another at `--order-column-width`, each
 * scrolling on its own, with the bar above the order, the bill controls at the top (inside the scroll area under
 * 500 px tall or while the keyboard leaves the rows too little room) and the dock
 * under it. The grid fills the
 * box the shell holds the screen in, a till's drill box or a handheld's body, which reach the
 * window's sides and bottom (`shell-edge.ts`), so the order column meets them. `.layout` and
 * `.ordering` draw no box, so the menu and the order stay the same elements when the width
 * crosses. */
export const orderColumnStyles = css`
  ${orderColumnShared(".screen.columns, .loading-screen", ".columns .foot-bar", ".screen.columns")}

  :host([wide]) {
    height: 100%;
  }

  /* A 0% basis is the content's height where the box holding the screen has no set height. */
  .screen.columns {
    /* The top-bar notice anchors to the order dock. */
    position: relative;
    flex: 1 1 0%;
    min-height: 0;
    margin-inline: calc(-1 * var(--wt-screen-edge, 0px));
    display: grid;
    grid-template-columns: minmax(0, 1fr) var(--order-column-width);
    grid-template-rows: auto auto minmax(0, 1fr) auto;
    gap: 0;
    padding: 0;
  }

  .columns .layout,
  .columns .ordering {
    display: contents;
  }

  .columns .browsing {
    grid-column: 1;
    grid-row: 1 / -1;
    min-height: 0;
    padding: var(--wt-space-4) var(--wt-space-4) 0
      calc(var(--wt-screen-edge, 0px) + var(--screen-inline));
  }

  .columns .browsing:not(.menu-sheet)::part(body) {
    overflow-y: auto;
    overflow-anchor: none;
  }

  .columns > [data-order-top-bar],
  .columns .screen-head,
  .columns .draft-pane,
  .columns .order-dock {
    grid-column: 2;
    min-width: 0;
    border-inline-start: 1px solid var(--wt-color-border);
    background: var(--wt-color-surface);
  }

  .columns > [data-order-top-bar] {
    grid-row: 1;
    position: static;
    margin: 0;
    --order-status-notice-start: auto;
    --order-status-notice-end: calc(var(--order-dock-height, 0px) + var(--wt-space-2));
    --order-status-notice-width: max-content;
    --order-status-notice-max: calc(var(--order-column-width) - 3 * var(--wt-tap-min));
    --order-status-notice-side: var(--wt-space-3);
  }

  .columns .screen-head {
    grid-row: 2;
    display: grid;
    gap: var(--wt-space-2);
    padding: calc(var(--wt-space-1) * 1.5) ${WIDE_ORDER_INLINE} var(--wt-space-2);
    border-block-end: 1px solid var(--wt-color-border);
  }

  .columns .head-actions {
    display: contents;
  }

  /* A guest's note can run to 2,000 characters; past a few lines it scrolls in its own box, so
     the head leaves the rows and the dock their room. Not where the head scrolls with the rows,
     where a box of its own would hold a swipe that starts on the words. */
  .columns > .screen-head .allergy-summary {
    max-height: calc(var(--wt-tap-min) * 2);
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  /* A kitchen printing problem is a band across the whole column. */
  .columns .screen-head > .print-problem {
    margin-inline: calc(-1 * ${WIDE_ORDER_INLINE});
  }

  /* Last in the head, it sits on the head's own line. */
  .columns .screen-head > .print-problem:last-child {
    margin-block-end: calc(-1 * var(--wt-space-2));
    border-bottom: none;
  }

  .columns .order-lead {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2);
    padding-block: var(--wt-space-2);
  }

  /* Out of the pane's flow, so its gap opens no space either. */
  .columns .order-lead:empty {
    display: none;
  }

  .columns .draft-pane {
    grid-row: 3;
    min-height: 0;
    overflow-y: auto;
    padding: 0 ${WIDE_ORDER_INLINE} var(--wt-space-2);
  }

  /* The dock is under the pane, not over it, so a line revealed at the pane's foot keeps a space
     clear of the pane's bottom. */
  .columns .round-bar till-basket::part(entry) {
    scroll-margin-block-end: var(--wt-space-2);
  }

  /* Sent rows sit on the page colour (spec §14.4), out to the column's edges. */
  .columns .draft-pane till-sent-orders {
    margin-inline: calc(-1 * ${WIDE_ORDER_INLINE});
    padding-inline: ${WIDE_ORDER_INLINE};
    --sent-row-bleed: ${WIDE_ORDER_INLINE};
    background: var(--wt-color-bg);
  }

  .columns .draft-pane .draft-section > till-basket,
  .columns .draft-pane .draft-course-header {
    --draft-row-bleed: ${WIDE_ORDER_INLINE};
  }

  .columns .draft-pane till-sent-orders::part(held-reminder) {
    --sent-reminder-bleed: ${WIDE_ORDER_INLINE};
    margin-inline: calc(-1 * var(--sent-reminder-bleed));
  }

  .columns .order-dock {
    grid-row: 4;
    position: static;
    margin: 0;
  }

  .columns .order-dock .pay-unsent {
    margin-inline: var(--wt-space-3);
  }

  .columns .foot-bar {
    position: relative;
  }

  .loading-screen .side-by-side {
    flex-direction: row;
    align-items: flex-start;
  }

  .loading-screen .side-by-side .browsing {
    flex: 1 1 0;
  }

  .loading-screen .side-by-side .draft-pane {
    box-sizing: border-box;
    flex: none;
    width: var(--order-column-width);
    align-self: stretch;
    margin-inline-end: calc(-1 * var(--order-end-reach));
    padding-inline: ${WIDE_ORDER_INLINE};
    border-inline-start: 1px solid var(--wt-color-border);
    background: var(--wt-color-surface);
  }

  /* Windows and panels draw over the screen; they take no row of the grid, and while closed no
     room over the order, where a box stretched to the cell would take its taps. */
  .columns > :not([data-order-top-bar], .screen-head, .layout, .order-dock),
  .columns > .layout > :not(.ordering) {
    grid-area: 3 / 2;
    align-self: start;
    margin: 0;
  }

  /* When the bill controls share the scroll area, leave room for a dish beside them and the dock. */
  .columns .draft-pane:has(> .screen-head) {
    gap: var(--wt-space-1);
  }

  .columns .draft-pane > .screen-head {
    flex: none;
    margin-inline: calc(-1 * ${WIDE_ORDER_INLINE});
    margin-block-end: calc(-1 * var(--wt-space-1));
    padding-block: var(--wt-space-1);
    border-inline-start: none;
  }
`;
