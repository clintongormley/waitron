import { css, html, nothing, type ReactiveController, type ReactiveControllerHost } from "lit";
import { emptyReadMessage, emptyReadMessageStyles } from "../empty-read-message.js";
import { watchFirstRead, type FirstReadView } from "../first-read.js";
import { firstReadNotice, firstReadNoticeStyles, listReadShapes } from "../first-read-notice.js";
import { readStateCopy } from "../i18n/read-state-strings.js";

export type TableReadError = { message: string; retry: () => void };

export function tableReadError({ message, retry }: TableReadError) {
  return firstReadNotice(
    { failed: message },
    readStateCopy(document.documentElement.lang),
    retry,
    true,
  );
}

export class TableLoading implements ReactiveController {
  #view: FirstReadView = "quiet";
  #stop?: () => void;

  constructor(private readonly host: ReactiveControllerHost & HTMLElement & { loading: boolean }) {
    host.addController(this);
  }

  hostUpdate(): void {
    if (!this.host.isConnected || !this.host.loading) {
      this.hostDisconnected();
    } else {
      this.#stop ??= watchFirstRead((view) => {
        this.#view = view;
        this.host.requestUpdate();
      });
    }
  }

  hostDisconnected(): void {
    this.#stop?.();
    this.#stop = undefined;
    this.#view = "quiet";
  }

  render(message: string) {
    return html`<div class="table-loading">
      <span class="visually-hidden" role="status"
        >${this.#view === "waiting" ? nothing : message}</span
      >
      ${this.#view === "quiet" ? nothing : listReadShapes()}
      ${this.#view === "waiting" ? firstReadNotice(this.#view, readStateCopy(document.documentElement.lang)) : nothing}
    </div>`;
  }
}

export function tableMessage(message: string, action?: string) {
  return html`<div class="empty">
    ${emptyReadMessage(message)} ${action ? html`<slot name=${action}></slot>` : nothing}
  </div>`;
}

export const tableMessageStyles = css`
  ${emptyReadMessageStyles}
  ${firstReadNoticeStyles}

  .table-loading {
    position: relative;
  }

  .table-loading .read-list-shapes {
    border-radius: var(--wt-radius-md);
  }

  .table-loading wt-placeholder {
    min-block-size: var(--wt-tap-min);
  }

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
