import { html, type LitElement, type TemplateResult } from "lit";
import type { CloudConnectionStatus } from "../api/cloud-api.js";
import { t } from "../i18n/t.js";

/** Stop Cloud access, which asks first in its own place. */
export function cloudStopQuestion(
  s: CloudConnectionStatus,
  asking: boolean,
  busy: boolean,
  ask: (asking: boolean) => void,
  confirmed: () => void,
): TemplateResult {
  const show = async (event: Event, open: boolean) => {
    const root = (event.currentTarget as HTMLElement).getRootNode() as ShadowRoot;
    ask(open);
    await (root.host as LitElement).updateComplete;
    // The pressed button is gone, and its focus with it.
    const button = root.querySelector<HTMLElementTagNameMap["wt-button"]>(
      open ? "#cancel-stop" : "#stop-access",
    );
    await button?.updateComplete;
    button?.focus();
  };
  if (!asking)
    return html`<wt-button id="stop-access" .disabled=${busy} @click=${(e: Event) => show(e, true)}
      >${t("cloud.stop")}</wt-button
    >`;
  return html`<div
    role="group"
    aria-label=${t("cloud.stop")}
    style="--wt-form-actions-in-place: true"
  >
    <p>
      ${t(s.demo ? "cloud.demo_stop_help" : s.environment === "production" ? "cloud.stop_help_live" : "cloud.stop_help")}
    </p>
    <wt-form-actions>
      <wt-button
        id="cancel-stop"
        slot="cancel"
        .disabled=${busy}
        @click=${(e: Event) => show(e, false)}
        >${t("cloud.cancel_stop")}</wt-button
      >
      <wt-button id="confirm-stop" variant="danger" .disabled=${busy} @click=${confirmed}
        >${t("cloud.confirm_stop")}</wt-button
      >
    </wt-form-actions>
  </div>`;
}
