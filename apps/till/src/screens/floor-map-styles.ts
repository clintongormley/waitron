import { css, unsafeCSS } from "lit";
import { PHONE_WIDTH } from "../widgets/chooser-styles.js";

export const floorMapStyles = css`
  .map {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: var(--wt-space-3);
  }

  .first-floor-read.map {
    flex: 1;
  }

  wt-floor-map {
    --wt-floor-map-filled-line: transparent;
    flex: 1;
    min-block-size: calc(var(--wt-tap-min) * 3);
  }

  @media ${unsafeCSS(PHONE_WIDTH)} {
    wt-floor-map[data-room-paging] {
      --wt-floor-map-page-space: var(--wt-space-6);
    }
    wt-floor-map::part(page-hint) {
      display: inline-flex;
    }
    .screen[data-floor-footer]:has(> .map) {
      padding-block-start: var(--wt-space-3);
    }
  }

  @media ${unsafeCSS(PHONE_WIDTH)}, (max-height: 40rem) and (orientation: landscape) {
    wt-floor-map {
      --floor-map-tap-size: var(--wt-tap-min);
    }
  }
`;

export const floorZoneTabStyles = css`
  .tabs {
    display: flex;
    min-width: 0;
    overflow-x: auto;
    flex-wrap: nowrap;
    gap: var(--wt-space-2);
    padding: calc(var(--wt-space-1) * 1.5);
    scroll-padding-inline: calc(var(--wt-space-1) * 1.5);
  }
  /* While the tabs overflow, the first and last can scroll clear of an edge laid over each end. */
  .tabs[data-overflows] {
    padding-inline: calc(var(--wt-tap-min) + var(--wt-space-1) * 1.5);
    scroll-padding-inline: calc(var(--wt-tap-min) + var(--wt-space-1) * 1.5);
  }
  .tabs > * {
    flex: none;
    white-space: nowrap;
  }

  .zone-tab {
    position: relative;
    display: inline-flex;
    border-radius: var(--wt-radius-md);
  }

  /* Each family sets its tint and bar once; a zone's tab reads them. */
  [data-zone-state="forgotten"],
  [data-zone-state="overdue"] {
    --zone-tint: var(--wt-color-tab-danger-tint);
    --zone-bar: var(--wt-color-danger);
  }

  [data-zone-state="unavailable"],
  [data-zone-state="fire"],
  [data-zone-state="table-warning"],
  [data-zone-state="waiting"],
  [data-zone-state="clearing"],
  [data-zone-state="moving"] {
    --zone-tint: var(--wt-color-tab-warning-tint);
    --zone-bar: var(--wt-color-warning);
  }

  [data-zone-state="bill"] {
    --zone-tint: var(--wt-color-tab-bill-tint);
    --zone-bar: var(--wt-color-table-bill);
  }

  [data-zone-state="ready"] {
    --zone-tint: var(--wt-color-tab-ready-tint);
    --zone-bar: var(--wt-color-success);
  }

  [data-zone-state="delivery"],
  [data-zone-state="not-sent"] {
    --zone-tint: var(--wt-color-tab-seated-tint);
    --zone-bar: var(--wt-color-table-seated);
  }

  .zone-tab[data-zone-state] wt-button::part(button) {
    background: var(--zone-tint);
    box-shadow: inset 0 calc(var(--wt-space-1) * -1) 0 var(--zone-bar);
  }

  [data-tabs-edge] {
    position: relative;
    z-index: 1;
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    gap: var(--wt-space-1);
    inline-size: var(--wt-tap-min);
    min-height: var(--wt-tap-min);
    padding: 0;
    border: none;
    border-radius: var(--wt-radius-md);
    background: var(--zone-tint);
    box-shadow: inset 0 calc(var(--wt-space-1) * -1) 0 var(--zone-bar);
    color: var(--wt-color-text);
    font: inherit;
    cursor: pointer;
  }

  /* Laid over the strip's end: pulled back by its own width and the toolbar's gap, so the strip
     is as wide with an edge as without one. */
  [data-tabs-edge="start"] {
    margin-inline-end: calc((var(--wt-tap-min) + var(--wt-space-2)) * -1);
  }

  [data-tabs-edge="end"] {
    margin-inline-start: calc((var(--wt-tap-min) + var(--wt-space-2)) * -1);
  }

  [data-tabs-edge]:focus-visible {
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
  }

  .zone-tab wt-icon,
  [data-tabs-edge] wt-icon {
    color: inherit;
  }

  .zone-tab.filled-forgotten wt-button::part(button),
  [data-tabs-edge].filled-forgotten {
    background: var(--wt-color-danger);
    color: var(--wt-color-on-danger);
  }

  @media (forced-colors: active) {
    .zone-tab.filled-forgotten::after,
    [data-tabs-edge].filled-forgotten::after {
      content: "";
      position: absolute;
      inset: calc(var(--wt-space-1) / 2);
      border: calc(var(--wt-space-1) / 2) dotted CanvasText;
      border-radius: inherit;
      pointer-events: none;
    }
  }
`;
