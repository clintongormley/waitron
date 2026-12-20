import { css, unsafeCSS } from "lit";
import { PHONE_WIDTH } from "../widgets/chooser-styles.js";
import { DRAFT_GRIP_MIN_WIDTH } from "../widgets/draft-row.js";
import {
  ORDER_END,
  PHONE_ORDER_END,
  PHONE_ORDER_INLINE,
  WIDE_ORDER_INLINE,
} from "../widgets/row-text.js";

export const orderLayoutStyles = css`
  .ordering {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-4);
  }

  .browsing {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-3);
    min-width: 0;
  }

  .draft-pane {
    --order-pane-inset: var(--order-end-reach);
    --order-pane-gap: var(--wt-space-3);
    display: flex;
    flex-direction: column;
    gap: var(--order-pane-gap);
    min-width: 0;
  }

  .order-lead {
    display: flex;
    align-items: center;
    padding-block: var(--wt-space-2);
    background: var(--wt-color-surface);
  }

  .screen:not(.columns) .draft-pane > till-order-kitchen-note:not([data-empty-table-note]) {
    margin-block: calc(-1 * var(--order-pane-gap));
    margin-inline: calc(-1 * var(--order-pane-inset));
    padding-block: var(--order-pane-gap);
    padding-inline: ${WIDE_ORDER_INLINE};
    background: var(--wt-color-surface);
  }

  .screen:not(.columns) .order-lead {
    margin-inline: calc(-1 * var(--order-pane-inset));
    padding-inline: ${WIDE_ORDER_INLINE};
  }

  .screen {
    --order-end-reach: calc(var(--screen-inline) + var(--wt-screen-edge, 0px));
    --order-title-end: ${ORDER_END};
  }

  .screen.columns {
    --order-title-end: ${WIDE_ORDER_INLINE};
  }

  /* The lines between sent and new rows run to the window's sides. */
  .screen:not(.columns) till-sent-orders {
    --sent-row-bleed: var(--order-end-reach);
  }
  .screen:not(.columns) .draft-section > till-basket,
  .screen:not(.columns) .draft-course-header {
    --draft-row-bleed: var(--order-end-reach);
  }

  @media ${unsafeCSS(PHONE_WIDTH)} {
    .screen:not(.columns) {
      --order-title-end: ${PHONE_ORDER_END};
    }

    .screen:not(.columns) :is(.allergy-heading, .draft-pane) {
      padding-inline: ${PHONE_ORDER_INLINE};
    }

    .screen:not(.columns) .draft-pane {
      --order-pane-inset: calc(var(--order-end-reach) + ${PHONE_ORDER_INLINE});
    }

    .screen:not(.columns) till-sent-orders {
      --sent-row-bleed: calc(var(--order-end-reach) + ${PHONE_ORDER_INLINE});
    }

    .screen:not(.columns) .draft-course-header {
      --draft-row-bleed: calc(var(--order-end-reach) + ${PHONE_ORDER_INLINE});
    }

    /* Give the draft rows room for their grip without taking the gutter from the headings. */
    .screen:not(.columns) .draft-section > till-basket {
      margin-inline: clamp(calc(-1 * var(--wt-space-2)), (100% - ${DRAFT_GRIP_MIN_WIDTH}) / 2, 0px);
      /* That margin again, from the window's width: a border image's outset takes no percentage. */
      --draft-row-bleed: clamp(
        var(--order-end-reach),
        (100vw - ${DRAFT_GRIP_MIN_WIDTH}) / 2,
        var(--order-end-reach) + var(--wt-space-2)
      );
    }
  }

  .screen:not(.columns) .screen-head > wt-banner[tone="warning"] {
    margin-block-start: calc(-1 * var(--wt-space-4));
    margin-inline: calc(-1 * var(--order-end-reach));
  }
  .screen:not(.columns)
    .screen-head
    > wt-banner[tone="warning"]:is(
      :last-child,
      :has(+ till-table-warning-band:not([data-warning-visible]):last-child)
    ) {
    margin-block-end: calc(-1 * var(--wt-space-4));
  }
  .screen-head > wt-banner[tone="warning"] {
    border-block-end: 1px solid var(--wt-color-border);
  }

  [data-order-top-bar] {
    position: sticky;
    inset-block-start: 0;
    z-index: 2;
    margin-block-start: calc(-1 * var(--wt-space-4));
    margin-inline: calc(-1 * var(--order-end-reach));
  }

  [data-order-top-bar][back-icon="home"] > [slot="action"] {
    margin-inline-end: calc(var(--order-title-end) - var(--wt-space-1));
  }

  [data-order-top-bar][back-icon="home"]::part(back) {
    margin-inline-start: calc(var(--order-title-end) - var(--wt-space-1));
  }

  .loading-screen [data-beside] {
    align-self: flex-end;
    inline-size: var(--order-column-width);
    margin-inline-start: 0;
  }

  [data-order-top-bar]::part(back-label) {
    font-size: calc((var(--wt-font-size-md) + var(--wt-menu-row-label-size)) / 2);
  }

  /* Reserve the Back button's room on both sides, so a long name and its subtitle stay centred. */
  [data-order-top-bar]::part(heading) {
    max-inline-size: calc(100cqi - 2 * (var(--wt-tap-min) + var(--wt-space-6) + var(--wt-space-5)));
  }

  /* The subtitle shares the bottom of the table name's tap area. */
  [data-order-top-bar]:has(> [slot="title"])::part(subtitle) {
    margin-block-start: calc(-1 * var(--wt-space-2));
    pointer-events: none;
  }

  .layout > .ordering {
    align-self: stretch;
  }

  /* A child of the screen, not of the order pane: a sticky box cannot rise above the top of its
     parent, and on a short or sideways phone the pane starts too low for the bar and the foot to
     fit under it. The auto margin keeps it at the window's foot under a short order, where a sticky
     box would sit straight under the content. */
  .order-dock {
    display: flex;
    flex-direction: column;
    position: sticky;
    bottom: 0;
    z-index: 1;
    margin-block-start: auto;
    margin-inline: calc(-1 * var(--order-end-reach));
    background: var(--wt-color-bg);
  }

  /* Send's help on Send's corner, inside the window's or the column's end. */
  .foot-bar > wt-help-tooltip {
    margin-inline-end: 0;
  }

  /* The dialogs after the order draw nothing while closed, so they take no gap under the dock. */
  .screen > .layout ~ :not(.order-dock) {
    margin-block-start: calc(-1 * var(--wt-space-4));
  }

  .screen:has(.order-dock:not([hidden])) {
    padding-block-end: 0;
  }

  .order-dock[hidden],
  .draft-pane[hidden] {
    display: none;
  }
`;
