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
} from "@waitron/ui";
import { MAX_PACK_PDF } from "@waitron/recovery-pack/src/pack-file.js";
import { loadRecoveryPackReader } from "@waitron/recovery-pack/src/load-pack-reader.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-master-key-input.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { actionsStyles, errorStyles, fieldStyles } from "../form-styles.js";
import {
  type KeptRestoreRequest,
  dispatchLiveBackupRequested,
  dispatchRestoreRequested,
  dispatchSetupGoto,
} from "../events.js";
import type { RestoreCheckConfirmedDetail } from "./restore-check.js";
import { invalidFieldsMessage, t } from "../i18n/t.js";
import { masterKeyFieldWords, refusedKeyName } from "../i18n/master-key-words.js";
import { LocaleChangeController } from "../i18n/locale-controller.js";
import {
  SetupApi,
  type ApiError,
  type BackupFileChoice,
  type RecoveryBackupPreview,
  sameBackupFile,
} from "../api/client.js";
import type { BackupUploads } from "../widgets/backup-upload.js";
import type { DriveFileChange } from "../widgets/drive-backups.js";
import "../widgets/drive-backups.js";
import type { RecoveryEntryField } from "./recovery-entry.js";
import "./recovery-copy.js";
import { RestoreReturn } from "./restore-return.js";

interface RestoreForm {
  file?: BackupFileChoice;
  masterKey: string;
}

export type RestoreField = "file" | "masterKey" | RecoveryEntryField;

