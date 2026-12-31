import { divertToPhone } from "@waitron/ui/src/phone-action.js";
import { LitElement, type PropertyValues, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  cardFrameStyles,
  draftScopeFor,
  FormFeedback,
  saveFile,
  type DraftScope,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-input.js";
import type { DashboardApi } from "../api/client.js";
import { passwordVisibility, t } from "../i18n/t.js";
import { sameValue } from "../widgets/product-editor-model.js";
import { exportFieldError, exportFileName, exportRefusal } from "./configuration-export.js";

interface ExportDraft {
  passphrase: string;
  confirm: string;
}

@customElement("dashboard-backup-configuration-export")
export class BackupConfigurationExport extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }
      .card {
        ${cardFrameStyles}
        display: grid;
        gap: var(--wt-space-3);
        max-inline-size: calc(var(--wt-form-max-width) * 11 / 9);
        padding-block: calc(var(--wt-space-4) + var(--wt-space-1))
          calc(var(--wt-space-4) + var(--wt-space-3));
        --wt-field-max-width: none;
        --wt-form-actions-in-place: true;
      }
      p {
        margin: 0;
        text-wrap: pretty;
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  /** Named in the downloaded file's name. */
  @property({ attribute: false }) venueName = "";
  @property({ type: Boolean }) canManageMenus = false;
  @property({ type: Boolean }) canManagePay = false;

  @state() private passphrase = "";
  @state() private confirm = "";
  @state() private failure: { error: unknown } | null = null;
  @state() private exporting = false;
  readonly #feedback = new FormFeedback(this);
  #scope?: DraftScope<ExportDraft>;
  #generation = 0;

  override connectedCallback(): void {
    super.connectedCallback();
    this.#scope = draftScopeFor<ExportDraft>(this, {
      id: this,
      current: () => this.#value(),
      snapshot: (value) => ({ ...value }),
      equal: sameValue,
      restore: (value) => {
        this.passphrase = value.passphrase;
        this.confirm = value.confirm;
      },
    }).scope;
  }

  override disconnectedCallback(): void {
    this.#generation++;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.passphrase = "";
    this.confirm = "";
    this.failure = null;
    this.exporting = false;
    this.#feedback.reset();
    super.disconnectedCallback();
  }

  protected override updated(changed: PropertyValues): void {
    if (changed.has("passphrase") || changed.has("confirm")) this.#scope?.changed();
  }

  #value(): ExportDraft {
    return { passphrase: this.passphrase, confirm: this.confirm };
  }

  #fieldError(): string | null {
    return exportFieldError(this.passphrase, this.confirm);
  }

  async #export(): Promise<void> {
    if (divertToPhone()) return;
    if (this.exporting) return;
    this.failure = null;
    this.#feedback.press();
    if (this.#fieldError() !== null) {
      void this.#feedback.focus(this.shadowRoot!);
      return;
    }
    this.exporting = true;
    const submitted = this.#value();
    const generation = this.#generation;
    const scope = this.#scope;
    try {
      const artifact = await this.api.exportConfiguration(submitted.passphrase);
      if (generation !== this.#generation) return;
      saveFile(artifact, exportFileName(this.venueName));
      if (this.passphrase === submitted.passphrase) this.passphrase = "";
      if (this.confirm === submitted.confirm) this.confirm = "";
      scope?.commit({ passphrase: "", confirm: "" });
      this.#feedback.reset();
    } catch (error) {
      if (generation === this.#generation) this.failure = { error };
    } finally {
      if (generation === this.#generation) this.exporting = false;
    }
  }

  override render() {
    const fieldMessage = this.#feedback.attempted ? this.#fieldError() : null;
    const refusal = this.failure && exportRefusal(this.failure.error);
    return html`
      <div class="card">
        <p>${t("backup.configuration.explanation")}</p>
        ${this.canManagePay ? nothing : html`<p>${t("backup.configuration.no_pay")}</p>`}
        <wt-input
          data-test="configuration-passphrase"
          name="configuration-passphrase"
          type="password"
          .passwordVisibility=${passwordVisibility()}
          autocomplete="new-password"
          required
          error=${fieldMessage ?? ""}
          label=${t("backup.configuration.passphrase")}
          .value=${this.passphrase}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            this.passphrase = event.detail.value;
          }}
        >
        </wt-input>
        <wt-input
          data-test="configuration-confirm"
          name="configuration-passphrase-confirmation"
          type="password"
          .passwordVisibility=${{ ...passwordVisibility(), show: t("account.show_password_confirmation"), hide: t("account.hide_password_confirmation") }}
          autocomplete="new-password"
          required
          error=${fieldMessage ?? ""}
          label=${t("backup.configuration.confirm")}
          .value=${this.confirm}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            this.confirm = event.detail.value;
          }}
        >
        </wt-input>
        <wt-form-actions data-test="configuration-actions" .error=${refusal?.message ?? ""}>
          ${refusal?.review ? this.#review(refusal.review) : nothing}
          <wt-button
            variant="secondary"
            data-test="configuration-export"
            ?disabled=${this.exporting || fieldMessage !== null}
            @click=${() => void this.#export()}
            >${t("backup.configuration.download")}</wt-button
          >
        </wt-form-actions>
      </div>
    `;
  }

  #review(href: string) {
    return this.canManageMenus
      ? html`<wt-button variant="secondary" slot="secondary" href=${href}
          >${t("menus.review_publish")}</wt-button
        >`
      : html`<wt-button
          variant="secondary"
          slot="secondary"
          data-test="backup-admin-sign-in"
          @click=${() => this.dispatchEvent(new CustomEvent("admin-sign-in", { bubbles: true, composed: true }))}
          >${t("staff.sign_in_as_admin")}</wt-button
        >`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-backup-configuration-export": BackupConfigurationExport;
  }
}
