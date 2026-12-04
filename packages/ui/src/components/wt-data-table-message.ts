import { css, html, nothing } from "lit";
import { emptyReadMessage, emptyReadMessageStyles } from "../empty-read-message.js";

export function tableMessage(message: string, action?: string) {
  return html`<div class="empty">
    ${emptyReadMessage(message)} ${action ? html`<slot name=${action}></slot>` : nothing}
  </div>`;
}

export const tableMessageStyles = css`
  ${emptyReadMessageStyles}

  .empty .empty-read-message {
    padding-block: 0;
  }

  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--wt-space-4);
    padding: var(--wt-space-6);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
    text-align: center;
  }
`;
