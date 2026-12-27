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
      (current?.remoteAccessEnabled !== previous?.remoteAccessEnabled ||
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
    this.#people = undefined;
    this.#error = "";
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
        this.busy(false);
        this.host.dispatchEvent(
          new CustomEvent("admin-sign-in", { bubbles: true, composed: true }),
        );
        return;
      }
      this.#error =
        closing && (isUnreachableReadError(error) || error instanceof TypeError)
          ? t("cloud.connection_closed")
          : codeMessage(codeOf(error));
    } finally {
      if (generation === this.#generation) {
        this.#working = false;
        this.busy(false);
      }
    }
  }

  #save(s: CloudConnectionStatus, enabled: boolean) {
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
    }, !enabled && s.isRemote);
  }

  render(s: CloudConnectionStatus, busy: boolean) {
    const enabled = s.outsideDashboardEnabled;
    if (!s.isPrimary || enabled === undefined) return nothing;
    const address = enabled && s.outsideDashboardHostname;
    const people = this.#people;
    if (this.#setup)
      return html`<dashboard-profile-screen
        .api=${this.host.api}
        .authenticatorOnly=${this.#setup}
      ></dashboard-profile-screen>`;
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
    const open = !!people || this.#askingOff;
    const cancel = () => {
      this.reset();
      this.host.requestUpdate();
    };
    const toggle = () => {
      if (busy) return;
      if (!s.remoteAccessEnabled) this.#error = t("cloud.outside_unavailable");
      else if (enabled) {
        if (!s.isRemote) return this.#save(s, false);
        this.#askingOff = true;
        this.host.requestUpdate();
        void focusCancel(this.host, "#outside-question");
      } else {
        const generation = this.#generation;
        void this.#run(async () => {
          const answer = await this.host.api.getOutsideDashboardPeople();
          if (generation === this.#generation) this.#people = answer;
        });
      }
      this.host.requestUpdate();
    };
    return html`${switchRow({
      id: "outside-dashboard",
      heading: "outside-heading",
      name: t("cloud.outside_heading"),
      state: t(enabled ? "cloud.remote_on" : "cloud.remote_off"),
      enabled,
      label: t(enabled ? "cloud.outside_off" : "cloud.outside_on"),
      confirms: !enabled || s.isRemote,
      busy,
      loading: this.#working && !open,
      unavailable: !s.remoteAccessEnabled,
      toggle,
    })}
    ${address ? html`<a class="outside-address" target="_blank" rel="noopener noreferrer" href=${"https://" + address}>${address}</a>` : nothing}
    ${!open && this.#error ? formMessage(this.#error) : nothing}
    ${
      open
        ? html`<wt-modal
            id="outside-question"
            open
            size="compact"
            heading=${t(people ? "cloud.outside_enable" : "cloud.outside_disable")}
            description=${t(people ? "cloud.outside_who" : "cloud.outside_close")}
            .dismissible=${!busy}
            @wt-close=${(event: Event) => {
              event.stopPropagation();
              cancel();
            }}
          >
            ${
              people?.withoutAuthenticator.length
                ? html`<p>${t("cloud.outside_missing")}</p>
                    <ul>
                      ${people.withoutAuthenticator.map((name) => html`<li>${name}</li>`)}
                    </ul>`
                : nothing
            }
            ${people && !people.hasAuthenticator ? html`<p>${t("cloud.outside_no_app")}</p>` : nothing}
            <wt-form-actions slot="footer" .error=${this.#error}>
              <wt-button slot="cancel" .disabled=${busy} @click=${cancel}
                >${t("action.cancel")}</wt-button
              >
              ${!people || people.hasAuthenticator ? html`<wt-button id="outside-confirm" variant=${people ? "primary" : "danger"} .loading=${this.#working} @click=${() => this.#save(s, !!people)}>${t(people ? "cloud.turn_on" : "cloud.turn_off")}</wt-button>` : html`<wt-button id="outside-setup" variant="primary" .loading=${this.#working} @click=${setup}>${t("profile.setup_authenticator")}</wt-button>`}
            </wt-form-actions></wt-modal
          >`
        : nothing
    }`;
  }
}
