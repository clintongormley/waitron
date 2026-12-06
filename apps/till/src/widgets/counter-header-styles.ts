import { css } from "lit";

export const counterStripItems = ".till-strip > .tabs, .counter-shortcuts > *";

export const counterHeaderStyles = css`
  .till-strip {
    display: flex;
    flex: 1;
    min-width: 0;
    overflow-x: auto;
    align-items: center;
    gap: var(--wt-space-2);
  }

  .till-strip > .tabs,
  .counter-shortcuts > * {
    flex: none;
  }

  .head.phone .till-strip .tabs {
    flex: none;
  }

  /* Keep an open zone picker mounted when rotation changes which row scrolls. */
  .counter-navigation,
  .counter-shortcuts:not(.till-strip) {
    display: contents;
  }

  [data-counter-zones]::part(trigger) {
    min-height: var(--wt-tap-min);
    padding: var(--wt-space-2) var(--wt-space-3);
    font-weight: var(--wt-font-weight-bold);
  }

  [data-counter-zones][data-active]::part(trigger) {
    background: var(--wt-color-surface-raised);
    border-color: var(--wt-color-border);
  }

  .head .tab[aria-selected="true"],
  :is(.till-strip, .counter-navigation) > .tabs .tab[aria-pressed="true"],
  .head [data-counter-zones][data-active]::part(trigger) {
    position: relative;
  }

  .head .tab[aria-selected="true"]::after,
  :is(.till-strip, .counter-navigation) > .tabs .tab[aria-pressed="true"]::after,
  .head [data-counter-zones][data-active]::part(trigger)::after {
    content: "";
    position: absolute;
    inset: auto var(--wt-space-2) 0;
    border-block-end: var(--wt-field-line-width-active) solid var(--wt-color-primary);
    pointer-events: none;
  }

  .head[data-narrow-counter] {
    flex-wrap: wrap;
  }

  .counter-shortcuts.edge-fade {
    --fade-width: var(--wt-space-4);
    scroll-padding-inline: var(--fade-start) var(--fade-end);
  }

  .head[data-narrow-counter] .tabs {
    flex: 0 0 100%;
    overflow: visible;
    order: -1;
  }

  .head[data-inline-counter] {
    flex-wrap: wrap;
  }

  .head[data-inline-counter] .till-strip {
    flex-basis: max-content;
    max-inline-size: 100%;
  }

  .head[data-inline-counter] .session {
    margin-inline-start: auto;
  }

  .head[data-inline-counter] .till-strip > .tabs {
    flex: 1 1 auto;
    gap: var(--wt-space-1);
  }

  [data-inline-counter] .counter-prefix {
    display: none;
  }

  [data-inline-counter] [data-counter-zones] {
    flex: 0 1 auto;
  }

  :is([data-narrow-counter], [data-inline-counter]) [data-counter-zones] {
    min-inline-size: 0;
  }

  :is([data-narrow-counter], [data-inline-counter]) [data-counter-zones]::part(trigger) {
    max-inline-size: 100%;
  }

  :is([data-narrow-counter], [data-inline-counter]) [data-counter-zones] > [slot="trigger"] {
    display: flex;
    gap: var(--wt-space-1);
    padding: 0;
    white-space: nowrap;
  }

  :is([data-narrow-counter], [data-inline-counter]) [data-counter-zones] > [slot="trigger"] > span {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  :is([data-till-menu], .head [data-test="more-menu"]) > wt-count-badge {
    inset-block-start: calc(-1 * var(--wt-space-1));
    inset-inline-end: calc(-1 * var(--wt-space-1));
  }

  :is([data-till-menu], .head [data-test="more-menu"]) > wt-count-badge::part(badge) {
    min-width: var(--wt-space-4);
    line-height: var(--wt-space-4);
  }

  .transfer-menu-value {
    display: inline-flex;
    align-items: center;
    gap: var(--wt-space-1);
    margin-inline-start: auto;
    color: var(--wt-color-text-muted);
  }
`;
