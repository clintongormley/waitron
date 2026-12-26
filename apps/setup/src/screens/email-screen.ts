import { waitingRead, readStyles, loadingRead, failedRead } from "../widgets/read-state.js";
import { guidePageHref } from "@waitron/ui/src/guide-page-href.js";
import { linkAddress } from "@waitron/ui/src/passkey-sign-in.js";
import { LitElement, html, css, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  pageTitleStyles,
  draftScopeFor,
  FormFeedback,
  submitOnEnter,
  type DraftScope,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import {
  SetupApi,
  SMTP_TEST_CODES,
  type SmtpTestCode,
  type EmailSettingsDraft,
  type CloudStaffEmailStatus,
} from "../api/client.js";
import { dispatchSetupGoto, dispatchSetupPatch } from "../events.js";
import { invalidFieldsMessage, passwordVisibility, t, format, currentLocale } from "../i18n/t.js";
import { LocaleChangeController } from "../i18n/locale-controller.js";
import { fieldStyles, helpLinkStyles, introStyles, pairStyles } from "../form-styles.js";

type Field = keyof EmailSettingsDraft;
const fields = ["server", "port", "encryption", "user", "password", "from"] as const;
type Values = Record<Field, string>;
type EmailDraft = Values & { staffEmail: boolean };
const cloudStaffEmailMessage = {
  checking: "email.cloud_checking",
  expired: "email.cloud_expired",
  failed: "email.cloud_failed",
  imported: "email.cloud_imported",
  "not-configured": "email.cloud_not_configured",
  "signed-out": "email.cloud_signed_out",
  unavailable: "email.cloud_unavailable",
  "wrong-address": "email.cloud_wrong_address",
} as const;
export type CloudStaffEmailCheck =
  "unreachable" | CloudStaffEmailStatus | keyof typeof cloudStaffEmailMessage;

@customElement("setup-email-screen")
export class SetupEmailScreen extends LitElement {
  readonly #loading = loadingRead(this, () => this.cloudStaffEmailCheck === "checking");
  static override styles = [
    readStyles,
    baseStyles,
    pageTitleStyles,
    fieldStyles,
    introStyles,
    helpLinkStyles,
    pairStyles,
    css`
      :host {
        display: block;
      }
      .email-check {
        margin-block-end: var(--wt-space-2);
      }
      .email-check,
      .email-check wt-placeholder {
        block-size: var(--wt-tap-min);
      }
      .cloud-choice {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        min-block-size: var(--wt-tap-min);
        cursor: pointer;
      }
      .cloud-choice input {
        accent-color: var(--wt-color-primary);
        margin: 0;
      }
      .cloud-detail {
        margin: 0 0 var(--wt-space-4);
      }
      .success {
        color: var(--wt-color-success);
      }
    `,
  ];
  @property({ attribute: false }) email?: EmailSettingsDraft;
  @property() errorMessage?: string;
  @property({ attribute: false }) cloudStaffEmailCheck?: CloudStaffEmailCheck;
  @property() cloudSignInAddress = "";
  @property({ attribute: false }) retryCloudStaffEmail?: () => void;
  @property({ type: Boolean }) cloudStaffEmail = false;
  @property() adminEmail = "";
  @property() mode: "live" | "prepare" = "live";
  @property() backScreen: "venue" | "cert" = "venue";
  @property({ attribute: false }) api: Pick<SetupApi, "runEmailTest"> = new SetupApi();
  @state() private values: Values = {
    server: "",
    port: "587",
    encryption: "starttls",
    user: "",
    password: "",
    from: "",
  };
  @state() private staffEmail = false;
  #feedback = new FormFeedback(this);
  @state() private running = false;
  @state() private outcome?: "accepted" | "failed" | SmtpTestCode;
  @state() private refusedField?: Field;
  @property({ attribute: false }) acceptedOnEntry = false;
  #seeded = false;
  #generation = 0;
  #revision = 0;
  #accepted?: { revision: number; recipient: string };
  #baseline?: EmailDraft;
  #scope?: DraftScope<EmailDraft>;

  constructor() {
    super();
    new LocaleChangeController(this);
  }
  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }
  override disconnectedCallback(): void {
    ++this.#generation;
    this.running = false;
    this.#invalidate();
    this.#scope?.dispose();
    this.#scope = undefined;
    super.disconnectedCallback();
  }
  override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has("errorMessage")) this.#feedback.newRefusal("form");
    if (changed.has("adminEmail") || changed.has("mode")) this.#invalidate();
    if (!this.#seeded) {
      this.#seeded = true;
      if (this.email) this.values = { ...this.email, port: String(this.email.port) };
      if (this.email && this.acceptedOnEntry)
        this.#accepted = { revision: this.#revision, recipient: this.adminEmail };
      this.staffEmail = this.cloudStaffEmail;
      this.#baseline = { ...this.values, staffEmail: this.staffEmail };
    }
    if (this.isConnected && !this.#scope) {
      this.#scope = draftScopeFor(this, {
        id: this,
        current: () => ({ ...this.values, staffEmail: this.staffEmail }),
        snapshot: (value) => ({ ...value }),
        equal: (a, b) => a.staffEmail === b.staffEmail && fields.every((key) => a[key] === b[key]),
        restore: ({ staffEmail, ...values }) => {
          this.values = values;
          this.staffEmail = staffEmail;
          this.#invalidate();
          this.#feedback.reset();
        },
      }).scope;
      this.#scope.commit(this.#baseline!);
    }
  }
  #invalidate(): void {
    ++this.#revision;
    this.#accepted = undefined;
    this.outcome = undefined;
    this.refusedField = undefined;
  }
  #change(field: Field, event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    if (!this.isConnected) return;
    this.values = { ...this.values, [field]: event.detail.value };
    this.#invalidate();
    this.#scope?.changed();
  }
  #errors(): Set<Field> {
    const v = this.values,
      invalid = new Set<Field>();
    if (!v.server.trim() || /[\s/@?#]/.test(v.server.trim())) invalid.add("server");
    const port = Number(v.port);
    if (!/^\d+$/.test(v.port) || port < 1 || port > 65535) invalid.add("port");
    if (v.encryption !== "tls" && v.encryption !== "starttls") invalid.add("encryption");
    if (v.user === "") invalid.add("user");
    if (v.password === "") invalid.add("password");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.from)) invalid.add("from");
    return invalid;
  }
  #canSkipMailServer(): boolean {
    const { server, from, user, password } = this.values;
    return (
      this.cloudStaffEmailCheck === "available" &&
      this.staffEmail &&
      !server.trim() &&
      !from.trim() &&
      !user &&
      !password
    );
  }
  #mailServerTestAccepted(): boolean {
    return (
      this.#errors().size === 0 &&
      this.#accepted?.revision === this.#revision &&
      this.#accepted.recipient === this.adminEmail
    );
  }
  #canContinue(): boolean {
    return !this.running && (this.#canSkipMailServer() || this.#mailServerTestAccepted());
  }
  async #test(): Promise<void> {
    if (this.running || !this.isConnected || this.#canSkipMailServer()) return;
    this.#feedback.press("form");
    this.#accepted = undefined;
    this.outcome = undefined;
    this.refusedField = undefined;
    if (this.#errors().size) {
      await this.#feedback.focus(this.shadowRoot!);
      return;
    }
    const generation = ++this.#generation,
      revision = this.#revision,
      recipient = this.adminEmail;
    this.running = true;
    try {
      const result = await this.api.runEmailTest(this.#settings(), recipient, this.mode);
      if (
        !this.isConnected ||
        generation !== this.#generation ||
        revision !== this.#revision ||
        recipient !== this.adminEmail
      )
        return;
      if (result.accepted) {
        this.#accepted = { revision, recipient };
        this.outcome = "accepted";
      } else {
        const code = SMTP_TEST_CODES.includes(result.code) ? result.code : "failed";
        this.outcome = code;
        this.refusedField =
          code === "email.test_host_not_found" || code === "email.test_certificate_untrusted"
            ? "server"
            : code === "email.test_connection_refused" || code === "email.test_login_required"
              ? "port"
              : undefined;
      }
    } catch (error) {
      if (
        !this.isConnected ||
        generation !== this.#generation ||
        revision !== this.#revision ||
        recipient !== this.adminEmail
      )
        return;
      const refusal = error as { code?: string; params?: { field?: string } };
      if (
        refusal.code === "email.settings_invalid" &&
        fields.some((field) => field === refusal.params?.field)
      )
        this.refusedField = refusal.params!.field as Field;
      else this.outcome = "failed";
    } finally {
      if (generation === this.#generation) this.running = false;
    }
  }
  #settings(): EmailSettingsDraft {
    return {
      ...this.values,
      port: Number(this.values.port),
      encryption: this.values.encryption as EmailSettingsDraft["encryption"],
    };
  }
  #next(): void {
    if (!this.isConnected || !this.#canContinue()) return;
    dispatchSetupPatch(this, {
      email: this.#canSkipMailServer() ? undefined : this.#settings(),
      ...((this.cloudStaffEmailCheck === "available" || this.cloudStaffEmail) && {
        cloudStaffEmail: this.cloudStaffEmailCheck !== "unavailable" && this.staffEmail,
      }),
    });
    this.#baseline = { ...this.values, staffEmail: this.staffEmail };
    this.#scope?.commit(this.#baseline);
    dispatchSetupGoto(this, "review");
  }
  #field(field: Exclude<Field, "encryption">, errors: Set<Field>): TemplateResult {
    const invalid = errors.has(field) || this.refusedField === field;
    return html`<wt-input
      class="field"
      name=${`smtp-${field}`}
      autocapitalize="none"
      autocorrect="off"
      spellcheck="false"
      data-test=${field}
      label=${t(`email.${field}.label`)}
      hint=${field === "port" ? format("email.port.hint", { port: this.values.encryption === "tls" ? 465 : 587 }) : t(`email.${field}.hint`)}
      .value=${this.values[field]}
      type=${field === "password" ? "password" : field === "from" ? "email" : "text"}
      .passwordVisibility=${field === "password" ? passwordVisibility() : undefined}
      inputmode=${field === "port" ? "numeric" : nothing}
      autocomplete="off"
      ?required=${!this.#canSkipMailServer() && ["server", "port", "user", "password", "from"].includes(field)}
      ?invalid=${invalid}
      error=${this.refusedField === field && this.outcome && this.outcome !== "accepted" && this.outcome !== "failed" ? t(this.outcome) : invalid ? t(`email.${field}.error`) : ""}
      @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.shadowRoot!.querySelector<HTMLElement>("[data-test=test]"))}
      @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change(field, event)}
    >
    </wt-input>`;
  }
  override render(): TemplateResult {
    const skipMailServer = this.#canSkipMailServer();
    const errors = this.#feedback.attempted && !skipMailServer ? this.#errors() : new Set<Field>();
    const marked = new Set(errors);
    if (this.refusedField) marked.add(this.refusedField);
    const reason =
      !this.refusedField && this.outcome && this.outcome !== "accepted"
        ? t(this.outcome === "failed" ? "email.failed" : this.outcome)
        : this.#feedback.shows("form")
          ? this.errorMessage
          : "";
    const error = [reason, invalidFieldsMessage(marked.size)].filter(Boolean).join(" ");
    const cloudCheck = this.cloudStaffEmailCheck;
    const signIn = { address: this.cloudSignInAddress };
    return html`<h1>${t("email.heading")}</h1>
      <p class="intro">
        ${format(skipMailServer ? "email.intro_optional" : "email.intro", {
          recipient: this.adminEmail,
        })}
      </p>
      <div
        id="cloud-email-status"
        aria-live="polite"
        tabindex="-1"
        data-test="cloud-staff-email-status"
      >
        ${
          cloudCheck === "checking"
            ? html`<div class="email-check">
                  ${this.#loading.view === "quiet" ? nothing : html`<wt-placeholder></wt-placeholder>`}
                </div>
                ${waitingRead(this.#loading)}
                <p class="cloud-detail">${t(cloudStaffEmailMessage.checking)}</p>`
            : cloudCheck === "failed" || cloudCheck === "unreachable"
              ? failedRead(
                  t("email.cloud_failed"),
                  () => {
                    this.shadowRoot?.getElementById("cloud-email-status")?.focus();
                    this.retryCloudStaffEmail?.();
                  },
                  cloudCheck === "unreachable",
                )
              : cloudCheck && cloudCheck !== "available"
                ? html`<p class="cloud-detail">
                    ${linkAddress(format(cloudStaffEmailMessage[cloudCheck], signIn), signIn)}
                  </p>`
                : nothing
        }
      </div>
      ${
        cloudCheck === "expired" || cloudCheck === "signed-out"
          ? html`<wt-button
              class="cloud-detail"
              variant="secondary"
              data-test="sign-in-cloud-staff-email"
              @click=${() => dispatchSetupGoto(this, "cloud-sign-in")}
              >${t("email.cloud_sign_in")}</wt-button
            >`
          : nothing
      }
      ${
        cloudCheck === "available"
          ? html`<label class="cloud-choice" for="cloud-staff-email">
                <input
                  id="cloud-staff-email"
                  name="cloud-staff-email"
                  type="checkbox"
                  aria-describedby="cloud-staff-email-detail"
                  .checked=${this.staffEmail}
                  @change=${(event: Event) => {
                    this.staffEmail = (event.currentTarget as HTMLInputElement).checked;
                    this.#scope?.changed();
                  }}
                />
                ${t("email.cloud_staff_email")}
              </label>
              <p class="cloud-detail" id="cloud-staff-email-detail">
                ${t("email.cloud_staff_email_detail")}
              </p>`
          : nothing
      }
      ${this.#field("server", errors)}
      <div class="pair">
        ${this.#field("port", errors)}
        <wt-combobox
          class="field"
          name="smtp-encryption"
          data-test="encryption"
          label=${t("email.encryption.label")}
          ?required=${!skipMailServer}
          .value=${this.values.encryption}
          .options=${[
            { value: "starttls", label: "STARTTLS" },
            { value: "tls", label: "TLS" },
          ]}
          ?invalid=${errors.has("encryption") || this.refusedField === "encryption"}
          error=${errors.has("encryption") || this.refusedField === "encryption" ? t("email.encryption.error") : ""}
          @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change("encryption", event)}
        ></wt-combobox>
      </div>
      <div class="pair">${this.#field("user", errors)}${this.#field("password", errors)}</div>
      ${this.#field("from", errors)}
      ${this.#mailServerTestAccepted() ? html`<p class="success" role="status">${t("email.accepted")}</p>` : nothing}
      <p>
        <a
          href=${guidePageHref({ page: "email", section: "test-results" }, currentLocale())}
          target="_blank"
          rel="noopener"
          >${t("email.test_help")}</a
        >
      </p>
      <wt-form-actions error=${error}>
        <wt-button
          slot="cancel"
          variant="ghost"
          data-test="back"
          @click=${() => dispatchSetupGoto(this, this.backScreen)}
          >${t("email.back")}</wt-button
        >
        <wt-button
          slot="secondary"
          variant=${!skipMailServer && (this.#feedback.attempted || !this.#errors().size) ? "primary" : "secondary"}
          data-test="test"
          ?disabled=${skipMailServer || this.running || errors.size > 0}
          @click=${() => void this.#test()}
          >${t(this.running ? "email.testing" : "email.test")}</wt-button
        >
        <wt-button
          data-test="next"
          variant=${this.#canContinue() ? "primary" : "secondary"}
          ?disabled=${!this.#canContinue()}
          @click=${() => this.#next()}
          >${t("email.next")}</wt-button
        >
      </wt-form-actions>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "setup-email-screen": SetupEmailScreen;
  }
}
