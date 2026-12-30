import type { DashboardQueries } from "./api/query-controller.js";
import type { DashboardApi } from "./api/client.js";
import { type DashboardRequest, isUnreachableReadError } from "@waitron/dashboard-kit";
import { codeOf } from "./i18n/codes.js";
import { html, nothing, type TemplateResult } from "lit";
import { safeModeParts, partList, type SafeModePart } from "@waitron/shared";
import { switchWithHint } from "./widgets/switch-hint.js";
import { fill, t } from "./i18n/t.js";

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

type Choice = {
  off: SafeModePart[];
  selected: SafeModePart[];
  change: (parts: SafeModePart[]) => void;
};

export function pausedParts(parts?: string[]) {
  return safeModeParts.filter((part) => parts?.includes(part));
}

function choices({ off, selected, change }: Choice, busy: boolean) {
  const all = selected.length === off.length;
  const toggle = (part: SafeModePart, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(part);
    else next.delete(part);
    if (on && part === "orders") next.add("cloud");
    if (!on && part === "cloud") next.delete("orders");
    change(off.filter((name) => next.has(name)));
  };
  return html`<div>
    <div
      style="display:grid;justify-items:start;gap:var(--wt-space-1);margin-block-end:var(--wt-space-4)"
    >
      ${off.map((part) => {
        const hint = part === "orders" && off.includes("cloud") ? t("mode.safe.needs_cloud") : "";
        const control = html`<wt-switch
          .label=${t(`mode.safe.label.${part}`)}
          .description=${hint}
          .checked=${selected.includes(part)}
          ?disabled=${busy}
          @wt-change=${(event: CustomEvent<{ checked: boolean }>) => toggle(part, event.detail.checked)}
        ></wt-switch>`;
        return hint ? switchWithHint(control, hint) : control;
      })}
    </div>
    <div style="display:grid;margin-block-end:var(--wt-space-3)">
      ${[false, true].map(
        (ends) =>
          html`<p
            data-test=${ends === all ? "box-restart-what" : nothing}
            style="grid-area:1/1;margin:0;visibility:${ends === all ? "visible" : "hidden"}"
            .textContent=${t(ends ? "mode.safe.all" : "mode.safe.restart")}
          ></p>`,
      )}
    </div>
    <p style="margin:0">${t("mode.safe.again")}</p>
  </div>`;
}

export function restartDialog({
  open,
  busy,
  error,
  stop,
  confirm,
  choice,
}: {
  open: boolean;
  busy: boolean;
  error: string;
  stop: () => void;
  confirm: () => void;
  choice?: Choice;
}): TemplateResult {
  return html`<wt-dialog
    data-test="box-restart-dialog"
    .open=${open}
    .dismissible=${!busy}
    ?form-width=${!!choice}
    heading=${t(choice ? "mode.safe.end" : "box_status.restart.question")}
    @wt-close=${(event: Event) => {
      event.stopPropagation();
      stop();
    }}
  >
    ${choice ? choices(choice, busy) : html`<p data-test="box-restart-what">${t("box_status.restart.what")}</p>`}
    <wt-form-actions slot="footer" .error=${error}>
      <wt-button
        slot="cancel"
        variant="secondary"
        data-test="box-restart-stop"
        ?disabled=${busy}
        @click=${stop}
        >${t(choice ? "action.cancel" : "box_status.restart.stop")}</wt-button
      >
      <wt-button
        variant=${!busy && choice?.selected.length === 0 ? "secondary" : "primary"}
        data-test="box-restart-confirm"
        ?disabled=${busy || choice?.selected.length === 0}
        ?loading=${busy}
        @click=${confirm}
        >${t(choice ? "mode.safe.turn_on" : "box_status.restart.confirm")}</wt-button
      >
    </wt-form-actions>
  </wt-dialog>`;
}

export function safeDialog(
  choice: Choice,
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
    choice,
    stop,
    confirm,
  });
}

function safeMessage(parts: SafeModePart[], failure?: { parts: string[]; stopped: boolean }) {
  const off = partList(
    parts.map((p) => t(`mode.safe.without.${p}`)),
    t("mode.safe.join"),
  );
  const tried = pausedParts(failure?.parts);
  if (!tried.length) return fill("mode.safe.message", { off });
  const on = partList(
    tried.map((p) => t(`mode.safe.with.${p}`)),
    t("mode.safe.and"),
  );
  return [
    fill(failure?.stopped ? "mode.safe.stopped" : "mode.safe.start_failed", { on }),
    tried.length > 1 ? t("mode.safe.uncertain") : "",
    fill("mode.safe.return", { off }),
  ]
    .filter(Boolean)
    .join(" ");
}

export function safeNotice(
  off: SafeModePart[],
  failure: { parts: string[]; stopped: boolean } | undefined,
  done: boolean,
  failed: boolean,
  ask: () => void,
  slot?: string,
) {
  if (!off.length) return nothing;
  failed = done && failed;
  return html`<wt-banner
    data-test="safe-mode"
    tone="warning"
    slot=${slot ?? nothing}
    message=${done ? t(failed ? "mode.safe.failed" : "box_status.restart.done") : safeMessage(off, failure)}
    action-label=${failed ? t("update.reload") : done ? "" : t("mode.safe.end")}
    action-href=${failed ? "/" : nothing}
    @wt-banner-action=${ask}
  ></wt-banner>`;
}

type Session = Awaited<ReturnType<DashboardApi["getMe"]>>;

export function sameChoice(off: SafeModePart[], failure: Session["safeModeFailure"], me: Session) {
  return (
    off.join() === pausedParts(me.safeModeParts).join() &&
    failure?.stopped === me.safeModeFailure?.stopped &&
    failure?.parts.join() === me.safeModeFailure?.parts.join()
  );
}

export function watchPausedParts(
  queries: DashboardQueries,
  session: Session,
  current: () => number[],
  apply: (me: Session) => void,
) {
  let initial = true;
  void queries
    .watchSent(
      "getMe",
      [],
      async (read) => {
        const version = current().join();
        const value = initial ? session : await read();
        initial = false;
        return { version, value };
      },
      ({ version, value }) => {
        if (version === current().join()) apply(value);
      },
      { passive: true },
    )
    .catch(() => {});
}
