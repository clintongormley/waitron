import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import {
  SetupApi,
  type ApiError,
  type RecoveryBucket,
  type RecoveryBackupPreview,
  type RecoveryPreparationRequest,
  type BackupFileChoice,
} from "../api/client.js";
import { LocaleChangeController } from "../i18n/locale-controller.js";
import { t } from "../i18n/t.js";
import { refusedKeyName } from "../i18n/master-key-words.js";
import { fileRefusal, sameBackupFile } from "../api/client.js";
import type { StorageSelection } from "../events.js";
import {
  checkThenRetry,
  isRecoveryTransportError,
  recoveryTransportWords,
} from "../restore-refusal.js";
import "./restore-check.js";

interface StorageDownload {
  bucket: RecoveryBucket;
  selected: { prefix: string; key: string };
  progress: (bytes: number, total: number) => void;
}

interface StagedCopy {
  eventId?: string;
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
    css`
      :host {
        display: block;
      }
    `,
  ];
  @property({ attribute: false }) storageLocation?: RecoveryBucket;
  @property({ attribute: false }) retained?: StorageSelection["retained"];
  handedOff?: StorageSelection["retained"];
  @property() errorMessage?: string;
  @property({ attribute: false }) api: SetupApi = new SetupApi();
  @property({ attribute: false }) boxAddress?: string;
  /** A new object naming the same file is no change, so it keeps the review and the staged copy. */
  @property({
    attribute: false,
    hasChanged: (value?: BackupFileChoice, old?: BackupFileChoice) => !sameBackupFile(value, old),
  })
  file?: BackupFileChoice;
  @property({ attribute: false }) masterKey = "";
  @property({ attribute: false }) bucket?: RecoveryBucket;
  @property({ type: Boolean }) savedSecret = false;
  @property({ attribute: false }) cloudPointId?: string;
  @property({ attribute: false }) newerCloudCopyAt?: string;
  @property({ attribute: false }) selectionId?: string;
  @property({ type: Boolean }) reviewDisabled = false;
  @property() retryFor?: string;
  /** Main chosen during recovery, with null for an unnamed replacement. */
  @property({ attribute: false }) mainFor?: string | null;
  /** The person's answer to the old-box question, given before Review. */
  @property({ type: Boolean }) oldBoxGone = false;
  /** When the old box last wrote to the location, from the refusal `oldBoxGone` answers. */
  @property() answeredLastWriteAt?: string;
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
  @state() private error?:
    | "key"
    | "namedKey"
    | "environment"
    | "file"
    | "capacity"
    | "recent"
    | "space"
    | keyof typeof recoveryTransportWords
    | "interrupted"
    | "unreadable"
    | "manifest"
    | "unsupported"
    | "version"
    | "changed"
    | "noCopy"
    | "failed";
  /** The check page opened on a file that changed after the person reviewed it. */
  @state() private fileChanged = false;
  #attempt = 0;
  #previewCurrent?: () => boolean;
  #staged?: StagedCopy;
  #transfer?: AbortController;
  #reviewedDownload?: StorageDownload;
  #downloaded?: { downloaded: string };
  get downloading() {
    return this.#transfer !== undefined;
  }
  get downloadedFile() {
    return this.preview ? this.#downloaded : undefined;
  }
  get #chosenFile() {
    return this.#downloaded ?? this.file;
  }
  /** `pressCurrent` is the check page's: false once the press that sent `request` was cancelled or left. */
  #prepare = async (
    request: RecoveryPreparationRequest,
    pressCurrent: () => boolean,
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
        if (this.cloudPointId === undefined && request.nodeRecoverySecret === this.masterKey) {
          const keyName = refusedKeyName(error);
          if (
            (keyName === undefined || error?.params?.keyNumber !== undefined) &&
            (error?.code === "promotion.break_glass_invalid" ||
              error?.params?.field === "nodeRecoverySecret")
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
    request: RecoveryPreparationRequest,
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
   * local file is reviewed again, and any other copy goes back.
   */
  #leavesCheckPage(cause: unknown): boolean {
    if ((cause as ApiError | undefined)?.code === "restore.copy_changed") {
      if (this.#reviewedDownload) {
        const download = this.#reviewedDownload;
        this.#invalidate();
        void this.#review({ download });
      } else if (this.#fileSource && !this.#downloaded) {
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
      // Staging transfers the encrypted download to the new slot. Keep it until that succeeds.
      const previous =
        this.#chosenFile && "downloaded" in this.#chosenFile ? this.#staged : undefined;
      if (!previous) this.#discardStaged();
      const staged: StagedCopy = {
        eventId,
        api: this.api,
        id: this.api
          .stageRecovery(this.#chosenFile!, this.masterKey, eventId)
          .then(({ stagedId }) => stagedId),
      };
      staged.id.catch(() => {
        if (this.#staged === staged) this.#staged = previous;
        else if (previous) this.#discard(previous);
      });
      this.#staged = staged;
    }
    return this.#staged;
  }
  #discardStaged(): void {
    const staged = this.#staged;
    this.#staged = undefined;
    if (staged) this.#discard(staged);
  }
  #discard(staged: StagedCopy): void {
    void staged.id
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
    const changedSource = (
      ["api", "file", "bucket", "cloudPointId", "selectionId", "storageLocation"] as const
    ).some((key) => changed.has(key));
    if (changedSource || changed.has("masterKey") || changed.has("retained")) {
      // With its stick pulled out, a file refused on the check page is dropped by the list the page
      // before draws; the refusal still says why.
      const refused = changed.has("file") && this.file === undefined ? this.error : undefined;
      this.#invalidate(!changedSource && !changed.has("retained"));
      if (changed.has("retained") && this.retained) {
        this.#downloaded = { downloaded: this.retained.downloaded };
        this.#staged = { api: this.api, id: this.retained.stagedId };
      }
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
  #invalidate(keepDownload = false): void {
    this.#transfer?.abort();
    this.#transfer = undefined;
    if (!keepDownload || !this.#downloaded) {
      this.#downloaded = undefined;
      this.#discardStaged();
    }
    this.#attempt += 1;
    this.preview = undefined;
    this.#previewCurrent = undefined;
    this.#reviewedDownload = undefined;
    this.fileChanged = false;
    this.#notifyPreview();
    this.error = undefined;
    this.busy = false;
    this.#notifyRefusal();
  }
  #notifyRefusal(cause?: ApiError): void {
    if (
      this.#downloaded &&
      (cause?.code === "restore.copy_changed" ||
        cause?.code === "backup.artifact_invalid" ||
        cause?.code === "backup.archive_invalid" ||
        fileRefusal(cause))
    ) {
      this.#downloaded = undefined;
      this.#discardStaged();
    }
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
  get #changedKey(): "shell.remote.copy_changed" | "shell.restore.copy_changed" {
    return this.#fileSource ? "shell.restore.copy_changed" : "shell.remote.copy_changed";
  }
  get #canReview(): boolean {
    return this.bucket !== undefined
      ? this.masterKey !== "" &&
          [
            this.bucket.bucket,
            this.bucket.region,
            this.bucket.accessKeyId,
            ...(this.savedSecret ? [] : [this.bucket.secretAccessKey]),
          ].every((value) => value.trim() !== "")
      : this.cloudPointId !== undefined
        ? this.cloudPointId !== "" && this.masterKey !== ""
        : this.file !== undefined && this.masterKey !== "";
  }

  review(options: { download?: StorageDownload } = {}): Promise<void> {
    return this.#review(options);
  }

  /** Leaves the check page for the page before, which still holds its entries. */
  back(): void {
    this.#invalidate(true);
  }

  get #refusedBackup(): boolean {
    return this.preview !== undefined && this.preview.sourceId === this.refusedSourceId;
  }

  get #asksOldBox(): boolean {
    return this.#refusedBackup && (this.liveSince !== undefined || this.liveUnknown);
  }

  /** Review's refusal not drawn under a field of the host page; "" when there is none. */
  get reviewRefusal(): string {
    return this.preview === undefined ? this.#refusalText() : "";
  }

  async #review({
    fileChanged = false,
    download,
  }: {
    fileChanged?: boolean;
    download?: StorageDownload;
  }): Promise<void> {
    if (this.busy || this.reviewDisabled) return;
    if (download ? !this.#fileSource || !this.masterKey || this.file : !this.#canReview) return;
    const file = this.file;
    const bucket = this.bucket;
    const cloudPointId = this.cloudPointId;
    const selectionId = this.selectionId;
    const api = this.api;
    const masterKey = this.masterKey;
    if (file && "downloaded" in file)
      this.#staged ??= { api, id: Promise.resolve(file.downloaded) };
    const attempt = ++this.#attempt;
    const current = () =>
      this.isConnected &&
      attempt === this.#attempt &&
      this.api === api &&
      this.bucket === bucket &&
      this.cloudPointId === cloudPointId &&
      this.selectionId === selectionId &&
      sameBackupFile(this.file, file) &&
      this.masterKey === masterKey;
    this.busy = true;
    this.error = undefined;
    this.preview = undefined;
    const reused = download && this.#downloaded;
    this.fileChanged = fileChanged;
    this.#notifyPreview();
    this.#notifyRefusal();
    try {
      if (download && !this.#downloaded) {
        const transfer = new AbortController();
        this.#transfer = transfer;
        this.#notifyPreview();
        const result = await api.downloadStorageBackup(
          download.bucket,
          download.selected,
          transfer.signal,
          (bytes, total) => {
            if (current()) download.progress(bytes, total);
          },
        );
        const staged = { api, id: Promise.resolve(result.downloaded) };
        if (!current()) return this.#discard(staged);
        this.#downloaded = result;
        this.#staged = staged;
        this.#transfer = undefined;
        this.#notifyPreview();
      }
      const preview =
        bucket !== undefined
          ? await checkThenRetry(
              (gone) => api.previewBucketRestore({ bucket, masterKey }, gone),
              current,
              this.oldBoxGone || this.mainFor !== undefined,
              this.oldBoxGone ? this.answeredLastWriteAt : undefined,
            )
          : cloudPointId !== undefined
            ? await api.previewCloudRestore(cloudPointId, masterKey)
            : await api.previewRestore(this.#chosenFile!, masterKey);
      if (current()) {
        this.#reviewedDownload = download;
        this.preview = preview;
        this.#previewCurrent = current;
        this.#notifyPreview();
      }
    } catch (cause) {
      if (current() && !this.#endIfSetupConflict(cause)) {
        const error = cause as ApiError | undefined;
        if (reused && error?.code === "restore.copy_changed") {
          // Expiry says nothing about the remote file. A fresh download checks the same choice.
          this.#invalidate();
          return this.#review({ download });
        }
        const field = error?.params?.field;
        const oldBoxQuestion =
          bucket !== undefined &&
          (error?.code === "restore.stream_source_live" ||
            error?.code === "restore.stream_source_unchecked");
        // File and bucket restores take the copy's own environment; only Cloud refuses one.
        if (isRecoveryTransportError(error?.code)) this.error = error.code;
        else if (cloudPointId && error?.code === "restore.stream_source_live")
          this.error = "recent";
        else if (cloudPointId && error?.code === "restore.stream_disk_full") this.error = "space";
        else
          this.error = oldBoxQuestion
            ? undefined
            : error?.code === "restore.copy_changed" && this.#fileSource
              ? "changed"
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
                          : cloudPointId !== undefined &&
                              error?.code === "restore.environment_mismatch"
                            ? "environment"
                            : error?.code === "backup.artifact_invalid" ||
                                error?.code === "backup.archive_invalid" ||
                                error?.code === "recovery.passphrase_invalid" ||
                                fileRefusal(error) === "file"
                              ? "file"
                              : error?.code === "provisioning.database_ahead" ||
                                  error?.code === "restore.schema_too_new"
                                ? "version"
                                : error?.code === "restore.stream_pointer_missing"
                                  ? "noCopy"
                                  : "failed";
        this.#notifyRefusal(error);
      }
    } finally {
      if (current()) {
        this.#transfer = undefined;
        this.busy = false;
        this.#notifyPreview();
      }
    }
  }

  #refusalText(): string {
    const errors = {
      ...recoveryTransportWords,
      manifest: "shell.restore.manifest_invalid",
      unsupported: "shell.restore.manifest_unsupported",
      key: "restore.check.master_key",
      environment: "shell.cloud.environment_mismatch",
      file: "restore.preview_file_error",
      failed: "shell.provision.failed",
      changed: this.#changedKey,
      noCopy: "shell.bucket.pointer_missing",
      capacity: "shell.restore.archive_resource_limit",
      recent: "cloud_restore.recent",
      space: "shell.restore.space",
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
      ((this.error === "file" || this.error === "changed") &&
        this.#fileSource &&
        this.selectionId === undefined)
      ? ""
      : t(errors[this.error]);
  }

  override render() {
    const preview = this.preview;
    const kept = this.kept && this.#refusedBackup;
    const otherKey = kept ? this.otherKey : undefined;
    const changed = this.fileChanged || (this.kept && !kept);
    const { liveSince, mainFor = this.oldBoxGone ? null : undefined } = this;
    return preview === undefined
      ? nothing
      : html`<setup-restore-check
          .preview=${preview}
          .newerCloudCopyAt=${this.newerCloudCopyAt}
          .copyChanged=${changed}
          .mainFor=${kept && this.retryFor !== undefined ? this.retryFor : mainFor}
          .fromStorage=${!!this.#downloaded}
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
            this.oldBoxGone ? this.answeredLastWriteAt : this.#refusedBackup ? liveSince : undefined
          }
          .liveSince=${this.#asksOldBox ? liveSince : undefined}
          .liveUnknown=${this.#asksOldBox && this.liveUnknown}
          @restore-check-confirmed=${() => {
            // The final restore still needs the encrypted file when this page disconnects.
            if (this.#downloaded && this.#staged)
              this.handedOff = { ...this.#downloaded, stagedId: this.#staged.id };
            if (this.#chosenFile && "downloaded" in this.#chosenFile) this.#staged = undefined;
          }}
          @restore-check-back=${() => this.back()}
        ></setup-restore-check>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "setup-recovery-copy": SetupRecoveryCopy;
  }
}
