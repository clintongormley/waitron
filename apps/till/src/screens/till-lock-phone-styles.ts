import { css, unsafeCSS } from "lit";
import { PHONE_WIDTH } from "../widgets/chooser-styles.js";

export const tillLockPhoneStyles = css`
  @media ${unsafeCSS(PHONE_WIDTH)} {
    .pin-screen {
      min-block-size: 0;
    }

    /* The notice has the loose space. The pad can give up room after that space runs out. */
    .pin-screen .pad-wrap {
      --pin-key-min: max(
        calc(var(--wt-tap-min) + var(--wt-space-1)),
        calc(var(--pin-key-row-at-layout-height) - var(--wt-till-page-bottom, 0px))
      );
      flex: 0 1 calc(4 * var(--pin-key-row-at-layout-height) + 3 * var(--wt-space-2));
      min-block-size: calc(4 * var(--pin-key-min) + 3 * var(--wt-space-2));
      container-type: size;
    }

    .pin-screen .pad-wrap > till-numeric-pad {
      --wt-till-keypad-row-height: calc((100cqb - 3 * var(--wt-space-2)) / 4);
    }

    .pin-screen .switch-place {
      padding-block-start: max(
        var(--wt-space-3),
        calc(var(--wt-space-6) - var(--wt-till-page-bottom, 0px) / 8)
      );
    }

    /* The page pads a phone less than the till keeps its text from the edge. */
    .language-corner,
    .screen {
      inline-size: auto;
      margin-inline: calc(var(--wt-space-4) - var(--wt-page-padding, 0px));
    }
  }
`;

export const tillLockActionStyles = css`
  .actions {
    display: flex;
    gap: var(--wt-space-2);
    margin-top: var(--wt-space-3);
  }

  .actions wt-button {
    flex: 1;
    min-inline-size: 0;
  }

  .actions .cancel::part(button),
  .actions .recovery-link::part(button) {
    overflow-wrap: anywhere;
  }

  .actions:has(.recovery-link) .cancel::part(button),
  .actions .recovery-link::part(button) {
    padding-inline: var(--wt-space-1);
  }

  .pin-screen .actions wt-button::part(button) {
    block-size: 100%;
  }

  @media ${unsafeCSS(PHONE_WIDTH)} {
    .actions .submit {
      flex: none;
    }

    .actions:has(.recovery-link) .cancel {
      flex-grow: 1.3;
    }
  }

  .recovery-link,
  .recovery-initials {
    align-self: center;
  }

  .recovery-link {
    --wt-action-text: var(--wt-color-primary-text);
  }

  .recovery-initials {
    margin-block-end: var(--wt-space-3);
  }
`;
