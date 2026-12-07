import { html, nothing, type TemplateResult } from "lit";
import { t } from "../i18n/t.js";
import type { RefreshList, RefreshRetry } from "../state/till-app-types.js";

export function renderRefreshNotice(
  list: RefreshList | "both",
  retry: RefreshRetry | undefined,
  retryRefresh: () => Promise<void>,
): TemplateResult {
  // The status region stays in the page and holds only the message, so the countdown's ticks never
  // change what it announces.
  return html`<div
    class="refresh-notice"
    data-refresh-notice=${list}
    ?data-active=${retry !== undefined}
  >
    <p class="refresh-message" role="status" data-danger-title>
      ${retry === undefined ? "" : t(retry.messageKey)}
    </p>
    ${
      retry === undefined
        ? nothing
        : html`<p class="refresh-countdown">
              ${
                retry.inFlight
                  ? t("refresh.retrying")
                  : retry.secondsLeft === 1
                    ? t("refresh.retry_in_one")
                    : t("refresh.retry_in").replace("{n}", String(retry.secondsLeft))
              }
            </p>
            <wt-button
              variant="secondary"
              data-refresh-retry
              .loading=${retry.inFlight}
              @click=${() => void retryRefresh()}
              >${t("server.try_again")}</wt-button
            >`
    }
  </div>`;
}
