import { css, html } from "lit";

export const foldMarker = html`<span class="fold-marker" aria-hidden="true"></span>`;

export const foldMarkerStyles = css`
  .fold-marker {
    --fold-marker-half-base: calc(var(--wt-space-2) / 2 + var(--wt-space-1) / 4);
    --fold-marker-depth: calc(var(--wt-space-1) * 1.5);
    flex: none;
    inline-size: calc(2 * var(--fold-marker-half-base));
  }
  .fold-marker::before {
    content: "";
    display: inline-block;
    vertical-align: middle;
    border-block: var(--fold-marker-half-base) solid transparent;
    border-inline-start: var(--fold-marker-depth) solid currentColor;
  }
  [aria-expanded="true"] > .fold-marker::before {
    border: 0;
    border-inline: var(--fold-marker-half-base) solid transparent;
    border-block-start: var(--fold-marker-depth) solid currentColor;
  }
  @media (forced-colors: active) {
    .fold-marker::before {
      /* Keep the sides transparent so the contrast theme still draws a triangle. */
      forced-color-adjust: none;
      color: ButtonText;
    }
  }
`;
