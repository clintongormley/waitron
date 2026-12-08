import { css, html } from "lit";

export const largeSuccessMarkStyles = css`
  .large-success-mark {
    display: block;
    inline-size: calc(2 * var(--wt-space-6));
    block-size: calc(2 * var(--wt-space-6));
    color: var(--wt-color-success);
  }
`;

export const largeSuccessMark = html`<svg
  class="large-success-mark"
  viewBox="0 0 64 64"
  fill="none"
  stroke="currentColor"
  stroke-width="6"
  aria-hidden="true"
  focusable="false"
>
  <circle cx="32" cy="32" r="29" />
  <path d="M19 34l9 9 18-21" stroke-linecap="round" stroke-linejoin="round" />
</svg>`;
