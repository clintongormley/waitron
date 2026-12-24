import { html, nothing, type TemplateResult } from "lit";
import type { CloudConnectionStatus } from "../api/cloud-api.js";
import { t } from "../i18n/t.js";
import { connectAgainAsking } from "./cloud-venue-refused.js";

/** What Cloud services shows once this box's Cloud access has ended. */
export function cloudEnded(
  s: CloudConnectionStatus,
  installation: Extract<CloudConnectionStatus["installation"], { state: "revoked" }>,
  connectAgain: () => TemplateResult,
  busy: boolean,
  reconnect: () => void,
): TemplateResult {
  if (installation.wentLive) return html`<p role="status">${t("cloud.went_live")}</p>`;
  if (installation.replaced)
    return html`<p role="status">${t("cloud.replaced")}</p>
      ${
        s.isPrimary
          ? connectAgainAsking(
              t("cloud.connect_replaced"),
              t("cloud.connect_replaced_help"),
              busy,
              reconnect,
            )
          : nothing
      }`;
  return html`<p role="status">
      ${t(
        installation.emergencyChartUnconfirmed
          ? "cloud.takeover_unconfirmed"
          : installation.demoExpired
            ? "cloud.demo_expired"
            : s.demo
              ? "cloud.demo_ended"
              : "cloud.ended",
      )}
    </p>
    ${
      s.isPrimary && !s.demo
        ? html`<p>
              ${t(s.environment === "production" ? "cloud.ended_help_live" : "cloud.ended_help")}
            </p>
            ${connectAgain()}`
        : nothing
    }`;
}
