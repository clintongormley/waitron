import { css, unsafeCSS } from "lit";
import { PHONE_WIDTH } from "../widgets/chooser-styles.js";

export const floorMapStyles = css`
  .map {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: var(--wt-space-3);
  }

  :host([data-wide-floor]) .map:has(> .map-card):has(> .tray) {
    flex-direction: row;
  }

  .map-card {
    position: relative;
    display: flex;
    flex: 1;
    min-inline-size: 0;
  }

  .map-card > till-floor-key {
    position: absolute;
    z-index: 1;
    inset-block-start: 0;
    inset-inline-end: 0;
    margin: var(--wt-space-1);
  }

  .map-card > [data-floor-refusal] {
    inset-block-start: 1px;
    inset-inline: 1px;
    border-start-start-radius: calc(var(--floor-map-radius) - 1px);
    border-start-end-radius: calc(var(--floor-map-radius) - 1px);
  }

  .map-card:has(> wt-banner[data-floor-refusal][action-label]:not([action-label=""])) {
    flex-direction: column;
    gap: var(--wt-space-1);
  }

  .map-card > wt-banner[data-floor-refusal][action-label]:not([action-label=""]) {
    position: relative;
    inset: auto;
    order: -1;
    flex: none;
  }

  :host([data-wide-floor]) .map-card + .tray {
    flex: 0 0 min(28%, calc(3 * var(--wt-tap-min)));
    align-content: start;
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
