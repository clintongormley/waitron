import { css, html, nothing } from "lit";
import type { ServerRouter, ServerWaitingFor } from "../api/server-router.js";
import { codeMessage } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import { t } from "../i18n/t.js";

export const serverConnectionNoticeStyles = css`
  .banner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: var(--wt-space-2);
    margin: 0 0 var(--wt-space-3);
    padding: var(--wt-space-2) var(--wt-space-3);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
    color: var(--wt-color-text-muted);
    text-align: center;
  }
`;

function serverWaitingText(waitingFor: ServerWaitingFor | undefined): string {
  return t(waitingFor === "bucket" ? "server.checking_backup" : "server.waiting_sales");
}

/** While no box answers, `check` is the notice's one button, which asks the boxes again. */
export function serverConnectionNotice(
  noBoxAnswering: boolean,
  waitingFor?: ServerWaitingFor,
  check?: { label: StringKey; run: () => void },
) {
  return html`<div class="banner" role="status" ?data-no-box=${noBoxAnswering}>
    <span>${noBoxAnswering ? t("server.none_answering") : serverWaitingText(waitingFor)}</span>
    ${
      noBoxAnswering && check !== undefined
        ? html`<wt-button variant="secondary" @click=${check.run}>${t(check.label)}</wt-button>`
        : nothing
    }
  </div>`;
}

export function attendanceConnectionRefusal(router: ServerRouter | undefined, write: boolean) {
  if (router?.noBoxAnswering) return t("server.none_answering");
  if (router?.waiting !== false) return serverWaitingText(router?.waitingFor);
  return codeMessage(write ? "attendance.write_failed" : "attendance.read_failed");
}
