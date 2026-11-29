import { css } from "lit";

export const orderLayoutStyles = css`
  .ordering {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-4);
  }

  .ordering.side-by-side {
    flex-direction: row;
    align-items: flex-start;
  }

  .browsing {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-3);
    min-width: 0;
  }

  /* .order-dock.beside's width copies these 3 and 2 shares. */
  .side-by-side .browsing {
    flex: 3 1 0;
  }

  .draft-pane {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-3);
    min-width: 0;
  }

  .side-by-side .draft-pane {
    flex: 2 1 0;
    padding-inline-start: var(--wt-space-4);
    border-inline-start: var(--wt-space-1) solid var(--wt-color-border);
    background: var(--wt-color-surface);
  }

  /* Sent rows sit on the page colour (spec §14.4), out to the column's edge, while the new
       dishes keep the column's surface. */
  .side-by-side .draft-pane till-sent-orders {
    margin-inline-start: calc(-1 * var(--wt-space-4));
    padding-inline-start: var(--wt-space-4);
    background: var(--wt-color-bg);
  }

  .side-by-side .draft-pane {
    align-self: stretch;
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
    background: var(--wt-color-bg);
  }

  /* The dialogs after the order draw nothing while closed, so they take no gap under the dock. */
  .screen > .layout ~ :not(.order-dock) {
    margin-block-start: calc(-1 * var(--wt-space-4));
  }

  .screen:has(.order-dock:not([hidden])) {
    padding-block-end: 0;
  }

  /* Under the order column, carrying its divider on down: as wide as the pane, whose border and
     padding come before its 2 of the 5 shares of what the gap and they leave. */
  .order-dock.beside {
    align-self: flex-end;
    width: calc(
      var(--wt-space-1) + var(--wt-space-4) + (100% - 2 * var(--wt-space-4) - var(--wt-space-1)) *
        2 / 5
    );
    border-inline-start: var(--wt-space-1) solid var(--wt-color-border);
    background: var(--wt-color-surface);
  }

  /* One row, so a sideways phone keeps room for an opened sent dish above the dock. A font or
     translation too wide for the column breaks a label between its words inside its button. */
  .order-dock.beside .draft-bar {
    flex-direction: row;
    flex-wrap: nowrap;
    padding-inline: var(--wt-space-4);
    background: var(--wt-color-surface);
  }

  .order-dock.beside .draft-edits {
    flex-wrap: nowrap;
  }

  .order-dock.beside .draft-bar wt-button::part(button) {
    height: 100%;
    padding-inline: var(--wt-space-3);
  }

  .order-dock[hidden],
  .browsing[hidden],
  .draft-pane[hidden] {
    display: none;
  }
`;
