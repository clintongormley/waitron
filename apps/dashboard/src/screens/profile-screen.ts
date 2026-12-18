import { DashboardQueries } from "../api/query-controller.js";
import { LitElement, html, nothing, type TemplateResult } from "lit";
import { createRef, ref } from "lit/directives/ref.js";
import { customElement, property, state } from "lit/decorators.js";
import {
  ChangeObserver,
  saveFile,
  baseStyles,
  bottomMessage,
  draftScopeFor,
  FormFeedback,
  formMessage,
  formMessageStyles,
  saveActionState,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
} from "@waitron/ui";
import { sameValue } from "../widgets/product-editor-model.js";
import { isValidVenueTelephone } from "@waitron/country-packs";
import {
  subscribeLocalDay,
  deriveDisplayName,
  formatRecentDate,
  isValidEmail,
} from "@waitron/shared";
import { formatRecentMinute } from "../date-utils.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-disclosure.js";
import "@waitron/ui/src/components/wt-tabs.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import type { DashboardApi } from "../api/client.js";
import type { OwnProfile, ProfileSaveResult } from "../api/account-api.js";
import { currentLocale, fill, passwordVisibility, t } from "../i18n/t.js";
import { guideHref } from "../help-guide.js";
import type { StringKey } from "../i18n/strings.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { enrolmentCode, enrolPasskey } from "../passkey-enrolment.js";
import { linkedCodeMessage } from "../passkey-errors.js";
import { sendAcceptedPasskeys } from "../passkey-signals.js";
import { beginAuthenticator } from "../authenticator-enrolment.js";
import "@waitron/ui/src/components/wt-delete-dialog.js";
import { profileScreenStyles } from "./profile-screen.styles.js";

type Mode =
  | "view"
  | "details"
  | "password"
  | "pin"
  | "remove"
  | "totp"
  | "recovery"
  | "google"
  | "disable-totp"
  | "unlink-google"
  | "passkey"
  | "email"
  | "codes";
/** The changes that start without a window. */
type StartAction = Extract<Mode, "passkey" | "totp" | "google">;
type Field =
  | "displayName"
  | "firstNames"
  | "lastNames"
  | "telephone"
  | "email"
  | "password"
  | "confirmPassword"
  | "pin"
  | "confirmPin"
  | "totp"
  | "setupCode";
const emptyFields = (): Record<Field, string> => ({
  displayName: "",
  firstNames: "",
  lastNames: "",
  telephone: "",
  email: "",
  password: "",
  confirmPassword: "",
  pin: "",
  confirmPin: "",
  totp: "",
  setupCode: "",
});

const passkeyName = (key: OwnProfile["passkeys"][number], index: number): string =>
  key.provider ?? fill("profile.passkey_number", { number: String(index + 1) });

@customElement("dashboard-profile-screen")
export class ProfileScreen extends LitElement {
  constructor() {
    super();
    new ChangeObserver(this, subscribeLocalDay);
  }

