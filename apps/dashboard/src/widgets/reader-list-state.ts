import { css, html } from "lit";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-spinner.js";
import { t } from "../i18n/t.js";

export const readerListStateStyles = css`
  .reader-list-state {
    display: flex;
    align-items: center;
    gap: var(--wt-space-3);
    padding: var(--wt-space-4);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
    color: var(--wt-color-text-muted);
  }
  .reader-list-state.failed {
    border-color: var(--wt-color-danger);
    background: var(--wt-color-notice-danger-tint);
    color: var(--wt-color-text);
  }
  .reader-list-state.failed + wt-data-table {
    margin-top: var(--wt-space-3);
  }
  .reader-list-state .words {
    flex: 1;
    margin: 0;
  }
  .reader-list-state .words strong {
    display: block;
  }
`;

const NO_ANSWER = new Set(["connection.failed", "connection.timed_out"]);

/** Stands in the readers table's place while its list has not arrived. */
export function readersLoading() {
  return html`<div class="reader-list-state" data-test="readers-loading" role="status">
    <wt-spinner decorative></wt-spinner>
    <span>${t("payments.readers_loading")}</span>
  </div>`;
}

/** Says the readers list read failed with `code`; above the table when an earlier read filled it. */
export function readersLoadFailed(code: string, retry: () => void) {
  return html`<div class="reader-list-state failed" data-test="readers-load-failed" role="alert">
    <p class="words">
      <strong data-test="readers-load-failed-title">${t("payments.readers_load_failed")}</strong>
      <span data-test="readers-load-failed-cause"
        >${t(NO_ANSWER.has(code) ? "payments.readers_no_answer" : "request.unsuccessful")}</span
      >
    </p>
    <wt-button variant="secondary" data-test="readers-retry" @click=${retry}
      >${t("payments.readers_retry")}</wt-button
    >
  </div>`;
}
