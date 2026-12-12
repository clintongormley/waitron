import { css, html } from "lit";

export const pinDotsStyles = css`
  .pin-display {
    font-size: var(--wt-menu-row-label-size);
    color: var(--wt-color-text);
    line-height: 1;
    letter-spacing: var(--wt-space-4);
    margin-inline-end: calc(-1 * var(--wt-space-4));
  }
  .pad-wrap[inert] {
    opacity: 0.5;
  }
`;

export function pinDots(pin: string, hidden = false) {
  return html`<span class="pin-display" aria-hidden="true" ?hidden=${hidden}
    >${"●".repeat(pin.length)}</span
  >`;
}
