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
  }
`;
