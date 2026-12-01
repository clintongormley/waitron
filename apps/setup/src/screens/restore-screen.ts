import { LitElement, type PropertyValues, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  FormFeedback,
  baseStyles,
  pageTitleStyles,
  bottomMessage,
  focusFirstInvalid,
  leaveCoordinatorFor,
  type DraftScope,
  type MasterKeyChangeDetail,
  type WtMasterKeyInput,
} from "@waitron/ui";
import { MAX_PACK_PDF } from "@waitron/recovery-pack/src/pack-file.js";
import { loadRecoveryPackReader } from "@waitron/recovery-pack/src/load-pack-reader.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-master-key-input.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { actionsStyles, errorStyles, fieldStyles, statusStyles } from "../form-styles.js";
import { type KeptRestoreRequest, dispatchRestoreRequested, dispatchSetupGoto } from "../events.js";
import { format, t } from "../i18n/t.js";
import { masterKeyFieldWords, refusedKeyName } from "../i18n/master-key-words.js";
import { LocaleChangeController } from "../i18n/locale-controller.js";
import { oldBoxQuestion } from "./old-box-question.js";
import { SetupApi, type ApiError, type DriveFileChoice, sameDriveFile } from "../api/client.js";
import type { DriveFileChange } from "../widgets/drive-backups.js";
import "../widgets/drive-backups.js";
import type { RecoveryEntryField } from "./recovery-allocation.js";
import { SetupRecoveryCopy, copyEnvironmentFrom } from "./recovery-copy.js";

interface RestoreForm {
  file?: DriveFileChoice;
  masterKey: string;
  environment: "production" | "preproduction";
}

export type RestoreField = "file" | "masterKey" | "environment" | RecoveryEntryField;

