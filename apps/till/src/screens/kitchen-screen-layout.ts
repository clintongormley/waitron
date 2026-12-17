import { css, unsafeCSS } from "lit";
import { PHONE_WIDTH } from "../widgets/chooser-styles.js";

export const kitchenScreenLayout = css`
  :host {
    display: block;
  }

  .screen {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-4);
    padding: var(--wt-space-4);
    --extra-room: calc(var(--board-messages, 0px) + var(--opening-messages, 0px));
    padding-bottom: calc(var(--wt-space-4) + var(--extra-room));
  }

  .screen[data-device-header] {
    gap: var(--wt-space-2);
    padding-block: 0 calc(var(--wt-space-5) + var(--extra-room));
    padding-inline: max(0px, calc(var(--wt-space-5) - var(--wt-page-padding, 0px)));
  }

  /* The top bar reaches the drill's edges; the content keeps its side inset inside the page's
     padding (--wt-screen-edge, where the shell gives the drill the window's edges). */
  .screen:has(> wt-top-bar) {
    --kitchen-edge: calc(var(--wt-space-4) + var(--wt-screen-edge, 0px));
    padding-block-start: 0;
    padding-inline: var(--kitchen-edge);
  }

  .screen > wt-top-bar {
    margin-inline: calc(-1 * var(--kitchen-edge));
  }

  @media ${unsafeCSS(PHONE_WIDTH)} {
    .screen:not(:has(> wt-top-bar)) {
      padding-inline: 0;
    }

    .screen:has(> wt-top-bar) {
      --kitchen-edge: calc(
        var(--wt-space-4) - var(--wt-page-padding, 0px) + var(--wt-screen-edge, 0px)
      );
    }

    .screen[data-device-header] {
      padding-inline: max(0px, calc(var(--wt-space-3) - var(--wt-page-padding, 0px)));
    }
  }
`;
