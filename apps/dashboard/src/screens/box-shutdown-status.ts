import "@waitron/ui/src/components/wt-spinner.js";
import { html, nothing } from "lit";
import type { BoxHealth } from "../api/servers-api.js";
import { codeMessage } from "../i18n/codes.js";
import { fill, t } from "../i18n/t.js";

export function renderShutdownStatus(
  status: NonNullable<BoxHealth["shutdown"]>,
  canDownload = true,
) {
  const { phase } = status;
  if (phase === "idle") return nothing;
  const powerOff = phase === "ready" ? status.powerOff : undefined;
  return html`
    ${
      phase === "checking"
        ? html`<wt-spinner class="spinner" size="sm" decorative></wt-spinner>`
        : phase === "paused" || phase === "stalled"
          ? html`<span class="dot stopped"
              ><span class="state-words">${t("box_status.state.stopped")}</span></span
            >`
          : nothing
    }
    <h2 class="name">${t("box_status.shutting_down")}</h2>
    <p class="words" role="status" data-test="box-shutdown-status">
      ${
        phase === "download" && !canDownload
          ? t("box_status.shutdown.checked")
          : powerOff !== undefined
            ? t(`box_status.shutdown.power_off_${powerOff}`)
            : phase === "ready" && status.checked === false
              ? t("box_status.shutdown.unchecked")
              : t(
                  phase === "checking" && status.paired
                    ? "box_status.shutdown.checking_pair"
                    : phase === "checking" && status.directBucket
                      ? "box_status.shutdown.checking_bucket"
                      : `box_status.shutdown.${phase}`,
                )
      }
      ${powerOff !== undefined ? t("box_status.shutdown.power_off_manual") : nothing}
      ${
        powerOff !== undefined && phase === "ready" && status.checked === false
          ? t("box_status.shutdown.older_backup")
          : nothing
      }
      ${(phase === "paused" || phase === "download") && status.errorCode ? codeMessage(status.errorCode) : nothing}
      ${
        phase === "paused" && status.failedDestination !== undefined
          ? fill("box_status.shutdown.failed_destination", {
              destination: status.failedDestination,
            })
          : nothing
      }
    </p>
  `;
}
