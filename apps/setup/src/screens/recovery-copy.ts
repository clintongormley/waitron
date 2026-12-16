import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, formMessage, formMessageStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import {
  SetupApi,
  type ApiError,
  type RecoveryBucket,
  type RecoveryBackupPreview,
  type RecoveryRestoreCredentials,
  type DriveFileChoice,
} from "../api/client.js";
import { LocaleChangeController } from "../i18n/locale-controller.js";
import { SetupRecoveryAllocation } from "./recovery-allocation.js";
import { t } from "../i18n/t.js";
import { masterKeyFieldWords, refusedKeyName } from "../i18n/master-key-words.js";
import { fileRefusal, sameDriveFile } from "../api/client.js";
import { restoreFacts, restoreFactsStyles, restoreMore } from "./restore-facts.js";
import "./restore-check.js";

interface StagedCopy {
  eventId: string;
  api: SetupApi;
  id: Promise<string>;
}

/** A refusal of either master key a restore sends: the copy's own, or the one that opens it. */
function refusesKey(cause: unknown): boolean {
  const { code, params } = (cause ?? {}) as Partial<ApiError>;
  return (
    code === "promotion.break_glass_invalid" ||
    params?.field === "nodeRecoverySecret" ||
    params?.field === "masterKey"
  );
}

