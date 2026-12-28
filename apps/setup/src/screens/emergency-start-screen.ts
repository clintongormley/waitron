import { waitingRead, readStyles, loadingRead, failedRead } from "../widgets/read-state.js";
import { isValidEmail } from "@waitron/shared";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  EMPTY_REQUIRED,
  baseStyles,
  pageTitleStyles,
  FormFeedback,
  submitOnEnter,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { fieldStyles, helpLinkStyles } from "../form-styles.js";
import { LocaleChangeController } from "../i18n/locale-controller.js";
import { passwordVisibility, t, format, localTime } from "../i18n/t.js";

type Session = {
  displayName: string;
  expiresAt: string;
  copyExpiresAt: string;
  remainingMs: number;
};
type CopyStatus = {
  sourceLastHeardAt: string | null;
  reason:
    | "setting_off"
    | "level_inactive"
    | "no_payment_method"
    | "not_provisioned"
    | "state_not_ready"
    | "source_recent"
    | null;
};
type Field = "email" | "password" | "code";

@customElement("setup-emergency-start-screen")
export class EmergencyStartScreen extends LitElement {
  readonly #loading = loadingRead(this, () => !this.context && this.pending);
  static override styles = [
    readStyles,
    baseStyles,
    pageTitleStyles,
    fieldStyles,
    helpLinkStyles,
    css`
      :host {
        display: block;
        max-width: var(--wt-form-max-width);
        margin: auto;
        padding: var(--wt-space-6);
        --wt-form-actions-surface: var(--wt-color-bg);
      }
      p {
        overflow-wrap: anywhere;
      }
      wt-button {
        max-width: 100%;
      }
    `,
  ];
  @property({ attribute: false }) transport: typeof fetch = (...args) => fetch(...args);
  @state() private context?: { accountUrl: string; copyExpiresAt: string };
  @state() private session?: Session;
  @state() private copyStatus?: CopyStatus | null;
  @state() private statusPending = false;
  @state() private values = { email: "", password: "", code: "" };
  @state() private recovery = false;
  @state() private pending = true;
  @state() private error = "";
  @state() private sessionFailure = "";
  private feedback = new FormFeedback(this);
  private abort = new AbortController();
  private timer?: ReturnType<typeof setTimeout>;

