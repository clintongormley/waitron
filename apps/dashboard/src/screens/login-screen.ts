import { isBoxBrowser } from "@waitron/ui/src/box-browser.js";
import { isValidEmail } from "@waitron/shared";
import { LitElement, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { AuthenticationResponseJSON } from "@simplewebauthn/browser";
import {
  autofillUsername,
  autofillUsernameStyles,
  EMPTY_REQUIRED,
  FormFeedback,
  formMessage,
  formMessageStyles,
  submitOnEnter,
  baseStyles,
  pageTitleStyles,
  visuallyHiddenStyles,
  TickingClock,
} from "@waitron/ui";
import { alternativeDividerStyles } from "@waitron/ui/src/alternative-divider.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-input.js";
import {
  cancelPasskeyAuthentication,
  linkAddress,
  requestPasskeyAssertion,
  supportsPasskeyAutofill,
} from "@waitron/ui/src/passkey-sign-in.js";
import { fill, passwordVisibility, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { enrolmentCode, enrolPasskey } from "../passkey-enrolment.js";
import {
  authenticateWithPasskey,
  classifyPasskeySignInError,
  passkeyParams,
} from "../passkey-errors.js";
import type { DashboardApi } from "../api/client.js";
import type { PasskeyOptions } from "../api/account-api.js";
import { signalUnknownPasskey } from "../passkey-signals.js";
import { preparePermissionReturn } from "../permission-continuation.js";
import { loginRecoveryForm } from "./login-recovery-form.js";
import {
  forgetLoginPreference,
  readLoginPreference,
  prepareGoogleLoginPreference,
} from "../login-preference.js";

// Attribution: Google and the Google "G" logo are trademarks of Google LLC. Google Sans is Copyright
// 2025 The Google Sans Project Authors, licensed under the SIL Open Font License, Version 1.1. The
// image carries both notices in /app/third-party/README.md, the licence in google-sans/OFL.txt.
const GOOGLE_G_URL = new URL("../assets/google-g.svg", import.meta.url).href;
const GOOGLE_SANS_URL = new URL("../assets/google-sans-medium-latin.woff2", import.meta.url).href;

// On the document: Chromium does not apply a @font-face rule declared inside a shadow root.
document.fonts.add(
  new FontFace("Google Sans", `url(${GOOGLE_SANS_URL}) format("woff2")`, {
    weight: "500",
    style: "normal",
    display: "swap",
    unicodeRange:
      "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
  }),
);

interface CompletedLogin {
  personId: string;
  accountSetup: boolean;
  loginMethod: "password";
  rememberEmail: boolean;
  rememberedEmail?: string;
}

/** Notices that report a failure; any other notice, such as a completed password reset, stays plain. */
const FAILURE_NOTICES: ReadonlySet<string> = new Set([
  "management_session.expired",
  "person.suspended",
]);

// Renew before identity's five-minute challenge expires while the browser waits for a choice.
const PASSKEY_CHALLENGE_LIFETIME_MS = 5 * 60_000;
const PASSKEY_RENEWAL_MS = PASSKEY_CHALLENGE_LIFETIME_MS - 60_000;

/**
 * Asks for the email first, then the password. A device passkey prompt opens only on an explicit
 * passkey action; cancelling it returns to the password step.
 */
@customElement("dashboard-login-screen")
export class LoginScreen extends LitElement {
  static override styles = [
    alternativeDividerStyles,
    baseStyles,
    pageTitleStyles,
    autofillUsernameStyles,
    formMessageStyles,
    css`
      :host {
        display: block;
      }

      .screen {
        width: 100%;
        max-width: calc(var(--wt-space-6) * 15);
        margin-inline: auto;
        padding: var(--wt-space-5) var(--wt-modal-inline-padding);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-lg);
        background: var(--wt-color-surface-raised);
        --wt-form-actions-surface: var(--wt-color-surface-raised);
      }

      .screen.continuation {
        max-width: none;
      }

      .field {
        display: block;
        margin-bottom: var(--wt-space-4);
      }
      a {
        color: var(--wt-color-text);
      }
      a[aria-disabled="true"] {
        opacity: 0.6;
      }
      wt-form-actions {
        margin-top: var(--wt-space-4);
      }

      .reset-resend {
        --wt-form-actions-in-place: true;
      }

      .reset-resend wt-form-actions {
        margin-top: var(--wt-space-1);
      }

      .reset-acknowledgement {
        color: var(--wt-color-text-muted);
      }

      .notice {
        color: var(--wt-color-text);
      }

      .remember-choice {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        margin-block: var(--wt-space-4);
      }

      .login-context {
        display: flex;
        align-items: center;
        gap: var(--wt-space-3);
        padding-block: var(--wt-space-1);
        padding-inline: var(--wt-space-3);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
      }
      .login-context > svg {
        flex: none;
        width: var(--wt-font-size-lg);
        height: var(--wt-font-size-lg);
        fill: none;
        stroke: var(--wt-color-text-muted);
        stroke-width: 2;
        stroke-linecap: round;
        stroke-linejoin: round;
      }
      .login-address {
        flex: 1;
        min-width: 0;
        min-height: var(--wt-tap-min);
        display: flex;
        align-items: center;
        margin: 0;
        overflow-wrap: anywhere;
        font-weight: var(--wt-font-weight-medium);
      }
      .login-address-label {
        ${visuallyHiddenStyles}
      }
      .change-account {
        flex: none;
      }

      .method svg,
      .method img {
        display: block;
        flex: none;
        width: var(--wt-font-size-lg);
        height: var(--wt-font-size-lg);
      }
      .method svg {
        fill: none;
        stroke: currentColor;
      }
      .method svg {
        stroke-width: 2;
        stroke-linecap: round;
        stroke-linejoin: round;
      }

      /* Google's sign-in branding guidelines set this button's colours, font and G. */
      wt-button.google::part(button) {
        gap: var(--wt-google-mark-gap);
        background: var(--wt-color-google-button-fill);
        border-color: var(--wt-color-google-button-line);
        color: var(--wt-color-google-button-text);
        font-family: var(--wt-font-family-google);
        font-weight: var(--wt-google-button-font-weight);
        font-size: var(--wt-google-button-font-size);
        line-height: var(--wt-google-button-line-height);
      }
      wt-button.google::part(button):hover:not(:disabled) {
        border-color: var(--wt-color-google-button-text);
      }

      wt-button.google img {
        width: var(--wt-google-mark-size);
        height: var(--wt-google-mark-size);
      }

      /* Pulled up into the field's bottom margin, so the link's tap area starts at the field. */
      .field-link {
        display: flex;
        justify-content: flex-end;
        margin-top: calc(-1 * var(--wt-space-4));
      }
      .field-link a {
        display: inline-flex;
        align-items: center;
        justify-content: flex-end;
        min-width: var(--wt-tap-min);
        min-height: var(--wt-tap-min);
        color: var(--wt-color-primary-text);
        font-size: var(--wt-font-size-sm);
      }

      wt-button.method {
        display: block;
      }
      wt-button.method[variant="primary"],
      wt-button.method.own-way {
        margin-top: var(--wt-space-4);
      }
      /* The line's own 12 px below it is the gap. */
      .form-message + wt-button.method {
        margin-top: 0;
      }

      .other-ways {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @property({ type: Boolean }) continuation = false;
  @property({ attribute: false }) authenticationSubmitted?: (settlement: Promise<unknown>) => void;
  @property({ attribute: false }) sessionGeneration?: () => number;
  @property({ attribute: false }) navigate: (url: string) => void = (url) =>
    window.location.assign(url);
  @property({ attribute: false }) noticeCode: string | null = null;
  /** Holds back the passkey autofill and Google reads while the person may prove already signed in. */
  @property({ attribute: false }) checkingSession = false;
  @property({ attribute: false }) reload: () => void = () => location.reload();
  @state() private busy = false;
  @state() private email = "";
  @state() private password = "";
  private temporaryPassword = "";
  @state() private recovery: "sent" | "resend" | null = null;
  @state() private repeatPassword = "";
  @state() private secondFactor = "";
  @state() private factorMode: "totp" | "recovery" = "totp";
  @state() private pin = "";
  @state() private step:
    | "email"
    | "passkey"
    | "password"
    | "google"
    | "factor"
    | "reset-password"
    | "setup-account"
    | "setup-passkey" = "email";
  private rememberedEmail: string | undefined;
  private offerAfterLogin = false;
  private completedLogin: CompletedLogin | null = null;
  @state() private passkeyFactorRequired = false;
  @state() private rememberEmail = false;
  private readonly resetSentAt = new Map<string, number>();
  #codeDeadline = 0;
  #emailAvailable = false;
  readonly #resetClock = new TickingClock(
    this,
    1000,
    () => {
      const now = this.#resetClock.now;
      if (
        now >= this.#codeDeadline &&
        ![...this.resetSentAt.values()].some((sent) => sent + this.#resendDelay() > now)
      ) {
        this.#resetClock.stop();
      }
      return (this.step === "password" && this.recovery !== null) || this.step === "factor";
    },
    { startOnConnect: false },
  );
  private passkeyAttempt = 0;
  readonly #conditionalRenewalClock = new TickingClock(this, PASSKEY_RENEWAL_MS, undefined, {
    startOnConnect: false,
  });
  #conditionalRenewal?: {
    deadline: number;
    quiet: boolean;
    retried: boolean;
  };
  @state() private refusal: { code: string; params?: ReturnType<typeof passkeyParams> } | null =
    null;
  private get errorKey(): string | null {
    return this.refusal?.code ?? null;
  }
  private set errorKey(code: string | null) {
    this.refusal = code === null ? null : { code };
  }
  @state() private passkeyForgotten = false;
  /** The shown field `errorKey`'s refusal names, if any; the refusal shows under that field. */
  @state() private refusalField: string | null = null;
  readonly #feedback = new FormFeedback(this);
  @state() private outside = false;
  #configuration?: Promise<void>;
  #configurationReady = false;
  @state() private googleConfigured = false;
  @state() private privacyNoticeUrl = "";

  #generation = 0;

  #current(generation: number): boolean {
    return this.isConnected && generation === this.#generation;
  }

  readonly #onSessionInvalid = (event: Event): void => {
    const detail = (event as CustomEvent<{ code?: unknown; generation?: number }>).detail;
    const code = detail?.code;
    if (
      code !== "node.reset" &&
      this.sessionGeneration !== undefined &&
      detail?.generation !== undefined &&
      detail.generation !== this.sessionGeneration()
    )
      return;
    // Neither `node.reset` nor any refusal while the reset view shows resets the form: that view
    // offers only Reload, and a form reset would start a passkey autofill behind it.
    if (this.noticeCode === "node.reset") return;
    if (
      code !== "management_session.expired" &&
      code !== "management_session.required" &&
      code !== "person.suspended"
    )
      return;
    // The initial session check can report absence after sign-in has started.
    if (
      code === "management_session.required" &&
      (this.step === "email" ||
        this.step === "password" ||
        this.step === "passkey" ||
        this.step === "google" ||
        this.#changingCredentials())
    )
      return;
    this.#resetLoginForm();
  };

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("waitron-session-invalid", this.#onSessionInvalid);
    document.addEventListener("visibilitychange", this.#onPasskeyWake);
    window.addEventListener("focus", this.#onPasskeyWake);
    if (this.noticeCode === "node.reset") return;
    if (!this.hasUpdated && !this.continuation) {
      const saved = readLoginPreference();
      if (saved) {
        this.email = saved.email;
        this.rememberedEmail = saved.email;
        this.step = saved.method;
        this.rememberEmail = saved.persistent;
      }
    }
    if (this.rememberedEmail !== undefined && this.step === "password")
      this.#focusField("password");
    if (!this.checkingSession) this.#prepareWaysToSignIn();
  }

  #prepareWaysToSignIn(): void {
    if (this.noticeCode === "node.reset") return;
    if (this.rememberedEmail === undefined) void this.#conditionalPasskeyLogin();
    void this.#readConfiguration().catch(() => undefined);
  }

  #readConfiguration(): Promise<void> {
    return (this.#configuration ??= this.api.getGoogleConfig().then(
      ({ configured, outside, privacyNoticeUrl }) => {
        if (!this.isConnected) {
          this.#configuration = undefined;
          return;
        }
        this.outside = outside === true;
        this.#configurationReady = true;
        if (!this.outside) this.dispatchEvent(new Event("local-login"));
        this.googleConfigured = configured && !isBoxBrowser();
        if (!this.googleConfigured && this.step === "google") this.#showPasswordStep();
        this.privacyNoticeUrl = privacyNoticeUrl ?? "";
      },
      (error: unknown) => {
        this.#configuration = undefined;
        throw error;
      },
    ));
  }

  override disconnectedCallback(): void {
    window.removeEventListener("waitron-session-invalid", this.#onSessionInvalid);
    document.removeEventListener("visibilitychange", this.#onPasskeyWake);
    window.removeEventListener("focus", this.#onPasskeyWake);
    this.#generation++;
    super.disconnectedCallback();
    this.#cancelPasskeyCeremony();
    this.#clearSecrets();
    this.completedLogin = null;
  }

  #focusField(name: string): void {
    void this.updateComplete.then(() => {
      if (this.isConnected)
        this.shadowRoot?.querySelector<HTMLElement>(`wt-input[name=${name}]`)?.focus();
    });
  }

  protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
    if (changed.get("checkingSession") === true && !this.checkingSession)
      this.#prepareWaysToSignIn();
    if (changed.has("step")) {
      this.#feedback.reset();
      if (this.refusalField !== null) this.errorKey = null;
      this.refusalField = null;
    }
  }

  #focusFirstInvalid(): void {
    if (this.isConnected && this.shadowRoot !== null) void this.#feedback.focus(this.shadowRoot);
  }

  /** Records a refusal, under `field` when this form shows it, otherwise above the action. */
  #refuse(code: string, field: string): void {
    this.errorKey = code;
    if (this.#shownFields().has(field)) {
      this.refusalField = field;
      this.#focusFirstInvalid();
    }
  }

  #dismissRefusal(field: string): void {
    if (this.refusalField !== field) return;
    this.refusalField = null;
    this.errorKey = null;
  }

  #cancelPasskeyCeremony(): void {
    this.#clearConditionalRenewal();
    this.passkeyAttempt += 1;
    this.#submitting = false;
    this.busy = false;
    cancelPasskeyAuthentication();
  }

  #changingCredentials(): boolean {
    return this.step === "setup-account" || this.step === "reset-password";
  }

  #resendDelay(): number {
    // Outside, the box skips delivery while a ten-minute password is live. Allow for delivery time.
    return this.outside ? 11 * 60_000 : 60_000;
  }

  #resetSeconds(): number {
    const sent = this.resetSentAt.get(this.email.trim().toLowerCase());
    if (sent === undefined) return 0;
    const deadline = sent + this.#resendDelay();
    return Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  }

  #shownFields(): Set<string> {
    switch (this.step) {
      case "email":
        return new Set(["email"]);
      case "password":
        return new Set(["password"]);
      case "factor":
        return new Set(["one-time-code"]);
      case "reset-password":
        return new Set(["new-password", "repeat-password", "one-time-code"]);
      case "setup-account":
        return new Set(["new-password", "new-pin"]);
      case "setup-passkey":
        return new Set(this.passkeyFactorRequired ? ["one-time-code"] : []);
      default:
        return new Set();
    }
  }

  /** What is wrong with the current form's values, keyed by field name. */
  #validate(): Record<string, string> {
    const errors: Record<string, string> = {};
    if (this.step === "email") {
      const email = this.email.trim();
      if (email === "") errors.email = EMPTY_REQUIRED;
      else if (!isValidEmail(email)) errors.email = codeMessage("person.email_invalid");
    } else if (this.step === "password" || this.step === "factor") {
      if (this.step === "factor" && this.secondFactor === "")
        errors["one-time-code"] = EMPTY_REQUIRED;
      // On the code step there is no password field to mark. Keep its message above the action.
      if (this.password === "")
        errors.password = this.step === "factor" ? t("form.password_required") : EMPTY_REQUIRED;
    }
    if (this.#changingCredentials()) {
      if (this.password === "") errors["new-password"] = EMPTY_REQUIRED;
      else if (this.password.length < 8) errors["new-password"] = codeMessage("password.too_short");
      if (this.step === "setup-account") {
        if (this.pin === "") errors["new-pin"] = EMPTY_REQUIRED;
        else if (this.pin.length < 4) errors["new-pin"] = codeMessage("pin.too_short");
      } else if (this.repeatPassword === "") errors["repeat-password"] = EMPTY_REQUIRED;
      else if (this.password !== this.repeatPassword)
        errors["repeat-password"] = t("account.password_mismatch");
    } else if (this.step === "setup-passkey") {
      if (this.passkeyFactorRequired && this.secondFactor === "")
        errors["one-time-code"] = EMPTY_REQUIRED;
    }
    return errors;
  }

  /** Marks the form submitted; returns false, focusing the first invalid field, when it is not valid. */
  #check(): boolean {
    this.#feedback.press();
    if (Object.keys(this.#validate()).length === 0) return true;
    this.#focusFirstInvalid();
    return false;
  }

  #errors(): Record<string, string> {
    const refused =
      this.refusalField !== null && this.errorKey !== null
        ? { [this.refusalField]: codeMessage(this.errorKey) }
        : {};
    return { ...(this.#feedback.attempted ? this.#validate() : {}), ...refused };
  }

  /** Each shown field's message, the one message above the action, and whether the action waits
   * for a field to be corrected. Only the form's own checks make it wait. */
  #formState(): { fields: Record<string, string>; bottom: string; blocked: boolean } {
    const errors = this.#errors();
    const shown = this.#shownFields();
    const fields: Record<string, string> = {};
    const messages: string[] = [];
    for (const [key, message] of Object.entries(errors)) {
      if (shown.has(key)) fields[key] = message;
      else messages.push(message);
    }
    if (this.errorKey !== null && this.refusalField === null)
      messages.unshift(
        this.errorKey === "password.invalid" &&
          (this.outside || this.step === "password" || this.step === "factor")
          ? t("login.failed")
          : this.errorKey === "passkey.not_registered"
            ? t(this.passkeyForgotten ? "login.passkey_forgotten" : "login.passkey_unknown")
            : codeMessage(this.errorKey, undefined, this.refusal?.params),
      );
    const invalid = this.#feedback.attempted ? Object.keys(this.#validate()) : [];
    return {
      fields,
      bottom: [...new Set(messages)].join(" "),
      blocked: invalid.some((key) => shown.has(key)),
    };
  }

  /** `wt-change` is composed, so without `stopPropagation` it would reach the app shell too. */
  #onEmailChange(event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    this.#dismissSessionNotice();
    this.email = event.detail.value;
  }

  #onPasswordChange(event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    this.#dismissSessionNotice();
    this.password = event.detail.value;
    this.#dismissRefusal("new-password");
  }

  #onSecondFactorChange(event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    this.secondFactor = event.detail.value.trim();
    this.#dismissRefusal("one-time-code");
  }

  #clearSecrets(): void {
    for (const input of this.shadowRoot?.querySelectorAll<HTMLElementTagNameMap["wt-input"]>(
      'wt-input[name="password"], wt-input[name="new-password"], wt-input[name="new-pin"], wt-input[name="one-time-code"], wt-input[name="repeat-password"]',
    ) ?? []) {
      input.maskPassword();
      input.value = "";
    }
    this.password = "";
    this.repeatPassword = "";
    this.temporaryPassword = "";
    this.secondFactor = "";
    this.factorMode = "totp";
    this.pin = "";
    this.passkeyFactorRequired = false;
    this.#feedback.reset();
    this.refusalField = null;
  }

  #continue(): void {
    if (!this.#check()) return;
    this.email = this.email.trim();
    this.errorKey = null;
    // Public method selection never depends on server-side account enrolment.
    this.#showPasswordStep();
  }

  #showPasswordStep(): void {
    this.#cancelPasskeyCeremony();
    this.#clearSecrets();
    this.errorKey = null;
    this.step = "password";
    this.#focusField("password");
  }

  #cancelLogin(): void {
    if (!this.continuation) forgetLoginPreference();
    this.#resetLoginForm();
  }

  #resetLoginForm(): void {
    this.#generation++;
    this.#cancelPasskeyCeremony();
    this.email = "";
    this.recovery = null;
    this.rememberedEmail = undefined;
    this.offerAfterLogin = false;
    this.completedLogin = null;
    this.#clearSecrets();
    this.errorKey = null;
    this.rememberEmail = false;
    this.step = "email";
    this.#focusField("email");
    void this.#conditionalPasskeyLogin();
  }

  #proof() {
    if (!this.secondFactor) return {};
    return this.factorMode === "totp"
      ? { totp: this.secondFactor }
      : { recoveryCode: this.secondFactor };
  }

  #submitting = false;

  async #submit(resend = false): Promise<void> {
    if (this.busy) return;
    this.errorKey = null;
    this.refusalField = null;
    if (!resend && !this.#check()) return;
    this.#cancelPasskeyCeremony();
    const generation = this.#generation;
    const submittedPassword = this.password;
    this.#submitting = !resend;
    this.busy = true;
    try {
      if (!this.#configurationReady) await this.#readConfiguration();
      if (!this.#current(generation) || (!resend && !this.#check())) return;
      const authentication = this.api.login({
        email: this.email,
        password: submittedPassword,
        ...(this.outside && (this.step === "password" || resend)
          ? { codeRequest: resend ? "resend" : "login" }
          : this.#proof()),
      });
      this.authenticationSubmitted?.(authentication);
      const result = await authentication;
      if (!this.#current(generation)) return;
      if ("codeRequired" in result) {
        this.password = submittedPassword;
        this.secondFactor = "";
        this.factorMode = "totp";
        this.#feedback.reset();
        this.step = "factor";
        this.#emailAvailable = result.emailAvailable;
        this.#codeDeadline = Date.now() + 60_000;
        this.#resetClock.start();
        this.#focusField("one-time-code");
        return;
      }
      if ("changeRequired" in result) {
        this.#clearSecrets();
        this.temporaryPassword = submittedPassword;
        this.step = result.changeRequired === "invitation" ? "setup-account" : "reset-password";
        this.#focusField("new-password");
        return;
      }
      const { personId, offerPasskey } = result;
      // Named apart from the rest of the response rather than spread: `offerPasskey` answers this
      // screen's question about which step comes next, and is not part of what a completed sign-in
      // tells the app shell.
      const detail: CompletedLogin = {
        personId,
        accountSetup: false,
        loginMethod: "password",
        ...this.#preferenceDetail(),
      };
      if (!this.continuation && (this.offerAfterLogin || offerPasskey)) this.#offerPasskey(detail);
      else this.#announceLogin(detail);
    } catch (error) {
      if (!this.#current(generation)) return;
      const code = codeOf(error);
      if (code === "totp.required") {
        this.step = "factor";
        this.#focusField("one-time-code");
      } else if (code === "password.invalid") this.#loginFailed();
      else this.errorKey = code;
    } finally {
      if (this.#current(generation)) {
        this.#submitting = false;
        this.busy = false;
      }
    }
  }

  /** A refused sign-in marks no field: a message under the password or the code would say the
   * details before it were right, and so that the account exists (owner rule, C95). */
  #loginFailed(): void {
    this.errorKey = "password.invalid";
    if (this.outside || this.step === "factor") {
      this.secondFactor = "";
      // The emptied code is not an error the operator made, so it waits for the next Log in.
      this.#feedback.reset();
      this.#focusField(this.password === "" ? "password" : "one-time-code");
    } else this.#focusField("password");
  }

  /** Call once a reset request for `email` has been accepted: sends no request itself. */
  showResetSent(email: string, sentAt = Date.now()): void {
    this.email = email;
    this.#showPasswordStep();
    this.recovery = "sent";
    this.resetSentAt.set(email.trim().toLowerCase(), sentAt);
    this.#resetClock.stop();
    this.#resetClock.start();
  }

  async #requestPasswordReset(): Promise<void> {
    if (this.busy) return;
    this.errorKey = null;
    const email = this.email;
    if (this.#resetSeconds() > 0) {
      this.recovery = "sent";
      return;
    }
    const generation = this.#generation;
    this.busy = true;
    try {
      await this.api.requestPasswordReset(email);
      if (!this.#current(generation)) return;
      this.showResetSent(email);
    } catch (error) {
      if (!this.#current(generation)) return;
      this.errorKey = codeOf(error);
      if (this.errorKey === "account_action.delivery_unavailable") this.recovery = null;
    } finally {
      if (this.#current(generation)) this.busy = false;
    }
  }

  async #completeAccount(): Promise<void> {
    if (this.busy || !this.#changingCredentials()) return;
    const invitation = this.step === "setup-account";
    this.errorKey = null;
    this.refusalField = null;
    if (!this.#check()) return;
    this.busy = true;
    const submittedPassword = this.password;
    const generation = this.#generation;
    try {
      const credentials = {
        email: this.email,
        code: this.temporaryPassword,
        password: submittedPassword,
      };
      const completion = invitation
        ? this.api.completeInvitationByCode({ ...credentials, pin: this.pin })
        : this.api.completePasswordResetByCode(credentials);
      if (invitation || this.outside) this.authenticationSubmitted?.(completion);
      const out = await completion;
      if (!this.#current(generation)) return;
      this.busy = false;
      this.#showPasswordStep();
      this.recovery = null;
      if (out.authenticated) {
        this.password = submittedPassword;
        const login: CompletedLogin = {
          personId: out.personId,
          accountSetup: invitation,
          loginMethod: "password",
          ...(invitation ? { rememberEmail: false } : this.#preferenceDetail()),
        };
        if (this.continuation || ("offerPasskey" in out && !out.offerPasskey))
          this.#announceLogin(login);
        else this.#offerPasskey(login);
      } else {
        this.offerAfterLogin = !this.outside;
        this.noticeCode = "password.reset_complete";
        this.#focusField("password");
      }
    } catch (error) {
      if (!this.#current(generation)) return;
      const code = codeOf(error);
      if (this.outside && code === "password.invalid") {
        this.#showPasswordStep();
        this.#loginFailed();
      } else if (code === "account_action.invalid") {
        this.#showPasswordStep();
        this.recovery ??= "resend";
        this.#loginFailed();
      } else if (code === "password.too_short" || code === "password.temporary")
        this.#refuse(code, "new-password");
      else if (code === "pin.too_short") this.#refuse(code, "new-pin");
      else this.errorKey = code;
    } finally {
      if (this.#current(generation)) this.busy = false;
    }
  }

  #announceLogin(detail: CompletedLogin): void {
    this.#clearSecrets();
    this.errorKey = null;
    this.step = "password";
    this.completedLogin = null;
    this.offerAfterLogin = false;
    this.dispatchEvent(new CustomEvent("logged-in", { detail, bubbles: true, composed: true }));
  }

  #offerPasskey(detail: CompletedLogin): void {
    if (this.outside) this.#clearSecrets();
    this.completedLogin = detail;
    this.step = "setup-passkey";
    this.noticeCode = null;
    this.pin = "";
    this.passkeyFactorRequired = this.factorMode === "recovery";
    if (this.passkeyFactorRequired) this.secondFactor = "";
  }

  /**
   * Signs in even if recording the offer fails: that bookkeeping must never keep somebody out of their
   * dashboard. A session-shaped rejection has already reached the shell through the request
   * primitive's `onError`, which runs before it throws (`packages/dashboard-kit/src/request.ts`).
   * `busy` keeps a second Skip, or Add on top of a pending Skip, from signing the person in twice.
   */
  async #resolvePasskeyOffer(detail: CompletedLogin): Promise<void> {
    const generation = this.#generation;
    this.busy = true;
    try {
      await this.api.passkeyOfferSeen();
    } catch {
      // Deliberately swallowed — see above.
    }
    if (!this.#current(generation)) return;
    this.busy = false;
    this.#announceLogin(detail);
  }

  async #setupPasskey(): Promise<void> {
    if (this.busy || this.completedLogin === null) return;
    this.errorKey = null;
    this.refusalField = null;
    if (!this.#check()) return;
    this.busy = true;
    const attempt = ++this.passkeyAttempt;
    const active = () => this.isConnected && attempt === this.passkeyAttempt;
    try {
      if (!this.outside)
        await this.api.confirmFreshSignIn({
          method: "password",
          password: this.password,
          ...(this.secondFactor === "" ? {} : { totp: this.secondFactor }),
        });
      if (!active()) return;
      await enrolPasskey(
        this.api,
        this.secondFactor === "" ? {} : { totp: this.secondFactor },
        active,
      );
      if (!active()) return;
      await this.#resolvePasskeyOffer(this.completedLogin);
    } catch (error) {
      if (!active()) return;
      const code = enrolmentCode(error);
      if (code === null) return;
      if (code === "totp.invalid") {
        this.passkeyFactorRequired = true;
        this.secondFactor = "";
        this.#refuse(code, "one-time-code");
      } else this.refusal = { code, params: passkeyParams(code, error) };
    } finally {
      if (attempt === this.passkeyAttempt) this.busy = false;
    }
  }

  /** Device cancellation returns to password entry without reporting an authentication error. */
  async #passkeyLogin(): Promise<void> {
    if (this.busy) return;
    this.#cancelPasskeyCeremony();
    if (this.step === "password" || this.step === "factor") this.#clearSecrets();
    this.step = "passkey";
    const attempt = ++this.passkeyAttempt;
    this.busy = true;
    this.errorKey = null;
    try {
      const challenge = await this.api.passkeyAuthOptions();
      if (!this.isConnected || attempt !== this.passkeyAttempt) return;
      const response = await authenticateWithPasskey(challenge);
      if (!this.isConnected || attempt !== this.passkeyAttempt) return;
      const { challengeHandle, options } = challenge;
      const out = await this.#verifyPasskey(challengeHandle, options, response, attempt);
      if (out === null) return;
      this.#clearSecrets();
      this.dispatchEvent(
        new CustomEvent("logged-in", {
          detail: {
            ...out,
            loginMethod: "passkey",
            ...this.#preferenceDetail(),
          },
          bubbles: true,
          composed: true,
        }),
      );
    } catch (error) {
      if (!this.isConnected || attempt !== this.passkeyAttempt) return;
      const passkey = classifyPasskeySignInError(error);
      if (passkey === "cancelled") {
        this.errorKey = null;
        this.step = "password";
        this.#focusField("password");
      } else {
        const code =
          passkey === "failed"
            ? "passkey.verification_failed"
            : codeOf(error, "passkey.verification_failed");
        this.refusal = { code, params: passkeyParams(code, error) };
      }
    } finally {
      if (attempt === this.passkeyAttempt) this.busy = false;
    }
  }

  /**
   * Null when the attempt was superseded or a passkey Waitron does not hold was refused, which is
   * shown here after the browser is asked to forget it.
   */
  async #verifyPasskey(
    challengeHandle: string,
    options: PasskeyOptions,
    response: AuthenticationResponseJSON,
    attempt: number,
  ): Promise<{ personId: string } | null> {
    let out: { personId: string };
    try {
      const authentication = this.api.passkeyAuthVerify({ challengeHandle, response });
      this.authenticationSubmitted?.(authentication);
      out = await authentication;
    } catch (error) {
      if (codeOf(error) !== "passkey.not_registered") throw error;
      const forgotten = await signalUnknownPasskey(
        typeof options.rpId === "string" ? options.rpId : undefined,
        response.id,
      );
      if (!this.isConnected || attempt !== this.passkeyAttempt) return null;
      this.passkeyForgotten = forgotten;
      this.errorKey = "passkey.not_registered";
      return null;
    }
    return this.isConnected && attempt === this.passkeyAttempt ? out : null;
  }

  #canUseConditionalPasskey(): boolean {
    return (
      this.isConnected &&
      this.step === "email" &&
      !this.checkingSession &&
      this.noticeCode !== "node.reset"
    );
  }

  #clearConditionalRenewal(): void {
    this.#conditionalRenewalClock.stop();
    this.#conditionalRenewal = undefined;
  }

  #waitToRenewConditionalPasskey(
    deadline: number,
    { quiet = true, retried = false, timerDelay = Math.max(0, deadline - Date.now()) } = {},
  ): void {
    this.#conditionalRenewal = { deadline, quiet, retried };
    if (document.visibilityState === "visible") {
      this.#conditionalRenewalClock.schedule(() => this.#renewConditionalPasskey(true), timerDelay);
    } else {
      this.#conditionalRenewalClock.stop();
    }
  }

  readonly #onPasskeyWake = (): void => this.#renewConditionalPasskey();

  #renewConditionalPasskey(timerElapsed = false): void {
    const renewal = this.#conditionalRenewal;
    if (
      renewal === undefined ||
      document.visibilityState !== "visible" ||
      (!timerElapsed && Date.now() < renewal.deadline) ||
      !this.#canUseConditionalPasskey()
    )
      return;
    this.#cancelPasskeyCeremony();
    void this.#conditionalPasskeyLogin(renewal);
  }

  async #conditionalPasskeyLogin({ quiet = false, retried = false } = {}): Promise<void> {
    // Anything that cancels the passkey ceremony while this one is still starting (Google pressed
    // meanwhile, a reset) stops it too.
    const before = this.passkeyAttempt;
    if (!(await supportsPasskeyAutofill())) return;
    await this.updateComplete;
    if (!this.#canUseConditionalPasskey() || before !== this.passkeyAttempt) return;
    const attempt = ++this.passkeyAttempt;
    const requestedAt = Date.now();
    if (document.visibilityState !== "visible") {
      this.#waitToRenewConditionalPasskey(requestedAt, { retried, quiet });
      return;
    }
    let challengeAgeAtChoice: number | undefined;
    try {
      const challenge = await this.api
        .passkeyAuthOptions({ activity: "none" })
        .catch((error: unknown) => {
          if (quiet || error instanceof SyntaxError) return null;
          throw error;
        });
      if (!this.#canUseConditionalPasskey() || attempt !== this.passkeyAttempt) return;
      if (challenge == null) {
        if (quiet) {
          this.#waitToRenewConditionalPasskey(Date.now(), {
            retried,
            timerDelay: PASSKEY_RENEWAL_MS,
          });
        }
        return;
      }
      const receivedAt = Date.now();
      if (document.visibilityState !== "visible") {
        this.#waitToRenewConditionalPasskey(receivedAt, { retried, quiet });
        return;
      }
      const { challengeHandle, options } = challenge;
      this.#waitToRenewConditionalPasskey(requestedAt + PASSKEY_RENEWAL_MS);
      // Any rejection from the passkey prompt also ends it quietly.
      const response = await requestPasskeyAssertion(options, "autofill").catch(() => null);
      if (attempt !== this.passkeyAttempt) return;
      this.#clearConditionalRenewal();
      if (response === null || !this.#canUseConditionalPasskey()) return;
      this.#dismissSessionNotice();
      challengeAgeAtChoice = Date.now() - receivedAt;
      this.errorKey = null;
      const out = await this.#verifyPasskey(challengeHandle, options, response, attempt);
      if (out === null) return;
      this.#clearSecrets();
      this.dispatchEvent(
        new CustomEvent("logged-in", {
          detail: { ...out, loginMethod: "passkey", ...this.#preferenceDetail() },
          bubbles: true,
          composed: true,
        }),
      );
    } catch (error) {
      if (!this.#canUseConditionalPasskey() || attempt !== this.passkeyAttempt) return;
      const code = codeOf(error, "");
      if (
        challengeAgeAtChoice !== undefined &&
        (code === "passkey.challenge_expired" ||
          (code === "passkey.verification_failed" &&
            challengeAgeAtChoice >= PASSKEY_CHALLENGE_LIFETIME_MS))
      ) {
        this.errorKey = "passkey.challenge_expired";
        if (!retried) void this.#conditionalPasskeyLogin({ quiet: true, retried: true });
      } else {
        // Background autofill must not replace the reason sign-in reopened.
        if (this.noticeCode && FAILURE_NOTICES.has(this.noticeCode)) return;
        this.errorKey ??= code || "passkey.verification_failed";
      }
    }
  }

  async #googleLogin(): Promise<void> {
    if (this.busy) return;
    // The email step's autofill passkey would otherwise sign in after Google was chosen.
    this.#cancelPasskeyCeremony();
    const generation = this.#generation;
    this.busy = true;
    this.errorKey = null;
    try {
      const { authorizationUrl } = await this.api.beginGoogleLogin();
      if (!this.#current(generation)) return;
      this.#clearSecrets();
      if (!this.continuation)
        prepareGoogleLoginPreference(this.rememberEmail, this.rememberedEmail);
      preparePermissionReturn(window.location.pathname);
      this.navigate(authorizationUrl);
    } catch (error) {
      if (!this.#current(generation)) return;
      this.errorKey = codeOf(error);
      if (this.isConnected && this.step === "email") void this.#conditionalPasskeyLogin();
    } finally {
      if (this.#current(generation)) this.busy = false;
    }
  }

  #preferenceDetail() {
    return {
      rememberEmail: this.rememberEmail,
      ...(this.rememberedEmail === undefined ? {} : { rememberedEmail: this.rememberedEmail }),
    };
  }

  #renderLoginContext(changeable = true) {
    return html`<div class="field login-context">
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21a8 8 0 0 1 16 0" />
      </svg>
      <p class="login-address">
        <span class="login-address-label">${t("login.email")}</span>
        <span data-test="login-context">${this.email}</span>
      </p>
      ${
        changeable
          ? html`<wt-button
              class="change-account"
              variant="link"
              data-test="change-account"
              aria-label=${t("login.change_email")}
              ?disabled=${this.busy}
              @click=${() => {
                if (!this.busy) this.#cancelLogin();
              }}
            >
              ${t("action.change")}
            </wt-button>`
          : nothing
      }
    </div>`;
  }

  #factorField(error: string, target: string) {
    return html`
      <wt-input
        class="field"
        name="one-time-code"
        autocapitalize="none"
        autocorrect="off"
        spellcheck="false"
        autocomplete="one-time-code"
        inputmode=${this.outside && this.factorMode === "totp" ? "numeric" : nothing}
        required
        label=${
          this.factorMode === "totp"
            ? t(this.outside ? "login.code" : "login.authenticator_code")
            : t("login.recovery_code")
        }
        error=${error}
        .value=${this.secondFactor}
        @keydown=${(e: KeyboardEvent) => submitOnEnter(e, this.shadowRoot!.querySelector<HTMLElement>(`[data-test=${target}]`))}
        @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onSecondFactorChange(e)}
      ></wt-input>
      ${this.#fieldLink(
        "switch-factor",
        this.factorMode === "totp"
          ? t("login.use_recovery_code")
          : t(this.outside ? "login.use_code" : "login.use_authenticator_code"),
        () => {
          this.factorMode = this.factorMode === "totp" ? "recovery" : "totp";
          this.secondFactor = "";
          this.#feedback.reset();
        },
      )}
    `;
  }

  #fieldLink(id: string, label: string, action: () => void) {
    return html`<div class="field-link">
      <a
        href=${`#${id}`}
        data-test=${id}
        aria-disabled=${this.busy}
        @click=${(event: Event) => {
          event.preventDefault();
          if (!this.busy) action();
        }}
        >${label}</a
      >
    </div>`;
  }

  #otherWay(id: string, label: string, icon: TemplateResult, action: () => void) {
    return html`<wt-button
      class=${id === "google-login" ? "method google" : "method"}
      variant="secondary"
      data-test=${id}
      ?disabled=${this.busy}
      @click=${() => {
        if (!this.busy) action();
      }}
      >${icon}${label}</wt-button
    >`;
  }

  #otherWays() {
    const password = this.#otherWay(
      "use-password",
      t("login.use_password"),
      html`<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <circle cx="7.5" cy="15.5" r="4.5"></circle>
        <path d="m10.7 12.3 9.8-9.8M17 5.8l2.7 2.7M14.6 8.2l2.2 2.2"></path>
      </svg>`,
      () => this.#showPasswordStep(),
    );
    const passkey = this.#otherWay(
      "passkey-login",
      t("login.with_passkey"),
      html`<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <circle cx="9" cy="7" r="4"></circle>
        <path d="M2 21v-1a7 7 0 0 1 10.5-6"></path>
        <circle cx="18" cy="14" r="2.5"></circle>
        <path d="M18 16.5V22M18 19.5h2"></path>
      </svg>`,
      () => void this.#passkeyLogin(),
    );
    const google = this.googleConfigured
      ? [
          this.#otherWay(
            "google-login",
            t("login.with_google"),
            html`<img src=${GOOGLE_G_URL} alt="" />`,
            () => void this.#googleLogin(),
          ),
        ]
      : [];
    const others =
      this.step === "email"
        ? google
        : this.step === "password"
          ? [passkey, ...google]
          : this.step === "passkey"
            ? [password, ...google]
            : [password, passkey];
    if (others.length === 0) return nothing;
    return html`<p class="alternative-divider" data-test="login-or">${t("login.or")}</p>
      <div class="other-ways">${others}</div>`;
  }

  #dismissSessionNotice(): void {
    if (this.noticeCode && FAILURE_NOTICES.has(this.noticeCode)) this.noticeCode = null;
  }

  #methodActions(primary: TemplateResult, message: string) {
    if (!message && this.noticeCode && FAILURE_NOTICES.has(this.noticeCode))
      message = codeMessage(this.noticeCode);
    return html`${formMessage(linkAddress(message, this.refusal?.params))}${primary}${this.#otherWays()}`;
  }

  #privacyLink() {
    return this.privacyNoticeUrl === ""
      ? nothing
      : html`<p>
          <a href=${this.privacyNoticeUrl} target="_blank" rel="noopener noreferrer"
            >${t("account.privacy_notice")}</a
          >
        </p>`;
  }

  #rememberChoice() {
    return html`<label class="remember-choice">
      <input
        data-test="remember-email"
        type="checkbox"
        .checked=${this.rememberEmail}
        @change=${(event: Event) => {
          this.rememberEmail = (event.currentTarget as HTMLInputElement).checked;
          if (!this.rememberEmail) forgetLoginPreference();
        }}
      />
      ${t("login.remember_email")}
    </label>`;
  }

  override render() {
    const form = this.#formState();
    const fieldError = (name: string) => form.fields[name] ?? "";
    if (this.noticeCode === "node.reset") {
      return html`
        <div class="screen">
          <p class="notice" role="status">${codeMessage(this.noticeCode)}</p>
          <wt-form-actions>
            <wt-button variant="primary" data-test="reload" @click=${() => this.reload()}
              >${t("login.reload")}</wt-button
            >
          </wt-form-actions>
        </div>
      `;
    }
    const submitTarget =
      this.step === "email" ? "continue" : this.step === "factor" ? "submit-factor" : "submit";
    const showCodeHelp = this.outside && this.factorMode === "totp";
    const seconds = Math.max(0, Math.ceil((this.#codeDeadline - Date.now()) / 1000));
    const loggingIn = this.outside && this.#submitting;
    const resetSeconds =
      this.step === "password" && this.recovery !== null ? this.#resetSeconds() : 0;
    const invitation = this.step === "setup-account";
    return html`
      <div
        class=${this.continuation ? "screen continuation" : "screen"}
        @click=${(event: Event) => {
          if (event.target instanceof Element && event.target.closest("wt-button, a, label, input"))
            this.#dismissSessionNotice();
        }}
      >
        ${
          this.noticeCode &&
          this.noticeCode !== "management_session.required" &&
          !FAILURE_NOTICES.has(this.noticeCode)
            ? html`<p class="notice" role="status">${codeMessage(this.noticeCode)}</p>`
            : nothing
        }
        ${
          this.step === "setup-passkey"
            ? html`
                <h1>${t("account.offer_passkey")}</h1>
                ${this.#renderLoginContext(false)}
                ${
                  this.passkeyFactorRequired
                    ? html`<wt-input
                        class="field"
                        name="one-time-code"
                        autocomplete="one-time-code"
                        required
                        label=${t("login.authenticator_code")}
                        .value=${this.secondFactor}
                        error=${fieldError("one-time-code")}
                        @wt-change=${(event: CustomEvent<{ value: string }>) => this.#onSecondFactorChange(event)}
                        @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.shadowRoot!.querySelector<HTMLElement>("[data-test=setup-passkey]"))}
                      ></wt-input>`
                    : nothing
                }
                <wt-form-actions .error=${linkAddress(form.bottom, this.refusal?.params)}>
                  <wt-button
                    slot="cancel"
                    variant="secondary"
                    data-test="skip-passkey"
                    ?disabled=${this.busy}
                    @click=${() => {
                      if (!this.busy && this.completedLogin !== null)
                        void this.#resolvePasskeyOffer(this.completedLogin);
                    }}
                    >${t("account.skip_passkey")}</wt-button
                  >
                  <wt-button
                    variant="primary"
                    data-test="setup-passkey"
                    ?disabled=${this.busy || form.blocked}
                    @click=${() => void this.#setupPasskey()}
                    >${t("staff.add_passkey")}</wt-button
                  >
                </wt-form-actions>
              `
            : this.step === "email"
              ? html`
                  ${this.continuation ? nothing : html`<h1>${t("login.heading")}</h1>`}
                  <wt-input
                    @keydown=${(e: KeyboardEvent) => submitOnEnter(e, this.shadowRoot!.querySelector<HTMLElement>(`[data-test=${submitTarget}]`))}
                    class="field"
                    name="email"
                    @focusin=${this.#onPasskeyWake}
                    @pointerdown=${this.#onPasskeyWake}
                    autocomplete="username webauthn"
                    required
                    label=${t("login.email")}
                    type="email"
                    error=${fieldError("email")}
                    .value=${this.email}
                    @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onEmailChange(e)}
                  ></wt-input>
                  ${this.continuation ? nothing : this.#rememberChoice()}
                  ${this.#methodActions(
                    html`<wt-button
                      class="method"
                      variant="primary"
                      data-test="continue"
                      ?disabled=${this.busy || form.blocked}
                      @click=${() => {
                        if (!this.busy) this.#continue();
                      }}
                      >${t("action.continue")}</wt-button
                    >`,
                    form.bottom,
                  )}
                `
              : this.step === "google"
                ? html`
                    <h1>${t("login.google_heading")}</h1>
                    ${this.#renderLoginContext()}
                    ${this.#methodActions(
                      html`<wt-button
                        class="method google own-way"
                        variant="secondary"
                        data-test="google-login"
                        ?disabled=${this.busy || !this.googleConfigured}
                        @click=${() => void this.#googleLogin()}
                        ><img src=${GOOGLE_G_URL} alt="" />${t("login.with_google")}</wt-button
                      >`,
                      form.bottom,
                    )}
                  `
                : this.step === "passkey"
                  ? html`
                      <h1>${t("login.use_passkey_heading")}</h1>
                      ${this.#renderLoginContext()}
                      ${this.#methodActions(
                        html`<wt-button
                          class="method"
                          variant="primary"
                          data-test="passkey-login"
                          ?loading=${this.outside && this.busy}
                          ?disabled=${!this.outside && this.busy}
                          @click=${() => void this.#passkeyLogin()}
                          >${t("login.with_passkey")}</wt-button
                        >`,
                        form.bottom,
                      )}
                    `
                  : this.step === "password"
                    ? html`
                        <h1>${t("login.password_heading")}</h1>
                        ${
                          this.recovery === "sent"
                            ? html`<p
                                class="reset-acknowledgement"
                                data-test="reset-sent"
                                role="status"
                              >
                                ${fill("login.reset_sent", { email: this.email })}
                              </p>`
                            : nothing
                        }
                        ${this.#renderLoginContext()} ${autofillUsername(this.email, "login")}
                        <wt-input
                          @keydown=${(e: KeyboardEvent) => submitOnEnter(e, this.shadowRoot!.querySelector<HTMLElement>(`[data-test=${submitTarget}]`))}
                          class="field"
                          name="password"
                          autocomplete="current-password"
                          required
                          label=${t("login.password")}
                          type="password"
                          .passwordVisibility=${passwordVisibility()}
                          error=${fieldError("password")}
                          .value=${this.password}
                          @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onPasswordChange(e)}
                        >
                        </wt-input>
                        ${
                          this.recovery === null
                            ? this.#fieldLink(
                                "reset-by-email",
                                t("login.reset_by_email"),
                                () => void this.#requestPasswordReset(),
                              )
                            : nothing
                        }
                        ${this.#methodActions(
                          html`<wt-button
                              class="method"
                              variant="primary"
                              data-test="submit"
                              ?loading=${loggingIn}
                              ?disabled=${(this.busy && !loggingIn) || form.blocked}
                              @click=${() => void this.#submit()}
                              >${t("action.login")}</wt-button
                            >
                            ${
                              this.recovery === null || (this.outside && resetSeconds > 0)
                                ? nothing
                                : html` <div class="reset-resend">
                                    <wt-form-actions stacked>
                                      <wt-button
                                        variant="link"
                                        data-test="resend-reset"
                                        ?disabled=${this.busy || resetSeconds > 0}
                                        @click=${() => void this.#requestPasswordReset()}
                                      >
                                        ${resetSeconds > 0 ? fill("login.resend_countdown", { seconds: String(resetSeconds) }) : t("login.resend_temporary_password")}
                                      </wt-button>
                                    </wt-form-actions>
                                  </div>`
                            }`,
                          form.bottom,
                        )}
                      `
                    : this.step === "factor"
                      ? html`
                          <h1>${t("login.factor_heading")}</h1>
                          ${showCodeHelp ? html`<p role="status" class="reset-acknowledgement">${t(this.#emailAvailable ? "login.code_help" : "login.code_help_no_email")}</p>` : nothing}
                          ${this.#renderLoginContext()} ${autofillUsername(this.email, "login")}
                          ${this.#factorField(fieldError("one-time-code"), "submit-factor")}
                          <wt-form-actions .error=${form.bottom}>
                            <wt-button
                              slot="cancel"
                              variant="secondary"
                              data-test="back-to-password"
                              ?disabled=${this.busy}
                              @click=${() => {
                                if (this.busy) return;
                                this.secondFactor = "";
                                this.errorKey = null;
                                this.#feedback.reset();
                                this.step = "password";
                              }}
                              >${t("action.back")}</wt-button
                            >
                            <wt-button
                              variant="primary"
                              data-test="submit-factor"
                              ?loading=${loggingIn}
                              ?disabled=${!loggingIn && (this.busy || form.blocked)}
                              @click=${() => void this.#submit()}
                              >${t("action.login")}</wt-button
                            >
                          </wt-form-actions>
                          ${
                            showCodeHelp && this.#emailAvailable
                              ? html`<div class="reset-resend">
                                  <wt-form-actions stacked>
                                    <wt-button
                                      variant="link"
                                      data-test="resend-code"
                                      ?disabled=${this.busy || seconds > 0}
                                      @click=${() => void this.#submit(true)}
                                    >
                                      ${seconds > 0 ? fill("login.code_countdown", { seconds: String(seconds) }) : t("login.code_resend")}
                                    </wt-button>
                                  </wt-form-actions>
                                </div>`
                              : nothing
                          }
                        `
                      : this.#changingCredentials()
                        ? html`<h1>
                              ${t(invitation ? "account.setup_title" : "account.new_password")}
                            </h1>
                            ${this.#renderLoginContext(false)}
                            ${loginRecoveryForm({
                              email: this.email,
                              invitation,
                              values: {
                                "new-pin": this.pin,
                                "new-password": this.password,
                                "repeat-password": this.repeatPassword,
                              },
                              errors: form.fields,
                              error: form.bottom,
                              busy: this.busy,
                              outside: this.outside,
                              blocked: form.blocked,
                              change: (field, value) => {
                                if (field === "new-password") this.password = value;
                                else if (field === "repeat-password") this.repeatPassword = value;
                                else this.pin = value;
                                this.#dismissRefusal(field);
                              },
                              submit: () => void this.#completeAccount(),
                              back: () => this.#showPasswordStep(),
                            })}`
                        : nothing
        }
        ${this.#privacyLink()}
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-login-screen": LoginScreen;
  }
}
