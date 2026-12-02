import { css, html } from "lit";
import type { ServerRouter, ServerWaitingFor } from "../api/server-router.js";
import { codeMessage } from "../i18n/codes.js";
import { t } from "../i18n/t.js";

export const serverConnectionNoticeStyles = css`
  .banner {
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

export function serverConnectionNotice(noBoxAnswering: boolean, waitingFor?: ServerWaitingFor) {
  return html`<div class="banner" role="status">
    <span>${noBoxAnswering ? t("server.none_answering") : serverWaitingText(waitingFor)}</span>
  </div>`;
}

export function attendanceConnectionRefusal(router: ServerRouter | undefined, write: boolean) {
  if (router?.noBoxAnswering) return t("server.none_answering");
  if (router?.waiting !== false) return serverWaitingText(router?.waitingFor);
  return codeMessage(write ? "attendance.write_failed" : "attendance.read_failed");
}
