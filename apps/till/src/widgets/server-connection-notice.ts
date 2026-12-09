import { css, html, unsafeCSS, type CSSResult } from "lit";
import "@waitron/ui/src/components/wt-banner.js";
import type { ServerRouter, ServerWaitingFor } from "../api/server-router.js";
import { codeMessage } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import { t } from "../i18n/t.js";
import { PAGE_NOTICE } from "./page-notices.js";

export const serverConnectionNoticeStyles = css`
  wt-banner[data-server-notice] {
    margin-block-end: var(--wt-space-3);
  }
`;

/** The shared shadow barely shows on the dark page, so the floating panel matched by `at` adds a
 * second layer that paints only in dark theme. */
export function floatingPanelShadow(at: string): CSSResult {
  return css`
    ${unsafeCSS(at)}::part(bar) {
      box-shadow:
        var(--wt-shadow-2),
        0 var(--wt-space-1) var(--wt-space-3) light-dark(transparent, var(--wt-color-scrim)),
        0 var(--wt-space-2) var(--wt-space-5) var(--wt-space-1)
          light-dark(transparent, var(--wt-color-scrim));
    }
  `;
}

/** The panel matched by `at` floats over what follows it, its top where it would sit in the page,
 * and takes no room. */
export function floatingServerNotice(at: string): CSSResult {
  return css`
    ${unsafeCSS(at)} {
      position: relative;
      z-index: 1;
      block-size: 0;
      margin-block-end: 0;
    }

    ${floatingPanelShadow(at)}
  `;
}

function serverWaitingText(waitingFor: ServerWaitingFor | undefined): string {
  return t(waitingFor === "bucket" ? "server.checking_backup" : "server.waiting_sales");
}

/** `check` is the notice's one action, which asks the boxes again. */
export function serverConnectionNotice(
  noBoxAnswering: boolean,
  waitingFor?: ServerWaitingFor,
  check?: { label: StringKey; run: () => void; detail?: string },
) {
  const danger = noBoxAnswering || waitingFor !== "bucket";
  const message = noBoxAnswering ? t("server.none_answering") : serverWaitingText(waitingFor);
  return html`<wt-banner
    class=${PAGE_NOTICE}
    data-server-notice
    ?data-no-box=${noBoxAnswering}
    variant=${danger ? "panel" : "strip"}
    danger-icon=${noBoxAnswering ? "no-wifi" : danger ? "warning" : ""}
    tone=${danger ? "error" : "info"}
    message=${check?.detail === undefined ? message : `${message} ${check.detail}`}
    action-label=${check === undefined ? "" : t(check.label)}
    action-variant="secondary"
    @wt-banner-action=${() => check?.run()}
  ></wt-banner>`;
}

export function attendanceConnectionRefusal(router: ServerRouter | undefined, write: boolean) {
  if (router?.noBoxAnswering) return t("server.none_answering");
  if (router?.waiting !== false) return serverWaitingText(router?.waitingFor);
  return codeMessage(write ? "attendance.write_failed" : "attendance.read_failed");
}