@customElement("setup-restore-screen")
export class SetupRestoreScreen extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    fieldStyles,
    errorStyles,
    actionsStyles,
    statusStyles,
    css`
      :host {
        display: block;
      }
      .status {
        margin-bottom: var(--wt-space-4);
      }
      .acknowledgement-end {
        text-wrap: nowrap;
      }
    `,
  ];

  @property() errorMessage?: string;
  /** A new value means a new refusal: it shows `errorMessage` again after the person pressed it away. A language change rewords `errorMessage` without changing this. */
  @property({ attribute: false }) refusal?: unknown;
  @property({ attribute: false }) api: SetupApi = new SetupApi();
  @property({ attribute: false }) boxAddress?: string;
  /** The field `errorMessage` is about; the message then shows under it, not above Restore. */
  @property() invalidField?: RestoreField;
  /** Set by the shell from `restore.stream_source_live`: when the old server last wrote to its bucket. */
  @property() liveSince?: string;
  /** Set by the shell from `restore.stream_source_unchecked`. */
  @property({ type: Boolean }) liveUnknown = false;
  /** The request the shell last sent, returned with a refusal so the owner's entries are kept. */
  @property({ attribute: false }) request?: KeptRestoreRequest;
  @state() private file?: DriveFileChoice;
  @state() private masterKey = "";
  @state() private environment: "production" | "preproduction" = "production";
  @state() private acknowledged = false;
  @state() private oldBoxGone = false;
  /** As `setup-recovery-copy` last announced. */
  @state() private reviewNeeded = false;
  @state() private recoveryInvalid = false;
  @state() private previewRefusal?: RestoreField;
  /** The master key Review's refusal named, when the typed one did not open the file. */
  @state() private previewKeyName?: string;
  /** The environment Review switched the field to, until the person changes the file or the field. */
  @state() private followedEnvironment?: "production" | "preproduction";

  private readonly feedback = new FormFeedback(this);
  readonly #listDrives = () => this.api.listRestoreDrives();
  #baseline?: RestoreForm;
  #scope?: DraftScope<RestoreForm>;
  /** Set once Review has switched the environment to the copy's, so it never switches back and forth. */
  #followedCopy = false;

  #form(): RestoreForm {
    return {
      file: this.file,
      masterKey: this.masterKey,
      environment: this.environment,
    };
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#registerScope();
  }

  override disconnectedCallback(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    super.disconnectedCallback();
  }

  #registerScope(): void {
    if (!this.isConnected || !this.#baseline || this.#scope) return;
    this.#scope = leaveCoordinatorFor(this)?.register({
      id: this,
      current: () => this.#form(),
      snapshot: (form) => ({ ...form }),
      equal: (a, b) =>
        sameDriveFile(a.file, b.file) &&
        a.masterKey === b.masterKey &&
        a.environment === b.environment,
      restore: (form) => {
        this.file = form.file;
        this.masterKey = form.masterKey;
        this.environment = form.environment;
        this.followedEnvironment = undefined;
        this.acknowledged = false;
        this.oldBoxGone = false;
        this.feedback.attempted = false;
        this.requestUpdate();
      },
    });
    this.#scope?.commit(this.#baseline);
  }

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  override willUpdate(changed: PropertyValues<this>): void {
    this.#baseline ??= this.#form();
    if (changed.has("refusal")) this.feedback.newRefusal("refusal");
    if (changed.has("invalidField")) this.feedback.newRefusal("field");
    if (changed.has("request") && this.request !== undefined) {
      this.file = this.request.file;
      this.masterKey = this.request.masterKey;
      this.environment = this.request.environment;
      // A request is only sent once the owner has ticked this.
      this.acknowledged = true;
      this.oldBoxGone = this.request.oldBoxGone;
      this.#scope?.changed();
    }
  }

  override updated(changed: PropertyValues<this>): void {
    this.#registerScope();
    if (changed.has("request") && this.request !== undefined)
      this.shadowRoot!.querySelector<WtMasterKeyInput>("wt-master-key-input")!.fill(
        this.request.masterKey,
      );
    if (changed.has("invalidField") && this.#refusalUnder(this.#shownRefusal) !== undefined) {
      void focusFirstInvalid(this.shadowRoot!);
    }
  }

  /** The server's refusal, unless the owner has dismissed it. */
  get #shownRefusal(): string | undefined {
    return this.feedback.shows("refusal") && this.feedback.shows("field")
      ? this.errorMessage
      : undefined;
  }

  /** The field showing `refusal`, if any. */
  #refusalUnder(refusal: string | undefined): RestoreField | undefined {
    return refusal === undefined ? undefined : this.invalidField;
  }

  #edited(field: RestoreField): void {
    this.#followedCopy = false;
    if (field === "file" || field === "environment") this.followedEnvironment = undefined;
    this.#scope?.changed();
    if (field === this.invalidField) this.feedback.dismiss("field");
    this.previewRefusal = undefined;
  }

  /**
   * The list's own first choice becomes part of the page's starting point, so leaving at once asks
   * nothing; it never replaces a file already chosen or kept from a refused request. A kept file
   * the list does not find is dropped without dismissing the refusal it came back with.
   */
  #chooseFile({ file, automatic }: DriveFileChange): void {
    if (automatic) {
      if (file === undefined) {
        this.file = undefined;
        this.#scope?.changed();
        return;
      }
      if (this.file !== undefined) return;
      this.file = file;
      this.#baseline = { ...this.#baseline!, file };
      this.#scope?.commit(this.#baseline);
      return;
    }
    this.file = file;
    this.#edited("file");
  }

  async #followCopyEnvironment(environment: "production" | "preproduction"): Promise<void> {
    this.environment = environment;
    this.#edited("environment");
    this.#followedCopy = true;
    this.followedEnvironment = environment;
    await this.updateComplete;
    const copy = this.shadowRoot!.querySelector<SetupRecoveryCopy>("setup-recovery-copy");
    await copy?.updateComplete;
    await copy?.review();
  }

  /** The message under `field`: the client's own when it is missing, else a refusal about it. */
  #fieldError(
    field: "file" | "masterKey" | "environment",
    missing: string | undefined,
    refused: RestoreField | undefined,
  ): string | undefined {
    if (missing !== undefined) return missing;
    if (refused === field) return this.errorMessage;
    if (this.previewRefusal === field) {
      if (field === "masterKey" && this.previewKeyName !== undefined)
        return masterKeyFieldWords().wrongKey(this.previewKeyName);
      const messages = {
        file: "restore.preview_file_error",
        masterKey: "restore.check.master_key",
        environment: "restore.preview_environment_error",
      } as const;
      return t(messages[field]);
    }
    return undefined;
  }

  /** The owner chose another file than the one the shell's old-server refusal was about. */
  get #fileReplaced(): boolean {
    return this.request !== undefined && !sameDriveFile(this.file, this.request.file);
  }

  get #askingOldBox(): boolean {
    return !this.#fileReplaced && (this.liveSince !== undefined || this.liveUnknown);
  }

  get #oldBoxUnanswered(): boolean {
    return this.#askingOldBox && !this.oldBoxGone;
  }

  get #incomplete(): boolean {
    return (
      this.file === undefined ||
      this.masterKey === "" ||
      !this.acknowledged ||
      this.recoveryInvalid ||
      this.#oldBoxUnanswered
    );
  }

  #restore(): void {
    this.feedback.press("refusal");
    this.previewRefusal = undefined;
    const file = this.file;
    if (file === undefined || this.#incomplete) {
      void this.feedback.focus(this.shadowRoot!);
      return;
    }
    const credentials = this.shadowRoot!.querySelector<SetupRecoveryCopy>(
      "setup-recovery-copy",
    )?.readCredentials({
      file,
      masterKey: this.masterKey,
      environment: this.environment,
    });
    if (!credentials) return;
    dispatchRestoreRequested(this, {
      ...credentials,
      file,
      masterKey: this.masterKey,
      environment: this.environment,
      oldBoxGone: this.#askingOldBox && this.oldBoxGone,
    });
  }

  override render(): TemplateResult {
    const fieldsInvalid = this.feedback.attempted && this.#incomplete;
    const shownRefusal = this.#shownRefusal;
    const refused = this.#refusalUnder(shownRefusal);
    const fileError = this.#fieldError(
      "file",
      this.feedback.attempted && this.file === undefined
        ? t("restore.backup_file_missing")
        : undefined,
      refused,
    );
    const keyError = this.#fieldError(
      "masterKey",
      this.feedback.attempted && this.masterKey === ""
        ? t("restore.master_key_missing")
        : undefined,
      refused,
    );
    const environmentError = this.#fieldError("environment", undefined, refused);
    const acknowledgement = t("restore.acknowledge");
    const lastWord = acknowledgement.lastIndexOf(" ") + 1;
    const bottom = bottomMessage(
      this.feedback.shows("refusal") && this.invalidField === undefined
        ? (this.errorMessage ?? null)
        : null,
      fieldsInvalid || refused !== undefined || this.previewRefusal !== undefined
        ? t("restore.fix_fields")
        : null,
      this.reviewNeeded ? t("restore.review_first") : null,
    );
    return html`
      <h1>${t("restore.heading")}</h1>
      <p>
        <wt-button
          variant="link"
          data-test="cloud-restore"
          @click=${() => dispatchSetupGoto(this, "cloud-restore")}
          >${t("restore.cloud_restore")}</wt-button
        >
      </p>
      <p>${t("restore.intro")}</p>
      <p>${t("restore.replace_warning")}</p>
      <setup-drive-backups
        class="field"
        required
        data-test="file"
        .list=${this.#listDrives}
        .file=${this.file}
        .error=${fileError ?? ""}
        @drive-file-change=${(event: CustomEvent<DriveFileChange>) => this.#chooseFile(event.detail)}
      >
        <wt-help-tooltip slot="help" aria-label=${t("restore.backup_file_help_label")}
          >${t("restore.backup_file_help")}</wt-help-tooltip
        >
      </setup-drive-backups>
      <wt-master-key-input
        class="field"
        data-test="master-key"
        required
        .draftParent=${this}
        .copy=${masterKeyFieldWords()}
        .readPack=${loadRecoveryPackReader}
        .maxPdfBytes=${MAX_PACK_PDF}
        .attempted=${this.feedback.attempted}
        .error=${keyError ?? ""}
        @wt-change=${(event: CustomEvent<MasterKeyChangeDetail>) => {
          event.stopPropagation();
          this.masterKey = event.detail.masterKey ?? "";
          this.#edited("masterKey");
        }}
      ></wt-master-key-input>
      <wt-combobox
        class="field"
        label=${t("restore.environment")}
        name="environment"
        required
        search="auto"
        data-test="environment"
        error=${environmentError ?? ""}
        .options=${[
          { value: "production", label: t("restore.environment_live") },
          { value: "preproduction", label: t("restore.environment_preproduction") },
        ]}
        .value=${this.environment}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          this.environment = event.detail.value as "production" | "preproduction";
          this.#edited("environment");
        }}
      >
        <wt-help-tooltip slot="help" aria-label=${t("restore.environment_help_label")}
          >${t("restore.environment_help")}</wt-help-tooltip
        >
      </wt-combobox>
      ${
        this.followedEnvironment !== undefined && environmentError === undefined
          ? html`<p class="status" role="status" data-test="environment-followed">
              ${format("restore.environment_followed", {
                environment: t(
                  this.followedEnvironment === "production"
                    ? "restore.environment_live"
                    : "restore.environment_preproduction",
                ),
              })}
            </p>`
          : nothing
      }
      <setup-recovery-copy
        @recovery-review-needed=${(event: CustomEvent<{ needed: boolean }>) => {
          event.stopPropagation();
          this.reviewNeeded = event.detail.needed;
        }}
        .errorMessage=${shownRefusal}
        .refusedField=${this.invalidField}
        @recovery-field-edited=${(event: CustomEvent<{ field: RecoveryEntryField }>) => {
          event.stopPropagation();
          if (event.detail.field === this.invalidField) this.feedback.dismiss("field");
        }}
        @recovery-invalid=${(event: CustomEvent<{ invalid: boolean }>) => {
          event.stopPropagation();
          this.recoveryInvalid = event.detail.invalid;
        }}
        .api=${this.api}
        .boxAddress=${this.boxAddress}
        .file=${this.file}
        .masterKey=${this.masterKey}
        .environment=${this.environment}
        @preview-refusal=${(event: CustomEvent<{ cause?: ApiError; field?: RestoreField }>) => {
          event.stopPropagation();
          const copied = copyEnvironmentFrom(event.detail.cause, this.environment);
          if (copied !== undefined && !this.#followedCopy) {
            void this.#followCopyEnvironment(copied);
            return;
          }
          this.previewRefusal = event.detail.field;
          this.previewKeyName = refusedKeyName(event.detail.cause);
        }}
      ></setup-recovery-copy>
      <label class="field">
        <input
          name="no-running-server"
          type="checkbox"
          required
          aria-invalid=${this.feedback.attempted && !this.acknowledged ? "true" : "false"}
          aria-describedby="acknowledge-error"
          data-test="acknowledge"
          .checked=${this.acknowledged}
          @change=${(event: Event) => {
            this.acknowledged = (event.currentTarget as HTMLInputElement).checked;
          }}
        />
        ${acknowledgement.slice(0, lastWord)}<span class="acknowledgement-end"
          >${acknowledgement.slice(lastWord)}<wt-help-tooltip
            aria-label=${t("restore.acknowledge_help_label")}
            >${t("restore.acknowledge_help")}</wt-help-tooltip
          ></span
        >
      </label>
      ${this.feedback.attempted && !this.acknowledged ? html`<p class="error" id="acknowledge-error">${t("restore.acknowledge_missing")}</p>` : nothing}
      ${oldBoxQuestion({
        liveSince: this.#askingOldBox ? this.liveSince : undefined,
        liveUnknown: this.#askingOldBox && this.liveUnknown,
        checked: this.oldBoxGone,
        invalid: this.feedback.attempted && this.#oldBoxUnanswered,
        onChange: (checked) => {
          this.oldBoxGone = checked;
        },
      })}
      <wt-form-actions .error=${bottom}>
        <wt-button
          variant="ghost"
          slot="cancel"
          data-test="back"
          @click=${() => dispatchSetupGoto(this, "role")}
          >${t("restore.back")}</wt-button
        >
        <wt-button
          variant="primary"
          data-test="restore"
          ?disabled=${fieldsInvalid || this.reviewNeeded}
          @click=${() => this.#restore()}
          >${t("restore.submit")}</wt-button
        >
      </wt-form-actions>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "setup-restore-screen": SetupRestoreScreen;
  }
}
