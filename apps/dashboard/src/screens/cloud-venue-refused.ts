import { html, nothing, type TemplateResult } from "lit";
import { formMessage } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import type { CloudConnectionStatus } from "../api/cloud-api.js";
import { t } from "../i18n/t.js";

/** `unavailable`: Cloud has already answered that the request is gone. */
function requestExpired(s: CloudConnectionStatus, unavailable: boolean) {
  return unavailable || (!!s.expiresAt && Date.parse(s.expiresAt) < Date.now());
}

/** What failed when the business chosen in Cloud does not hold this venue. */
export function cloudVenueRefused(s: CloudConnectionStatus, unavailable: boolean) {
  if (!s.refusal || requestExpired(s, unavailable)) return nothing;
  return html`<div data-test="cloud-refusal">${formMessage(t("cloud.other_business"))}</div>`;
}

/** On the primary only: Start again once the request has expired, or else, when Cloud refuses the
 * venue, Connect again under what it does. */
export function cloudRequestAction(
  s: CloudConnectionStatus,
  unavailable: boolean,
  button: (
    id: string,
    label: string,
    request: () => Promise<CloudConnectionStatus>,
  ) => TemplateResult,
  api: DashboardApi,
) {
  if (!s.isPrimary) return nothing;
  if (requestExpired(s, unavailable))
    return button("restart", t("cloud.restart"), () => api.startCloudConnection(true));
  if (!s.refusal) return nothing;
  return html`<p>${t("cloud.ended_help")} ${t("cloud.codes_lost")}</p>
    ${button("connect-again", t("cloud.connect_again"), () => api.reconnectCloudConnection())}`;
}
