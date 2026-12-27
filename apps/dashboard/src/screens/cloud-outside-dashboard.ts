import { focusCancel } from "./cloud-stop-question.js";
import { beginAuthenticator } from "../authenticator-enrolment.js";
import type { ProfileScreen } from "./profile-screen.js";
import "./profile-screen.js";
import { html, nothing, type LitElement } from "lit";
import { formMessage } from "@waitron/ui";
import { isUnreachableReadError } from "@waitron/dashboard-kit";
import type { DashboardApi } from "../api/client.js";
import type { CloudConnectionStatus } from "../api/cloud-api.js";
import { codeMessage, codeOf, refusedPermission } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import { switchRow } from "./cloud-service-rows.js";

export class OutsideDashboard {
  #setup: ProfileScreen["authenticatorOnly"];
  #people?: Awaited<ReturnType<DashboardApi["getOutsideDashboardPeople"]>>;
  #askingOff = false;
  #enabling = false;
  #needsAdmin = false;
  #error = "";
  #working = false;
  #generation = 0;

  constructor(
    private host: LitElement & { api: DashboardApi },
    private busy: (value: boolean) => void,
    private apply: (s: CloudConnectionStatus) => void,
  ) {
    host.addController({ hostDisconnected: () => this.reset() });
  }

  statusChanged(current?: CloudConnectionStatus, previous?: CloudConnectionStatus) {
    if (
      !this.#working &&
      (current?.outsideDashboardAddressAssigned !== previous?.outsideDashboardAddressAssigned ||
        current?.remoteAccessEnabled !== previous?.remoteAccessEnabled ||
        current?.outsideDashboardEnabled !== previous?.outsideDashboardEnabled ||
        !current?.isPrimary ||
        current.state !== "complete")
    )
      this.reset();
  }

  private reset() {
    this.#generation++;
    this.#setup = undefined;
    this.#askingOff = false;
    this.#needsAdmin = false;
    this.#people = undefined;
    this.#error = "";
    this.#enabling = false;
    this.#working = false;
  }

  async #run(work: () => Promise<void>, closing = false) {
    const generation = this.#generation;
    this.#error = "";
    this.#working = true;
    this.busy(true);
    try {
      await work();
    } catch (error) {
      if (generation !== this.#generation) return;
      if (refusedPermission(error) === "admin") {
        this.reset();
        this.#needsAdmin = true;
        this.#error = t("cloud.outside_admin");
        this.busy(false);
        await this.#focusSwitch();
        return;
      }
      const code = codeOf(error);
      this.#error =
        this.#people && (code === "cloud.tunnel_unavailable" || code === "cloud.not_configured")
          ? t("cloud.outside_address_unavailable")
          : closing && (isUnreachableReadError(error) || error instanceof TypeError)
            ? t("cloud.connection_closed")
            : codeMessage(code);
    } finally {
      if (generation === this.#generation) {
        this.#enabling = false;
        this.#working = false;
        this.busy(false);
      }
    }
  }

