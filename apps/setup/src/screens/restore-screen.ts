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
import "@waitron/ui/src/components/wt-master-key-input.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { actionsStyles, errorStyles, fieldStyles } from "../form-styles.js";
import { type KeptRestoreRequest, dispatchRestoreRequested, dispatchSetupGoto } from "../events.js";
import type { RestoreCheckConfirmedDetail } from "./restore-check.js";
import { invalidFieldsMessage, t } from "../i18n/t.js";
import { masterKeyFieldWords, refusedKeyName } from "../i18n/master-key-words.js";
import { LocaleChangeController } from "../i18n/locale-controller.js";
import {
  SetupApi,
  type ApiError,
  type DriveFileChoice,
  type RecoveryBackupPreview,
  sameDriveFile,
} from "../api/client.js";
import type { DriveFileChange } from "../widgets/drive-backups.js";
import "../widgets/drive-backups.js";
import type { RecoveryEntryField } from "./recovery-allocation.js";
import type { SetupRecoveryCopy } from "./recovery-copy.js";
import "./recovery-copy.js";

interface RestoreForm {
  file?: DriveFileChoice;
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
      /* Draws nothing before Review and is the whole check page after it, so its gap would only
         sit under the buttons. */
      setup-recovery-copy {
        margin-block: 0;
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
  /** Set by the shell from `restore.stream_source_live`: when the old server last wrote to its bucket. */
  @property() liveSince?: string;
  /** Whether the old server is still writing could not be checked (`restore.stream_source_unchecked`, or `restore.stream_source_live` without a time). */
  @property({ type: Boolean }) liveUnknown = false;
  /** Set by the shell when the refused send asked for another master key, naming it if it could. */
  @property({ attribute: false }) otherKey?: { keyName?: string };
  /** Set by the shell when the send was refused because the replacement box was not confirmed off. */
  @property({ type: Boolean }) successorRefused = false;
  /** The request the shell last sent, returned with a refusal so the owner's entries are kept. */
  @property({ attribute: false }) request?: KeptRestoreRequest;
  @state() private file?: DriveFileChoice;
  @state() private masterKey = "";
  /** As `setup-recovery-copy` last announced: the check page shows in place of this page while set. */
  @state() private preview?: RecoveryBackupPreview;
  @state() private reviewing = false;
  @state() private previewRefusal?: RestoreField;
  /** The master key Review's refusal named, when the typed one did not open the file. */
  @state() private previewKeyName?: string;
  /** Set while the check page is the one a refused send came back to, until the person leaves it. */
  @state() private returned = false;

  private readonly feedback = new FormFeedback(this);
  readonly #listDrives = () => this.api.listRestoreDrives();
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
      equal: (a, b) => sameDriveFile(a.file, b.file) && a.masterKey === b.masterKey,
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
      this.returned = this.#reviewsAgain;
      this.#scope?.changed();
    }
  }

  override updated(changed: PropertyValues<this> & Map<PropertyKey, unknown>): void {
    this.#registerScope();
    const key = this.shadowRoot!.querySelector<WtMasterKeyInput>("wt-master-key-input");
    // The field empties itself when the check page takes its place; Back shows it again.
    const backFromCheck =
      changed.has("preview") && this.preview === undefined && changed.get("preview") !== undefined;
    if (key && ((changed.has("request") && this.request !== undefined) || backFromCheck))
      key.fill(this.masterKey);
    if (backFromCheck) void this.#focusReview();
    if (changed.has("request") && this.returned) void this.#reviewAgain();
    // On the way back to the check page that page places the focus, not a field marked here.
    if (
      changed.has("invalidField") &&
      !this.returned &&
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
    this.returned = false;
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

  async #focusReview(): Promise<void> {
    const review = this.shadowRoot!.querySelector<
      HTMLElement & { updateComplete: Promise<unknown> }
    >("[data-test=review]");
    await review?.updateComplete;
    review?.focus();
  }

  /** A refused send that names neither the file nor the key goes back to the check page. */
  get #reviewsAgain(): boolean {
    return (
      this.request !== undefined &&
      this.invalidField !== "file" &&
      this.invalidField !== "masterKey"
    );
  }

  async #reviewAgain(): Promise<void> {
    const copy = this.#copy;
    // The copy forgets a review started before it takes the file and key.
    await copy?.updateComplete;
    void copy?.review();
  }

  get #copy(): SetupRecoveryCopy | null {
    return this.shadowRoot!.querySelector<SetupRecoveryCopy>("setup-recovery-copy");
  }

  #review(): void {
    this.feedback.press("refusal");
    this.previewRefusal = undefined;
    if (this.file === undefined || this.masterKey === "") {
      void this.feedback.focus(this.shadowRoot!);
      return;
    }
    void this.#copy?.review();
  }

  #confirmed({ credentials, oldBoxGone }: RestoreCheckConfirmedDetail): void {
    const file = this.file;
    if (file === undefined || this.preview === undefined) return;
    dispatchRestoreRequested(this, {
      ...credentials,
      file,
      masterKey: this.masterKey,
      selectedSourceId: this.preview.sourceId,
      oldBoxGone,
    });
  }

  override render(): TemplateResult {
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
    const bottom = bottomMessage(
      refused === "file" || refused === "masterKey" ? null : (shownRefusal ?? null),
      this.#copy?.reviewRefusal || null,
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
          // Emptied as the check page takes its place; the key stays for Back and Restore.
          if (!(event.target as Element).isConnected && this.isConnected) return;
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
          ?disabled=${this.feedback.attempted && (this.file === undefined || this.masterKey === "")}
          ?loading=${this.reviewing}
          @click=${() => this.#review()}
          >${t("restore.preview_action")}</wt-button
        >
      </wt-form-actions>
    `;
    return html`
      ${this.preview === undefined ? pageBefore : nothing}
      <setup-recovery-copy
        .checkStep=${true}
        .kept=${this.returned}
        .errorMessage=${this.returned ? this.errorMessage : undefined}
        .refusal=${this.refusal}
        .liveSince=${this.liveSince}
        .liveUnknown=${this.liveUnknown}
        .otherKey=${this.otherKey}
        .successorRefused=${this.successorRefused}
        .refusedSourceId=${this.request?.selectedSourceId}
        @recovery-preview=${(
          event: CustomEvent<{ preview?: RecoveryBackupPreview; reviewing: boolean }>,
        ) => {
          event.stopPropagation();
          if (this.preview !== undefined && event.detail.preview === undefined)
            this.returned = false;
          this.preview = event.detail.preview;
          this.reviewing = event.detail.reviewing;
        }}
        @restore-check-confirmed=${(event: CustomEvent<RestoreCheckConfirmedDetail>) => {
          event.stopPropagation();
          this.#confirmed(event.detail);
        }}
        .api=${this.api}
        .boxAddress=${this.boxAddress}
        .file=${this.file}
        .masterKey=${this.masterKey}
        @preview-refusal=${(event: CustomEvent<{ cause?: ApiError; field?: RestoreField }>) => {
          event.stopPropagation();
          this.previewRefusal = event.detail.field;
          this.previewKeyName = refusedKeyName(event.detail.cause);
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
