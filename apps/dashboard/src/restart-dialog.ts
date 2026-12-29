import { type DashboardRequest, isUnreachableReadError } from "@waitron/dashboard-kit";
import { codeOf } from "./i18n/codes.js";
import { html, nothing, type TemplateResult } from "lit";
import { t } from "./i18n/t.js";

export class RestartWait {
  readonly at = Date.now();
  outageSeen = false;
  failed = false;

  async checkRecovery(request: DashboardRequest) {
    const status = await request<{ level: string }>("/recovery-api/status", "GET", undefined, {
      passive: true,
      sessionErrors: "caller",
      timeLimitMs: 2000,
    }).catch(() => undefined);
    this.failed = status?.level === "recovery";
  }

  away(error: unknown) {
    // The failed-start page has no session route.
    if (!isUnreachableReadError(error) && codeOf(error) !== "server.internal") return false;
    if (codeOf(error) !== "server.internal") this.failed = false;
    this.outageSeen = true;
    return true;
  }

  // A reply can come from the old process during shutdown. A quick restart can fall between reads.
  get back() {
    return this.outageSeen || Date.now() - this.at >= 30_000;
  }
}

export function restartDialog({
  open,
  busy,
  error,
  stop,
  confirm,
  endSafeMode,
}: {
  open: boolean;
  busy: boolean;
  error: string;
  stop: () => void;
  confirm: () => void;
  endSafeMode?: boolean;
}): TemplateResult {
  return html`<wt-dialog
    data-test="box-restart-dialog"
    .open=${open}
    .dismissible=${!busy}
    heading=${t(endSafeMode ? "mode.safe.question" : "box_status.restart.question")}
    @wt-close=${(event: Event) => {
      event.stopPropagation();
      stop();
    }}
  >
    <p data-test="box-restart-what">${t("box_status.restart.what")}</p>
    ${endSafeMode ? html`<p>${t("mode.safe.again")}</p>` : nothing}
    <wt-form-actions slot="footer" .error=${error}>
      <wt-button
        slot="cancel"
        variant="secondary"
        data-test="box-restart-stop"
        ?disabled=${busy}
        @click=${stop}
        >${t("box_status.restart.stop")}</wt-button
      >
      <wt-button
        variant="primary"
        data-test="box-restart-confirm"
        ?disabled=${busy}
        ?loading=${busy}
        @click=${confirm}
        >${t(endSafeMode ? "mode.safe.end" : "box_status.restart.confirm")}</wt-button
      >
    </wt-form-actions>
  </wt-dialog>`;
}

export function safeDialog(
  state: string | false,
  error: string,
  stop: () => void,
  confirm: () => void,
) {
  if (!state || state === "idle" || state === "done") return nothing;
  return restartDialog({
    open: state !== "closed",
    busy: state === "busy",
    error,
    endSafeMode: true,
    stop,
    confirm,
  });
}

export function safeNotice(done: boolean, failed: boolean, ask: () => void, slot?: string) {
  failed = done && failed;
  return html`<wt-banner
    data-test="safe-mode"
    tone="warning"
    slot=${slot ?? nothing}
    message=${t(failed ? "mode.safe.failed" : done ? "box_status.restart.done" : "mode.safe.message")}
    action-label=${failed ? t("update.reload") : done ? "" : t("mode.safe.end")}
    action-href=${failed ? "/" : nothing}
    @wt-banner-action=${ask}
  ></wt-banner>`;
}