@customElement("setup-restore-screen")
export class SetupRestoreScreen extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    fieldStyles,
    errorStyles,
    actionsStyles,
    css`
      :host {
        display: block;
      }
    `,
  ];

  @property() errorMessage?: string;
  /** A new value means a new refusal: it shows `errorMessage` again after the person pressed it away. A language change rewords `errorMessage` without changing this. */
  @property({ attribute: false }) refusal?: unknown;
  @property({ attribute: false }) api: SetupApi = new SetupApi();
  @property({ attribute: false }) boxAddress?: string;
  /** The field `errorMessage` is about. */
  @property() invalidField?: RestoreField;
  @property({ attribute: false }) mainFor?: string | null;
  /** Set by the shell from `restore.stream_source_live`: when the old server last wrote to its bucket. */
  @property() liveSince?: string;
  /** Whether the old server is still writing could not be checked (`restore.stream_source_unchecked`, or `restore.stream_source_live` without a time). */
  @property({ type: Boolean }) liveUnknown = false;
  /** Set by the shell when the refused send asked for another master key, naming it if it could. */
  @property({ attribute: false }) otherKey?: { keyName?: string };
  /** Set by the shell when the send was refused because the replacement box was not confirmed off. */
  @property({ type: Boolean }) successorRefused = false;
  /** The entries the shell hands this page: a refused request's, or, with no `selectedSourceId`,
   * ones not yet sent, which it reviews at once. */
  @property({ attribute: false }) request?: KeptRestoreRequest;
  @state() private file?: BackupFileChoice;
  @state() private masterKey = "";
  @state() private previewRefusal?: RestoreField;
  /** The master key Review's refusal named, when the typed one did not open the file. */
  @state() private previewKeyName?: string | null;
  /** The chosen file is not the one the person reviewed: another upload took its place. */
  @state() private fileChanged = false;
  /** A chosen file is being checked or sent; leaving this page, as Review does, would stop it. */
  @state() private sending = false;

  private readonly feedback = new FormFeedback(this);
  readonly #return = new RestoreReturn(this, {
    masterKey: () => this.masterKey,
    review: (copy) => void copy.review(),
  });
  readonly #listDrives = () => this.api.listRestoreDrives();
  readonly #uploads: BackupUploads = {
    held: () => this.api.uploadedBackup(),
    send: (...upload) => this.api.uploadBackup(...upload),
  };
  #baseline?: RestoreForm;
  #scope?: DraftScope<RestoreForm>;

  #form(): RestoreForm {
    return { file: this.file, masterKey: this.masterKey };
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
      equal: (a, b) => sameBackupFile(a.file, b.file) && a.masterKey === b.masterKey,
      restore: (form) => {
        this.file = form.file;
        this.masterKey = form.masterKey;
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
      this.#return.arrive(this.#reviewsAgain);
      this.#scope?.changed();
    }
  }

  override updated(changed: PropertyValues<this>): void {
    this.#registerScope();
    // On the way back to the check page that page places the focus, not a field marked here.
    if (
      changed.has("invalidField") &&
      !this.#return.returned &&
      this.#refusalUnder(this.#shownRefusal) !== undefined
    ) {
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
    this.#scope?.changed();
    this.#return.edited();
    if (field === this.invalidField) this.feedback.dismiss("field");
    this.previewRefusal = undefined;
    this.fileChanged = false;
  }

  /**
   * The list's own first choice becomes part of the page's starting point, so leaving at once asks
   * nothing; it never replaces a file already chosen or kept from a refused request. A kept file
   * the list does not find is dropped without dismissing the refusal it came back with.
   */
  #chooseFile({ file, automatic, replaced }: DriveFileChange): void {
    if (replaced) {
      this.file = file;
      this.fileChanged = true;
      this.#scope?.changed();
      return;
    }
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

  /** The message under `field`: the client's own when it is missing, else a refusal about it. */
  #fieldError(
    field: "file" | "masterKey",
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
      } as const;
      return t(messages[field]);
    }
    return undefined;
  }

  /** A request goes to the check page unless its refusal names the file or the key. */
  get #reviewsAgain(): boolean {
    return (
      this.request !== undefined &&
      this.invalidField !== "file" &&
      this.invalidField !== "masterKey"
    );
  }

  #review(): void {
    this.feedback.press("refusal");
    this.previewRefusal = undefined;
    if (this.sending) return;
    if (this.file === undefined || this.masterKey === "") {
      void this.feedback.focus(this.shadowRoot!);
      return;
    }
    this.fileChanged = false;
    void this.#return.copy?.review();
  }

  #fileReplaced(): void {
    this.fileChanged = true;
    this.shadowRoot!.querySelector("setup-drive-backups")?.readUploaded();
  }

  #confirmed({ credentials, oldBoxGone, answeredAt }: RestoreCheckConfirmedDetail): void {
    const { file } = this;
    const { preview } = this.#return;
    if (file === undefined || preview === undefined) return;
    dispatchRestoreRequested(
      this,
      {
        ...credentials,
        file,
        masterKey: this.masterKey,
        selectedSourceId: preview.sourceId,
        oldBoxGone,
      },
      undefined,
      answeredAt,
      preview.successorNodeId,
    );
  }

  #useLiveBackup(): void {
    const { file, masterKey } = this;
    const bucket = this.#return.preview?.liveLocation?.bucket;
    if (file !== undefined && bucket !== undefined)
      dispatchLiveBackupRequested(this, { file, masterKey, bucket });
  }

  override render(): TemplateResult {
    const shownRefusal = this.otherKey === undefined ? this.#shownRefusal : undefined;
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
    const changed = this.fileChanged ? t("shell.restore.copy_changed") : "";
    const refusal =
      refused === "file" || refused === "masterKey" || shownRefusal === changed
        ? null
        : (shownRefusal ?? null);
    const bottom = bottomMessage(
      refusal,
      this.#return.reviewRefusal(refusal),
      invalidFieldsMessage([fileError, keyError].filter(Boolean).length),
    );
    const pageBefore = html`
      <h1>${t("restore.heading")}</h1>
      <p>
        <wt-button
          variant="link"
          data-test="cloud-restore"
          @click=${() => dispatchSetupGoto(this, "cloud-restore")}
          >${t("restore.cloud_restore")}</wt-button
        >
      </p>
      <setup-drive-backups
        class="field"
        required
        data-test="file"
        .list=${this.#listDrives}
        .uploads=${this.#uploads}
        ?reviewing=${this.#return.reviewing}
        @backup-sending=${(event: CustomEvent<boolean>) => {
          this.sending = event.detail;
        }}
        .file=${this.file}
        .error=${fileError ?? ""}
        .notice=${changed}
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
          if (this.#return.emptiedByCheckPage(event)) return;
          this.masterKey = event.detail.masterKey ?? "";
          this.#edited("masterKey");
        }}
      ></wt-master-key-input>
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
          data-test="review"
          ?disabled=${this.sending || (this.feedback.attempted && (this.file === undefined || this.masterKey === ""))}
          ?loading=${this.#return.reviewing}
          @click=${() => this.#review()}
          >${t("restore.preview_action")}</wt-button
        >
      </wt-form-actions>
    `;
    return html`
      ${this.#return.preview === undefined ? pageBefore : nothing}
      <setup-recovery-copy
        .kept=${this.#return.returned && this.request?.selectedSourceId !== undefined}
        .errorMessage=${this.#return.returned ? this.errorMessage : undefined}
        .refusal=${this.refusal}
        .mainFor=${this.mainFor}
        .retryFor=${this.request?.retryFor}
        .liveSince=${this.liveSince}
        .liveUnknown=${this.liveUnknown}
        .otherKey=${this.otherKey}
        .successorRefused=${this.successorRefused}
        .refusedSourceId=${this.request?.selectedSourceId}
        @recovery-preview=${(
          event: CustomEvent<{ preview?: RecoveryBackupPreview; reviewing: boolean }>,
        ) => this.#return.announced(event)}
        @restore-check-confirmed=${(event: CustomEvent<RestoreCheckConfirmedDetail>) => {
          event.stopPropagation();
          this.#confirmed(event.detail);
        }}
        @use-live-backup=${(event: Event) => {
          event.stopPropagation();
          this.#useLiveBackup();
        }}
        .api=${this.api}
        .boxAddress=${this.boxAddress}
        .file=${this.file}
        .masterKey=${this.masterKey}
        @preview-refusal=${(event: CustomEvent<{ cause?: ApiError; field?: RestoreField }>) => {
          event.stopPropagation();
          this.previewRefusal = event.detail.field;
          if (event.detail.cause?.code === "restore.copy_changed") this.#fileReplaced();
          this.previewKeyName = refusedKeyName(event.detail.cause, Boolean(this.masterKey));
          this.requestUpdate();
        }}
      ></setup-recovery-copy>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "setup-restore-screen": SetupRestoreScreen;
  }
}
