import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import { shortNodeId } from "@waitron/shared";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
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
import { sameDriveFile } from "../api/client.js";

/**
 * The environment a refused Review names for its copy, when the form asked for the other one. The
 * server restores a copy only into its own environment (`restore-gate.ts`), so no other value can
 * pass.
 */
export function copyEnvironmentFrom(
  cause: ApiError | undefined,
  asked: "production" | "preproduction",
): "production" | "preproduction" | undefined {
  const backup = cause?.code === "restore.environment_mismatch" ? cause.params?.backup : undefined;
  return (backup === "production" || backup === "preproduction") && backup !== asked
    ? backup
    : undefined;
}

interface StagedCopy {
  eventId: string;
  api: SetupApi;
  id: Promise<string>;
}

@customElement("setup-recovery-copy")
export class SetupRecoveryCopy extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        margin-block: var(--wt-space-4);
      }
      section {
        border: var(--wt-field-line-width) solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        padding: var(--wt-space-4);
      }
      dl {
        display: grid;
        gap: var(--wt-space-2);
      }
      dt {
        color: var(--wt-color-text-muted);
      }
      dd {
        margin: 0;
        overflow-wrap: anywhere;
      }
      p {
        overflow-wrap: anywhere;
      }
      h2 {
        font-size: var(--wt-font-size-lg);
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
  @property() environment: "production" | "preproduction" = "production";
  @property({ attribute: false }) bucket?: RecoveryBucket;
  @property({ attribute: false }) cloudPointId?: string;
  @property({ attribute: false }) selectionId?: string;
  @property({ type: Boolean }) reviewDisabled = false;
  @property({ type: Boolean }) oldBoxGone = false;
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
    | "failed";
  #attempt = 0;
  #previewCurrent?: () => boolean;
  #staged?: StagedCopy;
  #prepare: NonNullable<SetupRecoveryAllocation["prepare"]> = async (request) => {
    const current = this.#previewCurrent;
    if (!current?.()) throw new Error("Selected recovery copy changed");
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
        const error = cause as ApiError | undefined;
        if (error?.code === "restore.upload_interrupted") this.error = "interrupted";
        else if (
          error?.code === "restore.drive_file_unreadable" ||
          error?.params?.field === "file"
        ) {
          this.error = error.code === "restore.drive_file_unreadable" ? "unreadable" : "file";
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
          ? {
              kind: "bucket" as const,
              bucket: this.bucket,
              masterKey: this.masterKey,
              environment: this.environment,
            }
          : { kind: "cloud" as const, pointId: this.cloudPointId! };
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
      }
    }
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
          .stageRecovery(this.file!, this.masterKey, this.environment, eventId)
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
      (
        [
          "api",
          "file",
          "masterKey",
          "environment",
          "bucket",
          "cloudPointId",
          "selectionId",
          "oldBoxGone",
        ] as const
      ).some((key) => changed.has(key))
    )
      this.#invalidate();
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
    this.#notifyPreview();
    this.error = undefined;
    this.busy = false;
    this.#notifyRefusal();
    this.#notifyReviewNeeded(false);
    this.dispatchEvent(
      new CustomEvent("recovery-invalid", {
        detail: { invalid: false },
        bubbles: true,
        composed: true,
      }),
    );
  }
  #notifyRefusal(cause?: ApiError): void {
    const field =
      this.error === "key" || this.error === "namedKey"
        ? "masterKey"
        : this.error === "environment"
          ? "environment"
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
        ? this.cloudPointId !== ""
        : this.file !== undefined && this.masterKey !== "";
  }

  /** As the Review backup button does. */
  review(): Promise<void> {
    return this.#review();
  }

  async #review(): Promise<void> {
    if (!this.#canReview || this.busy || this.reviewDisabled) return;
    const file = this.file;
    const bucket = this.bucket;
    const cloudPointId = this.cloudPointId;
    const selectionId = this.selectionId;
    const oldBoxGone = this.oldBoxGone;
    const api = this.api;
    const masterKey = this.masterKey;
    const environment = this.environment;
    const attempt = ++this.#attempt;
    const current = () =>
      this.isConnected &&
      attempt === this.#attempt &&
      this.api === api &&
      this.bucket === bucket &&
      this.cloudPointId === cloudPointId &&
      this.selectionId === selectionId &&
      this.oldBoxGone === oldBoxGone &&
      sameDriveFile(this.file, file) &&
      this.masterKey === masterKey &&
      this.environment === environment;
    this.busy = true;
    this.error = undefined;
    this.preview = undefined;
    this.ownKeyName = undefined;
    this.#notifyPreview();
    this.#notifyRefusal();
    try {
      const preview =
        bucket !== undefined
          ? await api.previewBucketRestore({ bucket, masterKey, environment }, oldBoxGone)
          : cloudPointId !== undefined
            ? await api.previewCloudRestore(cloudPointId)
            : await api.previewRestore(file!, masterKey, environment);
      if (current() && preview.fiscalSelection !== undefined && !preview.nodeRecoveryKeyName) {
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
        this.error =
          error?.code === "restore.manifest_invalid"
            ? error.params?.reason === "unsupported"
              ? "unsupported"
              : "manifest"
            : error?.code === "restore.upload_interrupted"
              ? "interrupted"
              : error?.code === "restore.drive_file_unreadable"
                ? "unreadable"
                : error?.code === "restore.archive_resource_limit"
                  ? "capacity"
                  : this.#fileSource && refusedKeyName(error) !== undefined
                    ? "namedKey"
                    : error?.code === "promotion.break_glass_invalid" || field === "masterKey"
                      ? "key"
                      : error?.code === "restore.environment_mismatch" || field === "environment"
                        ? "environment"
                        : error?.code === "backup.artifact_invalid" ||
                            error?.code === "backup.archive_invalid" ||
                            error?.code === "recovery.passphrase_invalid" ||
                            field === "artifact" ||
                            field === "file"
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
        if (cloudPointId !== undefined) this.#notifyPreview();
      }
    }
  }

  /** Null when refused; with no Review backup matching the copy on screen, also announces that one is needed. */
  readCredentials(
    selection: Partial<
      Pick<
        SetupRecoveryCopy,
        | "file"
        | "masterKey"
        | "environment"
        | "bucket"
        | "cloudPointId"
        | "selectionId"
        | "oldBoxGone"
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

  override render() {
    const preview = this.preview;
    const errors = {
      manifest: "shell.restore.manifest_invalid",
      unsupported: "shell.restore.manifest_unsupported",
      key: "restore.check.master_key",
      environment: "restore.preview_environment_error",
      file: "restore.preview_file_error",
      failed: "restore.preview_failed",
      noMasterKey: "restore.preview_no_master_key",
      capacity: "shell.restore.archive_resource_limit",
      interrupted: "shell.restore.upload_interrupted",
      unreadable: "shell.restore.drive_file_unreadable",
      version:
        this.bucket !== undefined
          ? "shell.bucket.other_version"
          : this.cloudPointId !== undefined
            ? "shell.cloud.other_version"
            : "shell.restore.other_version",
    } as const;
    return html` ${
        preview === undefined
          ? nothing
          : html` <section aria-label=${t("restore.preview_heading")} data-test="selected-copy">
              <h2>${t("restore.preview_heading")}</h2>
              <dl>
                <dt>${t("restore.preview_source")}</dt>
                <dd>${preview.sourceId}</dd>
                <dt>${t("restore.preview_business")}</dt>
                <dd>${preview.taxpayer.legalName} (${preview.taxpayer.taxId})</dd>
                <dt>${t("restore.preview_venue")}</dt>
                <dd>${preview.venueName}</dd>
                <dt>${t("restore.preview_date")}</dt>
                <dd><time datetime=${preview.createdAt}>${preview.createdAt}</time></dd>
                <dt>${t("restore.preview_node")}</dt>
                <dd>${shortNodeId(preview.nodeId)}</dd>
                ${
                  preview.nodeRecoveryKeyName
                    ? html`<dt>${t("restore.preview_node_key")}</dt>
                        <dd>${preview.nodeRecoveryKeyName}</dd>`
                    : nothing
                }
              </dl>
              ${
                preview.fiscalSelection === undefined
                  ? nothing
                  : html`<p>${t("restore.preview_older_key")}</p>
                      <p>${t("restore.preview_keep_keys")}</p>`
              }
              <setup-recovery-allocation
                @recovery-edit-details=${(event: Event) => {
                  event.stopPropagation();
                  this.#invalidate();
                }}
                .preview=${preview}
                .masterKey=${this.cloudPointId === undefined ? this.masterKey : undefined}
                .prepare=${this.#prepare}
                .boxAddress=${this.boxAddress}
                .errorMessage=${
                  this.ownKeyName === undefined
                    ? this.errorMessage
                    : masterKeyFieldWords().wrongKey(this.ownKeyName)
                }
                .refusedField=${this.ownKeyName === undefined ? this.refusedField : "nodeRecoverySecret"}
              ></setup-recovery-allocation>
            </section>`
      }
      <wt-form-actions
        .error=${this.error === undefined || this.error === "namedKey" ? "" : t(errors[this.error])}
      >
        <wt-button
          data-test="preview"
          variant=${this.#canReview ? "primary" : "secondary"}
          ?disabled=${!this.#canReview || this.busy || this.reviewDisabled}
          ?loading=${this.busy}
          @click=${() => void this.#review()}
          >${t("restore.preview_action")}</wt-button
        >
      </wt-form-actions>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "setup-recovery-copy": SetupRecoveryCopy;
  }
}
