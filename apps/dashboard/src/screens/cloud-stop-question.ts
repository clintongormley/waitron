import { html, nothing, type LitElement, type TemplateResult } from "lit";
import type { CloudConnectionStatus } from "../api/cloud-api.js";
import { t } from "../i18n/t.js";

export function cloudStopQuestion(
  s: CloudConnectionStatus,
  asking: boolean,
  busy: boolean,
  ask: (asking: boolean) => void,
  confirmed: () => void,
  error: unknown,
): TemplateResult {
  const show = async (event: Event, open: boolean) => {
    const root = (event.currentTarget as HTMLElement).getRootNode() as ShadowRoot;
    ask(open);
    await (root.host as LitElement).updateComplete;
    await root.querySelector<HTMLElementTagNameMap["wt-modal"]>("#stop-dialog")?.updateComplete;
    const button = root.querySelector<HTMLElementTagNameMap["wt-button" | "wt-menu-row"]>(
      open ? "#cancel-stop" : "#stop-access",
    );
    await button?.updateComplete;
    if (open) button?.focus();
    else button?.shadowRoot?.querySelector("button")?.focus();
  };
  const row = html`<wt-menu-row
    action
    chevron
    label=${t("cloud.stop")}
    id="stop-access"
    .disabled=${busy}
    @click=${(e: Event) => show(e, true)}
  ></wt-menu-row>`;
  if (!asking) return row;
  return html`${row}<wt-modal
      id="stop-dialog"
      open
      size="compact"
      heading=${t("cloud.stop_question")}
      description="${t(s.demo ? "cloud.demo_stop_help" : s.environment === "production" ? "cloud.stop_help_live" : "cloud.stop_help")}${s.isRemote ? " " + t("cloud.remote_help") : ""}"
      .dismissible=${!busy}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        void show(event, false);
      }}
    >
      <wt-form-actions slot="footer">
        <wt-button
          id="cancel-stop"
          slot="cancel"
          .disabled=${busy}
          @click=${(e: Event) => show(e, false)}
          >${t("action.cancel")}</wt-button
        >
        <wt-button id="confirm-stop" variant="danger" .loading=${busy} @click=${confirmed}
          >${t("cloud.stop")}</wt-button
        >
        ${error ? html`<div slot="above">${error}</div>` : nothing}
      </wt-form-actions>
    </wt-modal>`;
}

export function remoteOffQuestion(
  s: CloudConnectionStatus,
  open: boolean,
  cancel: () => void,
  confirm: () => void,
) {
  return html`<wt-modal
    id="remote-off-dialog"
    size="compact"
    .open=${open}
    heading=${t("cloud.remote_off_question")}
    description="${t("cloud.remote_menu_help")}${s.outsideDashboardEnabled ? " " + t("cloud.dashboard_closes") : ""}${s.isRemote ? " " + t("cloud.remote_help") : ""}"
    @wt-close=${(event: Event) => {
      event.stopPropagation();
      cancel();
    }}
  >
    <wt-form-actions slot="footer">
      <wt-button slot="cancel" id="remote-off-cancel" @click=${() => cancel()}
        >${t("action.cancel")}</wt-button
      >
      <wt-button
        id="remote-off-confirm"
        variant="primary"
        @click=${() => {
          cancel();
          confirm();
        }}
        >${t("cloud.turn_off")}</wt-button
      >
    </wt-form-actions>
  </wt-modal>`;
}

export async function focusCancel(host: LitElement, selector: string) {
  await host.updateComplete;
  const modal = host.renderRoot.querySelector<HTMLElementTagNameMap["wt-modal"]>(selector);
  await modal?.updateComplete;
  if (modal?.open) modal.querySelector<HTMLElement>("[slot=cancel]")?.focus();
}
