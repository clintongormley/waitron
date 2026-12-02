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

  @media ${unsafeCSS(PHONE_WIDTH)} {
    .screen:not(:has(> wt-top-bar)) {
      padding-inline: 0;
    }

    .screen:has(> wt-top-bar) {
      padding-block-start: 0;
      padding-inline: calc(var(--wt-space-4) - var(--wt-page-padding, 0px));
    }

    .screen > wt-top-bar {
      margin-inline: calc(-1 * var(--wt-space-4));
    }
  }
`;
