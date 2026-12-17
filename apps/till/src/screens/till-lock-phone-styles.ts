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

    .pin-screen:has(.recovery-link) {
      --pin-space-reduction: clamp(
        0px,
        calc((832px - 100dvh + var(--wt-till-page-bottom, 0px)) / 5),
        var(--wt-space-5)
      );
    }

    .pin-screen {
      --pin-key-rest: max(
        calc(var(--wt-tap-min) + var(--wt-space-1)),
        calc(var(--pin-key-row-at-layout-height) - var(--wt-till-page-bottom, 0px))
      );
      --pin-keys-can-give: calc(4 * (var(--pin-key-rest) - var(--wt-tap-min)));
    }

    /* The notice has the loose space. The pad can give up room after that space runs out. */
    .pin-screen .pad-wrap {
      --pin-key-min: var(--pin-key-rest);
      flex: 0 1 calc(4 * var(--pin-key-row-at-layout-height) + 3 * var(--wt-space-2));
      min-block-size: calc(4 * var(--pin-key-min) + 3 * var(--wt-space-2));
      container-type: size;
    }

    .pin-screen:has(> .form-message) .pad-wrap {
      --pin-key-min: max(var(--wt-tap-min), calc(var(--pin-key-rest) - var(--pin-keys-give) / 4));
    }

    .pin-screen:has(> .form-message) .pin-notices:not([role]) + .pad-wrap {
      --pin-keys-give: max(0px, calc(var(--pin-refusal-room) - var(--wt-tap-min)));
    }

    /* The pad's weight makes it shrink to its floor before the notice beside it gives anything. */
    .pin-screen:has(> .form-message) .pin-notices[role] + .pad-wrap {
      --pin-keys-give: var(--pin-refusal-room);
      flex-shrink: 1000000;
    }

    /* After the refusal rules: Forgot PIN's own red line leaves its keys at this floor. */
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

    .chooser-screen:not([data-paired-till]) {
      max-width: none;
    }

    /* The page pads a phone less than the till keeps its text from the edge. */
    .language-corner,
    [data-mode],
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
    flex: auto;
  }

  .actions .submit {
    flex-shrink: 0;
  }

  .actions .cancel {
    min-inline-size: 0;
  }

  .actions .cancel::part(button) {
    overflow-wrap: anywhere;
  }

  .pin-screen .actions wt-button::part(button) {
    block-size: 100%;
  }

  @media ${unsafeCSS(PHONE_WIDTH)} {
    .actions wt-button::part(button) {
      padding-inline: var(--wt-space-2);
    }
  }

  /* Reserve the spinner and gap so a name cannot wrap and move the keys during sign-in. */
  .actions .submit:not([loading])::part(button) {
    padding-inline: calc(var(--wt-space-1) + (var(--wt-font-size-lg) + var(--wt-space-1)) / 2);
  }

  .actions .submit[loading]::part(button) {
    gap: var(--wt-space-1);
    padding-inline: var(--wt-space-1);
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