  static override styles = [baseStyles, formMessageStyles, profileScreenStyles];
  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) venueCountry?: string;
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    (error) => this.#showReadError(error),
    () => {
      if (this.#readErrorShown) this.#showError("");
    },
  );
  @property({ attribute: false }) navigate: (url: string) => void = (url) =>
    window.location.assign(url);
  @state() private profile: OwnProfile | null = null;
  @state() private activeTab: "details" | "security" = "details";
  @state() private mode: Mode = "view";
  @state() private fields = emptyFields();
  readonly #feedback = new FormFeedback(this);
  /** A request refusal naming a shown field, until the operator changes that field. */
  @state() private requestRefused: Partial<Record<Field, string>> = {};
  /** The message above the action that names no field this form shows. */
  @state() private error: string | TemplateResult = "";
  /** Whether `error` is a read's failure, the only message the reads' recovery may clear. */
  #readErrorShown = false;
  #fieldErrors: Partial<Record<Field, string>> = {};
  @property({ type: Boolean }) canAdminister = false;
  /** False for a session holding `invoice.inspect` alone, whose PIN change the server refuses. */
  @property({ attribute: false }) tillPin = true;
  @property({ attribute: false }) externalActions = false;
  readonly #detailsSave = createRef<HTMLElement>();
  protected override updated(): void {
    if (this.externalActions && this.mode === "details")
      this.dispatchEvent(new CustomEvent("footer-change"));
  }
  @state() private emailStatus: "sent" | "captured" | "unconfigured" | null = null;
  @state() private saved = false;
  @state() private busy = false;
  private removingId = "";
  @state() private totpSetup: { enrollmentId: string; secret: string; uri: string } | null = null;
  @state() private totpQr = "";
  @state() private recoveryCodes: string[] = [];
  @state() private googleConfigured = false;
  @state() private privacyNoticeUrl = "";
  @state() private downloading = false;
  /** Kept apart from `error`, so it never replaces a read's message or shows in an edit dialog. */
  @state() private downloadError = "";
  #download = 0;
  @state() private starting: StartAction | null = null;
  /** Kept apart from `error`, like the download's. */
  @state() private startError: { action: StartAction; code: string; error: unknown } | null = null;

  #operation = 0;
  #scope?: DraftScope<Record<Field, string>>;
  #leave?: LeaveCoordinator;
  readonly requestLeave = async (reason: LeaveReason): Promise<boolean> =>
    !this.busy &&
    (!this.#leave ||
      (await this.#leave.request({ scopes: [this], reason, proceed() {} })) === "proceeded");

  #draftValue(fields = this.fields): Record<Field, string> {
    const normalized = {
      ...fields,
      displayName: fields.displayName.trim(),
      firstNames: fields.firstNames.trim(),
      lastNames: fields.lastNames.trim(),
      telephone: fields.telephone.trim(),
      email: fields.email.trim(),
    };
    const value = emptyFields();
    for (const field of this.#shownFields()) value[field] = normalized[field];
    return value;
  }

  #registerDraft(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    if (this.mode === "view" || this.mode === "codes") return;
    const { coordinator, scope } = draftScopeFor<Record<Field, string>>(this, {
      id: this,
      current: () => this.#draftValue(),
      snapshot: (value) => ({ ...value }),
      equal: sameValue,
      restore: (value) => {
        this.fields = { ...value };
      },
    });
    this.#leave = coordinator;
    this.#scope = scope;
  }

  override disconnectedCallback(): void {
    this.#operation++;
    this.emailStatus = null;
    this.#download++;
    this.downloading = false;
    this.busy = false;
    this.starting = null;
    this.startError = null;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    this.fields = emptyFields();
    this.totpSetup = null;
    this.totpQr = "";
    this.recoveryCodes = [];
    this.mode = "view";
    super.disconnectedCallback();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // dashboard-app.ts renders this screen's Edit button, so it needs the active tab, the initial one
    // included.
    this.#announceTab();
    void this.#load();
  }
  #announceTab(): void {
    this.dispatchEvent(
      new CustomEvent("profile-tab-change", {
        detail: {
          tab: this.mode === "details" ? "edit" : this.activeTab,
          ready: this.profile !== null,
        },
        bubbles: true,
        composed: true,
      }),
    );
  }
  /** Guarded here as well as by the button's disabled state, since #edit() dereferences `this.profile!`. */
  editDetails(): void {
    if (this.profile === null) return;
    this.#edit("details");
    void this.updateComplete.then(() => {
      this.renderRoot.querySelector<HTMLElement>("[name=firstNames]")?.focus();
    });
  }

  async #load(): Promise<OwnProfile | undefined> {
    let applied: OwnProfile | undefined;
    await Promise.allSettled([
      this.#queries.watch("getProfile", [], (value) => {
        this.profile = value;
        applied = value;
        this.#announceTab();
      }),
      this.#queries.watch("getGoogleConfig", [], (value) => {
        this.googleConfigured = value.configured;
        this.privacyNoticeUrl = value.privacyNoticeUrl ?? "";
      }),
    ]);
    return applied;
  }
  #showError(message: string | TemplateResult, fromRead = false): void {
    this.error = message;
    this.#readErrorShown = fromRead;
  }
  /** A read's failure never replaces an action's message. */
  #showReadError(error: unknown): void {
    if (this.error === "" || this.#readErrorShown)
      this.#showError(codeMessage(codeOf(error)), true);
  }
  #edit(mode: Mode, id = ""): void {
    if (this.busy) return;
    const details = this.mode === "details" || mode === "details";
    this.mode = mode;
    if (details) this.#announceTab();
    if (mode === "details") this.emailStatus = null;
    this.removingId = id;
    this.#feedback.reset();
    this.requestRefused = {};
    this.#showError("");
    this.startError = null;
    this.saved = false;
    this.totpSetup = null;
    this.totpQr = "";
    if (mode !== "codes") this.recoveryCodes = [];
    this.fields = {
      ...emptyFields(),
      displayName: this.profile!.displayName,
      firstNames: this.profile!.firstNames ?? "",
      lastNames: this.profile!.lastNames ?? "",
      telephone: this.profile!.telephone ?? "",
      email: this.profile!.email ?? "",
    };
    this.#registerDraft();
  }
  // A native <dialog>'s "close" event arrives after the change that caused it. This flag tells the
  // @wt-close handler that close was already applied, so a late one cannot undo a newer #edit().
  #closingModal = false;
  async #closeModal(): Promise<void> {
    if (this.busy) return;
    if (this.mode === "details") {
      // Leaving the inline form offers Keep. The coordinator's "cancel" discards immediately.
      if (await this.requestLeave("navigation")) this.#edit("view");
    } else if (this.#leave)
      await this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel");
    else {
      this.#closingModal = true;
      this.#edit("view");
    }
  }
  #closeSaved(): void {
    if (this.mode !== "remove" && this.mode !== "details") {
      this.shadowRoot!.querySelector("wt-modal")!.closeAfter("saved");
      this.#closingModal = true;
    }
    this.busy = false;
    this.#edit("view");
  }
  private get needsCredentials(): boolean {
    return (
      this.mode === "password" ||
      this.mode === "pin" ||
      this.mode === "recovery" ||
      this.mode === "google" ||
      this.mode === "disable-totp" ||
      this.mode === "unlink-google" ||
      this.mode === "passkey" ||
      this.mode === "remove" ||
      this.fields.email.trim().toLowerCase() !== this.profile?.email
    );
  }

  #credentialVisibility(field: Field) {
    switch (field) {
      case "password":
        return passwordVisibility();
      case "confirmPassword":
        return {
          ...passwordVisibility(),
          show: t("account.show_password_confirmation"),
          hide: t("account.hide_password_confirmation"),
        };
      case "pin":
      case "confirmPin":
        return {
          show: t(field === "pin" ? "account.show_new_pin" : "account.show_pin_confirmation"),
          hide: t(field === "pin" ? "account.hide_new_pin" : "account.hide_pin_confirmation"),
          shown: t("account.pin_shown"),
          hidden: t("account.pin_hidden"),
        };
    }
  }
  #input(
    field: Field,
    label: StringKey,
    type: "text" | "email" | "password" = "text",
    autocomplete = "",
    required = true,
  ): unknown {
    return html`<wt-input
      name=${field}
      label=${t(label)}
      ?required=${required}
      ?disabled=${this.busy}
      type=${type}
      .passwordVisibility=${this.#credentialVisibility(field)}
      autocomplete=${autocomplete}
      .value=${this.fields[field]}
      error=${this.#fieldErrors[field] ?? ""}
      @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.#detailsSave.value ?? this.shadowRoot!.querySelector<HTMLElement>("[data-test=save]"))}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        const prev = this.fields;
        const value = event.detail.value;
        this.fields = { ...this.fields, [field]: value };
        this.#feedback.dismiss(field);
        if (field === "firstNames" || field === "lastNames") {
          const nextFirst = field === "firstNames" ? value : prev.firstNames;
          const nextLast = field === "lastNames" ? value : prev.lastNames;
          this.fields = {
            ...this.fields,
            displayName: deriveDisplayName(
              prev.displayName,
              prev.firstNames,
              prev.lastNames,
              nextFirst,
              nextLast,
            ),
          };
        }
        if (this.fields.displayName !== prev.displayName) this.#feedback.dismiss("displayName");
        this.#scope?.changed();
      }}
    ></wt-input>`;
  }
  #detailsErrors(): Partial<Record<Field, string>> {
    const f = this.fields;
    const errors: Partial<Record<Field, string>> = {};
    if (!f.displayName.trim()) errors.displayName = t("form.display_name_required");
    if (!f.firstNames.trim()) errors.firstNames = t("form.first_names_required");
    if (!f.lastNames.trim()) errors.lastNames = t("form.last_names_required");
    if (!f.email.trim()) errors.email = t("form.email_required");
    else if (!isValidEmail(f.email.trim())) errors.email = codeMessage("person.email_invalid");
    const tel = f.telephone.trim();
    if (
      tel &&
      tel !== this.profile?.telephone?.trim() &&
      !isValidVenueTelephone(tel, this.venueCountry)
    )
      errors.telephone = codeMessage("person.telephone_invalid");
    return errors;
  }

  #shownFields(): Set<Field> {
    const shown = new Set<Field>();
    const add = (...fields: Field[]) => fields.forEach((field) => shown.add(field));
    if (this.mode === "details")
      add("firstNames", "lastNames", "displayName", "email", "telephone");
    if (this.needsCredentials) add(...(this.profile?.hasTotp ? ["totp" as const] : []));
    if (this.mode === "password") add("password", "confirmPassword");
    if (this.mode === "pin") add("pin", "confirmPin");
    if (this.mode === "email" || this.mode === "totp") add("setupCode");
    return shown;
  }

  #validate(): Partial<Record<Field, string>> {
    const f = this.fields;
    const errors: Partial<Record<Field, string>> = {};
    if (this.mode === "details") Object.assign(errors, this.#detailsErrors());

    if (this.needsCredentials) {
      if (this.profile!.hasTotp && !f.totp) errors.totp = t("profile.code_required");
    }
    if (this.mode === "password") {
      if (!f.password) errors.password = t("form.password_required");
      else if (f.password.length < 8) errors.password = codeMessage("password.too_short");
      if (!f.confirmPassword) errors.confirmPassword = t("form.confirm_password_required");
      else if (f.confirmPassword !== f.password)
        errors.confirmPassword = t("account.password_mismatch");
    }
    if (this.mode === "pin") {
      if (!f.pin) errors.pin = t("form.pin_required");
      else if (f.pin.length < 4) errors.pin = codeMessage("pin.too_short");
      if (!f.confirmPin) errors.confirmPin = t("form.pin_required");
      else if (f.confirmPin !== f.pin) errors.confirmPin = t("account.pin_mismatch");
    }
    if (this.mode === "email" && !f.setupCode) errors.setupCode = t("profile.email_code_required");
    if (this.mode === "totp" && !f.setupCode) errors.setupCode = t("profile.code_required");
    return errors;
  }

  /** Each shown field's message, the one message above the action, and whether the action waits
   * for a field to be corrected. Only the form's own checks make it wait. */
  #formState(): {
    fields: Partial<Record<Field, string>>;
    bottom: string | TemplateResult;
    blocked: boolean;
  } {
    const own = this.#feedback.attempted ? this.#validate() : {};
    const errors = { ...own, ...this.#feedback.remaining(this.requestRefused) };
    const shown = this.#shownFields();
    const fields: Partial<Record<Field, string>> = {};
    const messages: (string | TemplateResult)[] = this.error === "" ? [] : [this.error];
    for (const [key, message] of Object.entries(errors) as Array<[Field, string]>) {
      if (!message) continue;
      if (shown.has(key)) fields[key] = message;
      else messages.push(message);
    }
    return {
      fields,
      bottom: bottomMessage(...new Set(messages)),
      blocked: (Object.keys(own) as Field[]).some((key) => shown.has(key)),
    };
  }

  #focusFirstInvalid(): void {
    void this.updateComplete.then(() => {
      const dialog = this.isConnected
        ? this.shadowRoot!.querySelector<HTMLElement>(
            this.mode === "details"
              ? "[slot=details]"
              : this.mode === "remove"
                ? "wt-delete-dialog"
                : "wt-modal",
          )
        : null;
      if (dialog) void this.#feedback.focus(dialog);
    });
  }

  async #save(): Promise<void> {
    if (this.busy || (this.#shownFields().size > 0 && saveActionState(this.#scope).unchanged))
      return;
    const f = this.fields;
    const operation = ++this.#operation;
    const scope = this.#scope;
    const submitted = this.#draftValue(f);
    const active = () => this.isConnected && this.#operation === operation && this.#scope === scope;
    this.#feedback.press();
    this.requestRefused = {};
    this.#showError("");
    if (Object.keys(this.#validate()).length) {
      this.#focusFirstInvalid();
      return;
    }
    this.busy = true;
    const credentials = this.needsCredentials
      ? { ...(this.profile!.hasTotp ? { totp: f.totp } : {}) }
      : {};
    try {
      let emailResult: ProfileSaveResult | undefined;
      if (this.mode === "details")
        emailResult = await this.api.saveProfile({
          displayName: f.displayName.trim(),
          firstNames: f.firstNames.trim(),
          lastNames: f.lastNames.trim(),
          telephone: f.telephone.trim() || null,
          email: f.email.trim(),
          ...credentials,
        });
      else if (this.mode === "password")
        await this.api.changePassword({ password: f.password, ...credentials });
      else if (this.mode === "pin") await this.api.changePin({ pin: f.pin, ...credentials });
      else if (this.mode === "remove") await this.api.removePasskey(this.removingId, credentials);
      else if (this.mode === "totp") {
        const result = await this.api.finishTotp(this.totpSetup!.enrollmentId, f.setupCode);
        if (!active()) return;
        scope?.commit(submitted);
        this.fields = emptyFields();
        this.recoveryCodes = result.codes;
        this.mode = "codes";
        this.#registerDraft();
        await this.#load();
        return;
      } else if (this.mode === "recovery") {
        const result = await this.api.regenerateRecoveryCodes(credentials);
        if (!active()) return;
        scope?.commit(submitted);
        this.fields = emptyFields();
        this.recoveryCodes = result.codes;
        this.mode = "codes";
        this.#registerDraft();
        return;
      } else if (this.mode === "google") {
        const { authorizationUrl } = await this.api.beginGoogleLink(credentials);
        if (!active()) return;
        scope?.commit(submitted);
        if (scope?.isDirty()) return;
        this.#closeSaved();
        this.navigate(authorizationUrl);
        return;
      } else if (this.mode === "disable-totp") {
        await this.api.disableTotp(credentials);
      } else if (this.mode === "unlink-google") {
        await this.api.unlinkGoogle(credentials);
      } else if (this.mode === "passkey") {
        await enrolPasskey(this.api, credentials, active);
      } else if (this.mode === "email") {
        await this.api.confirmProfileEmail(f.setupCode);
      }
      if (!active()) return;
      if (this.mode === "email") this.emailStatus = null;
      if (emailResult !== undefined) {
        this.emailStatus =
          emailResult.problem === "email.unconfigured"
            ? "unconfigured"
            : emailResult.delivery === "captured"
              ? "captured"
              : emailResult.emailVerificationSent
                ? "sent"
                : null;
      }
      const sendSignals = ["details", "email", "passkey", "remove"].includes(this.mode);
      scope?.commit(submitted);
      if (!scope?.isDirty()) this.#closeSaved();
      await this.#reloadSaved(operation, sendSignals);
    } catch (error) {
      if (!active()) return;
      const code = this.mode === "passkey" ? enrolmentCode(error) : codeOf(error);
      if (code === null) return;
      const emailCodeRefused = code === "account_action.invalid" && this.mode === "email";
      const message = emailCodeRefused ? t("profile.email_code_refused") : codeMessage(code);
      const paramsField = (error as { params?: { field?: unknown } } | null)?.params?.field;
      const field =
        code === "profile.invalid" && typeof paramsField === "string"
          ? (paramsField as Field)
          : code === "totp.invalid"
            ? this.mode === "totp"
              ? "setupCode"
              : "totp"
            : code === "person.email_taken" || code === "person.email_invalid"
              ? "email"
              : code === "person.display_name_taken"
                ? "displayName"
                : code === "person.telephone_invalid"
                  ? "telephone"
                  : code === "password.too_short"
                    ? "password"
                    : code === "pin.too_short"
                      ? "pin"
                      : code === "account_action.invalid" && this.mode === "email"
                        ? "setupCode"
                        : undefined;
      if (field !== undefined && this.#shownFields().has(field)) {
        this.#feedback.newRefusal(field);
        this.requestRefused = { [field]: message };
        this.#focusFirstInvalid();
      } else this.#showError(emailCodeRefused ? message : linkedCodeMessage(code, error));
    } finally {
      if (this.#operation === operation) this.busy = false;
    }
  }
  #downloadRecoveryCodes(): void {
    const blob = new Blob([`${this.recoveryCodes.join("\n")}\n`], { type: "text/plain" });
    saveFile(blob, "waitron-recovery-codes.txt");
  }
  async #downloadDataCopy(): Promise<void> {
    if (this.downloading) return;
    const download = ++this.#download;
    this.downloading = true;
    this.downloadError = "";
    try {
      const file = await this.api.downloadOwnPersonalData();
      if (this.#download !== download) return;
      saveFile(file.blob, file.fileName ?? "personal-data.zip");
    } catch (error) {
      if (this.#download === download) this.downloadError = codeMessage(codeOf(error));
    } finally {
      if (this.#download === download) this.downloading = false;
    }
  }
  async #reloadSaved(operation: number, sendSignals: boolean): Promise<void> {
    this.saved = true;
    const profile = await this.#load();
    if (sendSignals && profile && this.isConnected && this.#operation === operation)
      void sendAcceptedPasskeys(profile.passkeySignals);
    this.dispatchEvent(new CustomEvent("profile-updated", { bubbles: true, composed: true }));
  }
  /** Sends the action at once, with no window first. */
  async #start(action: StartAction): Promise<void> {
    if (this.busy) return;
    // For passkey and Google an enrolled authenticator's code goes with the request, so that account
    // gets a window first.
    if (action !== "totp" && this.profile!.hasTotp) return this.#edit(action);
    const operation = ++this.#operation;
    const active = () => this.isConnected && this.#operation === operation;
    this.startError = null;
    this.saved = false;
    this.busy = true;
    this.starting = action;
    try {
      if (action === "passkey") {
        await enrolPasskey(this.api, {}, active);
        if (active()) await this.#reloadSaved(operation, true);
      } else if (action === "google") {
        const { authorizationUrl } = await this.api.beginGoogleLink({});
        if (active()) this.navigate(authorizationUrl);
      } else {
        const { setup, qr } = await beginAuthenticator(this.api);
        if (!active()) return;
        this.busy = false;
        this.#edit("totp");
        this.totpQr = qr;
        this.totpSetup = setup;
      }
    } catch (error) {
      if (!active()) return;
      const code = action === "passkey" ? enrolmentCode(error) : codeOf(error);
      if (code === "totp.invalid") {
        // The account may have gained an authenticator since this screen loaded.
        await this.#load();
        if (!active()) return;
        if (this.profile!.hasTotp) {
          this.busy = false;
          if (action !== "totp") this.#edit(action);
          return;
        }
      }
      if (code !== null) this.startError = { action, code, error };
    } finally {
      if (this.#operation === operation) {
        this.busy = false;
        this.starting = null;
      }
    }
  }
  #startError(action: StartAction) {
    if (this.startError?.action !== action) return nothing;
    return html`<div data-test=${`start-error-${action}`}>
      ${formMessage(linkedCodeMessage(this.startError.code, this.startError.error))}
    </div>`;
  }
  #modalHeading(): string {
    switch (this.mode) {
      case "view":
      case "details":
        return "";
      case "codes":
        return t("profile.recovery_codes");
      case "password":
        return t(this.profile?.hasPassword ? "profile.change_password" : "profile.add_password");
      case "pin":
        return t("profile.change_pin");
      case "totp":
        return t("profile.setup_authenticator");
      case "recovery":
        return t("profile.replace_recovery_codes");
      case "google":
        return t("profile.google_login");
      case "disable-totp":
        return t("profile.disable_authenticator");
      case "unlink-google":
        return t("profile.unlink_google");
      case "passkey":
        return t("staff.add_passkey");
      case "email":
        return t("profile.confirm_email");
      case "remove":
        return "";
    }
  }
  async #selectTab(event: CustomEvent<{ value: string }>): Promise<void> {
    if (this.mode === "details") {
      (event.currentTarget as HTMLElementTagNameMap["wt-tabs"]).value = this.activeTab;
      if (!(await this.requestLeave("navigation"))) return;
      this.#edit("view");
    }
    this.activeTab = event.detail.value as "details" | "security";
    this.#announceTab();
  }
  #renderDetails(p: OwnProfile, editor?: TemplateResult) {
    const details =
      editor ??
      html`
        <div slot="details">
          <div class="row">
            <span class="field-label">${t("person.first_names")}</span>
            <span class="field-value"
              >${p.firstNames?.trim() || html`<span class="missing">${t("profile.missing")}</span>`}</span
            >
          </div>
          <div class="row">
            <span class="field-label">${t("person.last_names")}</span>
            <span class="field-value"
              >${p.lastNames?.trim() || html`<span class="missing">${t("profile.missing")}</span>`}</span
            >
          </div>
          <div class="row">
            <span class="field-label">${t("person.display_name")}</span>
            <span class="field-value">${p.displayName}</span>
          </div>
          <div class="row">
            <span class="field-label">${t("login.email")}</span>
            <span class="field-value">${p.email ?? "—"}</span>
          </div>
          ${
            p.pendingEmail === null
              ? nothing
              : html`<div class="action-row">
                  <div class="text">
                    <span class="field-label">${t("profile.pending_email")}</span>
                    <span class="field-value">${p.pendingEmail}</span>
                  </div>
                  <wt-button
                    data-test="confirm-email"
                    class="card-action accent-primary"
                    @click=${() => this.#edit("email")}
                    >${t("action.confirm")}</wt-button
                  >
                </div>`
          }
          <div class="row">
            <span class="field-label">${t("staff.field_telephone")}</span>
            <span class="field-value">${p.telephone ?? "—"}</span>
          </div>
          ${
            this.tillPin
              ? html`<div class="action-row">
                  <div class="text">
                    <span class="field-label">${t("person.pin")}</span>
                    <span class="field-value"
                      >${t(p.hasPin ? "profile.pin_set" : "profile.pin_unset")}</span
                    >
                  </div>
                  <wt-button
                    data-test="change-pin"
                    class="card-action accent-primary"
                    aria-label=${t("profile.change_pin")}
                    ?disabled=${this.starting !== null}
                    @click=${() => this.#edit("pin")}
                    >${t("action.change")}</wt-button
                  >
                </div>`
              : nothing
          }
          <div class="action-row with-feedback">
            <div class="text">
              <span class="labelled"
                ><span class="field-label">${t("profile.data_copy")}</span
                ><wt-help-tooltip
                  mode="help-mode"
                  aria-label=${t("profile.data_copy_help_label")}
                  guide-href=${guideHref("staff.own-data")}
                  guide-label=${t("profile.data_copy_help_guide")}
                  >${t("profile.data_copy_holds")}</wt-help-tooltip
                ></span
              >
              <span class="field-value">${t("profile.data_copy_hint")}</span>
            </div>
            ${this.downloadError ? html`<div data-test="download-data-copy-error">${formMessage(this.downloadError)}</div>` : nothing}
            <wt-button
              data-test="download-data-copy"
              class="card-action accent-primary"
              aria-label=${t(this.downloading ? "profile.data_copy_busy" : "profile.data_copy_download")}
              ?loading=${this.downloading}
              @click=${() => void this.#downloadDataCopy()}
              >${this.downloading ? t("profile.data_copy_busy") : t("action.download")}</wt-button
            >
          </div>
        </div>
      `;
    return html`
      <wt-tabs
        label=${t("profile.title")}
        .value=${this.activeTab}
        .items=${[
          { key: "details", label: t("profile.details") },
          { key: "security", label: t("profile.security") },
        ]}
        @wt-tab-change=${(event: CustomEvent<{ value: string }>) => void this.#selectTab(event)}
      >
        ${details}
        <div slot="security">
          <div class="action-row">
            <div class="text">
              <span class="field-label">${t("login.password")}</span>
              ${p.hasPassword ? html`<span class="field-value">${t("profile.password_set")}</span>` : nothing}
              ${!p.hasPassword && p.passkeys.length === 0 ? html`<span class="field-meta">${t("profile.password_recovery")}</span>` : nothing}
            </div>
            ${
              p.hasPassword || p.passkeys.length > 0
                ? html`<wt-button
                    data-test="change-password"
                    class="card-action accent-primary"
                    aria-label=${t(p.hasPassword ? "profile.change_password" : "profile.add_password")}
                    ?disabled=${this.starting !== null}
                    @click=${() => this.#edit("password")}
                    >${t(p.hasPassword ? "action.change" : "action.add")}</wt-button
                  >`
                : nothing
            }
          </div>

          <div class="action-row with-feedback passkeys-row">
            <div class="text">
              <span class="field-label">${t("profile.passkeys")}</span>
              ${p.passkeys.length === 0 ? html`<span class="field-value">${t("profile.no_passkeys")}</span>` : nothing}
            </div>
            ${this.#startError("passkey")}
            <wt-button
              data-test="add-passkey"
              class="card-action accent-primary"
              ?disabled=${this.starting !== null && this.starting !== "passkey"}
              ?loading=${this.starting === "passkey"}
              @click=${() => void this.#start("passkey")}
              >${t("staff.add_passkey")}</wt-button
            >
          </div>
          ${p.passkeys.map((key, index) => {
            const name = passkeyName(key, index);
            const created = fill("profile.passkey_added", {
              date: formatRecentDate(key.createdAt, currentLocale()),
            });
            const lastUsed =
              key.lastUsedAt === null
                ? t("profile.passkey_never_used")
                : t("profile.passkey_last_used").replace(
                    "{time}",
                    formatRecentMinute(key.lastUsedAt),
                  );
            return html`<div class="action-row passkey-item">
              <div class="text">
                <span class="passkey-text field-value">${name}</span>
                <span class="field-meta"
                  >${created} · <span class="passkey-use">${lastUsed}</span></span
                >
              </div>
              <wt-button
                data-test="remove-passkey"
                class="card-action accent-danger"
                ?disabled=${this.starting !== null}
                aria-label=${fill("profile.remove_passkey_name", { name })}
                @click=${() => this.#edit("remove", key.id)}
                >${t("action.remove")}</wt-button
              >
            </div>`;
          })}

          <div class="action-row with-feedback">
            <div class="text">
              <span class="field-label">${t("profile.authenticator")}</span>
              <span class="field-value"
                >${p.hasTotp ? t("profile.authenticator_enabled") : t("profile.authenticator_hint")}</span
              >
            </div>
            ${this.#startError("totp")}
            ${
              p.hasTotp
                ? html`<div class="button-group">
                    <wt-button
                      data-test="recovery-codes"
                      class="card-action"
                      aria-label=${t("profile.replace_recovery_codes")}
                      ?disabled=${this.starting !== null}
                      @click=${() => this.#edit("recovery")}
                      >${t("action.replace")}</wt-button
                    >
                    <wt-button
                      data-test="disable-authenticator"
                      class="card-action accent-danger"
                      ?disabled=${this.starting !== null}
                      @click=${() => this.#edit("disable-totp")}
                      >${t("profile.disable_authenticator_button")}</wt-button
                    >
                  </div>`
                : html`<wt-button
                    data-test="setup-authenticator"
                    class="card-action accent-primary"
                    aria-label=${t("profile.setup_authenticator")}
                    ?disabled=${this.starting !== null && this.starting !== "totp"}
                    ?loading=${this.starting === "totp"}
                    @click=${() => void this.#start("totp")}
                    >${t("action.setup")}</wt-button
                  >`
            }
          </div>
          ${
            this.googleConfigured || p.hasGoogle
              ? html`
                  <div class="action-row with-feedback">
                    <div class="text">
                      <span class="field-label">${t("profile.google_login")}</span>
                      <span class="field-value"
                        >${
                          p.hasGoogle ? t("profile.google_linked") : t("profile.google_hint")
                        }</span
                      >
                    </div>
                    ${this.#startError("google")}
                    ${
                      p.hasGoogle
                        ? html`<wt-button
                            data-test="unlink-google"
                            class="card-action accent-danger"
                            aria-label=${t("profile.unlink_google")}
                            ?disabled=${this.starting !== null}
                            @click=${() => this.#edit("unlink-google")}
                            >${t("action.remove")}</wt-button
                          >`
                        : html`<wt-button
                            data-test="setup-google"
                            class="card-action accent-primary"
                            aria-label=${t("profile.setup_google")}
                            ?disabled=${this.starting !== null && this.starting !== "google"}
                            ?loading=${this.starting === "google"}
                            @click=${() => void this.#start("google")}
                            >${t("action.setup")}</wt-button
                          >`
                    }
                  </div>
                `
              : nothing
          }
        </div>
      </wt-tabs>
      ${
        this.privacyNoticeUrl === ""
          ? nothing
          : html`<section>
              <a
                data-test="privacy-notice"
                href=${this.privacyNoticeUrl}
                target="_blank"
                rel="noopener noreferrer"
                >${t("account.privacy_notice")}</a
              >
            </section>`
      }
    `;
  }
  #renderCodesBody() {
    return html`
      <p>${t("profile.recovery_codes_once")}</p>
      <pre data-test="recovery-code-list">${this.recoveryCodes.join("\n")}</pre>
    `;
  }
  #renderEditBody(p: OwnProfile) {
    return html`
      ${
        this.mode === "details"
          ? html`${this.#input("firstNames", "person.first_names", "text", "given-name")}${this.#input("lastNames", "person.last_names", "text", "family-name")}${this.#input("displayName", "person.display_name", "text", "nickname")}${this.#input("email", "login.email", "email", "email")}${this.#input("telephone", "staff.field_telephone", "text", "tel", false)}`
          : nothing
      }
      ${
        this.needsCredentials && p.hasTotp
          ? this.#input("totp", "profile.totp", "text", "one-time-code")
          : nothing
      }
      ${this.mode === "password" ? html`${this.#input("password", "account.new_password", "password", "new-password")}${this.#input("confirmPassword", "account.confirm_password", "password", "new-password")}` : nothing}
      ${this.mode === "pin" ? html`${this.#input("pin", "account.new_pin", "password", "off")}${this.#input("confirmPin", "account.confirm_pin", "password", "off")}` : nothing}
      ${
        this.mode === "email"
          ? html`<p class="hint">${t("profile.email_code_hint")}</p>
              ${this.#input("setupCode", "profile.email_code", "text", "one-time-code")}`
          : nothing
      }
      ${
        this.mode === "totp" && this.totpSetup !== null
          ? html`
              <p>${t("profile.authenticator_scan")}</p>
              <img
                class="authenticator-qr"
                data-test="authenticator-qr"
                src=${this.totpQr}
                alt=${t("profile.authenticator_qr_alt")}
              />
              <wt-disclosure heading=${t("profile.authenticator_cannot_scan")}>
                <p>${t("profile.authenticator_secret")}: <code>${this.totpSetup.secret}</code></p>
              </wt-disclosure>
              ${this.#input("setupCode", "profile.totp", "text", "one-time-code")}
            `
          : nothing
      }
    `;
  }
  renderDetailsFooter() {
    if (this.mode !== "details") return nothing;
    const form = this.#formState();
    const s = saveActionState(this.#scope);
    return html`<wt-form-actions slot="footer" .error=${form.bottom}>
      <wt-button
        slot="cancel"
        data-test="cancel"
        ?disabled=${this.busy}
        @click=${() => void this.#closeModal()}
        >${t("action.cancel")}</wt-button
      >
      <wt-button
        variant=${s.variant}
        ${ref(this.#detailsSave)}
        data-test="save"
        ?disabled=${s.unchanged || this.busy || form.blocked}
        @click=${() => void this.#save()}
        >${t("action.save")}</wt-button
      >
    </wt-form-actions>`;
  }

  #renderAccount(p: OwnProfile) {
    const form = this.#formState();
    const s =
      this.#shownFields().size === 0
        ? { variant: "primary", unchanged: false }
        : saveActionState(this.#scope);
    this.#fieldErrors = form.fields;
    const editing = this.mode === "details";
    const fields = html`
      <div class="fields">
        ${this.mode === "codes" ? this.#renderCodesBody() : this.mode === "view" || this.mode === "remove" ? nothing : this.#renderEditBody(p)}
      </div>
    `;
    return html`
      ${this.#renderDetails(p, editing ? html`<div slot="details">${fields}${this.externalActions ? nothing : this.renderDetailsFooter()}</div>` : undefined)}
      <wt-modal
        size=${this.mode === "totp" ? "standard" : "compact"}
        heading=${this.#modalHeading()}
        .open=${!editing && this.mode !== "view" && this.mode !== "remove"}
        .dismissible=${!this.busy}
        .beforeClose=${this.#leave ? this.requestLeave : undefined}
        @wt-close=${(e: Event) => {
          // wt-close is composed: without this guard a nested modal's close would close this one.
          if (e.target !== e.currentTarget) return;
          if (this.#closingModal) {
            this.#closingModal = false;
            return;
          }
          if (this.mode !== "remove") this.#edit("view");
        }}
      >
        ${
          editing
            ? nothing
            : html`${fields}
                <wt-form-actions slot="footer" .error=${form.bottom}>
                  <wt-button
                    slot="cancel"
                    data-test="cancel"
                    ?disabled=${this.busy}
                    @click=${() => void this.#closeModal()}
                    >${this.mode === "codes" ? t("action.done") : t("action.cancel")}</wt-button
                  >
                  ${
                    this.mode === "codes"
                      ? html`<wt-button
                          variant="primary"
                          data-test="download-recovery-codes"
                          @click=${() => this.#downloadRecoveryCodes()}
                          >${t("action.download")}</wt-button
                        >`
                      : html`<wt-button
                          variant=${s.variant}
                          data-test="save"
                          ?disabled=${s.unchanged || this.busy || form.blocked}
                          @click=${() => void this.#save()}
                          >${t(this.mode === "unlink-google" ? "action.remove" : this.mode === "passkey" ? "action.add" : "action.save")}</wt-button
                        >`
                  }
                </wt-form-actions>`
        }
      </wt-modal>
      ${this.#renderPasskeyDelete(p, form.bottom, s.unchanged || form.blocked)}
    `;
  }

  #renderPasskeyDelete(
    p: OwnProfile,
    actionError: string | TemplateResult,
    confirmDisabled: boolean,
  ) {
    const removing = this.mode === "remove";
    const index = p.passkeys.findIndex((key) => key.id === this.removingId);
    const key = p.passkeys[index];
    const name = key ? passkeyName(key, index) : "";
    return html`<wt-delete-dialog
      .open=${removing}
      .impact=${removing ? { target: { id: this.removingId, name }, ends: [], removes: [], refusals: [] } : null}
      .copy=${{
        heading: fill("profile.remove_passkey", { name }),
        summary: () => ({
          sentence: "",
          ends: [],
          irreversible: t("action.delete_warning"),
        }),
        ends: "",
        refusals: "",
        cancel: t("action.cancel"),
        confirm: t("action.remove"),
        retry: "",
        loading: "",
        refusal: () => "",
      }}
      .beforeClose=${this.#leave ? this.requestLeave : undefined}
      .confirmDisabled=${confirmDisabled}
      .submitting=${this.busy}
      .actionError=${removing ? actionError : ""}
      @wt-close=${() => {
        if (this.mode === "remove") this.#edit("view");
      }}
      @wt-delete-confirm=${() => void this.#save()}
    >
      ${removing && p.hasTotp ? html`<div class="passkey-proof">${this.#input("totp", "profile.totp", "text", "one-time-code")}</div>` : nothing}
    </wt-delete-dialog>`;
  }
  #renderEmailStatus() {
    const status = this.emailStatus;
    if (status === null) return nothing;
    return html`<div role="status" data-test="email-status">
      <p data-test="email-status-text">${t(`profile.email_${status}`)}</p>
      ${
        status === "sent"
          ? nothing
          : this.canAdminister
            ? html`<a data-test="email-settings-link" href="/email"
                >${t(status === "captured" ? "nav.email_inbox" : "nav.email")}</a
              >`
            : html`<p>${t("profile.email_admin_help")}</p>
                <wt-button
                  data-test="email-admin-sign-in"
                  @click=${() => this.dispatchEvent(new CustomEvent("admin-sign-in", { bubbles: true, composed: true }))}
                  >${t("staff.sign_in_as_admin")}</wt-button
                >`
      }
    </div>`;
  }
  override render() {
    const p = this.profile;
    return html`<div class="profile">
      ${this.saved ? html`<p role="status">${t("profile.saved")}</p>` : nothing}
      ${this.#renderEmailStatus()}
      ${
        p === null
          ? html`
              <!-- The modal below, whose action row shows errors, never renders while profile is
                   still null, so an initial load failure needs its own visible text. -->
              ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
              <wt-button @click=${() => void this.#load()}>${t("profile.reload")}</wt-button>
            `
          : this.#renderAccount(p)
      }
    </div>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-profile-screen": ProfileScreen;
  }
}
