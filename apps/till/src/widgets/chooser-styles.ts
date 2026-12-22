import { css, unsafeCSS } from "lit";

/** The till's phone width. */
export const PHONE_WIDTH = "(max-width: 40rem)";

/** A phone held upright: for a window whose buttons, stacked on a phone held sideways, would
 * cover the text above them. */
export const UPRIGHT_PHONE = `${PHONE_WIDTH} and (orientation: portrait)`;

export const POS_WIDE = "(min-width: 800px)";

/** A phone on its side. */
export const LANDSCAPE_PHONE = "(max-height: 480px) and (orientation: landscape)";

/** A window under 500 px tall. */
export const SHORT_WINDOW = "(max-height: 499.98px)";

/**
 * The till's placement of `wt-language-chooser`: `.language-corner` holds it, after the theme
 * chooser, at the top right on a screen with no top bar, and at phone width the trigger shows the
 * short code. The breakpoint is a literal because a media query cannot read a token.
 */
export const chooserStyles = css`
  .language-corner {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: var(--wt-space-1);
    padding-block-end: var(--wt-space-3);
  }

  wt-menu-row wt-language-chooser {
    --wt-sheet-row-divider-width: 0px;
  }

  @media ${unsafeCSS(PHONE_WIDTH)} {
    .language-corner wt-language-chooser::part(name) {
      display: none;
    }

    .language-corner wt-language-chooser::part(code) {
      display: inline;
    }
  }
`;
