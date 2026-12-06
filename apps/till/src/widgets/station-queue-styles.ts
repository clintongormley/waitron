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

  .empty {
    margin: 0;
    padding: var(--wt-space-4);
    color: var(--wt-color-text-muted);
    text-align: center;
  }

  .kanban {
    display: flex;
    flex-wrap: wrap;
    align-items: stretch;
    gap: var(--wt-space-3);
  }

  /* The control measures fit with wrapping allowed, so a row that fits only by wrapping a name
     would wrap it rather than scroll. */
  .column-tabs::part(button) {
    white-space-collapse: preserve-breaks;
    text-wrap: nowrap;
  }

  /* The control's template puts a line break before each label, which preserve-breaks would draw
     as an empty first line; the strut above it takes that line back. expectNameOverCount in
     station-queue.test.ts fails if that line break goes. */
  .column-tabs::part(button)::before {
    margin-block-end: -1lh;
  }

  .column-tabs::part(attention) {
    box-shadow: 0 var(--wt-space-1) 0 var(--wt-color-danger);
  }

  .ticket {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
    min-width: var(--wt-till-station-ticket-min-width);
    padding: var(--wt-space-3);
    border: 1px solid var(--wt-color-border);
    border-top: var(--wt-space-1) solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
  }

  .kitchen-note {
    margin: 0;
    padding: var(--wt-space-2);
    color: var(--wt-color-text);
    background: var(--wt-color-surface);
    overflow-wrap: anywhere;
  }

  .ticket-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2);
    min-height: var(--wt-tap-min);
    border: none;
    border-bottom: 1px solid var(--wt-color-border);
  }

  button.ticket-head {
    width: 100%;
    margin: 0;
    padding: 0;
    background: none;
    color: var(--wt-color-text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .number {
    font-weight: var(--wt-font-weight-bold);
  }

  .label {
    color: var(--wt-color-text);
  }

  .age {
    margin-left: auto;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }

  .elsewhere {
    border-top: 1px solid var(--wt-color-border);
    padding-top: var(--wt-space-2);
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

  /* A button sizes to its content, not its container. */
  .lines .line {
    width: 100%;
  }

  button.line {
    cursor: pointer;
  }

  .movable {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--wt-space-1);
    margin-bottom: var(--wt-space-1);
  }

  .line-modifiers,
  .line-customisation {
    gap: 0;
  }

  .line-main {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--wt-space-2);
    width: 100%;
  }

  /* The dish label (qty × name) — the primary text a cook reads. Truncates rather than wrapping so
         a long name never blows out the cell/line width (min-width:0 lets a flex child shrink). */
  .line-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .line-move {
    overflow-wrap: anywhere;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }

  .line-state {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }

  .line-station,
  .notice-station {
    display: block;
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
  }

  /* The age band along the card's top, never behind text (D7). */
  .ticket.age-fresh {
    border-top-color: var(--wt-color-success);
  }

  .ticket.age-warm {
    border-top-color: var(--wt-color-warning);
  }

  .ticket.age-overdue,
  .ticket.age-forgotten {
    border-color: var(--wt-color-danger);
  }

  /* A board card in a column fills it. */
  .column .ticket {
    min-width: 0;
  }

  /* Every dish held: dashed, as a held line is, with no age band. */
  .ticket.held {
    border-style: dashed;
    border-color: var(--wt-color-field-line);
  }

  /* .flash is set only while reduced motion is not asked for; the @media rule also stops a card
         drawn before the preference changed. */
  .ticket.age-forgotten.flash {
    animation: age-forgotten-flash var(--wt-duration-pulse-fast) ease-in-out infinite;
  }

  @keyframes age-forgotten-flash {
    50% {
      border-color: var(--wt-color-danger-pulse-dim);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .ticket.age-forgotten.flash {
      animation: none;
    }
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

  .course-head {
    margin: var(--wt-space-1) 0 0;
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
    color: var(--wt-color-text-muted);
    text-transform: uppercase;
  }

  .goes-with {
    margin: 0;
    font-size: var(--wt-font-size-sm);
    color: var(--wt-color-text-muted);
  }

  .held-note {
    font-weight: var(--wt-font-weight-normal);
    text-transform: none;
  }

  /* Warning chips — the printing-problem tell and the late-send mark — words first so neither rests on colour. */
  .print-problem,
  .after-period {
    padding: var(--wt-space-1) var(--wt-space-2);
    border-radius: var(--wt-radius-sm);
    background: var(--wt-color-warning);
    color: var(--wt-color-on-warning);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
  }

  .print-problem {
    align-self: flex-start;
    margin: 0;
  }

  .whole-ticket {
    display: inline-block;
    align-self: flex-start;
    padding: 0 var(--wt-space-2);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-sm);
    color: var(--wt-color-text);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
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
