import { css, unsafeCSS } from "lit";
import { edgeFadeStyles } from "@waitron/ui/src/edge-fade.js";
import { PHONE_WIDTH } from "../widgets/chooser-styles.js";

export const tillStationScreenStyles = css`
  /* Leave room for the localized Counter label when the station name fills the middle. */
  wt-top-bar[data-counter-back]::part(heading) {
    max-inline-size: calc(
      100cqi - 2 * (var(--wt-tap-min) + 2 * var(--wt-space-6) + var(--wt-space-5))
    );
  }

  .title {
    margin: 0;
    font-size: var(--wt-font-size-xl);
    font-weight: var(--wt-font-weight-bold);
  }

  /* A sibling of the header, never inside it, so the out-of-date banner survives when an embedded
     card host drops the header. */
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2);
  }

  .picker {
    max-width: none;
  }

  .stale {
    margin: 0;
  }

  .printer-down {
    margin: 0;
  }

  .stale[data-stale],
  .printer-down {
    flex-basis: 100%;
    padding: var(--wt-space-2) var(--wt-space-3);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-warning);
    color: var(--wt-color-on-warning);
    font-weight: var(--wt-font-weight-bold);
  }

  ${edgeFadeStyles}
  .station-tabs::part(tablist),
  .station-controls {
    opacity: var(--kitchen-board-opacity, 1);
  }
  .station-controls {
    --fade-width: calc(2 * var(--wt-space-6));
    overflow-x: auto;
    scroll-padding-inline: var(--wt-space-1);
    padding: var(--wt-space-1);
  }
  .station-controls > div {
    width: max-content;
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: max-content;
    justify-content: start;
    gap: 0 var(--wt-space-2);
  }
  .screen[data-device-header]:has(.station-controls) {
    gap: 0;
  }
  @media not all and ${unsafeCSS(PHONE_WIDTH)} {
    .screen:has(.station-controls) till-kitchen-device-header {
      margin-block-end: calc(-1 * var(--wt-space-1));
    }
  }
  [slot="status"] .station-controls {
    padding-block-end: var(--wt-space-4);
  }
  [slot="status"] > [data-first-read-failed] {
    margin-block-end: var(--wt-space-4);
  }
  .station-controls till-station-today {
    display: contents;
  }
  .device-station {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-3);
  }

  [slot="status"] :is(.stale[data-stale], .printer-down, .unavailable),
  .printer-down[slot="status"] {
    margin-block-end: var(--wt-space-2);
  }

  .station-name {
    margin: 0;
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-font-weight-bold);
  }

  .choose-again {
    margin: 0;
  }

  .empty {
    margin: 0;
    padding: var(--wt-space-4);
    color: var(--wt-color-text-muted);
    text-align: center;
  }
`;
