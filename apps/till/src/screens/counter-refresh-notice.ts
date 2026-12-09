import { html, nothing, type TemplateResult } from "lit";
import { dangerPanelIcon } from "@waitron/ui/src/danger-panel.js";
import { t } from "../i18n/t.js";
import type { RefreshList, RefreshRetry } from "../state/till-app-types.js";
import { PAGE_NOTICE } from "../widgets/page-notices.js";

export function renderRefreshNotice(
  list: RefreshList | "both",
  retry: RefreshRetry | undefined,
  retryRefresh: () => Promise<void>,
): TemplateResult {
  // The status region stays in the page and holds only the message, so the countdown's ticks never
  // change what it announces.
  const message = retry === undefined ? "" : t(retry.messageKey);
  return html`<div
    class="refresh-notice ${retry === undefined ? "" : PAGE_NOTICE}"
    data-refresh-notice=${list}
    ?data-active=${retry !== undefined}
  >
    ${retry === undefined ? nothing : dangerPanelIcon("warning")}
    <div data-danger-words>
      <p class="refresh-message" role="status" data-danger-title>${message}</p>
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
            </p>`
      }
    </div>
    ${
      retry === undefined
        ? nothing
        : html`<wt-button
            variant="secondary"
            data-refresh-retry
            .loading=${retry.inFlight}
            @click=${() => void retryRefresh()}
            >${t("server.try_again")}</wt-button
          >`
    }
  </div>`;
}
