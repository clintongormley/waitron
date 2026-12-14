import { css, unsafeCSS } from "lit";
import { LANDSCAPE_PHONE, PHONE_WIDTH } from "../widgets/chooser-styles.js";

export const tillLockPhoneStyles = css`
  @media not all and ${unsafeCSS(LANDSCAPE_PHONE)} {
    .pin-screen:has(.email-code) .pin-heading {
      margin-block-end: var(--wt-space-3);
    }

    .pin-screen .pin-dots:has(+ .pad-wrap) {
      margin-block: var(--wt-space-2) var(--wt-space-3);
    }
  }

  @media ${unsafeCSS(PHONE_WIDTH)} {
    .pin-screen {
      min-block-size: 0;
    }

    .language-corner:has(+ .pin-screen .recovery-link),
    .pin-screen:has(.recovery-link) {
      --pin-space-reduction: clamp(
        0px,
        calc((832px - 100dvh + var(--wt-till-page-bottom, 0px)) / 5),
        var(--wt-space-5)
      );
    }

    .language-corner {
      padding-block-end: max(0px, calc(var(--wt-space-3) - var(--pin-space-reduction, 0px)));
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

    .pin-screen:has(.recovery-back) .pad-wrap {
      --pin-key-min: calc(var(--wt-tap-min) + var(--wt-space-1));
    }

    .pin-screen .pad-wrap > till-numeric-pad {
      --wt-till-keypad-row-height: calc((100cqb - 3 * var(--wt-space-2)) / 4);
    }

    .pin-screen .switch-place {
      padding-block-start: max(
        0px,
        calc(
          max(var(--wt-space-3), var(--wt-space-6) - var(--wt-till-page-bottom, 0px) / 8) - var(
              --pin-space-reduction,
              0px
            )
        )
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
    margin-top: max(0px, calc(var(--wt-space-3) - var(--pin-space-reduction, 0px)));
  }

  .actions wt-button {
    flex: 1;
    min-inline-size: 0;
  }

  .actions .cancel::part(button) {
    overflow-wrap: anywhere;
  }

  .pin-screen .actions wt-button::part(button) {
    block-size: 100%;
  }

  @media ${unsafeCSS(PHONE_WIDTH)} {
    .actions .submit {
      flex: none;
    }
  }

  .recovery-link,
  .recovery-initials {
    align-self: center;
  }

  .recovery-link {
    --wt-action-text: var(--wt-color-primary-text);
  }

  .recovery-back {
    margin-block-end: var(--wt-space-6);
  }

  .recovery-back::part(bar) {
    min-block-size: var(--wt-tap-min);
    padding-inline: var(--wt-space-3);
    border: 0;
    background: transparent;
  }

  .recovery-initials {
    margin-block-end: var(--wt-space-3);
  }
`;
