import { LitElement, type PropertyValues, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  FormFeedback,
  baseStyles,
  pageTitleStyles,
  bottomMessage,
  focusFirstInvalid,
  leaveCoordinatorFor,
  tickListStyles,
  type DraftScope,
  type MasterKeyChangeDetail,
  type WtMasterKeyInput,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-master-key-input.js";
import { MAX_PACK_PDF } from "@waitron/recovery-pack/src/pack-file.js";
import { loadRecoveryPackReader } from "@waitron/recovery-pack/src/load-pack-reader.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { actionsStyles, errorStyles, fieldStyles } from "../form-styles.js";
import {
  type KeptBucketRestoreRequest,
  dispatchBucketRestoreRequested,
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
import { oldBoxLiveAnswer, type OldBoxLive } from "../restore-refusal.js";
import { invalidFieldsMessage, passwordVisibility, t } from "../i18n/t.js";
import { masterKeyFieldWords, refusedKeyName } from "../i18n/master-key-words.js";
import { LocaleChangeController } from "../i18n/locale-controller.js";
import {
  OldBoxPrompt,
  oldBoxQuestion,
  oldBoxStyles,
  revealUnansweredTick,
} from "./old-box-question.js";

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
    pageTitleStyles,
    fieldStyles,
    errorStyles,
    tickListStyles,
    oldBoxStyles,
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
  /** The refused send asked for another master key, naming it if it could. */
  @property({ attribute: false }) otherKey?: { keyName?: string };
  /** The send was refused because the replacement box was not confirmed off. */
  @property({ type: Boolean }) successorRefused = false;
  /** The entries the shell hands this page: a refused request's, or, with no `selectedSourceId`,
   * ones not yet sent, which it reviews at once. */
  @property({ attribute: false }) request?: KeptBucketRestoreRequest;
  /** The backup file's page filled this one in, and Back returns there. */
  @property({ attribute: false }) fromFile?: BucketCopy;
  @state() private bucket: RecoveryBucket = initialBucket;
  @state() private masterKey = "";
  /** What Review was refused for: this page asks its question while set. */
  @state() private asked?: OldBoxLive;
  @state() private oldBoxGone = false;
  #answeredSourceId?: string;

  #setQuestion(question?: OldBoxLive): void {
    this.asked = question;
    this.oldBoxGone = false;
    this.#answeredSourceId = undefined;
  }

  @state() private previewField?: BucketLocationField | "masterKey";
  @state() private previewKeyName?: string | null;
  @state() private folders?: string[];
  private readonly feedback = new FormFeedback(this);
  readonly #oldBoxPrompt = new OldBoxPrompt();
  readonly #return = new RestoreReturn(this, {
    masterKey: () => this.masterKey,
    openedWith: () => this.#baseline?.masterKey,
    review: (copy) => void copy.review({ skipLiveCheck: this.#skipsLiveCheck }),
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
        this.folders = undefined;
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
    this.#baseline ??= this.fromFile
      ? { bucket: this.fromFile.bucket, masterKey: this.fromFile.masterKey }
      : this.#form();
    if (changed.has("refusal")) this.feedback.newRefusal("refusal");
    if (changed.has("invalidField")) this.feedback.newRefusal("field");
    if (changed.has("request") && this.request !== undefined) {
      this.bucket = this.request.bucket;
      this.masterKey = this.request.masterKey;
      this.asked = this.answered;
      this.#answeredSourceId = this.asked && this.request.selectedSourceId;
      this.oldBoxGone = this.asked !== undefined && this.request.oldBoxGone;
      this.#return.arrive(this.#reviewsAgain);
      this.#scope?.changed();
    }
    this.#oldBoxPrompt.sync(
      this.asked !== undefined,
      (changed.has("refusal") || changed.has("errorMessage")) && this.errorMessage !== undefined,
    );
  }

  override updated(changed: PropertyValues<this>): void {
    this.#registerScope();
    this.#oldBoxPrompt.focus(this.shadowRoot!);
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
    if (field === "oldBoxGone") return this.asked !== undefined;
    return field === "masterKey" || bucketFields.some((name) => name === field);
  }

  /** Every other refused send stays on this page: a Review downloads the whole copy again. */
  get #reviewsAgain(): boolean {
    return (
      this.request?.selectedSourceId === undefined ||
      (this.#sendAsksOldBox && this.errorMessage === undefined) ||
      this.successorRefused ||
      this.invalidField === "recoveryOperation" ||
      this.invalidField === "nodeRecoverySecret"
    );
  }

  get #sendAsksOldBox(): boolean {
    return this.liveSince !== undefined || this.liveUnknown;
  }

  /** Whether a Review may read the copy although the old box still writes. */
  get #skipsLiveCheck(): boolean {
    return this.#answeredOldBox || (this.#return.returned && this.#sendAsksOldBox);
  }

  get #answeredOldBox(): boolean {
    return this.asked !== undefined && this.oldBoxGone;
  }

  #edited(field: BucketField): void {
    if (field === "masterKey" || bucketFields.some((name) => name === field)) {
      this.#scope?.changed();
      this.#return.edited();
      this.folders = undefined;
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

  #missing(field: BucketLocationField): boolean {
    return (
      requiredBucketFields.some((name) => name === field) &&
      (this.bucket[field] ?? "").trim() === ""
    );
  }

  get #oldBoxMarked(): boolean {
    return (
      this.feedback.attempted &&
      this.#oldBoxPrompt.pressed &&
      this.asked !== undefined &&
      !this.oldBoxGone
    );
  }

  /** The old-box question counts only once Review was pressed while it showed. */
  #incomplete(): boolean {
    return (
      requiredBucketFields.some((field) => this.#missing(field)) ||
      this.masterKey === "" ||
      Boolean(this.folders?.length) ||
      this.#oldBoxMarked
    );
  }

  #review(): void {
    this.feedback.press("refusal");
    this.#oldBoxPrompt.press();
    if (this.#incomplete()) {
      void this.feedback.focus(this.shadowRoot!).then(() => revealUnansweredTick(this.shadowRoot!));
      return;
    }
    this.folders = undefined;
    void this.#return.copy?.review({ skipLiveCheck: this.#skipsLiveCheck });
  }

  #back(): void {
    dispatchSetupGoto(this, this.fromFile === undefined ? "role" : "restore");
  }

  #confirmed({ credentials, oldBoxGone }: RestoreCheckConfirmedDetail): void {
    const { preview } = this.#return;
    if (preview === undefined) return;
    const answered = this.#answeredOldBox;
    dispatchBucketRestoreRequested(
      this,
      {
        ...credentials,
        ...this.#form(),
        selectedSourceId: preview.sourceId,
        oldBoxGone: oldBoxGone || answered,
        venueConfirmed: preview.taxpayer.taxId || null,
      },
      answered ? this.asked : undefined,
    );
  }

  #bucketFieldError(field: BucketLocationField, refused: BucketField | undefined) {
    return field === "prefix" && this.folders !== undefined
      ? t(
          this.folders.length === 0
            ? "restore_bucket.folder_required"
            : "restore_bucket.choose_folder",
        )
      : refused === field
        ? this.errorMessage
        : this.previewField === field || (this.feedback.attempted && this.#missing(field))
          ? t("restore_bucket.check.bucket")
          : undefined;
  }

  #renderBucketField(field: BucketLocationField, error: string | undefined) {
    if (field === "prefix" && this.folders?.length) {
      return html`<wt-combobox
        class="field"
        name="bucket-folder"
        data-test="folder-choice"
        required
        label=${t("restore_bucket.field.prefix")}
        error=${error ?? ""}
        .options=${this.folders.map((value) => ({ value, label: value }))}
        @wt-change=${(event: CustomEvent<{ value: string }>) => this.#bucketChanged(field, event)}
      ></wt-combobox>`;
    }
    return html`<wt-input
      class="field"
      name=${field}
      data-test=${field}
      label=${t(`restore_bucket.field.${field}`)}
      type=${field === "secretAccessKey" ? "password" : "text"}
      .passwordVisibility=${field === "secretAccessKey" ? { ...passwordVisibility(), show: t("restore_bucket.show_secret"), hide: t("restore_bucket.hide_secret") } : undefined}
      ?required=${requiredBucketFields.some((name) => name === field)}
      autocomplete="off"
      autocapitalize="none"
      .spellcheck=${false}
      hint=${field === "endpoint" ? t("restore_bucket.endpoint_hint") : ""}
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
              ? t("restore.master_key_missing")
              : undefined;
    const fieldErrors = new Map(
      bucketFields.map((field) => [field, this.#bucketFieldError(field, refused)]),
    );
    const marked = [
      ...fieldErrors.values(),
      keyError,
      refused === "oldBoxGone" || this.#oldBoxMarked,
    ].filter(Boolean).length;
    const refusal = refused === undefined ? (shownRefusal ?? null) : null;
    const bottom = bottomMessage(
      refusal,
      // The field the review's refusal names says it.
      this.previewField === undefined && this.folders === undefined
        ? this.#return.reviewRefusal(refusal)
        : null,
      invalidFieldsMessage(marked),
    );
    const pageBefore = html`
      <h1>${t("restore_bucket.heading")}</h1>
      ${this.fromFile === undefined ? html`<p>${t("restore_bucket.intro")}</p>` : nothing}
      ${bucketFields.map((field) => this.#renderBucketField(field, fieldErrors.get(field)))}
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
      ${oldBoxQuestion({
        liveSince: this.asked?.liveSince,
        liveUnknown: this.asked?.liveUnknown ?? false,
        checked: this.oldBoxGone,
        invalid: this.#oldBoxMarked,
        refusal: refused === "oldBoxGone" ? this.errorMessage : undefined,
        onChange: (checked) => {
          this.oldBoxGone = checked;
          this.#edited("oldBoxGone");
        },
      })}
      <wt-form-actions .error=${bottom}>
        <wt-button variant="ghost" slot="cancel" data-test="back" @click=${() => this.#back()}
          >${t("restore_bucket.back")}</wt-button
        >
        <wt-button
          variant="primary"
          data-test="review"
          ?disabled=${this.feedback.attempted && this.#incomplete()}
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
        .liveSince=${this.#return.returned ? this.liveSince : undefined}
        .liveUnknown=${this.#return.returned && this.liveUnknown}
        .otherKey=${this.otherKey}
        .successorRefused=${this.successorRefused}
        .refusedSourceId=${this.request?.selectedSourceId}
        .api=${this.api}
        .boxAddress=${this.boxAddress}
        .bucket=${this.bucket}
        .masterKey=${this.masterKey}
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
          this.#return.announced(event);
        }}
        @restore-check-back=${() => {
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
          this.previewKeyName =
            field === "masterKey" ? refusedKeyName(cause, Boolean(this.masterKey)) : undefined;
          this.previewField =
            field === "masterKey" ? field : bucketFields.find((name) => name === field);
          if (
            cause?.code === "restore.stream_folder_required" &&
            Array.isArray(cause.params?.folders)
          ) {
            this.folders = cause.params.folders.filter(
              (folder): folder is string => typeof folder === "string",
            );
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
