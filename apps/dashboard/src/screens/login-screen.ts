import { isValidEmail } from "@waitron/shared";
import { LitElement, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { AuthenticationResponseJSON } from "@simplewebauthn/browser";
import {
  autofillUsername,
  autofillUsernameStyles,
  FormFeedback,
  formMessage,
  formMessageStyles,
  submitOnEnter,
  baseStyles,
  pageTitleStyles,
  visuallyHiddenStyles,
  navigationGuardFor,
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

function invitationTokenFromUrl(): string | null {
  const query = new URLSearchParams(window.location.search);
  return query.get("purpose") === "invitation" ? query.get("token") : null;
}

function actionEmailFromUrl(): string {
  return new URLSearchParams(window.location.hash.slice(1)).get("email") ?? "";
}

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

      wt-form-actions.reset-resend {
        margin-top: calc(-1 * var(--wt-space-1));
      }

      .reset-acknowledgement {
        color: var(--wt-color-text-muted);
      }

      .notice {
        color: var(--wt-color-text);
      }
      .notice[data-tone="error"] {
        color: var(--wt-color-danger);
        font-weight: var(--wt-font-weight-bold);
        border: 1px solid var(--wt-color-danger);
        border-radius: var(--wt-radius-md);
        padding: var(--wt-space-2) var(--wt-space-3);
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

      .form-message {
        margin: var(--wt-space-4) 0 0;
      }

      wt-button.method {
        display: block;
      }
      wt-button.method[variant="primary"],
      wt-button.method.own-way {
        margin-top: var(--wt-space-4);
      }

      .other-ways {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
      }

      .alternative-hint {
        margin: 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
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
  @state() private token = invitationTokenFromUrl();
  private readonly rememberedLogin = this.token === null ? readLoginPreference() : null;
  @state() private busy = false;
  @state() private email =
    (this.token === null ? this.rememberedLogin?.email : actionEmailFromUrl()) ?? "";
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
    | "setup-passkey" = this.rememberedLogin?.method ?? "email";
  private rememberedEmail = this.rememberedLogin?.email;
  private offerAfterLogin = false;
  private completedLogin: CompletedLogin | null = null;
  @state() private passkeyFactorRequired = false;
  @state() private rememberEmail = this.rememberedLogin?.persistent ?? false;
  @state() private actionValidated = false;
  private readonly resetDeadlines = new Map<string, number>();
  readonly #resetClock = new TickingClock(
    this,
    1000,
    () => {
      const now = this.#resetClock.now;
      if (![...this.resetDeadlines.values()].some((deadline) => deadline > now)) {
        this.#resetClock.stop();
      }
      return this.step === "password" && this.recovery !== null;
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
  @state() private googleConfigured = false;
  @state() private privacyNoticeUrl = "";

  #generation = 0;
  #connection = 0;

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
    // An initial session probe may report absence after anonymous typing begins.
    if (
      code === "management_session.required" &&
      this.token === null &&
      !this.busy &&
      (this.step === "email" || this.step === "password" || this.#changingCredentials())
    )
      return;
    this.token = null;
    this.actionValidated = false;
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
    if (this.token !== null) void this.#inspectAccountAction();
    else if (this.rememberedLogin !== null && this.step === "password")
      this.#focusField("password");
    if (!this.checkingSession) this.#prepareWaysToSignIn();
  }

  #prepareWaysToSignIn(): void {
    if (this.noticeCode === "node.reset") return;
    if (this.rememberedLogin === null) void this.#conditionalPasskeyLogin();
    void this.api
      .getGoogleConfig()
      .then(({ configured, privacyNoticeUrl }) => {
        if (this.isConnected) {
          this.googleConfigured = configured;
          if (!configured && this.step === "google") this.#showPasswordStep();
          this.privacyNoticeUrl = privacyNoticeUrl ?? "";
        }
      })
      .catch(() => undefined);
  }

  override disconnectedCallback(): void {
    window.removeEventListener("waitron-session-invalid", this.#onSessionInvalid);
    document.removeEventListener("visibilitychange", this.#onPasskeyWake);
    window.removeEventListener("focus", this.#onPasskeyWake);
    this.#generation++;
    this.#connection++;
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
    if (changed.has("step") || changed.has("token") || changed.has("actionValidated")) {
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
    this.busy = false;
    cancelPasskeyAuthentication();
  }

  #changingCredentials(): boolean {
    return this.step === "setup-account" || this.step === "reset-password";
  }

  #resetSeconds(): number {
    const deadline = this.resetDeadlines.get(this.email.trim().toLowerCase()) ?? 0;
    return Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  }

  #shownFields(): Set<string> {
    if (this.token !== null) {
      if (!this.actionValidated) return new Set();
      return new Set(["new-password", "new-pin"]);
    }
    switch (this.step) {
      case "email":
        return new Set(["email"]);
      case "password":
        return new Set(["password"]);
      case "factor":
        return new Set(["one-time-code"]);
      case "reset-password":
        return new Set(["new-password", "repeat-password"]);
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
    if (this.token !== null) {
      if (!this.actionValidated) return errors;
      if (this.password === "") errors["new-password"] = t("form.password_required");
      else if (this.password.length < 8) errors["new-password"] = codeMessage("password.too_short");
      if (this.pin === "") errors["new-pin"] = t("form.pin_required");
      else if (this.pin.length < 4) errors["new-pin"] = codeMessage("pin.too_short");
      return errors;
    }
    if (this.step === "email") {
      const email = this.email.trim();
      if (email === "") errors.email = t("form.email_required");
      else if (!isValidEmail(email)) errors.email = codeMessage("person.email_invalid");
    } else if (this.step === "password" || this.step === "factor") {
      if (this.step === "factor" && this.secondFactor === "")
        errors["one-time-code"] = t("form.factor_required");
      // On the code step the password is not shown, so this reaches the message above the action.
      if (this.password === "") errors.password = t("form.password_required");
    }
    if (this.#changingCredentials()) {
      if (this.password === "") errors["new-password"] = t("form.password_required");
      else if (this.password.length < 8) errors["new-password"] = codeMessage("password.too_short");
      if (this.step === "setup-account") {
        if (this.pin === "") errors["new-pin"] = t("form.pin_required");
        else if (this.pin.length < 4) errors["new-pin"] = codeMessage("pin.too_short");
      } else if (this.repeatPassword === "")
        errors["repeat-password"] = t("form.confirm_password_required");
      else if (this.password !== this.repeatPassword)
        errors["repeat-password"] = t("account.password_mismatch");
    } else if (this.step === "setup-passkey") {
      if (this.passkeyFactorRequired && this.secondFactor === "")
        errors["one-time-code"] = t("form.factor_required");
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
        this.errorKey === "password.invalid" && (this.step === "password" || this.step === "factor")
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
    this.email = event.detail.value;
  }

  #onPasswordChange(event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    this.password = event.detail.value;
    this.#dismissRefusal("new-password");
  }

  #onSecondFactorChange(event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    this.secondFactor = event.detail.value.trim();
    this.#dismissRefusal("one-time-code");
  }

  #onPinChange(event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    this.pin = event.detail.value;
    this.#dismissRefusal("new-pin");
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

  #submitAccountOnEnter(event: KeyboardEvent): void {
    submitOnEnter(
      event,
      this.shadowRoot!.querySelector<HTMLElement>("[data-test=complete-account]"),
    );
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
    forgetLoginPreference();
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

  async #cancelAccountAction(): Promise<void> {
    const token = this.token;
    const reset = () => {
      if (!this.isConnected || this.token !== token) return;
      this.token = null;
      this.actionValidated = false;
      this.#resetLoginForm();
    };
    if (new URLSearchParams(window.location.search).has("token")) {
      const guard = navigationGuardFor(window);
      if (guard) {
        const outcome = await guard.write("/", true);
        if (outcome === "proceeded") reset();
        return;
      }
      history.replaceState(history.state, "", "/");
      reset();
      return;
    }
    reset();
  }

  async #inspectAccountAction(): Promise<void> {
    if (this.busy || this.token === null) return;
    const generation = this.#generation;
    this.busy = true;
    this.errorKey = null;
    try {
      const inspection = await this.api.inspectAccountAction(this.token, "invitation");
      if (!this.#current(generation)) return;
      this.email = inspection.email;
      this.actionValidated = true;
      this.#focusField("new-password");
    } catch (error) {
      if (!this.#current(generation)) return;
      this.errorKey = codeOf(error);
    } finally {
      if (this.#current(generation)) this.busy = false;
    }
  }

  async #submit(): Promise<void> {
    if (this.busy) return;
    this.errorKey = null;
    this.refusalField = null;
    if (!this.#check()) return;
    this.#cancelPasskeyCeremony();
    const generation = this.#generation;
    const submittedPassword = this.password;
    this.busy = true;
    try {
      const authentication = this.api.login({
        email: this.email,
        password: submittedPassword,
        ...(this.secondFactor === ""
          ? {}
          : this.factorMode === "totp"
            ? { totp: this.secondFactor }
            : { recoveryCode: this.secondFactor }),
      });
      this.authenticationSubmitted?.(authentication);
      const result = await authentication;
      if (!this.#current(generation)) return;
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
      if (this.#current(generation)) this.busy = false;
    }
  }

  /** A refused sign-in marks no field: a message under the password or the code would say the
   * details before it were right, and so that the account exists (owner rule, C95). */
  #loginFailed(): void {
    this.errorKey = "password.invalid";
    if (this.step === "factor") {
      this.secondFactor = "";
      // The emptied code is not an error the operator made, so it waits for the next Log in.
      this.#feedback.reset();
      this.#focusField("one-time-code");
    } else this.#focusField("password");
  }

  async startPasswordReset(email: string): Promise<void> {
    this.email = email;
    this.#showPasswordStep();
    await this.#requestPasswordReset();
  }

  async #requestPasswordReset(): Promise<void> {
    if (this.busy) return;
    this.errorKey = null;
    const fromLink = this.token !== null;
    const email = this.email;
    if (fromLink && !isValidEmail(email)) {
      await this.#cancelAccountAction();
      return;
    }
    if (!fromLink && this.#resetSeconds() > 0) {
      this.recovery = "sent";
      return;
    }
    const generation = this.#generation;
    const connection = this.#connection;
    this.busy = true;
    try {
      await this.api.requestPasswordReset(email);
      if (!this.#current(generation)) return;
      if (fromLink) {
        await this.#cancelAccountAction();
        if (!this.isConnected || this.#connection !== connection || this.token !== null) return;
        this.email = email;
      }
      this.#showPasswordStep();
      this.recovery = "sent";
      this.resetDeadlines.set(email.trim().toLowerCase(), Date.now() + 60_000);
      this.#resetClock.stop();
      this.#resetClock.start();
    } catch (error) {
      if (!this.#current(generation)) return;
      this.errorKey = codeOf(error);
    } finally {
      if (this.#current(generation)) this.busy = false;
    }
  }

  async #completeAccount(): Promise<void> {
    const resetByCode = this.step === "reset-password";
    const invitationByCode = this.step === "setup-account";
    if (
      this.busy ||
      (!this.#changingCredentials() && (!this.actionValidated || this.token === null))
    )
      return;
    this.errorKey = null;
    this.refusalField = null;
    if (!this.#check()) return;
    this.busy = true;
    const submittedPassword = this.password;
    const generation = this.#generation;
    const submittedEmail = this.email;
    try {
      const credentials = {
        email: submittedEmail,
        code: this.temporaryPassword,
        password: submittedPassword,
      };
      const completion = resetByCode
        ? this.api.completePasswordResetByCode(credentials)
        : invitationByCode
          ? this.api.completeInvitationByCode({ ...credentials, pin: this.pin })
          : this.api.completeAccountAction(this.token!, "invitation", submittedPassword, this.pin);
      if (invitationByCode) this.authenticationSubmitted?.(completion);
      const out = await completion;
      if (!this.#current(generation)) return;
      this.busy = false;
      if (this.token !== null) {
        const connection = this.#connection;
        await this.#cancelAccountAction();
        if (!this.isConnected || connection !== this.#connection) return;
        this.email = submittedEmail;
      } else {
        this.#showPasswordStep();
        this.recovery = null;
      }
      if (out.authenticated) {
        this.password = submittedPassword;
        const login: CompletedLogin = {
          personId: out.personId,
          accountSetup: true,
          loginMethod: "password",
          rememberEmail: false,
        };
        if (this.continuation) this.#announceLogin(login);
        else this.#offerPasskey(login);
      } else {
        this.offerAfterLogin = true;
        this.noticeCode = "password.reset_complete";
        this.#focusField("password");
      }
    } catch (error) {
      if (!this.#current(generation)) return;
      const code = codeOf(error);
      if (this.#changingCredentials() && code === "account_action.invalid") {
        this.#showPasswordStep();
        this.recovery ??= "resend";
        this.#loginFailed();
      } else if (code === "password.too_short") this.#refuse(code, "new-password");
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
      this.token === null &&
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
        // Before a passkey is picked nobody asked for this attempt, so an earlier message stays.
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

  #methodActions(primary: TemplateResult, message: string) {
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
    if (this.token !== null) {
      return html`
        <div class="screen">
          <h1>${t("account.setup_title")}</h1>
          ${this.actionValidated ? this.#renderLoginContext(false) : nothing}
          ${autofillUsername(this.email, "login")}
          ${
            !this.actionValidated
              ? html`
                  <p role="status">${t("account.validating_link")}</p>
                  <wt-form-actions .error=${form.bottom}>
                    <wt-button
                      slot="cancel"
                      variant="secondary"
                      data-test="cancel-account-action"
                      ?disabled=${this.busy}
                      @click=${() => void this.#cancelAccountAction()}
                      >${t("action.cancel")}</wt-button
                    >
                  </wt-form-actions>
                  ${
                    this.errorKey === "account_action.invalid"
                      ? html`<wt-button
                          variant="ghost"
                          data-test="resend-account-link"
                          ?disabled=${this.busy}
                          @click=${() => void this.#requestPasswordReset()}
                          >${t("account.resend_email")}</wt-button
                        >`
                      : nothing
                  }
                `
              : html`
                  <wt-input
                    class="field"
                    name="new-password"
                    autocomplete="new-password"
                    required
                    label=${t("account.new_password")}
                    type="password"
                    .passwordVisibility=${{ ...passwordVisibility(), show: t("account.show_new_password"), hide: t("account.hide_new_password") }}
                    error=${fieldError("new-password")}
                    .value=${this.password}
                    @keydown=${(e: KeyboardEvent) => this.#submitAccountOnEnter(e)}
                    @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onPasswordChange(e)}
                  >
                  </wt-input>
                  <wt-input
                    class="field"
                    name="new-pin"
                    autocomplete="off"
                    required
                    label=${t("account.new_pin")}
                    type="password"
                    .passwordVisibility=${{ ...passwordVisibility(), show: t("account.show_new_pin"), hide: t("account.hide_new_pin") }}
                    error=${fieldError("new-pin")}
                    .value=${this.pin}
                    @keydown=${(e: KeyboardEvent) => this.#submitAccountOnEnter(e)}
                    @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onPinChange(e)}
                  >
                  </wt-input>
                  <wt-form-actions .error=${form.bottom}>
                    <wt-button
                      slot="cancel"
                      variant="secondary"
                      data-test="cancel-account-action"
                      ?disabled=${this.busy}
                      @click=${() => void this.#cancelAccountAction()}
                      >${t("action.cancel")}</wt-button
                    >
                    <wt-button
                      variant="primary"
                      data-test="complete-account"
                      ?disabled=${this.busy || form.blocked}
                      @click=${() => void this.#completeAccount()}
                      >${t("action.set_password")}</wt-button
                    >
                  </wt-form-actions>
                `
          }
          ${this.#privacyLink()}
        </div>
      `;
    }
    const submitTarget =
      this.step === "email" ? "continue" : this.step === "factor" ? "submit-factor" : "submit";
    const resetSeconds =
      this.step === "password" && this.recovery !== null ? this.#resetSeconds() : 0;
    const invitation = this.step === "setup-account";
    return html`
      <div class="screen">
        ${
          this.noticeCode && this.noticeCode !== "management_session.required"
            ? html`<p
                class="notice"
                role="status"
                data-tone=${FAILURE_NOTICES.has(this.noticeCode) ? "error" : nothing}
              >
                ${codeMessage(this.noticeCode)}
              </p>`
            : nothing
        }
        ${
          this.step === "setup-passkey"
            ? html`
                <h1>${t("account.offer_passkey")}</h1>
                ${this.#renderLoginContext(false)}
                <p>${t("account.passkey_optional")}</p>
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
                  <h1>${t("login.heading")}</h1>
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
                  ${this.#rememberChoice()}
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
                    <p class="alternative-hint">${t("login.google_hint")}</p>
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
                      <p class="alternative-hint">${t("login.passkey_hint")}</p>
                      ${this.#methodActions(
                        html`<wt-button
                          class="method"
                          variant="primary"
                          data-test="passkey-login"
                          ?disabled=${this.busy}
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
                              ?disabled=${this.busy || form.blocked}
                              @click=${() => void this.#submit()}
                              >${t("action.login")}</wt-button
                            >
                            ${
                              this.recovery === null
                                ? nothing
                                : html` <wt-form-actions class="reset-resend" stacked>
                                    <wt-button
                                      variant="link"
                                      data-test="resend-reset"
                                      ?disabled=${this.busy || resetSeconds > 0}
                                      @click=${() => void this.#requestPasswordReset()}
                                    >
                                      ${resetSeconds > 0 ? fill("login.resend_countdown", { seconds: String(resetSeconds) }) : t("login.resend_temporary_password")}
                                    </wt-button>
                                  </wt-form-actions>`
                            }`,
                          form.bottom,
                        )}
                      `
                    : this.step === "factor"
                      ? html`
                          <h1>${t("login.factor_heading")}</h1>
                          ${this.#renderLoginContext()} ${autofillUsername(this.email, "login")}
                          <wt-input
                            class="field"
                            name="one-time-code"
                            autocapitalize="none"
                            autocorrect="off"
                            spellcheck="false"
                            autocomplete="one-time-code"
                            required
                            label=${
                              this.factorMode === "totp"
                                ? t("login.authenticator_code")
                                : t("login.recovery_code")
                            }
                            error=${fieldError("one-time-code")}
                            .value=${this.secondFactor}
                            @keydown=${(e: KeyboardEvent) => submitOnEnter(e, this.shadowRoot!.querySelector<HTMLElement>("[data-test=submit-factor]"))}
                            @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onSecondFactorChange(e)}
                          ></wt-input>
                          ${this.#fieldLink(
                            "switch-factor",
                            this.factorMode === "totp"
                              ? t("login.use_recovery_code")
                              : t("login.use_authenticator_code"),
                            () => {
                              this.factorMode = this.factorMode === "totp" ? "recovery" : "totp";
                              this.secondFactor = "";
                              this.#feedback.reset();
                            },
                          )}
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
                                this.step = "password";
                              }}
                              >${t("action.back")}</wt-button
                            >
                            <wt-button
                              variant="primary"
                              data-test="submit-factor"
                              ?disabled=${this.busy || form.blocked}
                              @click=${() => void this.#submit()}
                              >${t("action.login")}</wt-button
                            >
                          </wt-form-actions>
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
