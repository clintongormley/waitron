import { css, html, nothing, type ReactiveController, type LitElement } from "lit";
import { emptyReadMessage, emptyReadMessageStyles } from "../empty-read-message.js";
import { watchFirstRead, type FirstReadView } from "../first-read.js";
import { firstReadNotice, firstReadNoticeStyles, listReadShapes } from "../first-read-notice.js";
import { readStateCopy } from "../i18n/read-state-strings.js";
import type { WtButton } from "./wt-button.js";

export type TableReadError = { message: string; retry: () => unknown; unreachable?: boolean };

export class TableReadState implements ReactiveController {
  #view: FirstReadView = "quiet";
  #stop?: () => void;
  #retryFocused = false;

  constructor(private readonly host: LitElement & { loading: boolean }) {
    host.addController(this);
  }

  hostUpdate(): void {
    if (!this.host.isConnected || !this.host.loading) {
      this.#stopLoading();
    } else {
      this.#stop ??= watchFirstRead((view) => {
        this.#view = view;
        this.host.requestUpdate();
      });
    }
  }

  hostDisconnected(): void {
    this.#stopLoading();
    this.#retryFocused = false;
  }

  #stopLoading(): void {
    this.#stop?.();
    this.#stop = undefined;
    this.#view = "quiet";
  }

  hostUpdated(): void {
    if (!this.#retryFocused || this.host.loading) return;
    this.#retryFocused = false;
    const button = this.host.renderRoot.querySelector<WtButton>("[data-first-read-retry]");
    void button?.updateComplete.then(() => {
      if (button.isConnected && document.activeElement === document.body) button.focus();
    });
  }

  error({ message, retry, unreachable }: TableReadError, inline: boolean) {
    return firstReadNotice(
      unreachable ? "unreachable" : { failed: message },
      readStateCopy(document.documentElement.lang),
      () => {
        this.#retryFocused =
          this.host.shadowRoot?.activeElement?.hasAttribute("data-first-read-retry") ?? false;
        return retry();
      },
      inline,
    );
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

  .table-body {
    display: flex;
    align-items: stretch;
    flex: 1 1 auto;
    min-block-size: 0;
    gap: var(--wt-space-3);
  }

  .table-rows:has(> [data-first-read-failed]) {
    position: relative;
  }

  .table-rows:has(> [data-first-read-failed]) > .scroll {
    isolation: isolate;
  }

  .table-rows:has(> [data-first-read-failed]:not(.inline))
    > :is(.scroll, [data-first-read-failed]) {
    grid-area: 1 / 1;
  }

  .table-rows > [data-first-read-failed]:not(.inline) {
    position: relative;
    align-self: start;
    inset: auto;
    margin-block-start: var(--wt-refusal-heading-size);
  }

  /* Over kept rows the refusal comes first and the panel directly under it, so neither hides the other. */
  .table-rows[data-refusal]:has(> [data-first-read-failed]:not(.inline)) {
    grid-template-rows: auto 1fr;
  }

  .table-rows[data-refusal]:has(> [data-first-read-failed]:not(.inline)) > .scroll {
    grid-area: 1 / 1 / 3 / 2;
  }

  .table-rows[data-refusal] > [data-first-read-failed]:not(.inline) {
    grid-area: 2 / 1;
    margin-block-start: var(--wt-space-2);
  }

  .table-rows:has(> [data-first-read-failed]:not(.inline)) > .scroll tbody {
    opacity: var(--wt-opacity-disabled);
  }

  .table-loading {
    block-size: fit-content;
    position: relative;
  }

  .table-rows[data-refusal] > .table-loading .first-read-notice[data-stage="waiting"] {
    inset-block: auto calc(var(--wt-space-4) + 1px);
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
