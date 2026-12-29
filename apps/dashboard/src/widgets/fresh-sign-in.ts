import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { cancelPasskeyAuthentication } from "@waitron/ui/src/passkey-sign-in.js";
import { EMPTY_REQUIRED, autofillUsername, autofillUsernameStyles, baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-input.js";
import type { DashboardApi } from "../api/client.js";
import type { FreshSignInBody, OwnProfile } from "../api/account-api.js";
import { DashboardQueries } from "../api/query-controller.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { dashboardReadNotice, dashboardReadNoticeStyles } from "./dashboard-read-notice.js";
import { FirstListRead } from "./first-list-read.js";
import { firstReadNotice } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { currentLocale, passwordVisibility, t } from "../i18n/t.js";
import {
  authenticateWithPasskey,
  classifyPasskeySignInError,
  linkedCodeMessage,
  passkeyParams,
} from "../passkey-errors.js";
import { LocaleChangeController } from "../state/locale-controller.js";

export interface SignInWays {
  password: boolean;
  passkey: boolean;
}

type Field = "password" | "code";

/**
 * Asks the signed-in person to prove again who they are, by their password or a passkey, plus their
 * authenticator or a recovery code when they have one. The screen holding it owns the action: it
 * calls `signIn()` for the body to send, hands any failure to `refuse()`, shows `notice` in its own
 * bottom message, and calls `clear()` on close. A failed profile read sends `sign-in-ways` with
 * null so the dialog has no stale method to submit. Emits `sign-in-passkey` on a passkey choice
 * and `sign-in-change` on every edit.
 */
@customElement("dashboard-fresh-sign-in")
export class FreshSignIn extends LitElement {
  static override styles = [
    baseStyles,
    FirstListRead.styles,
    dashboardReadNoticeStyles,
    autofillUsernameStyles,
    css`
      :host {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-3);
      }
      wt-placeholder {
        height: var(--wt-field-height);
      }
      p {
        margin: 0;
      }
      svg {
        width: var(--wt-space-4);
        height: var(--wt-space-4);
        fill: none;
        stroke: currentColor;
        stroke-width: 1.5;
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @property({ type: Boolean }) disabled = false;
  @property({ type: Boolean }) allowRecoveryCode = true;
  @property({ type: Boolean }) passwordOnly = false;
  @property({ type: Boolean }) goLive = false;

  @state() private profile: OwnProfile | null = null;
  @state() private profileFailure: { error: unknown } | null = null;
  @state() private password = "";
  @state() private code = "";
  @state() private errors: Partial<Record<Field, string>> = {};
  @state() private message = "";

  readonly #initial = new FirstListRead(
    this,
    () => !!this.api && !this.profile && !this.profileFailure,
  );

  #attempt = 0;
  #prompting = false;
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.profile = null;
      this.profileFailure = { error };
      this.#announceWays();
    },
  );
  /** The way the last press checked, so later edits re-check the fields that way needs. */
  #checked: "password" | "passkey" | null = null;

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  /** Which ways in the person has, or null when their profile is unavailable. */
  get ways(): SignInWays | null {
    const own = this.profile;
    return own === null
      ? null
      : {
          password: own.hasPassword,
          passkey: !this.passwordOnly && own.passkeys.some((key) => key.worksHere),
        };
  }

  get recoveryEmail(): string | null {
    return this.profile?.email ?? null;
  }

  /** A sentence for the screen's bottom message that no refusal answered; "" when there is none. */
  get notice(): string {
    return this.message;
  }

  /** Whether anything is typed into the password or the code. */
  get typed(): boolean {
    return this.password !== "" || this.code !== "";
  }

  /** Whether, since a press, a field the form needs is empty. A refusal under a field is not this. */
  get invalid(): boolean {
    return this.#checked !== null && Object.keys(this.#ownErrors(this.#checked)).length > 0;
  }

  #ownErrors(way: "password" | "passkey"): Partial<Record<Field, string>> {
    const errors: Partial<Record<Field, string>> = {};
    if (way === "password" && this.password === "") errors.password = EMPTY_REQUIRED;
    if (this.profile?.hasTotp) {
      if (this.code.trim() === "") errors.code = EMPTY_REQUIRED;
      else if (!this.allowRecoveryCode && !/^\d{6}$/.test(this.code.replace(/\s+/g, "")))
        errors.code = t(
          this.goLive
            ? "fresh_sign_in.go_live_authenticator_required"
            : "fresh_sign_in.authenticator_required",
        );
    }
    return errors;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.hasUpdated) this.#watchProfile();
  }

  override willUpdate(changes: PropertyValues): void {
    if (changes.has("api") && this.api && this.isConnected) this.#watchProfile();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#closePrompt();
  }

  /** The library's cancel stops whichever ceremony the page has open, so only while it is ours. */
  #closePrompt(): void {
    this.#attempt++;
    if (this.#prompting) cancelPasskeyAuthentication();
    this.#prompting = false;
  }

  #readProfile(): void {
    this.profileFailure = null;
    this.api.liveData.invalidate([{ type: "persons" }]);
  }

  #announceWays(): void {
    this.dispatchEvent(
      new CustomEvent<SignInWays | null>("sign-in-ways", {
        detail: this.ways,
        bubbles: true,
        composed: true,
      }),
    );
  }

  #watchProfile(): void {
    this.#queries
      .watch("getProfile", [], (own) => {
        this.profile = own;
        this.profileFailure = null;
        if (this.errors.code !== undefined && !own.hasTotp) {
          this.errors = {};
          this.message = t("fresh_sign_in.code_no_longer_needed");
        }
        this.#announceWays();
      })
      .catch(() => {});
  }

  /**
   * The `signIn` value to send, or null when there is nothing to send: a required field is empty,
   * the person cancelled the passkey prompt, or they have no
   * way in. Throws whatever the passkey options read or the prompt threw; hand that to `refuse()`.
   */
  async signIn(method?: "password" | "passkey"): Promise<FreshSignInBody | null> {
    const ways = this.ways;
    if (ways === null) return null;
    const way = method ?? (ways.password ? "password" : "passkey");
    if (way === "password" && !ways.password) return null;
    if (way === "passkey" && this.passwordOnly) return null;
    if (!ways.password && !ways.passkey) return null;
    this.message = "";
    this.#checked = way;
    const errors = this.#ownErrors(way);
    const code = this.code.trim();
    const digits = code.replace(/\s+/g, "");
    this.errors = errors;
    if (Object.keys(errors).length > 0) return null;
    const codes = !this.profile!.hasTotp
      ? {}
      : /^\d{6}$/.test(digits)
        ? { totp: digits }
        : { recoveryCode: code };
    if (way === "password") return { method: "password", password: this.password, ...codes };
    const attempt = ++this.#attempt;
    try {
      const challenge = await this.api.freshSignInPasskeyOptions();
      if (attempt !== this.#attempt) return null;
      this.#prompting = true;
      const response = await authenticateWithPasskey(challenge).finally(() => {
        if (attempt === this.#attempt) this.#prompting = false;
      });
      if (attempt !== this.#attempt) return null;
      return { method: "passkey", challengeHandle: challenge.challengeHandle, response, ...codes };
    } catch (error) {
      if (attempt !== this.#attempt || classifyPasskeySignInError(error) === "cancelled")
        return null;
      throw error;
    }
  }

  /**
   * Shows a sign-in refusal: under its field when it names one (answering ""), otherwise answers
   * the sentence for the screen's bottom message.
   */
  refuse(error: unknown): string | TemplateResult {
    this.message = "";
    const passkey = classifyPasskeySignInError(error);
    if (passkey === "cancelled") return "";
    if (passkey === "failed") return codeMessage("passkey.verification_failed");
    const code = codeOf(error, "server.internal");
    if (code === "password.invalid") {
      this.errors = { password: codeMessage(code) };
      return "";
    }
    if (code === "totp.invalid" || code === "totp.required") {
      // A profile read before an authenticator was added draws no code field to type into.
      const stale = !this.profile?.hasTotp;
      this.errors = { code: codeMessage(stale ? "totp.required" : code) };
      if (stale) this.#readProfile();
      return "";
    }
    if (code === "passkey.not_registered") this.#readProfile();
    return linkedCodeMessage(code, passkeyParams(code, error));
  }

  /** Forgets everything typed, and closes a passkey prompt still open, dropping its answer. */
  clear(): void {
    this.#closePrompt();
    this.#checked = null;
    this.password = "";
    this.code = "";
    this.shadowRoot
      ?.querySelector<HTMLElementTagNameMap["wt-input"]>('wt-input[name="current-password"]')
      ?.maskPassword();
    this.errors = {};
    this.message = "";
  }

  #edit(field: Field, value: string): void {
    if (field === "password") this.password = value;
    else this.code = value;
    this.message = "";
    const own = this.#checked === null ? undefined : this.#ownErrors(this.#checked)[field];
    const rest = Object.fromEntries(Object.entries(this.errors).filter(([key]) => key !== field));
    this.errors = own === undefined ? rest : { ...rest, [field]: own };
    this.dispatchEvent(new CustomEvent("sign-in-change", { bubbles: true, composed: true }));
  }

  override render() {
    const ways = this.ways;
    if (ways === null) {
      if (!this.profileFailure) {
        const stage = this.#initial.view;
        return stage === "quiet"
          ? nothing
          : html`<wt-placeholder></wt-placeholder>
              ${firstReadNotice(stage, readStateCopy(currentLocale()), undefined, true)}`;
      }
      return dashboardReadNotice(
        this.profileFailure.error,
        () => {
          this.#readProfile();
          return this.#queries.settled("getProfile");
        },
        t("fresh_sign_in.profile_failed"),
      );
    }
    if (!ways.password && !ways.passkey)
      return this.passwordOnly
        ? html`<p data-test="no-way-in">${t("box_status.shutdown.add_password")}</p>`
        : nothing;
    return html`
      ${ways.password ? autofillUsername(this.profile!.email) : nothing}
      ${ways.password ? this.#passwordField() : nothing}
      ${this.profile!.hasTotp ? this.#codeField() : nothing}
      ${
        ways.passkey
          ? html`<div>
              <wt-button
                data-test="use-passkey"
                variant=${ways.password ? "secondary" : "primary"}
                ?disabled=${this.disabled}
                @click=${() =>
                  this.dispatchEvent(
                    new CustomEvent("sign-in-passkey", { bubbles: true, composed: true }),
                  )}
                >${t(ways.password ? "fresh_sign_in.use_passkey_instead" : "fresh_sign_in.use_passkey")}</wt-button
              >
            </div>`
          : nothing
      }
    `;
  }

  #passwordField() {
    return html`<wt-input
      name="current-password"
      label=${t("fresh_sign_in.password")}
      required
      ?disabled=${this.disabled}
      type="password"
      .passwordVisibility=${passwordVisibility()}
      autocomplete="current-password"
      .value=${this.password}
      error=${this.errors.password ?? ""}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        this.#edit("password", event.detail.value);
      }}
    >
    </wt-input>`;
  }

  #codeField() {
    return html`<wt-input
      name="totp"
      autocapitalize="none"
      autocorrect="off"
      spellcheck="false"
      label=${t(this.allowRecoveryCode ? "fresh_sign_in.code" : "fresh_sign_in.authenticator_code")}
      placeholder=${t(this.allowRecoveryCode ? "fresh_sign_in.code_hint" : "fresh_sign_in.authenticator_hint")}
      required
      ?disabled=${this.disabled}
      autocomplete="one-time-code"
      .value=${this.code}
      error=${this.errors.code ?? ""}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        this.#edit("code", event.detail.value);
      }}
    ></wt-input>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-fresh-sign-in": FreshSignIn;
  }
}
