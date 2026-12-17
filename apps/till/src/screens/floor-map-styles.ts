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

  :is(.map-card, .first-floor-read) > till-floor-key {
    position: absolute;
    z-index: 1;
    inset-block-start: 0;
    inset-inline-end: 0;
    margin: var(--wt-space-1);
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
    .screen[data-floor-footer]:has(> .map) > h1 {
      margin-block-end: calc(var(--wt-space-3) - var(--wt-space-4));
    }
    .screen[data-floor-footer]:has(> .map):not(:has(> h1)) {
      padding-block-start: var(--wt-space-3);
    }
  }

  @media ${unsafeCSS(PHONE_WIDTH)}, (max-height: 40rem) and (orientation: landscape) {
    wt-floor-map {
      --floor-map-tap-size: var(--wt-tap-min);
    }
  }
`;
