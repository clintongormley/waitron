import { css } from "lit";

export const stationQueueStyles = css`
  :host {
    display: block;
  }

  .column-tabs {
    max-width: none;
    margin-block-end: var(--wt-space-3);
  }

  .tab-panel {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
  }

  .kanban {
    display: flex;
    flex-wrap: wrap;
    align-items: stretch;
    gap: var(--wt-space-3);
  }

  /* The control measures fit with wrapping allowed, so a row that fits only by wrapping a name
     would wrap it rather than scroll. */
  /* The five Spanish choices fit the phone row with one pixel less padding on each side. */
  .column-tabs::part(button) {
    padding-inline: calc(var(--wt-space-2) - 1px);
    text-wrap: nowrap;
  }

  .column-tabs::part(attention) {
    box-shadow: 0 var(--wt-space-1) 0 var(--wt-color-danger);
  }

  .elsewhere {
    border-top: 1px solid var(--wt-color-border);
    padding: var(--wt-space-2) var(--card-inset);
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }

  .elsewhere-head {
    margin: 0 0 var(--wt-space-2);
    font-size: inherit;
    font-weight: var(--wt-font-weight-bold);
  }

  .elsewhere-lines {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .elsewhere-lines li {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-1) var(--wt-space-2);
  }

  .line {
    align-items: stretch;
    min-height: var(--wt-tap-min);
    font: inherit;
    text-align: left;
  }

  .line-modifiers,
  .line-customisation {
    gap: 0;
  }

  .line.with-step {
    display: flex;
    flex-flow: row wrap;
    align-items: center;
    column-gap: var(--wt-space-4);
  }

  .line-copy {
    flex: 1 1 min-content;
    margin-inline-end: calc(-1 * var(--wt-space-3));
  }

  .line-copy > .line-name {
    display: flex;
    align-items: start;
    gap: var(--wt-space-1);
  }

  .line-copy .row-qty {
    flex: none;
  }

  .dish-name-copy {
    display: flex;
    flex-direction: column;
    flex: 1 1 min-content;
    min-inline-size: 0;
    gap: var(--wt-space-1);
  }

  .dish-name-details {
    display: grid;
    /* Reserve a whole word beside the button, then wrap details in the space the row gives them. */
    inline-size: min-content;
    min-inline-size: 100%;
    gap: var(--wt-space-1);
    padding-inline-end: var(--wt-space-3);
    font-size: var(--wt-font-size-md);
    font-weight: var(--wt-font-weight-normal);
    line-height: normal;
    overflow-wrap: normal;
  }

  @container kitchen-ticket (inline-size < ${300 / 14}em) {
    .line-copy > .line-name {
      display: block;
    }

    .line-copy:has(> .line-name > .row-qty:not([data-unit])) {
      /* Give the counted title room before placing the button. */
      flex-basis: max-content;
    }

    .dish-name-copy {
      display: contents;
    }

    .dish-name-details {
      margin-block-start: var(--wt-space-1);
    }
  }

  .line-copy .kitchen-allergy {
    overflow-wrap: break-word;
  }

  .line.with-step:has(.kitchen-allergy) > .line-copy {
    flex-basis: 100%;
  }

  .undoable .line-name :is(.row-qty, .dish-name) {
    text-decoration: line-through;
    color: var(--wt-color-text-muted);
  }

  [data-step]:not([data-card-step]) {
    margin-inline-start: auto;
    min-inline-size: calc(var(--wt-tap-min) * 2.5);
    --wt-action-font-size: var(--wt-font-size-kitchen-detail);
  }

  [data-step]:not([data-card-step])::part(button) {
    min-block-size: calc(var(--wt-tap-min) + var(--wt-space-2));
  }

  .station-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
  }

  [data-card-step].card-action {
    flex: 1 1 max-content;
  }

  [data-start] {
    --wt-action-border: 2px solid var(--wt-color-text);
    --wt-action-border-color: var(--wt-color-text);
  }

  .with-step [data-step]:not([data-undo-dish]) {
    --wt-action-weight: var(--wt-font-weight-kitchen-allergy);
    --wt-action-font-size: calc(var(--wt-font-size-md) * 19 / 14);
  }

  .back::part(button) {
    min-block-size: calc(var(--wt-tap-min) + var(--wt-space-2));
  }

  .line-move {
    overflow-wrap: anywhere;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }

  .notice-station {
    display: block;
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
  }

  .board-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-3);
    margin-bottom: var(--wt-space-2);
  }

  .columns-anchor {
    display: flex;
    margin-inline-start: auto;
  }

  .kitchen-counts {
    margin: 0;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
  }

  .course {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-1);
  }

  .course + .course {
    border-top: 1px solid var(--wt-color-border);
  }

  .course-head {
    margin: var(--wt-space-1) var(--card-inset) 0;
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
    color: var(--wt-color-text-muted);
    text-transform: uppercase;
  }

  .goes-with {
    margin: 0;
    padding-inline: var(--card-inset);
    padding-block-end: var(--wt-space-2);
    font-size: var(--wt-font-size-sm);
    color: var(--wt-color-text-muted);
  }

  .held-note {
    font-weight: var(--wt-font-weight-normal);
    text-transform: none;
  }

  /* Warning chips — the printing-problem tell and the late-send mark — words first so neither rests on colour. */
  .print-problem,
  [data-after-period] {
    padding: var(--wt-space-1) var(--wt-space-2);
    border-radius: var(--wt-radius-sm);
    background: var(--wt-color-warning);
    color: var(--wt-color-on-warning);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
  }

  .print-problem {
    align-self: flex-start;
    margin: var(--wt-space-1) var(--card-inset);
  }

  .after-period {
    padding: var(--wt-space-2) var(--card-inset) 0;
  }

  [data-after-period] {
    display: block;
  }

  .collect {
    min-height: var(--wt-tap-min);
    padding: var(--wt-space-2) var(--wt-space-3);
    border: 1px solid var(--wt-color-primary);
    border-radius: var(--wt-radius-sm);
    background: var(--wt-color-primary);
    color: var(--wt-color-on-primary);
    font: inherit;
    font-weight: var(--wt-font-weight-bold);
    cursor: pointer;
  }

  wt-button.reprint {
    display: block;
  }
  /* The notices strip: corrections to work a station already has, each until a cook acknowledges
         it. The kind is always text plus an icon; the left border only repeats it. */
  .notices {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
    margin-bottom: var(--wt-space-4);
  }

  /* Half a badge of room after the words, so the badge starts where they end. */
  .notices-head {
    align-self: flex-start;
    padding-inline-end: calc(var(--wt-help-badge-target) / 2);
  }

  .notices-title {
    margin: 0;
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
    color: var(--wt-color-text-muted);
    text-transform: uppercase;
  }

  .notice-list {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .notice {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2) var(--wt-space-3);
    padding: var(--wt-space-2) var(--wt-space-3);
    border: 1px solid var(--wt-color-border);
    border-left: var(--wt-space-1) solid var(--wt-color-primary);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
  }

  .notice.kind-void {
    border-left-color: var(--wt-color-danger);
  }

  .notice-kind {
    display: inline-flex;
    align-items: center;
    gap: var(--wt-space-1);
    font-weight: var(--wt-font-weight-bold);
    text-transform: uppercase;
  }

  .notice-body {
    display: flex;
    flex: 1 1 auto;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--wt-space-1) var(--wt-space-3);
    min-width: 0;
  }

  .notice-line {
    font-weight: var(--wt-font-weight-bold);
    overflow-wrap: anywhere;
  }

  /* A grid, so the text asks for its widest dish's width, not every dish's added up. */
  .notice-dishes {
    display: grid;
    flex-basis: 100%;
    gap: var(--wt-space-1);
    min-width: 0;
  }

  .notice-dish {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--wt-space-1) var(--wt-space-3);
    min-width: 0;
  }

  .notice-moved,
  .notice-rerouted,
  .notice-note {
    overflow-wrap: anywhere;
  }

  .notice-extra,
  .notice-station {
    flex-basis: 100%;
    font-weight: var(--wt-font-weight-bold);
    overflow-wrap: anywhere;
  }

  /* Emphasis by weight and a border, so "started" never rests on colour. */
  .notice-started {
    padding: 0 var(--wt-space-2);
    border: 1px solid var(--wt-color-danger);
    border-radius: var(--wt-radius-sm);
    font-weight: var(--wt-font-weight-bold);
    text-transform: uppercase;
  }

  .notice wt-button {
    margin-inline-start: auto;
  }
`;