  async #focusSwitch() {
    await this.host.updateComplete;
    this.host.renderRoot.querySelector<HTMLElement>("#outside-dashboard")?.focus();
  }

  #save(s: CloudConnectionStatus, enabled: boolean) {
    this.#enabling = enabled;
    const generation = this.#generation;
    void this.#run(async () => {
      const result = await this.host.api.setOutsideDashboard(enabled, s.isRemote);
      if (generation !== this.#generation) return;
      this.#people = undefined;
      this.#askingOff = false;
      this.apply({ ...s, ...result, outsideDashboardHostname: undefined });
      if (enabled) {
        const fresh = await this.host.api.getCloudStatus();
        if (generation === this.#generation) this.apply(fresh);
      }
    }, !enabled && s.isRemote).then(() => {
      if (generation === this.#generation && !this.#people && !this.#askingOff)
        return this.#focusSwitch();
    });
  }

  render(s: CloudConnectionStatus, busy: boolean) {
    const enabled = s.outsideDashboardEnabled;
    if (!s.isPrimary || enabled === undefined) return nothing;
    const address = s.remoteAccessEnabled && enabled && s.outsideDashboardHostname;
    const people = this.#people;
    const unavailable = t("cloud.outside_address_unavailable");
    const setup = () => {
      const generation = this.#generation;
      void this.#run(async () => {
        const profile = await this.host.api.getProfile();
        if (generation !== this.#generation) return;
        const result = await beginAuthenticator(this.host.api);
        if (generation !== this.#generation) return;
        this.#setup = {
          ...result,
          profile,
          done: (saved) => {
            this.#setup = undefined;
            if (saved && people) people.hasAuthenticator = true;
            this.host.requestUpdate();
          },
        };
      });
    };
    const open = !this.#setup && (!!people || this.#askingOff);
    const cancel = () => {
      this.reset();
      this.host.requestUpdate();
    };
    const toggle = () => {
      if (busy) return;
      this.#needsAdmin = false;
      if (enabled) {
        if (!s.isRemote) return this.#save(s, false);
        this.#askingOff = true;
        this.host.requestUpdate();
        void focusCancel(this.host, "#outside-question");
      } else {
        const generation = this.#generation;
        void this.#run(async () => {
          const answer = await this.host.api.getOutsideDashboardPeople();
          if (generation !== this.#generation) return;
          this.#people = answer;
        }).then(() => {
          if (generation === this.#generation)
            return this.#people ? focusCancel(this.host, "#outside-question") : this.#focusSwitch();
        });
      }
      this.host.requestUpdate();
    };
    if (s.remoteAccessEnabled && !enabled && !s.outsideDashboardAddressAssigned)
      return html`<section class="entry service-switch">
        <span class="line">${t("cloud.outside_heading")}</span
        ><span class="plain switch-hint" role="status">${unavailable}</span>
      </section>`;
    return html`${switchRow({
        id: "outside-dashboard",
        asks: !enabled || s.isRemote || this.#enabling,
        name: t("cloud.outside_heading"),
        hint: !s.remoteAccessEnabled
          ? t("cloud.outside_unavailable")
          : enabled && !address && !this.#working && !this.#error
            ? unavailable
            : "",
        enabled,
        busy,
        loading: this.#working && !open,
        toggle: s.remoteAccessEnabled ? toggle : undefined,
      })}
      ${address ? html`<a class="outside-address" target="_blank" rel="noopener noreferrer" href=${"https://" + address}>${address}</a>` : nothing}
      ${
        this.#needsAdmin
          ? html`${formMessage(this.#error)}
              <div class="refusal-action">
                <wt-button
                  id="outside-sign-in"
                  variant="secondary"
                  @click=${() => this.host.dispatchEvent(new CustomEvent("admin-sign-in", { bubbles: true, composed: true }))}
                  >${t("cloud.emergency_sign_in")}</wt-button
                >
              </div>`
          : nothing
      }
      ${!open && !this.#needsAdmin && this.#error ? formMessage(this.#error) : nothing}
      <wt-modal
        id="outside-question"
        .open=${open}
        .opener=${this.host.renderRoot.querySelector("#outside-dashboard")}
        size="compact"
        heading=${t(people ? "cloud.outside_enable" : "cloud.outside_disable")}
        description=${t(people ? "cloud.outside_who" : "cloud.outside_close")}
        .dismissible=${!busy}
        @wt-close=${(event: Event) => {
          event.stopPropagation();
          if (open) cancel();
        }}
      >
        ${
          people?.withoutAuthenticator.length
            ? html`<p>
                ${t("cloud.outside_missing")}<br />${people.withoutAuthenticator.join(", ")}
              </p>`
            : nothing
        }
        ${people && !people.hasAuthenticator ? html`<p>${t("cloud.outside_no_app")}</p>` : nothing}
        ${
          open
            ? html`<wt-form-actions slot="footer" .error=${this.#error}>
                <wt-button slot="cancel" .disabled=${busy} @click=${cancel}
                  >${t("action.cancel")}</wt-button
                >
                ${!people || people.hasAuthenticator ? html`<wt-button id="outside-confirm" variant="primary" .loading=${this.#working} @click=${() => this.#save(s, !!people)}>${t(people ? "cloud.turn_on" : "cloud.turn_off")}</wt-button>` : html`<wt-button id="outside-setup" variant="primary" .loading=${this.#working} @click=${setup}>${t("profile.setup_authenticator")}</wt-button>`}
              </wt-form-actions>`
            : nothing
        }</wt-modal
      >
      ${
        this.#setup
          ? html`<dashboard-profile-screen
              .api=${this.host.api}
              .authenticatorOnly=${this.#setup}
            ></dashboard-profile-screen>`
          : nothing
      }`;
  }
}
