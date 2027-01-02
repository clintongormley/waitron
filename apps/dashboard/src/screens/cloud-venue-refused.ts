import { html, nothing, type TemplateResult } from "lit";
import { fitButtonRow, formMessage } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import type { CloudConnectionStatus } from "../api/cloud-api.js";
import { t } from "../i18n/t.js";

type Press = () => Promise<CloudConnectionStatus>;

/** `unavailable`: Cloud has already answered that the request is gone. */
function requestExpired(s: CloudConnectionStatus, unavailable: boolean) {
  return unavailable || (!!s.expiresAt && Date.parse(s.expiresAt) < Date.now());
}

/** What failed when the business chosen in Cloud does not hold this venue. */
export function cloudVenueRefused(s: CloudConnectionStatus, hidden: boolean) {
  if (!s.refusal || requestExpired(s, hidden)) return nothing;
  return html`<div data-test="cloud-refusal">${formMessage(t("cloud.other_business"))}</div>`;
}

/** On the primary only: Start again once the request has expired, or else, when Cloud refuses the
 * venue, Connect again, which asks first. */
export function cloudRequestAction(
  s: CloudConnectionStatus,
  unavailable: boolean,
  button: (id: string, label: string, request: Press) => TemplateResult,
  api: DashboardApi,
  busy: boolean,
  run: (request: Press) => Promise<void>,
) {
  if (!s.isPrimary) return nothing;
  if (requestExpired(s, unavailable))
    return button("restart", t("cloud.restart"), () => api.startCloudConnection(true));
  if (!s.refusal) return nothing;
  return connectAgainAsking(t("cloud.connect_new_venue"), t("cloud.codes_lost"), busy, () => {
    void run(() => api.reconnectCloudConnection(s.requestId));
  });
}

/** Connect again, which sends nothing before its red button is pressed. */
export function connectAgainAsking(
  heading: string,
  description: string,
  busy: boolean,
  confirmed: () => void,
) {
  const show = async (event: Event, open: boolean) => {
    const root = (event.currentTarget as HTMLElement).getRootNode() as ShadowRoot;
    const modal = root.querySelector<HTMLElementTagNameMap["wt-modal"]>("#connect-again-window")!;
    modal.open = open;
    await modal.updateComplete;
    // The window would otherwise give its opening focus to its text.
    if (open) modal.querySelector<HTMLElement>("[slot=cancel]")!.focus();
  };
  return html`<p>
      <wt-button id="connect-again" .disabled=${busy} @click=${(e: Event) => show(e, true)}
        >${t("cloud.connect_again")}</wt-button
      >
    </p>
    <wt-modal
      id="connect-again-window"
      size="compact"
      heading=${heading}
      description=${description}
      @wt-close=${(e: Event) => e.stopPropagation()}
    >
      <wt-form-actions slot="footer">
        <wt-button slot="cancel" @click=${(e: Event) => show(e, false)}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          variant="danger"
          @click=${(e: Event) => {
            show(e, false);
            confirmed();
          }}
          >${t("cloud.connect_again")}</wt-button
        >
      </wt-form-actions>
    </wt-modal>`;
}

export function cloudSignup(s: CloudConnectionStatus) {
  return s.signupUrl
    ? html`<wt-button id="cloud-signup" variant="secondary" href=${s.signupUrl} target="_blank"
        >${t("cloud.signup")}</wt-button
      >`
    : nothing;
}

/** Opens the Cloud account in a new tab. */
export const openCloudButton = (
  accountUrl: string,
  variant: "primary" | "secondary",
  pressed?: () => void,
) =>
  html`<wt-button
    id="cloud-account"
    variant=${variant}
    href=${accountUrl}
    target="_blank"
    @click=${pressed}
    @auxclick=${(event: MouseEvent) => event.button === 1 && pressed?.()}
    >${t("suggestions.open_cloud")}</wt-button
  >`;

export function automaticSwitch(
  s: CloudConnectionStatus,
  button: (id: string, label: string, request: Press) => TemplateResult,
  api: DashboardApi,
) {
  const reason = s.automaticGoLive;
  if (!s.isPrimary || !reason || reason === "waiting") return nothing;
  const restart = reason === "refused";
  return html`<div class="act">
    ${formMessage(t(restart ? "cloud.sign_in_retry" : `cloud.${reason}`))}
    <div class="button-row" ${fitButtonRow()}>
      ${
        restart
          ? button("restart", t("cloud.restart"), () => api.startCloudConnection(true))
          : html`${button("retry-switch", t("cloud.try_again"), () => api.refreshCloudConnection())}
            ${
              reason === "backup_settings_missing"
                ? nothing
                : openCloudButton(s.accountUrl!, "secondary")
            }`
      }
    </div>
  </div>`;
}
