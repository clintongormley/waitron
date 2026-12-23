import { html, nothing, type TemplateResult } from "lit";
import { formMessage } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import type { CloudConnectionStatus } from "../api/cloud-api.js";
import { t } from "../i18n/t.js";

/** What failed when the business chosen in Cloud does not hold this venue. */
export function cloudVenueRefused(s: CloudConnectionStatus) {
  if (!s.refusal) return nothing;
  return html`<div data-test="cloud-refusal">${formMessage(t("cloud.other_business"))}</div>`;
}

/** The way on from it, on the primary only: what Connect again does, above its button. */
export function cloudVenueRefusedAction(
  s: CloudConnectionStatus,
  button: (
    id: string,
    label: string,
    request: () => Promise<CloudConnectionStatus>,
  ) => TemplateResult,
  api: DashboardApi,
) {
  if (!s.refusal || !s.isPrimary) return nothing;
  return html`<p>${t("cloud.ended_help")} ${t("cloud.codes_lost")}</p>
    ${button("connect-again", t("cloud.connect_again"), () => api.reconnectCloudConnection())}`;
}
