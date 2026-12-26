import "../widgets/guest-email-form.js";
import { isUnreachableReadError } from "@waitron/dashboard-kit";
import type { VenueConnectionFailure } from "@waitron/dashboard-kit";
import { FirstListRead } from "../widgets/first-list-read.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { LitElement, css, html, nothing, type TemplateResult, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import { formMessage, formMessageStyles, baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-delete-dialog.js";
import "../widgets/email-settings-form.js";
import "../widgets/daily-report-mail-form.js";
import type { DashboardApi } from "../api/client.js";
import type { EmailSettingsView } from "../api/email-theme-api.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { guideHref } from "../help-guide.js";

export function emailAdminSignIn(host: HTMLElement, test: string) {
  return html`<wt-button
    data-test=${test}
    variant="secondary"
    @click=${() => host.dispatchEvent(new CustomEvent("admin-sign-in", { bubbles: true, composed: true }))}
    >${t("staff.sign_in_as_admin")}</wt-button
  >`;
}

@customElement("dashboard-email-settings-panel")
export class EmailSettingsPanel extends LitElement {
  static override styles = [
    FirstListRead.styles,
    FirstListRead.insideCardStyles,
    dashboardReadNoticeStyles,
    baseStyles,
    formMessageStyles,
    css`
      :host {
        display: block;
        margin-bottom: var(--wt-space-4);
        min-width: 0;
      }
      .card {
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
        --wt-form-actions-surface: var(--wt-color-surface);
        padding: var(--wt-space-4);
      }
      .card + .card {
        margin-top: var(--wt-space-4);
      }
      h2 {
        margin-top: 0;
        font-size: var(--wt-font-size-lg);
      }
      .summary {
        overflow-wrap: anywhere;
      }
      .card-action.accent-danger::part(button):hover {
        border-color: var(--wt-color-danger);
        color: var(--wt-color-danger);
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-2);
      }
      .actions + .actions {
        row-gap: var(--wt-space-3);
        margin-block-start: var(--wt-space-3);
        align-items: center;
      }
      a {
        color: var(--wt-color-primary-text);
      }
    `,
  ];
  @property({ attribute: false }) api!: DashboardApi;
  @property({ type: Boolean }) canConfigureDailyReport = false;
  @property() intent?: "demo" | "prepare" | "live";
  @state() private view?: EmailSettingsView;
  @state() private readError: { error: unknown } | null = null;
  @state() private editor?: { settings: EmailSettingsView["settings"] };
  @state() private removeOpen = false;
  @state() private removing = false;
  @state() private actionError?: string;
  @state() private cloudBusy = false;
  @state() private cloudMessage?: Parameters<typeof t>[0];
  @state() private modeKnown = true;
  @property({ attribute: false }) onGuestFailure?: VenueConnectionFailure;
  @property({ attribute: false }) onReportFailure?: VenueConnectionFailure;
  @property({ attribute: false }) onConnectionFailure?: VenueConnectionFailure;
  #generation = 0;
  #lifetime = 0;
  constructor() {
    super();
    new LocaleChangeController(this);
  }
  override connectedCallback(): void {
    super.connectedCallback();
    void this.#load();
  }
  override disconnectedCallback(): void {
    this.onConnectionFailure?.(false, () => this.#load());
    ++this.#generation;
    ++this.#lifetime;
    this.removeOpen = false;
    this.removing = false;
    this.actionError = undefined;
    this.cloudBusy = false;
    this.cloudMessage = undefined;
    super.disconnectedCallback();
  }
  override updated(changed: PropertyValues): void {
    if (changed.has("editor") && changed.get("editor") && !this.editor) void this.#focusChange();
  }
  async #focusChange(): Promise<void> {
    const button =
      this.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=change]");
    if (!button) return;
    await button.updateComplete;
    if (this.isConnected && button === this.shadowRoot!.querySelector("[data-test=change]"))
      button.focus();
  }
  async #load(): Promise<void> {
    const generation = ++this.#generation;
    try {
      const view = await (this.api.background ?? this.api).getEmailSettings();
      if (!this.isConnected || generation !== this.#generation) return;
      this.view = view;
      this.modeKnown = true;
      this.readError = null;
    } catch (error) {
      if (!this.isConnected || generation !== this.#generation) return;
      this.readError = { error };
    }
    this.onConnectionFailure?.(isUnreachableReadError(this.readError?.error), () => this.#load());
  }
  #saved(event: CustomEvent<{ close: boolean }>): void {
    event.stopPropagation();
    if (
      !this.isConnected ||
      event.target !== this.shadowRoot!.querySelector("dashboard-email-settings-form")
    )
      return;
    if (event.detail.close) this.editor = undefined;
    this.api.liveData?.invalidate([{ type: "email_inbox" }]);
    void this.#load();
  }
  async #remove(): Promise<void> {
    if (
      !this.isConnected ||
      !this.removeOpen ||
      this.removing ||
      !this.view?.editable ||
      !this.view.settings
    )
      return;
    const lifetime = this.#lifetime;
    const current = () => this.isConnected && lifetime === this.#lifetime;
    this.removing = true;
    this.actionError = undefined;
    try {
      await this.api.removeEmailSettings();
      if (!current()) {
        if (this.isConnected) void this.#load();
        return;
      }
      ++this.#generation;
      this.view = { ...this.view!, settings: null };
      this.modeKnown = false;
      this.removeOpen = false;
      this.api.liveData?.invalidate([{ type: "email_inbox" }]);
      void this.#afterRemoved(lifetime);
    } catch (error) {
      if (current()) this.actionError = codeOf(error);
      else if (this.isConnected) void this.#load();
    } finally {
      if (current()) this.removing = false;
    }
  }
  async #afterRemoved(lifetime: number): Promise<void> {
    await this.updateComplete;
    await this.#focusChange();
    if (this.isConnected && lifetime === this.#lifetime) void this.#load();
  }
  async #staffEmail(action: "enable" | "check"): Promise<void> {
    if (!this.isConnected || this.cloudBusy || this.view?.cloudStaffEmail === undefined) return;
    const tab = action === "enable" ? window.open("about:blank", "_blank") : undefined;
    if (tab === null) {
      this.cloudMessage = "email.cloud.blocked";
      return;
    }
    if (tab) tab.opener = null;
    const lifetime = this.#lifetime;
    const current = () => this.isConnected && this.#lifetime === lifetime;
    this.cloudBusy = true;
    this.cloudMessage = undefined;
    try {
      if (tab) {
        const { url } = await this.api.startStaffEmailApproval();
        if (current() && url) {
          tab.location.replace(url);
          this.cloudMessage = "email.cloud.approve";
        } else {
          tab.close();
          if (current()) this.cloudMessage = "email.cloud.unsupported";
        }
      } else {
        const { status } = await this.api.checkStaffEmail();
        if (!current()) return;
        this.cloudMessage = status === "on" ? "email.cloud.on" : "email.cloud.off";
      }
    } catch {
      tab?.close();
      if (current()) this.cloudMessage = "email.cloud.failed";
    } finally {
      if (current()) this.cloudBusy = false;
    }
  }
  readonly #firstRead = new FirstListRead(this, () => !this.view && !this.readError, {
    reflectWaiting: true,
  });
  #mailServer(): TemplateResult | typeof nothing {
    const view = this.view;
    const spokenFor = this.onConnectionFailure && isUnreachableReadError(this.readError?.error);
    if (spokenFor && !view && !this.editor) return nothing;
    const emailSummary =
      view?.mode === "smtp"
        ? "email.settings.gateway"
        : view?.mode === "local_capture"
          ? "email.settings.captured"
          : view?.settings
            ? "email.settings.invalid_sender"
            : view?.paidCloudEmail
              ? "email.settings.cloud_invoices"
              : "email.settings.unavailable";
    const needsAdmin = this.cloudMessage === "email.cloud.unsupported" && view?.editable === false;
    const cloudStatus =
      this.cloudMessage ?? (view?.cloudStaffEmail ? "email.cloud.last_on" : "email.cloud.off");
    const cloudRefused = [
      "email.cloud.unsupported",
      "email.cloud.failed",
      "email.cloud.blocked",
    ].includes(cloudStatus);
    return html`<section class="card" aria-labelledby="email-settings-heading">
      <h2 id="email-settings-heading">${t("email.settings.heading")}</h2>
      ${
        view
          ? html`<div class="summary" data-test="summary">
              ${this.modeKnown ? html`<p>${t(emailSummary)}</p>` : nothing}
              ${this.intent === "prepare" && view.editable && !view.settings ? html`<p>${t("email.settings.prepare_save")}</p>` : nothing}
              ${
                view.settings
                  ? html`<p>
                        ${t("email.settings.server")}: ${view.settings.server}:${view.settings.port}
                        (${view.settings.encryption === "tls" ? "TLS" : "STARTTLS"})
                      </p>
                      <p>${t("email.settings.from")}: ${view.settings.from}</p>`
                  : nothing
              }
            </div>`
          : this.readError
            ? nothing
            : this.#firstRead.render()
      }
      ${this.readError && !spokenFor ? dashboardReadNotice(this.readError.error, () => this.#load(), t("email.settings.load_error")) : nothing}
      ${
        this.editor
          ? keyed(
              this.editor,
              html`<dashboard-email-settings-form
                .api=${this.api}
                .settings=${this.editor.settings}
                @email-saved=${(event: CustomEvent<{ close: boolean }>) => this.#saved(event)}
                @email-cancel=${(event: Event) => {
                  event.stopPropagation();
                  if (
                    event.target === this.shadowRoot!.querySelector("dashboard-email-settings-form")
                  )
                    this.editor = undefined;
                }}
              ></dashboard-email-settings-form>`,
            )
          : view?.editable
            ? html`<div class="actions">
                <wt-button
                  data-test="change"
                  variant="secondary"
                  @click=${() => {
                    if (this.isConnected && this.view?.editable)
                      this.editor = { settings: this.view.settings };
                  }}
                  >${t(view.settings ? "email.settings.change" : "email.settings.set_up")}</wt-button
                >
                ${
                  view.settings
                    ? html`<wt-button
                        data-test="remove"
                        variant="secondary"
                        class="card-action accent-danger"
                        .disabled=${this.removing}
                        @click=${() => {
                          if (
                            this.isConnected &&
                            this.view?.editable &&
                            this.view.settings &&
                            !this.editor &&
                            !this.removing
                          ) {
                            this.actionError = undefined;
                            this.removeOpen = true;
                          }
                        }}
                        >${t("email.settings.remove")}</wt-button
                      >`
                    : nothing
                }
              </div>`
            : nothing
      }
      ${
        view?.cloudStaffEmail !== undefined
          ? html`${
                cloudRefused
                  ? html`<div data-test="cloud-status">${formMessage(t(cloudStatus))}</div>`
                  : html`<p role="status" data-test="cloud-status">
                      ${t(cloudStatus === "email.cloud.on" && view.mode === "smtp" ? "email.cloud.smtp" : cloudStatus)}
                    </p>`
              }
              <div class="actions">
                <wt-button
                  data-test="cloud-enable"
                  variant="secondary"
                  .disabled=${this.cloudBusy}
                  @click=${() => void this.#staffEmail("enable")}
                  >${t("email.cloud.enable")}</wt-button
                >
                <wt-button
                  data-test="cloud-check"
                  variant="secondary"
                  .disabled=${this.cloudBusy}
                  @click=${() => void this.#staffEmail("check")}
                  >${t("email.cloud.check")}</wt-button
                >
              </div>
              ${
                needsAdmin
                  ? html`<div class="actions">
                      <span>${t("email.cloud.admin_sign_out")}</span>
                      ${emailAdminSignIn(this, "cloud-admin-sign-in")}
                    </div>`
                  : nothing
              }`
          : nothing
      }
      ${
        this.canConfigureDailyReport && this.intent !== "demo"
          ? html`<dashboard-daily-report-mail-form
              .onConnectionFailure=${this.onReportFailure}
              .api=${this.api}
            ></dashboard-daily-report-mail-form>`
          : nothing
      }
      <wt-delete-dialog
        data-test="remove-dialog"
        .open=${this.removeOpen}
        .impact=${
          this.removeOpen
            ? {
                target: { id: "email-settings", name: t("email.settings.remove_question") },
                ends: [],
                removes: [],
                refusals: [],
              }
            : null
        }
        .copy=${{
          heading: t("email.settings.remove_question"),
          summary: () => ({
            sentence: t(
              this.view?.mode === "local_capture"
                ? "email.settings.remove_capture"
                : "email.settings.remove_live",
            ),
            paragraphs: [
              html`<a href=${guideHref("email.remove")}>${t("email.settings.remove_help")}</a>`,
            ],
            ends: [],
            irreversible: t("action.delete_warning"),
          }),
          ends: "",
          refusals: "",
          cancel: t("action.cancel"),
          confirm: t("email.settings.remove_confirm"),
          retry: "",
          loading: "",
          refusal: () => "",
        }}
        .submitting=${this.removing}
        .actionError=${this.actionError ? codeMessage(this.actionError) : ""}
        @wt-close=${(event: Event) => {
          event.stopPropagation();
          this.removeOpen = false;
        }}
        @wt-delete-confirm=${(event: Event) => {
          event.stopPropagation();
          void this.#remove();
        }}
      ></wt-delete-dialog>
    </section>`;
  }

  override render() {
    return html`${this.#mailServer()}
    ${
      this.intent !== "demo" && (this.view?.settings || this.view?.mode === "local_capture")
        ? html`<section class="card" aria-labelledby="guest-heading">
            <h2 id="guest-heading">${t("email.guest.heading")}</h2>
            <dashboard-guest-email-form
              .onConnectionFailure=${this.onGuestFailure}
              .api=${this.api}
            ></dashboard-guest-email-form>
          </section>`
        : nothing
    }`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-email-settings-panel": EmailSettingsPanel;
  }
}
