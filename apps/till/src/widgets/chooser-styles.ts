import { css, unsafeCSS } from "lit";

/** The till's phone width. */
export const PHONE_WIDTH = "(max-width: 40rem)";

/** A phone on its side. */
export const LANDSCAPE_PHONE = "(max-height: 480px) and (orientation: landscape)";

/** The height a window is short under. */
export const SHORT_HEIGHT = 500;

/** A window under {@link SHORT_HEIGHT} tall. */
export const SHORT_WINDOW = `(max-height: ${SHORT_HEIGHT - 0.02}px)`;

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

  @media ${unsafeCSS(PHONE_WIDTH)} {
    wt-language-chooser::part(name) {
      display: none;
    }

    wt-language-chooser::part(code) {
      display: inline;
    }
  }
`;