@customElement("setup-recovery-copy")
export class SetupRecoveryCopy extends LitElement {
  static override styles = [
    baseStyles,
    formMessageStyles,
    restoreFactsStyles,
    css`
      :host {
        display: block;
        margin-block: var(--wt-space-4);
      }
      .selected-copy {
        margin-block-start: var(--wt-space-4);
      }
      .selected-copy + .form-message {
        margin-block-start: var(--wt-space-2);
      }
      dd {
        overflow-wrap: anywhere;
      }
    `,
  ];
  @property() errorMessage?: string;
  @property() refusedField?: string;
  @property({ attribute: false }) api: SetupApi = new SetupApi();
  @property({ attribute: false }) boxAddress?: string;
  /** A new object naming the same file is no change, so it keeps the review and the staged copy. */
  @property({
    attribute: false,
    hasChanged: (value?: DriveFileChoice, old?: DriveFileChoice) => !sameDriveFile(value, old),
  })
  file?: DriveFileChoice;
  @property({ attribute: false }) masterKey = "";
  @property({ attribute: false }) bucket?: RecoveryBucket;
  @property({ attribute: false }) cloudPointId?: string;
  @property({ attribute: false }) selectionId?: string;
  @property({ type: Boolean }) reviewDisabled = false;
  /** The person's answer to the old-box question, given before Review. */
  @property({ type: Boolean }) oldBoxGone = false;
  /** When the old box last wrote to the location, from the refusal `oldBoxGone` answers. */
  @property() answeredLastWriteAt?: string;
  /** Review opens the check page; the host page draws Review backup. */
  @property({ type: Boolean }) checkStep = false;
  /** A refused send came back; the check page keeps its ticks only for the backup it named. */
  @property({ type: Boolean }) kept = false;
  @property({ attribute: false }) refusal?: unknown;
  @property() liveSince?: string;
  @property({ type: Boolean }) liveUnknown = false;
  /** The refused send asked for another master key, naming it if it could. */
  @property({ attribute: false }) otherKey?: { keyName?: string };
  /** The send was refused because the replacement box was not confirmed off. */
  @property({ type: Boolean }) successorRefused = false;
  /** The backup the refused send named: `kept` and the box's answers are about it alone. */
  @property() refusedSourceId?: string;
  @state() private preview?: RecoveryBackupPreview;
  @state() private busy = false;
  /** The copy's current master key, named by a preparation refused with the file's key. */
  @state() private ownKeyName?: string;
  @state() private error?:
    | "key"
    | "namedKey"
    | "environment"
    | "file"
    | "capacity"
    | "interrupted"
    | "unreadable"
    | "manifest"
    | "unsupported"
    | "version"
    | "noMasterKey"
    | "changed"
    | "failed";
  /** The check page opened on a file that changed after the person reviewed it. */
  @state() private fileChanged = false;
  #attempt = 0;
  #previewCurrent?: () => boolean;
  #staged?: StagedCopy;
  /** `pressCurrent` is the check page's: false once the press that sent `request` was cancelled or left. */
  #prepare = async (
    request: Parameters<NonNullable<SetupRecoveryAllocation["prepare"]>>[0],
    pressCurrent: () => boolean = () => true,
  ): Promise<unknown> => {
    const current = this.#currentFor(pressCurrent);
    if (!current()) throw new Error("Selected recovery copy changed");
    if (this.error === "interrupted") this.error = undefined;
    else if (this.error === "file" || this.error === "unreadable") {
      this.error = undefined;
      this.#notifyRefusal();
    }
    try {
      return await this.#stageAndPrepare(request, current);
    } catch (cause) {
      if (current()) {
        this.#endIfSetupConflict(cause);
        if (this.#leavesCheckPage(cause)) throw cause;
        const error = cause as ApiError | undefined;
        const fileRefused = fileRefusal(error);
        if (error?.code === "restore.connection_interrupted") this.error = "interrupted";
        else if (fileRefused !== undefined) {
          this.error = fileRefused;
          this.#notifyRefusal(error);
        }
        // A named refusal without a backup key number asks for the copy's current master key.
        if (this.cloudPointId === undefined && request.nodeRecoverySecret === this.masterKey) {
          const keyName = refusedKeyName(error);
          if (keyName !== undefined && error?.params?.keyNumber === undefined)
            this.ownKeyName = keyName;
          else if (
            error?.code === "promotion.break_glass_invalid" ||
            error?.params?.field === "nodeRecoverySecret"
          )
            this.dispatchEvent(
              new CustomEvent("preview-refusal", {
                detail: { field: "masterKey", cause: error },
                bubbles: true,
                composed: true,
              }),
            );
        }
      }
      throw cause;
    }
  };
  async #stageAndPrepare(
    request: Parameters<NonNullable<SetupRecoveryAllocation["prepare"]>>[0],
    current: () => boolean,
  ): Promise<unknown> {
    if (this.bucket !== undefined || this.cloudPointId !== undefined) {
      const source =
        this.bucket !== undefined
          ? { kind: "bucket" as const, bucket: this.bucket, masterKey: this.masterKey }
          : { kind: "cloud" as const, pointId: this.cloudPointId!, masterKey: this.masterKey };
      const result = await this.api.prepareRecovery(source, request);
      if (!current()) throw new Error("Selected recovery copy changed");
      return result;
    }
    for (let attempt = 0; ; attempt += 1) {
      const staged = this.#stage(request.binding.eventId);
      const stagedId = await staged.id;
      if (!current()) throw new Error("Selected recovery copy changed");
      try {
        const result = await this.api.prepareRecovery({ kind: "staged", stagedId }, request);
        if (!current()) throw new Error("Selected recovery copy changed");
        return result;
      } catch (cause) {
        if ((cause as ApiError | undefined)?.code !== "restore.staged_copy_missing" || attempt > 0)
          throw cause;
        // The box no longer holds the copy; nothing is left there to discard.
        if (this.#staged === staged) this.#staged = undefined;
        if (!current()) throw cause;
      }
    }
  }
  /** True while the reviewed copy is still the one chosen and the press asking is still current. */
  #currentFor(pressCurrent: () => boolean): () => boolean {
    const previewCurrent = this.#previewCurrent;
    return () => previewCurrent?.() === true && pressCurrent();
  }
  async #checkSource(eventId: string, pressCurrent: () => boolean): Promise<void> {
    const current = this.#currentFor(pressCurrent);
    try {
      await this.#checkCopy(eventId, current);
    } catch (cause) {
      if (current() && !this.#leavesCheckPage(cause)) this.#endIfSetupConflict(cause);
      throw cause;
    }
  }
  /**
   * The check page has no file field: a file refused there goes back to the page before, which
   * draws the refusal under its list. A copy that changed is no longer the one on the check page: a
   * file is reviewed again, and any other copy, which Review downloads whole, goes back.
   */
  #leavesCheckPage(cause: unknown): boolean {
    if (!this.checkStep) return false;
    if ((cause as ApiError | undefined)?.code === "restore.copy_changed") {
      if (this.#fileSource) {
        this.#discardStaged();
        void this.#review({ fileChanged: true });
      } else {
        this.back();
        this.error = "changed";
        this.#notifyRefusal(cause as ApiError);
      }
      return true;
    }
    // Cloud's check page asks for no other key.
    if (this.cloudPointId !== undefined && refusesKey(cause)) {
      this.back();
      this.error = "key";
      this.#notifyRefusal(cause as ApiError);
      return true;
    }
    const refused = fileRefusal(cause);
    if (refused === undefined) return false;
    this.back();
    this.error = refused;
    this.#notifyRefusal(cause as ApiError);
    return true;
  }
  async #checkCopy(eventId: string, current: () => boolean): Promise<void> {
    if (this.bucket !== undefined) return;
    if (this.cloudPointId !== undefined) {
      await this.api.checkRecoverySource({
        kind: "cloud",
        pointId: this.cloudPointId,
        masterKey: this.masterKey,
      });
      return;
    }
    const stagedId = await this.#stage(eventId).id;
    if (!current()) throw new Error("Selected recovery copy changed");
    await this.api.checkRecoverySource({ kind: "staged", stagedId });
  }
  /** Reviewing or preparing again meets the same refusal while another setup holds the server. */
  #endIfSetupConflict(cause: unknown): boolean {
    if ((cause as ApiError | undefined)?.code !== "setup.attempt_conflict") return false;
    this.dispatchEvent(new CustomEvent("setup-conflict", { bubbles: true, composed: true }));
    return true;
  }
  #stage(eventId: string): StagedCopy {
    if (this.#staged?.eventId !== eventId) {
      this.#discardStaged();
      const staged: StagedCopy = {
        eventId,
        api: this.api,
        id: this.api
          .stageRecovery(this.file!, this.masterKey, eventId)
          .then(({ stagedId }) => stagedId),
      };
      staged.id.catch(() => {
        if (this.#staged === staged) this.#staged = undefined;
      });
      this.#staged = staged;
    }
    return this.#staged;
  }
  #discardStaged(): void {
    const staged = this.#staged;
    this.#staged = undefined;
    void staged?.id
      .then(
        (stagedId) => staged.api.discardStagedRecovery(stagedId),
        () => {},
      )
      .catch(() => {});
  }

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (
      (["api", "file", "masterKey", "bucket", "cloudPointId", "selectionId"] as const).some((key) =>
        changed.has(key),
      ) ||
      // A new check-page preview can itself retire the answer for the previous copy.
      (!this.checkStep && changed.has("oldBoxGone"))
    ) {
      // With its stick pulled out, a file refused on the check page is dropped by the list the page
      // before draws; the refusal still says why.
      const refused = changed.has("file") && this.file === undefined ? this.error : undefined;
      this.#invalidate();
      if (refused === "file" || refused === "unreadable") {
        this.error = refused;
        this.#notifyRefusal();
      }
    }
  }
  override disconnectedCallback(): void {
    this.#invalidate();
    super.disconnectedCallback();
  }
  #invalidate(): void {
    this.#discardStaged();
    this.#attempt += 1;
    this.preview = undefined;
    this.#previewCurrent = undefined;
    this.ownKeyName = undefined;
    this.fileChanged = false;
    this.#notifyPreview();
    this.error = undefined;
    this.busy = false;
    this.#notifyRefusal();
    this.#notifyReviewNeeded(false);
    this.dispatchEvent(
      new CustomEvent("recovery-invalid", {
        detail: { invalid: false, invalidCount: 0 },
        bubbles: true,
        composed: true,
      }),
    );
  }
  #notifyRefusal(cause?: ApiError): void {
    const field =
      this.error === "key" || this.error === "namedKey"
        ? "masterKey"
        : this.error === "file" || this.error === "unreadable"
          ? "file"
          : cause?.params?.field;
    this.dispatchEvent(
      new CustomEvent("preview-refusal", {
        detail: { field, cause },
        bubbles: true,
        composed: true,
      }),
    );
  }
  /**
   * `needed` is true once Restore asked for details no Review backup on screen answers, and false
   * again when a review answers or the copy it would be for changes.
   */
  #notifyReviewNeeded(needed: boolean): void {
    this.dispatchEvent(
      new CustomEvent("recovery-review-needed", {
        detail: { needed },
        bubbles: true,
        composed: true,
      }),
    );
  }
  #notifyPreview(): void {
    this.dispatchEvent(
      new CustomEvent("recovery-preview", {
        detail: { preview: this.preview, reviewing: this.busy },
        bubbles: true,
        composed: true,
      }),
    );
  }
  get #fileSource(): boolean {
    return this.bucket === undefined && this.cloudPointId === undefined;
  }
  get #changedKey(): "shell.bucket.copy_changed" | "shell.restore.copy_changed" {
    return this.bucket === undefined ? "shell.restore.copy_changed" : "shell.bucket.copy_changed";
  }
  get #canReview(): boolean {
    return this.bucket !== undefined
      ? this.masterKey !== "" &&
          [
            this.bucket.bucket,
            this.bucket.region,
            this.bucket.accessKeyId,
            this.bucket.secretAccessKey,
          ].every((value) => value.trim() !== "")
      : this.cloudPointId !== undefined
        ? this.cloudPointId !== "" && this.masterKey !== ""
        : this.file !== undefined && this.masterKey !== "";
  }

  /**
   * As the Review backup button does. `skipLiveCheck` only keeps the box from refusing this read
   * while the old box still writes; it answers nothing for the restore.
   */
  review({ skipLiveCheck = this.oldBoxGone } = {}): Promise<void> {
    return this.#review({ skipLiveCheck });
  }

  /** Leaves the check page for the page before, which still holds its entries. */
  back(): void {
    this.#invalidate();
  }

  get #refusedBackup(): boolean {
    return this.preview !== undefined && this.preview.sourceId === this.refusedSourceId;
  }

  get #asksOldBox(): boolean {
    return (
      !this.oldBoxGone && this.#refusedBackup && (this.liveSince !== undefined || this.liveUnknown)
    );
  }

  /** Review's refusal not drawn under a field of the host page; "" when there is none. */
  get reviewRefusal(): string {
    return this.preview === undefined ? this.#refusalText() : "";
  }

  async #review({ skipLiveCheck = this.oldBoxGone, fileChanged = false } = {}): Promise<void> {
    if (!this.#canReview || this.busy || this.reviewDisabled) return;
    const file = this.file;
    const bucket = this.bucket;
    const cloudPointId = this.cloudPointId;
    const selectionId = this.selectionId;
    const oldBoxGone = this.oldBoxGone;
    const api = this.api;
    const masterKey = this.masterKey;
    const attempt = ++this.#attempt;
    const current = () =>
      this.isConnected &&
      attempt === this.#attempt &&
      this.api === api &&
      this.bucket === bucket &&
      this.cloudPointId === cloudPointId &&
      this.selectionId === selectionId &&
      (this.checkStep || this.oldBoxGone === oldBoxGone) &&
      sameDriveFile(this.file, file) &&
      this.masterKey === masterKey;
    this.busy = true;
    this.error = undefined;
    this.preview = undefined;
    this.ownKeyName = undefined;
    this.fileChanged = fileChanged;
    this.#notifyPreview();
    this.#notifyRefusal();
    try {
      const preview =
        bucket !== undefined
          ? await api.previewBucketRestore({ bucket, masterKey }, skipLiveCheck)
          : cloudPointId !== undefined
            ? await api.previewCloudRestore(cloudPointId, masterKey)
            : await api.previewRestore(file!, masterKey);
      // The check page says why a backup without a master key cannot be restored.
      if (
        current() &&
        !this.checkStep &&
        preview.fiscalSelection !== undefined &&
        !preview.nodeRecoveryKeyName
      ) {
        this.error = "noMasterKey";
        this.#notifyRefusal();
      } else if (current()) {
        this.preview = preview;
        this.#previewCurrent = current;
        this.#notifyPreview();
        this.#notifyReviewNeeded(false);
      }
    } catch (cause) {
      if (current() && !this.#endIfSetupConflict(cause)) {
        const error = cause as ApiError | undefined;
        const field = error?.params?.field;
        // The backup location page asks its old-box question for these; its red line says why.
        const oldBoxQuestion =
          bucket !== undefined &&
          (error?.code === "restore.stream_source_live" ||
            error?.code === "restore.stream_source_unchecked");
        // File and bucket restores take the copy's own environment; only Cloud refuses one.
        this.error = oldBoxQuestion
          ? undefined
          : error?.code === "restore.manifest_invalid"
            ? error.params?.reason === "unsupported"
              ? "unsupported"
              : "manifest"
            : error?.code === "restore.connection_interrupted"
              ? "interrupted"
              : fileRefusal(error) === "unreadable"
                ? "unreadable"
                : error?.code === "restore.archive_resource_limit"
                  ? "capacity"
                  : this.#fileSource && refusedKeyName(error) !== undefined
                    ? "namedKey"
                    : error?.code === "promotion.break_glass_invalid" || field === "masterKey"
                      ? "key"
                      : cloudPointId !== undefined && error?.code === "restore.environment_mismatch"
                        ? "environment"
                        : error?.code === "backup.artifact_invalid" ||
                            error?.code === "backup.archive_invalid" ||
                            error?.code === "recovery.passphrase_invalid" ||
                            fileRefusal(error) === "file"
                          ? "file"
                          : error?.code === "provisioning.database_ahead" ||
                              error?.code === "restore.schema_too_new"
                            ? "version"
                            : "failed";
        this.#notifyRefusal(error);
      }
    } finally {
      if (current()) {
        this.busy = false;
        if (cloudPointId !== undefined || this.checkStep) this.#notifyPreview();
      }
    }
  }

  /** Null when refused; with no Review backup matching the copy on screen, also announces that one is needed. */
  readCredentials(
    selection: Partial<
      Pick<
        SetupRecoveryCopy,
        "file" | "masterKey" | "bucket" | "cloudPointId" | "selectionId" | "oldBoxGone"
      >
    > = {},
  ): RecoveryRestoreCredentials | null {
    const allocation = this.shadowRoot?.querySelector<SetupRecoveryAllocation>(
      "setup-recovery-allocation",
    );
    if (
      !allocation ||
      !this.#previewCurrent?.() ||
      Object.entries(selection).some(([key, value]) =>
        key === "file"
          ? !sameDriveFile(this.file, value as DriveFileChoice | undefined)
          : this[key as keyof typeof selection] !== value,
      )
    ) {
      this.#notifyReviewNeeded(true);
      return null;
    }
    return allocation.readCredentials();
  }

  #refusalText(): string {
    const errors = {
      manifest: "shell.restore.manifest_invalid",
      unsupported: "shell.restore.manifest_unsupported",
      key: "restore.check.master_key",
      environment: "shell.cloud.environment_mismatch",
      file: "restore.preview_file_error",
      failed: "shell.provision.failed",
      noMasterKey: "restore.preview_no_master_key",
      changed: this.#changedKey,
      capacity: "shell.restore.archive_resource_limit",
      interrupted: "shell.restore.connection_interrupted",
      unreadable: "shell.restore.drive_file_unreadable",
      version:
        this.bucket !== undefined
          ? "shell.bucket.other_version"
          : this.cloudPointId !== undefined
            ? "shell.cloud.other_version"
            : "shell.restore.other_version",
    } as const;
    // The host page draws these under the master key field or the file row.
    return this.error === undefined ||
      this.error === "namedKey" ||
      this.error === "key" ||
      (this.error === "file" && this.#fileSource)
      ? ""
      : t(errors[this.error]);
  }

  override render() {
    const preview = this.preview;
    const refusal = this.#refusalText();
    const kept = this.kept && this.#refusedBackup;
    const otherKey = kept ? this.otherKey : undefined;
    const changed = this.fileChanged || (this.kept && !kept);
    const { liveSince } = this;
    if (this.checkStep)
      return preview === undefined
        ? nothing
        : html`<setup-restore-check
            .preview=${preview}
            source=${this.#fileSource ? "file" : this.bucket !== undefined ? "location" : "cloud"}
            .masterKey=${this.masterKey}
            .prepare=${this.#prepare}
            .checkSource=${(eventId: string, pressCurrent: () => boolean) =>
              this.#checkSource(eventId, pressCurrent)}
            .boxAddress=${this.boxAddress}
            .kept=${kept}
            .otherKey=${otherKey}
            .successorRefused=${kept && this.successorRefused}
            .errorMessage=${
              changed ? t(this.#changedKey) : otherKey === undefined ? this.errorMessage : undefined
            }
            .refusal=${this.refusal}
            .lastWriteAt=${
              this.oldBoxGone
                ? this.answeredLastWriteAt
                : this.#refusedBackup
                  ? liveSince
                  : undefined
            }
            .liveSince=${this.#asksOldBox ? liveSince : undefined}
            .liveUnknown=${this.#asksOldBox && this.liveUnknown}
            @restore-check-back=${(event: Event) => {
              event.stopPropagation();
              this.back();
            }}
          ></setup-restore-check>`;
    // A review on screen means Review succeeded, so a refusal then came from preparing the restore.
    return html`${formMessage(preview === undefined ? refusal : "")}
      <wt-button
        data-test="preview"
        variant="secondary"
        ?disabled=${!this.#canReview || this.busy || this.reviewDisabled}
        ?loading=${this.busy}
        @click=${() => void this.#review()}
        >${t("restore.preview_action")}</wt-button
      >${
        preview === undefined
          ? nothing
          : html` <div class="selected-copy" data-test="selected-copy">
                ${restoreFacts(preview, {
                  // Without the location's last write, its date can be older than the last sale.
                  lossLine: this.bucket === undefined || Boolean(preview.locationWrittenAt),
                })}
                ${restoreMore(preview, null)}
                <setup-recovery-allocation
                  @recovery-edit-details=${(event: Event) => {
                    event.stopPropagation();
                    this.#invalidate();
                  }}
                  .preview=${preview}
                  .masterKey=${this.masterKey}
                  .prepare=${this.#prepare}
                  .boxAddress=${this.boxAddress}
                  .errorMessage=${
                    this.ownKeyName === undefined
                      ? this.errorMessage
                      : masterKeyFieldWords().wrongKey(this.ownKeyName)
                  }
                  .refusedField=${this.ownKeyName === undefined ? this.refusedField : "nodeRecoverySecret"}
                ></setup-recovery-allocation>
              </div>
              ${formMessage(refusal)}`
      }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "setup-recovery-copy": SetupRecoveryCopy;
  }
}