  constructor() {
    super();
    new LocaleChangeController(this);
  }
  override connectedCallback() {
    super.connectedCallback();
    this.abort = new AbortController();
    void this.load();
  }
  override disconnectedCallback() {
    this.abort.abort();
    clearTimeout(this.timer);
    super.disconnectedCallback();
  }
  private async request(path: string, method?: string, body?: unknown) {
    const response = await this.transport(path, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      signal: this.abort.signal,
      ...(body === undefined
        ? {}
        : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    });
    const data = await response.json();
    if (!response.ok) throw data.error;
    return data;
  }
  private refuse(error: unknown) {
    const code = (error as { code?: string } | null)?.code;
    const expired = code === "management_session.expired" || code === "management_session.required";
    if (expired) {
      this.session = undefined;
      clearTimeout(this.timer);
      this.feedback.reset();
    }
    this.error =
      code === "password.invalid"
        ? t("emergency.invalid")
        : code === "authorization.not_permitted"
          ? t("emergency.permission")
          : expired
            ? t("emergency.expired")
            : code === "password.throttled"
              ? t("emergency.throttled")
              : t("emergency.unavailable");
  }
  private accept(session: Session) {
    this.feedback.reset();
    this.session = session;
    this.values = { email: "", password: "", code: "" };
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.session = undefined;
      this.error = t("emergency.expired");
    }, session.remainingMs);
    this.copyStatus = undefined;
    this.statusPending = false;
    void this.checkStatus();
  }
  private async checkStatus() {
    const session = this.session;
    const signal = this.abort.signal;
    if (!session || this.statusPending) return;
    this.statusPending = true;
    try {
      const status: CopyStatus = await this.request("/locked-api/status");
      if (this.session === session && !signal.aborted) this.copyStatus = status;
    } catch (error) {
      if (this.session !== session || signal.aborted) return;
      const code = (error as { code?: string } | null)?.code;
      if (code === "management_session.expired" || code === "management_session.required")
        this.refuse(error);
      else this.copyStatus = null;
    } finally {
      if (this.session === session && !signal.aborted) this.statusPending = false;
    }
  }
  private renderCopyStatus() {
    const status = this.copyStatus;
    const at = status?.sourceLastHeardAt;
    return html`<div role="status" aria-busy=${String(this.statusPending)}>
      ${
        status === undefined
          ? nothing
          : status === null
            ? failedRead(t("emergency.status_unavailable"), () => this.checkStatus())
            : html`<p>
                  ${
                    at
                      ? html`${t("emergency.source_contact")}
                          <time data-source-contact datetime=${at}
                            >${localTime(at, "absolute")}</time
                          >.`
                      : t("emergency.source_contact_unknown")
                  }
                </p>
                ${status.reason ? html`<p>${t(`emergency.status_${status.reason}`)}</p>` : nothing}`
      }
    </div>`;
  }
  private async load() {
    this.pending = true;
    this.session = undefined;
    this.error = "";
    try {
      this.sessionFailure = "";
      this.context ??= await this.request("/locked-api/context");
      try {
        this.accept(await this.request("/locked-api/session"));
      } catch (error) {
        const code = (error as { code?: string })?.code;
        if (code === "management_session.expired") this.refuse(error);
        else if (code !== "management_session.required")
          this.sessionFailure = t("emergency.session_failed");
      }
    } catch (error) {
      this.refuse(error);
    } finally {
      if (this.isConnected) this.pending = false;
    }
  }
  private invalid() {
    return new Set<Field>(
      this.feedback.attempted
        ? (["email", "password", "code"] as const).filter(
            (key) =>
              this.values[key].trim() === "" ||
              (key === "email" && !isValidEmail(this.values.email)),
          )
        : [],
    );
  }
  private async signIn() {
    if (this.pending) return;
    this.sessionFailure = "";
    this.feedback.press();
    this.error = "";
    if (this.invalid().size) {
      void this.feedback.focus(this.shadowRoot!);
      return;
    }
    this.pending = true;
    try {
      this.accept(
        await this.request("/locked-api/session", "POST", {
          email: this.values.email.trim(),
          password: this.values.password,
          [this.recovery ? "recoveryCode" : "totp"]: this.values.code.trim(),
        }),
      );
    } catch (error) {
      this.refuse(error);
    } finally {
      this.pending = false;
    }
  }
  private async signOut() {
    if (this.pending) return;
    this.pending = true;
    try {
      await this.request("/locked-api/session", "DELETE");
      this.session = undefined;
      clearTimeout(this.timer);
      this.feedback.reset();
      this.error = "";
    } catch (error) {
      this.refuse(error);
    } finally {
      this.pending = false;
    }
  }
  private field(key: Field) {
    const invalid = this.invalid().has(key);
    const label = t(
      key === "email"
        ? "emergency.email"
        : key === "password"
          ? "emergency.password"
          : this.recovery
            ? "emergency.recovery_code"
            : "emergency.code",
    );
    return html`<wt-input
      class="field"
      name=${key}
      label=${label}
      required
      type=${key === "password" ? "password" : key === "email" ? "email" : "text"}
      .passwordVisibility=${key === "password" ? passwordVisibility() : undefined}
      autocomplete=${key === "email" ? "username" : key === "password" ? "current-password" : "one-time-code"}
      autocapitalize="none"
      autocorrect="off"
      spellcheck="false"
      ?disabled=${this.pending}
      ?invalid=${invalid}
      error=${invalid ? (key === "email" && this.values.email.trim() !== "" ? t("emergency.email_invalid") : EMPTY_REQUIRED) : ""}
      .value=${this.values[key]}
      @wt-change=${(e: CustomEvent<{ value: string }>) => {
        e.stopPropagation();
        this.values = { ...this.values, [key]: e.detail.value };
      }}
      @keydown=${(e: KeyboardEvent) => submitOnEnter(e, this.shadowRoot!.querySelector("[data-action=sign-in]"))}
    ></wt-input>`;
  }
  override render() {
    return html`<main>
      <h1>${t("emergency.heading")}</h1>
      ${this.context ? html`<p>${t("emergency.stops")} <time data-copy-expiry datetime=${this.context.copyExpiresAt}>${localTime(this.context.copyExpiresAt, "absolute")}</time>.</p>` : nothing}
      ${
        this.session
          ? html`<p role="status">
                ${format("emergency.actor", { name: this.session.displayName })}
              </p>
              <p>${t("emergency.not_started")}</p>
              ${this.renderCopyStatus()}
              <wt-form-actions .error=${this.error}>
                ${
                  this.copyStatus?.reason === "state_not_ready"
                    ? html`<wt-button
                        slot="secondary"
                        variant="secondary"
                        data-action="check-status"
                        ?disabled=${this.statusPending}
                        @click=${() => void this.checkStatus()}
                        >${t("emergency.check_status")}</wt-button
                      >`
                    : nothing
                }
                <wt-button
                  data-action="sign-out"
                  variant="secondary"
                  ?disabled=${this.pending}
                  @click=${() => void this.signOut()}
                  >${t("emergency.sign_out")}</wt-button
                ></wt-form-actions
              >`
          : this.context
            ? html`${this.sessionFailure ? failedRead(this.sessionFailure, () => this.load()) : nothing}
                <form
                  @submit=${(e: Event) => {
                    e.preventDefault();
                    void this.signIn();
                  }}
                >
                  ${this.field("email")}${this.field("password")}${this.field("code")}
                  <wt-button
                    variant="ghost"
                    data-action="recovery"
                    ?disabled=${this.pending}
                    @click=${() => {
                      this.recovery = !this.recovery;
                      this.values = { ...this.values, code: "" };
                      this.feedback.reset();
                    }}
                    >${t(this.recovery ? "emergency.use_authenticator" : "emergency.use_recovery")}</wt-button
                  >
                  <p>${t("emergency.authenticator")}</p>
                  <p>${t("emergency.no_passkeys")}</p>
                  <wt-form-actions
                    .error=${this.feedback.message({ request: this.error }, this.invalid())}
                  >
                    <wt-button
                      data-action="sign-in"
                      variant="primary"
                      ?disabled=${this.pending || this.invalid().size > 0}
                      .loading=${this.pending}
                      @click=${() => void this.signIn()}
                      >${t("emergency.sign_in")}</wt-button
                    >
                  </wt-form-actions>
                </form>`
            : this.pending
              ? html`${this.#loading.render("loading", false)}${waitingRead(this.#loading, t("emergency.waiting"))}`
              : failedRead(t("emergency.copy_failed"), () => this.load())
      }
      ${this.context ? html`<p><a href=${this.context.accountUrl}>${t("emergency.account")}</a></p>` : nothing}
    </main>`;
  }
}
