import { css, html } from "lit";

export const EMAIL_CODE_LENGTH = 6;

export const emailCodeDotsStyles = css`
  .email-code {
    display: flex;
    justify-content: center;
    gap: var(--wt-space-2);
    margin-block-end: var(--wt-space-4);
  }
  .email-code span {
    display: grid;
    place-items: center;
    inline-size: min(13%, var(--wt-tap-min));
    block-size: calc(var(--wt-tap-min) + var(--wt-space-3));
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    font-weight: var(--wt-font-weight-bold);
    font-size: var(--wt-font-size-xl);
  }
`;

export function emailCodeDots(code: string) {
  return html`<div class="email-code" aria-hidden="true">
    ${Array.from({ length: EMAIL_CODE_LENGTH }, (_, index) => html`<span>${code[index]}</span>`)}
  </div>`;
}
