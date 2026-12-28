import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  draftScopeFor,
  EMPTY_REQUIRED,
  focusFirstInvalid,
  FormFeedback,
  saveActionState,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import "@waitron/ui/src/components/wt-switch.js";
import { invalidFieldsMessage } from "@waitron/dashboard-kit";
import { type DashboardApi } from "../api/client.js";
import {
  SMTP_TEST_CODES,
  type EmailSettingsDraft,
  type EmailSettingsView,
} from "../api/email-theme-api.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { passwordVisibility, fill, t } from "../i18n/t.js";
import { guideHref } from "../help-guide.js";
import { LocaleChangeController } from "../state/locale-controller.js";

type Field = keyof EmailSettingsDraft;
type Values = Record<Field, string> & { authenticate: boolean };
const fields = ["server", "port", "encryption", "user", "password", "from"] as const;
const same = (a: Values, b: Values): boolean =>
  a.authenticate === b.authenticate && fields.every((field) => a[field] === b[field]);

@customElement("dashboard-email-settings-form")
export class EmailSettingsForm extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        min-width: 0;
        max-width: var(--wt-form-max-width);
      }
      .fields {
        display: grid;
        gap: var(--wt-space-4);
      }
      .pair {
        display: grid;
        grid-template-columns: repeat(
          auto-fit,
          minmax(min(100%, calc(var(--wt-tap-min) * 5)), 1fr)
        );
        gap: var(--wt-space-4);
      }
      .pair > * {
        flex: 1;
        min-width: 0;
      }
      a {
        color: var(--wt-color-primary-text);
      }
      .success {
        color: var(--wt-color-success);
      }
      wt-form-actions {
        margin-top: var(--wt-space-4);
      }
    `,
  ];
  @property({ attribute: false }) api!: Pick<
    DashboardApi,
    "saveEmailSettings" | "testEmailSettings"
  >;
  @property({ attribute: false }) settings: EmailSettingsView["settings"] = null;
  @state() private values: Values = {
    server: "",
    port: "587",
    encryption: "starttls",
    user: "",
    password: "",
    from: "",
    authenticate: false,
  };
  readonly #feedback = new FormFeedback(this);
  @state() private busy?: "save" | "test";
  @state() private refusal?: { code: string; field?: Field };
  @state() private accepted = false;
  #seeded = false;
  #baseline?: Values;
  #scope?: DraftScope<Values>;
  #leave?: LeaveCoordinator;
  #generation = 0;
  #revision = 0;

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
    this.busy = undefined;
    this.accepted = false;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    super.disconnectedCallback();
  }
  override willUpdate(): void {
    if (!this.#seeded) {
      this.#seeded = true;
      if (this.settings) {
        const { server, port, encryption, from } = this.settings;
        this.values = {
          server,
          port: String(port),
          encryption,
          from,
          user: "",
          password: "",
          authenticate: this.settings.hasAuthentication,
        };
      }
      this.#baseline = { ...this.values };
    }
    if (this.isConnected && !this.#scope) {
      const { scope, coordinator } = draftScopeFor(this, {
        id: this,
        current: () => this.values,
        snapshot: (value) => ({ ...value }),
        equal: same,
        restore: (value) => {
          this.values = value;
          this.accepted = false;
          this.refusal = undefined;
          this.#feedback.reset();
          ++this.#revision;
        },
      });
      this.#scope = scope;
      this.#leave = coordinator;
      scope.commit(this.#baseline!);
    }
  }
  #change(field: Field, event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    if (!this.isConnected) return;
    if (field === "port") this.#feedback.editNumber(field);
    this.values = { ...this.values, [field]: event.detail.value };
    ++this.#revision;
    this.accepted = false;
    if (
      !this.refusal?.field ||
      this.refusal.field === field ||
      SMTP_TEST_CODES.some((code) => code === this.refusal?.code)
    )
      this.refusal = undefined;
    this.#scope?.changed();
  }
  #errors(): Set<Field> {
    const v = this.values,
      errors = new Set<Field>();
    if (!v.server.trim() || /[\s/@?#]/.test(v.server.trim())) errors.add("server");
    if (!/^\d+$/.test(v.port) || Number(v.port) < 1 || Number(v.port) > 65535) errors.add("port");
    if (!["tls", "starttls"].includes(v.encryption)) errors.add("encryption");
    if ((!v.user && v.password) || (v.authenticate && !v.user)) errors.add("user");
    if ((v.user && !v.password) || (v.authenticate && !v.password)) errors.add("password");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.from)) errors.add("from");
    return errors;
  }
  #body(): EmailSettingsDraft {
    const { server, port, encryption, user, password, from } = this.values;
    return {
      server,
      port: Number(port),
      encryption: encryption as EmailSettingsDraft["encryption"],
      user,
      password,
      from,
    };
  }
  async #submit(kind: "save" | "test"): Promise<void> {
    if (
      !this.isConnected ||
      this.busy ||
      (kind === "save" && saveActionState(this.#scope).unchanged)
    )
      return;
    this.#feedback.press();
    this.refusal = undefined;
    this.accepted = false;
    if (this.#errors().size) {
      await this.updateComplete;
      if (this.isConnected) void focusFirstInvalid(this.shadowRoot!);
      return;
    }
    const generation = this.#generation,
      revision = this.#revision,
      submitted = { ...this.values };
    this.busy = kind;
    try {
      if (kind === "test") {
        const result = await this.api.testEmailSettings(this.#body());
        if (!this.isConnected || generation !== this.#generation || revision !== this.#revision)
          return;
        if (result.accepted) this.accepted = true;
        else {
          const code = SMTP_TEST_CODES.includes(result.code) ? result.code : "email.test_refused";
          const field =
            code === "email.test_host_not_found" || code === "email.test_certificate_untrusted"
              ? "server"
              : code === "email.test_connection_refused"
                ? "port"
                : undefined;
          this.refusal = { code, field };
        }
      } else {
        await this.api.saveEmailSettings(this.#body());
        if (!this.isConnected || generation !== this.#generation) return;
        this.#baseline = submitted;
        this.#scope?.commit(submitted);
        this.dispatchEvent(
          new CustomEvent("email-saved", {
            detail: { close: same(submitted, this.values) },
            bubbles: true,
            composed: true,
          }),
        );
      }
    } catch (error) {
      if (!this.isConnected || generation !== this.#generation || revision !== this.#revision)
        return;
      const name = (error as { params?: { field?: string } }).params?.field;
      this.refusal = {
        code: codeOf(error),
        ...(codeOf(error) === "email.settings_invalid" && fields.some((field) => field === name)
          ? { field: name as Field }
          : {}),
      };
    } finally {
      if (generation === this.#generation) this.busy = undefined;
    }
    const refusal = this.refusal;
    if (refusal?.field !== undefined) {
      await this.updateComplete;
      if (this.isConnected && generation === this.#generation && this.refusal === refusal)
        await focusFirstInvalid(this.renderRoot);
    }
  }
  async #cancel(): Promise<void> {
    if (!this.isConnected || this.busy) return;
    const generation = this.#generation;
    const proceed = (): void => {
      if (this.isConnected && generation === this.#generation)
        this.dispatchEvent(
          new CustomEvent("email-cancel", { detail: {}, bubbles: true, composed: true }),
        );
    };
    if (this.#leave) await this.#leave.request({ scopes: [this], reason: "cancel", proceed });
    else proceed();
  }
  #field(field: Exclude<Field, "encryption">, errors: Set<Field>): TemplateResult {
    const invalid = errors.has(field) || this.refusal?.field === field;
    const missing = errors.has(field) && !this.values[field].trim();
    return html`<wt-input
      name=${`smtp-${field}`}
      autocapitalize="none"
      autocorrect="off"
      spellcheck="false"
      data-test=${field}
      label=${t(`email.settings.${field}`)}
      .value=${this.values[field]}
      type=${field === "password" ? "password" : field === "from" ? "email" : "text"}
      .passwordVisibility=${field === "password" ? passwordVisibility() : undefined}
      placeholder=${field === "port" ? fill("email.settings.port_hint", { port: this.values.encryption === "tls" ? "465" : "587" }) : ""}
      inputmode=${field === "port" ? "numeric" : nothing}
      autocomplete="off"
      ?required=${["server", "port", "from"].includes(field) || (this.values.authenticate && ["user", "password"].includes(field))}
      ?disabled=${!!this.busy || (!this.values.authenticate && ["user", "password"].includes(field))}
      ?invalid=${invalid}
      error=${this.refusal?.field === field && this.refusal.code !== "email.settings_invalid" ? codeMessage(this.refusal.code) : missing ? EMPTY_REQUIRED : invalid ? t(`email.settings.${field}_error`) : ""}
      @focusout=${field === "port" ? () => this.#feedback.leaveNumber(field) : nothing}
      @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change(field, event)}
      @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.shadowRoot!.querySelector<HTMLElement>("[data-test=save]"))}
    >
      ${
        field === "password"
          ? html`<wt-help-tooltip
              slot="help"
              mode="help-mode"
              aria-label=${t("email.settings.password_help_label")}
              guide-href=${guideHref("email.google-workspace")}
              guide-label=${t("email.settings.password_help_guide")}
              >${t("email.settings.password_help")}</wt-help-tooltip
            >`
          : nothing
      }
    </wt-input>`;
  }
  override render(): TemplateResult {
    const problems = this.#errors(),
      errors = this.#feedback.attempted ? problems : new Set<Field>(),
      save = saveActionState(this.#scope);
    if (this.#feedback.checksNumber("port") && this.values.port.trim() && problems.has("port"))
      errors.add("port");
    const error = this.#feedback.message(
      { request: this.refusal && !this.refusal.field ? codeMessage(this.refusal.code) : "" },
      errors,
      invalidFieldsMessage,
    );
    return html`${this.settings?.hasAuthentication ? html`<p>${t("email.settings.fresh_authentication")}</p>` : nothing}
      <div class="fields">
        ${this.#field("server", errors)}
        <div class="pair">
          ${this.#field("port", errors)}<wt-segmented-control
            name="smtp-encryption"
            data-test="encryption"
            label=${t("email.settings.encryption")}
            required
            .value=${this.values.encryption}
            .options=${[
              { value: "starttls", label: "STARTTLS" },
              { value: "tls", label: "TLS" },
            ]}
            ?disabled=${!!this.busy}
            ?invalid=${errors.has("encryption") || this.refusal?.field === "encryption"}
            error=${errors.has("encryption") || this.refusal?.field === "encryption" ? t("email.settings.encryption_error") : ""}
            @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change("encryption", event)}
          ></wt-segmented-control>
        </div>
        <wt-switch
          name="smtp-authentication"
          data-test="authentication"
          label=${t("email.settings.authentication")}
          .checked=${this.values.authenticate}
          ?disabled=${!!this.busy}
          @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
            event.stopPropagation();
            if (!this.isConnected) return;
            this.values = {
              ...this.values,
              authenticate: event.detail.checked,
              user: "",
              password: "",
            };
            this.accepted = false;
            this.refusal = undefined;
            ++this.#revision;
            this.#scope?.changed();
          }}
        ></wt-switch>
        <div class="pair">${this.#field("user", errors)}${this.#field("password", errors)}</div>
        ${this.#field("from", errors)}
      </div>
      ${this.accepted ? html`<p class="success" role="status">${t("email.settings.accepted")}</p>` : nothing}
      <p>
        <a href=${guideHref("email.test-results")} target="_blank" rel="noopener"
          >${t("email.settings.test_help")}</a
        >
      </p>
      <wt-form-actions error=${error}>
        <wt-button
          slot="cancel"
          data-test="cancel"
          variant="ghost"
          ?disabled=${!!this.busy}
          @click=${() => void this.#cancel()}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          slot="secondary"
          data-test="test"
          variant=${problems.size === 0 || this.busy === "test" ? "primary" : "secondary"}
          ?disabled=${!!this.busy || errors.size > 0}
          @click=${() => void this.#submit("test")}
          >${t(this.busy === "test" ? "email.settings.testing" : "email.settings.test")}</wt-button
        >
        <wt-button
          data-test="save"
          variant=${save.variant}
          ?disabled=${save.unchanged || !!this.busy || errors.size > 0}
          @click=${() => void this.#submit("save")}
          >${t("action.save")}</wt-button
        >
      </wt-form-actions>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-email-settings-form": EmailSettingsForm;
  }
}
