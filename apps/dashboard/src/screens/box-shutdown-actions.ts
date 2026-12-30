import { guideHref } from "../help-guide.js";
import { html, nothing } from "lit";
import type { BoxHealth, ShutdownDecision } from "../api/servers-api.js";
import { t } from "../i18n/t.js";

export function renderShutdownPauseActions(
  status: NonNullable<BoxHealth["shutdown"]>,
  busy: boolean,
  choose: (decision: ShutdownDecision) => void,
  confirmUnchecked: () => void,
) {
  const { phase } = status;
  if (phase !== "paused" && phase !== "stalled") return nothing;
  const retryCheck =
    status.paired || (phase === "paused" && status.errorCode === "box.shutdown_bucket_unchecked");
  const [decision, label] =
    phase === "stalled"
      ? (["keep-waiting", "keep_waiting"] as const)
      : (["retry", retryCheck ? "retry_check" : "retry"] as const);
  return html`
    <wt-button
      variant="primary"
      data-test=${`box-shutdown-${decision}`}
      ?disabled=${busy}
      @click=${() => choose(decision)}
      >${t(`box_status.shutdown.${label}`)}</wt-button
    >
    <wt-button
      variant="danger"
      data-test="box-shutdown-anyway"
      ?disabled=${busy}
      @click=${confirmUnchecked}
      >${t("box_status.shutdown.anyway")}</wt-button
    >
  `;
}

export function restartAction(accepted: boolean, disabled: boolean, open: () => void) {
  const action = html`<span class="restart-action">
    <wt-button variant="secondary" data-test="box-restart" ?disabled=${disabled} @click=${open}
      >${t("box_status.restart.title")}</wt-button
    ><wt-help-tooltip
      mode="help-mode"
      aria-label=${t("box_status.restart_help_label")}
      guide-href=${guideHref("box-status.restart")}
      guide-label=${t("box_status.restart_help_guide")}
      >${t("box_status.restart_help")}</wt-help-tooltip
    >
  </span>`;
  return html`<section class="box-restart" data-test="box-restart-section">
    <h2>${t("box_status.restart.title")}</h2>
    ${
      accepted
        ? html`<p role="status" data-test="box-restart-done">${t("box_status.restart.done")}</p>`
        : action
    }
  </section>`;
}

/** The question asked before anything that stops every till while the box starts again. */
export function restartWindow(asked: {
  name: string;
  open: boolean;
  busy: boolean;
  error: string;
  question: string;
  what: string;
  confirm: string;
  stop: () => void;
  go: () => void;
}) {
  const { name, open, busy, error, question, what, confirm, stop, go } = asked;
  return html`<wt-dialog
    data-test="${name}-dialog"
    .open=${open}
    .dismissible=${!busy}
    heading=${question}
    @wt-close=${(event: Event) => {
      event.stopPropagation();
      stop();
    }}
  >
    <p data-test="${name}-what">${what}</p>
    <wt-form-actions slot="footer" .error=${error}>
      <wt-button
        slot="cancel"
        variant="secondary"
        data-test="${name}-stop"
        ?disabled=${busy}
        @click=${stop}
        >${t("box_status.restart.stop")}</wt-button
      >
      <wt-button
        variant="primary"
        data-test="${name}-confirm"
        ?disabled=${busy}
        ?loading=${busy}
        @click=${go}
        >${confirm}</wt-button
      >
    </wt-form-actions>
  </wt-dialog>`;
}

/** After a restart, a read this long after it was accepted counts as the box being back, even
 * when no read caught the box away: the whole outage can fall between two health reads. */
export const RESTART_AWAY_MS = 30_000;
