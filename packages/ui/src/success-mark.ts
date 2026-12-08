import { css, html } from "lit";
import "./components/wt-icon.js";

export const largeSuccessMarkStyles = css`
  .large-success-mark {
    display: grid;
    place-items: center;
    inline-size: calc(var(--wt-tap-min) + var(--wt-space-3));
    block-size: calc(var(--wt-tap-min) + var(--wt-space-3));
    border-radius: var(--wt-radius-full);
    background: var(--wt-color-success);
    color: var(--wt-color-on-success);
  }

  .large-success-mark wt-icon {
    inline-size: var(--wt-space-6);
    block-size: var(--wt-space-6);
    color: inherit;
  }
`;

export const largeSuccessMark = html`<div class="large-success-mark" aria-hidden="true">
  <wt-icon name="check"></wt-icon>
</div>`;
