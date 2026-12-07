import "./components/wt-button.js";
import "./components/wt-placeholder.js";
import "./components/wt-spinner.js";
import { css, html, nothing } from "lit";
import type { FirstReadView } from "./first-read.js";

export const firstReadNoticeStyles = css`
  .first-content-read {
    position: relative;
    display: grid;
    gap: var(--wt-space-2);
    min-block-size: calc(var(--wt-tap-min) * 4);
    align-content: start;
  }

  .first-content-read wt-placeholder {
    min-block-size: var(--wt-tap-min);
  }

  .read-list-shapes {
    display: grid;
    gap: var(--wt-space-3);
    padding: var(--wt-space-4);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-lg);
    background: var(--wt-color-surface);
  }

  .read-list-shapes wt-placeholder:nth-child(2) {
    inline-size: 70%;
  }
  .read-list-shapes wt-placeholder:nth-child(3) {
    inline-size: 85%;
  }
  .read-list-shapes wt-placeholder:nth-child(4) {
    inline-size: 60%;
  }

  .first-read-notice {
    position: absolute;
    inset-block-start: var(--wt-space-3);
    inset-inline: 0;
    z-index: 1;
  }

  .read-list-shapes + .first-read-notice[data-stage="waiting"]:not(.inline) {
    inset-block-start: calc(var(--wt-space-4) + 1px);
    min-block-size: var(--wt-tap-min);
  }

  .first-read-notice.inline {
    position: relative;
    inset: auto;
    z-index: auto;
  }

  .first-read-notice:is([data-stage="waiting"], [data-first-read-failed]) {
    display: flex;
    align-items: center;
    gap: var(--wt-space-3);
    padding: var(--wt-space-3) var(--wt-space-4);
    border-radius: var(--wt-radius-lg);
    font-size: var(--wt-font-size-md);
  }

  .first-read-notice[data-stage="waiting"] {
    background: var(--wt-color-surface-lifted);
    color: var(--wt-color-text-muted);
    box-shadow: var(--wt-shadow-2);
  }

  .first-read-notice[data-first-read-failed] {
    flex-wrap: wrap;
    border: 1px solid var(--wt-color-danger-pulse-dim);
    background: var(--wt-color-notice-danger-tint);
    color: var(--wt-color-text);
  }

  .first-read-notice wt-spinner {
    --wt-spinner-track: var(--wt-color-border);
    --wt-spinner-arc: var(--wt-color-primary);
    flex: none;
    inline-size: var(--wt-space-4);
    block-size: var(--wt-space-4);
  }

  .first-read-notice svg {
    flex: none;
    inline-size: calc(var(--wt-space-5) - var(--wt-space-1) / 2);
    block-size: calc(var(--wt-space-5) - var(--wt-space-1) / 2);
    color: var(--wt-color-danger);
  }

  .first-read-notice :is([role="alert"], [role="status"]):not([data-first-read-status]) {
    position: absolute;
  }

  .first-read-notice [data-floor-read-failed] {
    flex: 1 1 min(calc(var(--wt-tap-min) * 3), 100%);
  }

  .first-read-notice wt-button {
    flex: none;
    margin-inline-start: auto;
  }

  @media (forced-colors: active) {
    .first-read-notice:is([data-stage="waiting"], [data-first-read-failed]) {
      outline: 1px solid CanvasText;
    }
  }
`;

export function firstReadNotice(
  view: FirstReadView | { failed: string },
  copy: { waiting: string; retry: string; unreachable?: string; connectionHint?: string },
  retry?: (() => void) | { whileWaiting: () => void },
  inline = false,
  retrying = false,
) {
  const stage = typeof view === "object" ? "failed" : view;
  const waiting = stage === "waiting";
  const unreachable = stage === "unreachable";
  const failed = stage === "failed" || unreachable;
  const retryAction =
    failed && typeof retry === "function"
      ? retry
      : waiting && typeof retry === "object"
        ? retry.whileWaiting
        : undefined;
  const errorMessage = unreachable
    ? html`<strong>${copy.unreachable}</strong> ${copy.connectionHint}`
    : typeof view === "object"
      ? view.failed
      : nothing;
  return html`<div
    class=${inline ? "first-read-notice inline" : "first-read-notice"}
    data-stage=${stage}
    ?data-first-read-failed=${failed}
  >
    ${waiting ? html`<wt-spinner decorative></wt-spinner>` : nothing}
    ${
      failed
        ? html`<svg
            data-danger-icon
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path
              d=${
                unreachable
                  ? "M2 8.5a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0M12 19h.01M3 3l18 18"
                  : "M12 3 2 21h20L12 3ZM12 9v5m0 3h.01"
              }
            />
          </svg>`
        : nothing
    }
    <div role="status" ?data-first-read-status=${!failed}>${waiting ? copy.waiting : nothing}</div>
    <div
      role="alert"
      ?data-first-read-status=${failed}
      ?data-floor-read-failed=${failed}
      ?data-danger-title=${failed}
    >
      ${errorMessage}
    </div>
    ${
      retryAction !== undefined
        ? html`<wt-button
            variant="secondary"
            data-floor-retry
            data-first-read-retry
            ?loading=${retrying}
            @click=${retryAction}
            >${copy.retry}</wt-button
          >`
        : nothing
    }
  </div>`;
}

export function listReadShapes() {
  return html`<div class="read-list-shapes" aria-hidden="true">
    <wt-placeholder></wt-placeholder><wt-placeholder></wt-placeholder>
    <wt-placeholder></wt-placeholder><wt-placeholder></wt-placeholder>
  </div>`;
}
