import "../widgets/drive-backups.js";
import { formatBytes } from "@waitron/shared";
import type { StringKey } from "../i18n/strings.js";
import type { StorageBackup } from "../api/restore-storage.js";
import { LitElement, type PropertyValues, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  EMPTY_REQUIRED,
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
import "@waitron/ui/src/components/wt-button.js";

import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-master-key-input.js";
import { MAX_PACK_PDF } from "@waitron/recovery-pack/src/pack-file.js";
import { loadRecoveryPackReader } from "@waitron/recovery-pack/src/load-pack-reader.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { actionsStyles, errorStyles, fieldStyles } from "../form-styles.js";
import {
  type KeptBucketRestoreRequest,
  dispatchBucketRestoreRequested,
  dispatchRestoreRequested,
  dispatchSetupGoto,
} from "../events.js";
import {
  SetupApi,
  type ApiError,
  type BucketCopy,
  type RecoveryBackupPreview,
  type RecoveryBucket,
} from "../api/client.js";
import type { RecoveryEntryField } from "./recovery-entry.js";
import "./recovery-copy.js";
import type { RestoreCheckConfirmedDetail } from "./restore-check.js";
import { RestoreReturn } from "./restore-return.js";
import {
  changedWrite,
  isRecoveryTransportError,
  recoveryTransportWords,
  oldBoxLiveAnswer,
  stillRunning,
  type OldBoxLive,
} from "../restore-refusal.js";
import { currentLocale, format, invalidFieldsMessage, passwordVisibility, t } from "../i18n/t.js";
import { masterKeyFieldWords, refusedKeyName } from "../i18n/master-key-words.js";
import { LocaleChangeController } from "../i18n/locale-controller.js";
import { SetupRecovery, mainOrSpare } from "./setup-recovery.js";

const initialBucket = {
  endpoint: "",
  bucket: "",
  region: "",
  prefix: "",
  accessKeyId: "",
  secretAccessKey: "",
};
const bucketFields = [
  "endpoint",
  "bucket",
  "region",
  "prefix",
  "accessKeyId",
  "secretAccessKey",
] as const;
function sameBucket(a: RecoveryBucket, b: RecoveryBucket): boolean {
  return bucketFields.every((field) => (a[field] ?? "") === (b[field] ?? ""));
}

const requiredBucketFields = ["bucket", "region", "accessKeyId", "secretAccessKey"] as const;
export type BucketLocationField = (typeof bucketFields)[number];
export type BucketField = BucketLocationField | "masterKey" | "oldBoxGone" | RecoveryEntryField;

@customElement("setup-restore-bucket-screen")
export class SetupRestoreBucketScreen extends LitElement {
  static override styles = [
    baseStyles,
    fieldStyles,
    errorStyles,
    pageTitleStyles,
    SetupRecovery.styles,
    actionsStyles,
    css`
      :host {
        display: block;
      }
    `,
  ];

  @property({ attribute: false }) api: SetupApi = new SetupApi();
  @property({ attribute: false }) boxAddress?: string;
  @property() errorMessage?: string;
  /** A new value means a new refusal: it shows `errorMessage` again after the person pressed it away. A language change rewords `errorMessage` without changing this. */
  @property({ attribute: false }) refusal?: unknown;
  /** The field `errorMessage` is about. */
  @property() invalidField?: BucketField;
  /** When the old box last wrote to the location, from the send's refusal. */
  @property() liveSince?: string;
  /** Whether the old box still writes could not be checked at the send. */
  @property({ type: Boolean }) liveUnknown = false;
  /** What Review was refused for, when `request.oldBoxGone` answered it on this page. */
  @property({ attribute: false }) answered?: OldBoxLive;
  @property({ attribute: false }) mainFor?: string | null;
  /** The refused send asked for another master key, naming it if it could. */
  @property({ attribute: false }) otherKey?: { keyName?: string };
  /** The send was refused because the replacement box was not confirmed off. */
  @property({ type: Boolean }) successorRefused = false;
  /** The entries the shell hands this page: a refused request's, or, with no `selectedSourceId`,
   * ones not yet sent, which it reviews at once. */
  @property({ attribute: false }) request?: KeptBucketRestoreRequest;
  /** The backup file's page filled this one in, and Back returns there. */
  @property({ attribute: false }) fromFile?: BucketCopy;
  @property({ attribute: false }) savedBucket?: Omit<RecoveryBucket, "secretAccessKey">;
  @state() private bucket: RecoveryBucket = initialBucket;
  @state() private results?: Awaited<ReturnType<SetupApi["findStorageBackups"]>>;
  @state() private search?: AbortController;
  @state() private progress?: { done: number; size: number };
  @state() private searchError?: StringKey;
  private reviewBucket?: RecoveryBucket;

  #previous?: typeof this.results;

  #showLive(bucket: RecoveryBucket, takenAt: string | null) {
    const selected = { kind: "live" as const, prefix: bucket.prefix ?? "", nodeId: "", takenAt };
    this.results = { backups: [selected], selected, incomplete: false };
    this.reviewBucket = bucket;
  }

  #returnToFiles() {
    if (!this.#previous) return false;
    this.results = this.#previous;
    this.#previous = undefined;
    this.#choose(this.results.selected);
    return true;
  }

  #choose(selected?: StorageBackup) {
    this.results = { ...this.results!, selected };
    this.reviewBucket =
      selected?.kind === "live" ? { ...this.bucket, prefix: selected.prefix } : undefined;
    this.#setQuestion();
    this.previewField = undefined;
    this.previewKeyName = undefined;
    this.#return.edited();
  }

  async #find(refresh = false) {
    this.feedback.press("refusal");
    if (requiredBucketFields.some((field) => this.#missing(field))) {
      await this.feedback.focus(this.shadowRoot!);
      return;
    }
    const search = (this.search = new AbortController());
    this.searchError = refresh ? "restore_bucket.gone" : undefined;
    this.previewField = undefined;
    this.folderRequired = false;
    try {
      const result = await this.api.findStorageBackups(this.bucket, search.signal);
      if (search.signal.aborted) return;
      if (!result.backups.length) {
        this.results = undefined;
        if (!refresh) this.searchError = "restore_bucket.empty";
        return;
      }
      this.feedback.attempted = false;
      this.results = result;
      this.#choose(result.selected);
      if (!refresh && this.masterKey) {
        await this.updateComplete;
        this.#return.fillKey();
      }
    } catch (error) {
      if (search.signal.aborted) return;
      if ((error as ApiError)?.code === "restore.stream_folder_required")
        this.folderRequired = true;
      else {
        const cause = error as ApiError;
        this.previewField = bucketFields.find((field) => field === cause?.params?.field);
        if (isRecoveryTransportError(cause?.code))
          this.searchError = recoveryTransportWords[cause.code];
        else if (!this.previewField)
          this.searchError =
            cause?.code === "backup.stream_request_failed"
              ? "shell.bucket.request_failed"
              : "restore.drive.list_failed";
      }
    } finally {
      if (this.search === search) this.search = undefined;
    }
  }

  @state() private masterKey = "";
  /** What Review was refused for: this page asks its question while set. */
  @state() private asked?: OldBoxLive;
  @state() private oldBoxGone = false;
  @state() private checkingMain = false;
  #answeredSourceId?: string;
  #writeChanged = false;

  #setQuestion(question?: OldBoxLive): void {
    this.#writeChanged = !!changedWrite(this.asked?.liveSince, question?.liveSince);
    this.asked = question;
    this.oldBoxGone = false;
    this.#answeredSourceId = undefined;
  }

  @state() private previewField?: BucketLocationField | "masterKey";
  @state() private previewKeyName?: string | null;
  @state() private folderRequired = false;
  private readonly feedback = new FormFeedback(this);
  readonly #return = new RestoreReturn(this, {
    masterKey: () => this.masterKey,
    openedWith: () => this.#baseline?.masterKey,
    review: () => this.#reviewSelected(),
  });
  #baseline?: BucketCopy;
  #scope?: DraftScope<BucketCopy>;

  #form(): BucketCopy {
    return { bucket: this.bucket, masterKey: this.masterKey };
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#registerScope();
  }

  override disconnectedCallback(): void {
    this.search?.abort();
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
      equal: (a, b) => sameBucket(a.bucket, b.bucket) && a.masterKey === b.masterKey,
      restore: (form) => {
        this.bucket = form.bucket;
        this.masterKey = form.masterKey;
        this.shadowRoot
          ?.querySelector<WtMasterKeyInput>("wt-master-key-input")
          ?.fill(this.masterKey, { openedWith: true });
        this.#setQuestion();
        this.feedback.attempted = false;
        this.folderRequired = false;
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
    if (changed.has("savedBucket") && this.savedBucket && !this.request)
      this.bucket = { ...this.savedBucket, secretAccessKey: "" };
    this.#baseline ??= this.fromFile
      ? { bucket: this.fromFile.bucket, masterKey: this.fromFile.masterKey }
      : this.#form();
    if (changed.has("refusal")) this.feedback.newRefusal("refusal");
    if (changed.has("invalidField")) this.feedback.newRefusal("field");
    if (changed.has("request") && this.request !== undefined) {
      const { storage } = this.request;
      this.bucket = storage?.bucket ?? this.request.bucket;
      this.masterKey = this.request.masterKey;
      if (
        storage &&
        (!bucketFields.some((field) => field === this.invalidField) || storage.previous)
      ) {
        this.results = storage.results;
        this.#previous = storage.previous;
        this.reviewBucket =
          storage.results.selected?.kind === "live" ? this.request.bucket : undefined;
      } else if (this.fromFile || !bucketFields.some((field) => field === this.invalidField))
        this.#showLive(this.bucket, this.liveSince ?? null);
      this.asked = this.answered;
      this.#answeredSourceId = this.asked && this.request.selectedSourceId;
      this.oldBoxGone = this.asked !== undefined && this.request.oldBoxGone;
      this.#return.arrive(this.#reviewsAgain);
      this.#scope?.changed();
    }
  }

  override updated(changed: PropertyValues<this> & Map<PropertyKey, unknown>): void {
    this.#registerScope();
    if (changed.has("checkingMain") && !this.checkingMain) this.#return.fillKey();
    if (changed.has("asked") && this.asked && !this.oldBoxGone)
      this.shadowRoot!.querySelector<HTMLElement>("[data-test=successor-heading]")?.focus();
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
  #refusalUnder(refusal: string | undefined): BucketField | undefined {
    return refusal === undefined || !this.#shows(this.invalidField) ? undefined : this.invalidField;
  }

  /** Whether `field` is on the screen. */
  #shows(field: BucketField | undefined): boolean {
    return field === "masterKey" || (!this.results && bucketFields.some((name) => name === field));
  }

  get #reviewsAgain(): boolean {
    return (
      this.request?.selectedSourceId === undefined ||
      (this.#sendAsksOldBox &&
        (this.errorMessage === undefined || this.refusal === stillRunning)) ||
      this.successorRefused ||
      this.invalidField === "recoveryOperation" ||
      this.invalidField === "nodeRecoverySecret"
    );
  }

  get #sendAsksOldBox(): boolean {
    return this.liveSince !== undefined || this.liveUnknown;
  }

  get #answeredOldBox(): boolean {
    return this.asked !== undefined && this.oldBoxGone;
  }

  #edited(field: BucketField): void {
    if (field === "masterKey" || bucketFields.some((name) => name === field)) {
      this.#scope?.changed();
      this.#return.edited();
      this.folderRequired = false;
      this.#setQuestion();
      if (this.invalidField === "oldBoxGone") this.feedback.dismiss("field");
    }
    if (field === this.previewField) this.previewField = undefined;
    if (field === "masterKey") this.previewKeyName = undefined;
    if (field === this.invalidField) this.feedback.dismiss("field");
  }

  #bucketChanged(field: BucketLocationField, event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    this.bucket = { ...this.bucket, [field]: event.detail.value };
    this.#edited(field);
  }

  #saved(field: BucketLocationField, bucket = this.bucket) {
    return (
      field === "secretAccessKey" &&
      this.savedBucket !== undefined &&
      sameBucket(bucket, { ...this.savedBucket, secretAccessKey: "" })
    );
  }

  #missing(field: BucketLocationField): boolean {
    if (this.#saved(field)) return false;
    return (
      requiredBucketFields.some((name) => name === field) &&
      (this.bucket[field] ?? "").trim() === ""
    );
  }

  #incomplete(): boolean {
    return (
      !this.results?.selected ||
      requiredBucketFields.some((field) => this.#missing(field)) ||
      this.masterKey === ""
    );
  }

  #review(): void {
    if (
      this.reviewBucket &&
      this.#saved("secretAccessKey") &&
      !this.#saved("secretAccessKey", this.reviewBucket)
    ) {
      this.bucket = this.reviewBucket;
      this.results = undefined;
      this.reviewBucket = undefined;
    }
    this.feedback.press("refusal");
    if (this.search || this.#incomplete()) {
      void this.feedback.focus(this.shadowRoot!);
      return;
    }
    this.folderRequired = false;
    this.#reviewSelected();
  }

  #reviewSelected() {
    const selected = this.results?.selected;
    if (!selected) return;
    this.searchError = undefined;
    this.progress = undefined;
    if (selected.kind === "live") {
      void this.#return.copy?.review();
      return;
    }
    const progress = (done: number, size: number) => {
      this.progress = { done, size };
    };
    void this.#return.copy?.review({ download: { bucket: this.bucket, selected, progress } });
  }

  #back(): void {
    this.search?.abort();
    this.searchError = undefined;
    if (this.results && !this.fromFile) {
      this.#return.copy?.back();
      if (this.#returnToFiles()) return;
      this.results = undefined;
      this.reviewBucket = undefined;
      this.#edited("masterKey");
      this.feedback.attempted = false;
      return;
    }
    dispatchSetupGoto(this, this.fromFile === undefined ? "role" : "restore");
  }

  #confirmed({ credentials, oldBoxGone, answeredAt }: RestoreCheckConfirmedDetail): void {
    const { preview } = this.#return;
    if (preview === undefined) return;
    const storage =
      this.results && !this.fromFile
        ? { bucket: this.bucket, results: this.results, previous: this.#previous }
        : undefined;
    const file = this.#return.copy?.downloadedFile;
    if (file)
      return dispatchRestoreRequested(
        this,
        {
          ...credentials,
          file,
          masterKey: this.masterKey,
          selectedSourceId: preview.sourceId,
          oldBoxGone,
        },
        storage && { ...storage, retained: this.#return.copy?.handedOff },
        answeredAt,
        preview.successorNodeId,
      );
    if (!this.reviewBucket) return;
    const answered = this.#answeredOldBox;
    dispatchBucketRestoreRequested(
      this,
      {
        ...credentials,
        bucket: this.reviewBucket,
        masterKey: this.masterKey,
        selectedSourceId: preview.sourceId,
        oldBoxGone: oldBoxGone || answered,
        venueConfirmed: preview.taxpayer.taxId || null,
      },
      answered ? this.asked : undefined,
      storage,
      preview.successorNodeId,
    );
  }

  #bucketFieldError(field: BucketLocationField, refused: BucketField | undefined) {
    return field === "prefix" && this.folderRequired
      ? t("restore_bucket.folder_required")
      : refused === field
        ? this.errorMessage
        : this.previewField === field
          ? t("restore_bucket.check.bucket")
          : this.feedback.attempted && this.#missing(field)
            ? EMPTY_REQUIRED
            : undefined;
  }

  #renderBucketField(field: BucketLocationField, error: string | undefined) {
    return html`<wt-input
      class="field"
      name=${field}
      data-test=${field}
      label=${t(`restore_bucket.field.${field}`)}
      type=${field === "secretAccessKey" ? "password" : "text"}
      .passwordVisibility=${field === "secretAccessKey" ? { ...passwordVisibility(), show: t("restore_bucket.show_secret"), hide: t("restore_bucket.hide_secret") } : undefined}
      ?required=${!this.#saved(field) && requiredBucketFields.some((name) => name === field)}
      ?disabled=${!!this.search}
      autocomplete="off"
      autocapitalize="none"
      .spellcheck=${false}
      hint=${this.#saved(field) ? t("restore_bucket.saved") : field === "endpoint" ? t("restore_bucket.endpoint_hint") : ""}
      error=${error ?? ""}
      .value=${this.bucket[field] ?? ""}
      @wt-change=${(event: CustomEvent<{ value: string }>) => this.#bucketChanged(field, event)}
    ></wt-input>`;
  }

  override render(): TemplateResult {
    const shownRefusal = this.otherKey === undefined ? this.#shownRefusal : undefined;
    const refused = this.#refusalUnder(shownRefusal);
    const keyError =
      refused === "masterKey"
        ? this.errorMessage
        : this.previewKeyName !== undefined
          ? masterKeyFieldWords().wrongKey(this.previewKeyName)
          : this.previewField === "masterKey"
            ? t("restore.check.master_key")
            : this.feedback.attempted && this.masterKey === ""
              ? EMPTY_REQUIRED
              : undefined;
    const fieldErrors = new Map(
      bucketFields.map((field) => [field, this.#bucketFieldError(field, refused)]),
    );
    const missingChoice = this.results && !this.results.selected && this.feedback.attempted;
    const marked = [missingChoice, ...fieldErrors.values(), this.results && keyError].filter(
      Boolean,
    ).length;
    const refusal = refused === undefined ? (shownRefusal ?? null) : null;
    const bottom = bottomMessage(
      this.searchError ? t(this.searchError) : refusal,
      // The field the review's refusal names says it.
      this.previewField === undefined && !this.folderRequired && !this.searchError
        ? this.#return.reviewRefusal(refusal)
        : null,
      invalidFieldsMessage(marked),
    );
    const choice =
      this.asked && (!this.oldBoxGone || this.checkingMain)
        ? mainOrSpare(
            null,
            this.checkingMain,
            this.#writeChanged ? t("old_box.still_running") : bottom,
            (choice) => {
              if (choice === "spare") return dispatchSetupGoto(this, "connect");
              this.checkingMain = true;
              this.oldBoxGone = true;
              void this.updateComplete.then(() => this.#review());
            },
            () => {
              this.#setQuestion();
              void this.updateComplete.then(() => {
                this.#return.fillKey();
                this.shadowRoot!.querySelector<HTMLElement>("[data-test=review]")?.focus();
              });
            },
            this.asked.liveSince,
          )
        : undefined;
    const pageBefore = html`
      <h1>${t("restore_bucket.heading")}</h1>
      ${
        !this.results
          ? bucketFields.map((field) => this.#renderBucketField(field, fieldErrors.get(field)))
          : html`
              <setup-drive-backups
                .error=${missingChoice ? EMPTY_REQUIRED : ""}
                .notice=${this.results.incomplete ? t("restore_bucket.incomplete") : ""}
                .storage=${{ ...this.results, choose: (row: StorageBackup) => this.#choose(row) }}
                .disabled=${this.#return.reviewing || !!this.search}
                required
              ></setup-drive-backups>
              <wt-master-key-input
                class="field"
                data-test="master-key"
                required
                .disabled=${this.#return.reviewing || !!this.search}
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
            `
      }
      ${this.#return.reviewing && (this.results?.selected?.kind !== "file" || this.#return.copy?.downloading) ? html`<p role="status">${this.progress ? format("restore_bucket.progress", { done: formatBytes(this.progress.done, currentLocale()), size: formatBytes(this.progress.size, currentLocale()) }) : t("restore_bucket.downloading")}</p>` : nothing}
      <wt-form-actions .error=${bottom}>
        <wt-button variant="ghost" slot="cancel" data-test="back" @click=${() => this.#back()}
          >${t("restore_bucket.back")}</wt-button
        >
        ${
          !this.results
            ? html`<wt-button
                variant="primary"
                data-test="find"
                ?loading=${!!this.search}
                ?disabled=${this.feedback.attempted && requiredBucketFields.some((field) => this.#missing(field))}
                @click=${() => void this.#find()}
                >${t("restore_bucket.find")}</wt-button
              >`
            : html`<wt-button
                variant="primary"
                data-test="review"
                ?disabled=${this.feedback.attempted && this.#incomplete()}
                ?loading=${this.#return.reviewing}
                @click=${() => this.#review()}
                >${t("restore.preview_action")}</wt-button
              > `
        }
      </wt-form-actions>
    `;
    return html`
      ${this.#return.preview === undefined ? (choice ?? pageBefore) : nothing}
      <setup-recovery-copy
        .kept=${this.#return.returned && this.request?.selectedSourceId !== undefined}
        .errorMessage=${this.#return.returned ? this.errorMessage : undefined}
        .refusal=${this.refusal}
        .liveSince=${this.#return.returned && !this.#answeredOldBox ? this.liveSince : undefined}
        .liveUnknown=${this.#return.returned && !this.#answeredOldBox && this.liveUnknown}
        .otherKey=${this.otherKey}
        .successorRefused=${this.successorRefused}
        .refusedSourceId=${this.request?.selectedSourceId}
        .api=${this.api}
        .boxAddress=${this.boxAddress}
        .bucket=${this.reviewBucket}
        .savedSecret=${this.#saved("secretAccessKey", this.reviewBucket)}
        .storageLocation=${this.results?.selected?.kind === "file" ? this.bucket : undefined}
        .retained=${this.request?.storage?.retained}
        .selectionId=${this.results?.selected?.kind === "file" ? JSON.stringify([this.results.selected.prefix, this.results.selected.key]) : undefined}
        .masterKey=${this.masterKey}
        .mainFor=${this.mainFor}
        .retryFor=${this.request?.retryFor}
        .oldBoxGone=${this.#answeredOldBox}
        .answeredLastWriteAt=${this.asked?.liveSince}
        @recovery-preview=${(
          event: CustomEvent<{ preview?: RecoveryBackupPreview; reviewing: boolean }>,
        ) => {
          const id = event.detail.preview?.sourceId;
          if (id !== undefined && this.#answeredOldBox) {
            // The first successful Review identifies the copy the person answered for.
            this.#answeredSourceId ??= id;
            if (this.#answeredSourceId !== id) this.#setQuestion();
          }
          if (!event.detail.reviewing) this.checkingMain = false;
          this.#return.announced(event);
        }}
        @use-live-backup=${() => {
          const live = this.#return.preview?.liveLocation;
          if (!live?.bucket) return;
          this.#previous = this.results;
          this.#return.copy?.back();
          this.#showLive(live.bucket, live.writtenAt);
          this.#return.arrive(true);
        }}
        @restore-check-back=${() => {
          this.#returnToFiles();
          // Location details the person changed stay on this page, where Back asks about them.
          if (this.fromFile !== undefined && !this.#scope?.isDirty()) this.#back();
        }}
        @restore-check-confirmed=${(event: CustomEvent<RestoreCheckConfirmedDetail>) => {
          event.stopPropagation();
          this.#confirmed(event.detail);
        }}
        @preview-refusal=${(event: CustomEvent<{ cause?: ApiError; field?: string }>) => {
          event.stopPropagation();
          const { cause, field } = event.detail;
          if (!this.results && !cause) return;
          if (cause?.code === "restore.copy_changed" && this.results?.selected?.kind === "file") {
            void this.#find(true);
            return;
          }
          this.previewKeyName =
            field === "masterKey" ? refusedKeyName(cause, Boolean(this.masterKey)) : undefined;
          this.previewField =
            field === "masterKey" ? field : bucketFields.find((name) => name === field);
          if (
            cause?.code === "restore.stream_folder_required" ||
            (this.previewField && this.previewField !== "masterKey")
          ) {
            if (this.#previous || this.fromFile) {
              this.previewField = undefined;
              this.searchError = "restore_bucket.check.bucket";
              return;
            }
            this.results = undefined;
            this.reviewBucket = undefined;
            this.folderRequired = cause?.code === "restore.stream_folder_required";
          }
          const live = oldBoxLiveAnswer(cause);
          if (live !== undefined || cause?.code === "restore.copy_changed") this.#setQuestion(live);
          this.requestUpdate();
        }}
      ></setup-recovery-copy>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "setup-restore-bucket-screen": SetupRestoreBucketScreen;
  }
}
