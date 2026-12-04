import { css, html } from "lit";

export function emptyReadMessage(message: string) {
  return html`<p class="empty-read-message message" role="status">${message}</p>`;
}

export const emptyReadMessageStyles = css`
  .empty-read-message {
    margin: 0;
    padding-block: var(--wt-space-6);
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-md);
    text-align: center;
  }
`;
