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

  .first-read-notice {
    position: absolute;
    inset-block-start: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
    inset-inline: 0;
    z-index: 1;
  }

  .first-read-notice:is([data-stage="waiting"], [data-first-read-failed]) {
    display: flex;
    align-items: flex-start;
    gap: var(--wt-space-2);
    padding: calc(var(--wt-space-2) + var(--wt-space-1) / 2)
      calc(var(--wt-space-3) + var(--wt-space-1) / 2);
    border-radius: calc(var(--wt-radius-md) + var(--wt-space-1) / 2);
    font-size: var(--wt-font-size-md);
    box-shadow: var(--wt-shadow-2);
  }

  .first-read-notice[data-stage="waiting"] {
    align-items: center;
    background: var(--wt-color-surface-lifted);
    color: var(--wt-color-text-muted);
  }

  .first-read-notice[data-first-read-failed] {
    background: var(--wt-color-tab-danger-tint);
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

  .first-read-notice strong {
    display: block;
    font-size: calc(var(--wt-font-size-md) + var(--wt-space-1) / 4);
  }

  .first-read-notice wt-button {
    margin-block-start: var(--wt-space-2);
  }

  @media (forced-colors: active) {
    .first-read-notice:is([data-stage="waiting"], [data-first-read-failed]) {
      outline: 1px solid CanvasText;
    }
  }
`;

export function firstReadNotice(
  view: FirstReadView | { failed: string },
  copy: { waiting: string; unreachable: string; connectionHint: string; retry: string },
  retry?: () => void,
) {
  const stage = typeof view === "object" ? "failed" : view;
  const waiting = stage === "waiting";
  const unreachable = stage === "unreachable";
  const failed = stage === "failed" || unreachable;
  return html`<div class="first-read-notice" data-stage=${stage} ?data-first-read-failed=${failed}>
    ${waiting ? html`<wt-spinner decorative></wt-spinner>` : nothing}
    ${
      failed
        ? html`<svg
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
    <div>
      <div role="status" data-first-read-status ?data-floor-read-failed=${failed}>
        ${
          waiting
            ? copy.waiting
            : unreachable
              ? html`<strong>${copy.unreachable}</strong> ${copy.connectionHint}`
              : typeof view === "object"
                ? html`<strong>${view.failed}</strong>`
                : nothing
        }
      </div>
      ${
        failed && retry !== undefined
          ? html`<wt-button data-floor-retry data-first-read-retry @click=${retry}
              >${copy.retry}</wt-button
            >`
          : nothing
      }
    </div>
  </div>`;
}
