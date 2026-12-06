import { css, unsafeCSS } from "lit";
import { PHONE_WIDTH } from "../widgets/chooser-styles.js";

export const floorMapStyles = css`
  .map {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: var(--wt-space-3);
  }

  :host([data-wide-floor]) .map:has(> wt-floor-map):has(> .tray) {
    flex-direction: row;
  }

  :host([data-wide-floor]) .map > wt-floor-map {
    min-inline-size: 0;
  }

  :host([data-wide-floor]) wt-floor-map + .tray {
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
    wt-floor-map[data-room-paging] {
      --wt-floor-map-page-gap: var(--wt-space-6);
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
