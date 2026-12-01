import { css, unsafeCSS } from "lit";
import { PHONE_WIDTH } from "../widgets/chooser-styles.js";

export const floorMapStyles = css`
  .map {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-3);
  }

  wt-floor-map {
    --wt-floor-map-filled-line: transparent;
    align-self: center;
    width: min(
      100%,
      calc(max(var(--wt-tap-min) * 6, 100dvh - var(--wt-tap-min) * 8) * var(--floor-map-ratio))
    );
    aspect-ratio: var(--floor-map-ratio);
  }

  @media ${unsafeCSS(PHONE_WIDTH)}, (max-height: 40rem) and (orientation: landscape) {
    wt-floor-map {
      --floor-map-tap-size: var(--wt-tap-min);
      min-height: calc(var(--wt-tap-min) + var(--wt-space-2) * 2);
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
`;
