import {
  framingHref,
  leaveFramingAddress,
  photoHref,
  imagePath,
  followPhoto,
  SHOW_OPTIONS,
  usageHref,
  usageName,
  readListView,
  saveListView,
  PAGE_SIZE,
  SORT_OPTIONS,
  type ImageSort,
} from "./image-address.js";
export { IMAGE_VIEW_QUERY } from "./image-address.js";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import { watchFirstRead, type FirstReadView } from "@waitron/ui/src/first-read.js";
import {
  imageReadFeedback,
  imageReadFailure,
  imageReadFeedbackStyles,
  type ImageShow,
} from "./image-read-feedback.js";
import { guidePageHref } from "@waitron/ui/src/guide-page-href.js";
import { installedContentLanguagePresentation } from "@waitron/country-packs";
import { liveMediaImage } from "@waitron/ui/src/live-media-image.js";
import { LitElement, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  UrlStateController,
  DialogEntryHistory,
  itemEditLink,
  rowActionTail,
  baseStyles,
  fieldFeedbackStyles,
  pageTitleStyles,
  ListRefusalActions,
  ChangeObserver,
  ContentLanguageController,
  currentContentLanguages,
  FormFeedback,
  submitOnEnter,
  draftScopeFor,
  leftToBrowser,
  navigationGuardFor,
  pressLinkOnSpace,
  saveActionState,
} from "@waitron/ui";
import type {
  DeleteDialogCopy,
  DraftScope,
  LeaveCoordinator,
  LeaveReason,
  NavigationGuard,
} from "@waitron/ui";
import {
  QueryController,
  currentLocale,
  isUnreachableReadError,
  codeMessage,
  codeOf,
  subscribeLocale,
} from "@waitron/dashboard-kit";
import {
  contentLanguageCode,
  contentLanguageDisplayName,
  formatNumericMinute,
  formatRecentDate,
  resolveEnabledContentText,
  subscribeLocalDay,
} from "@waitron/shared";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import "@waitron/ui/src/components/wt-file-input.js";
import { imageNameFromFilename } from "./image-filename-name.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-notice.js";
import type { ImageApi, ImageMetadata, ImageQuery, ImageUsage, LibraryImage } from "./client.js";
import { QUERY_DEPENDENCIES } from "./live-queries.js";
import { t } from "./strings.js";
import { renderUploadResults, type BatchPhoto } from "./image-upload-results.js";
import { imageLibraryStyles } from "./image-library-styles.js";
import { sameFraming } from "./photo-framing-dialog.js";
import { DEFAULT_FRAMING, type ImageFraming } from "../framing.js";
import { isLowResolution } from "../image-quality.js";

const PHOTO_REFUSALS = new Set([
  "image.too_large",
  "image.invalid_file",
  "image.too_many_pixels",
  "media.unsupported_type",
]);

/** The editor field a refused save names — `file` or `name-<language>` — or `_form` for none. */
function refusalField(error: unknown): string {
  const code = codeOf(error);
  if (PHOTO_REFUSALS.has(code)) return "file";
  const language = (error as { params?: { language?: unknown } }).params?.language;
  if (
    (code === "image.translation_required" || code === "image.invalid_metadata") &&
    typeof language === "string"
  )
    return `name-${language}`;
  return "_form";
}

interface ImageDraft {
  names: Record<string, string>;
  file: File | null;
  framing: ImageFraming;
}

const PHOTO_TYPES = "image/jpeg,image/png,image/webp";
@customElement("dashboard-image-library")
export class ImageLibrary extends LitElement {
  static override styles = [
    baseStyles,
    fieldFeedbackStyles,
    ListRefusalActions.styles,
    pageTitleStyles,
    imageLibraryStyles,
    imageReadFeedbackStyles,
  ];
  @property({ attribute: false }) api!: ImageApi;
  @property({ type: Boolean, reflect: true }) picker = false;
  @property({ attribute: false }) draftParent?: object;
  @state() private batch: BatchPhoto[] = [];
  @state() private batchRunning = false;
  @state() private batchDismissed = false;
  @state() private dragCount: number | null = null;
  #dragDepth = 0;
  #batchGeneration = 0;
  #createdIds = new Set<string>();
  #canBatch(): boolean {
    return this.isConnected && !this.busy && !this.editor && !this.viewing && !this.deletion;
  }
  #isFileDrag(event: DragEvent): boolean {
    return event.dataTransfer?.types.includes("Files") ?? false;
  }
  readonly #pageEnter = (event: DragEvent): void => {
    if (!this.#isFileDrag(event)) return;
    event.preventDefault();
    if (this.picker || !this.#canBatch()) return;
    this.#dragDepth++;
    this.dragCount = [...(event.dataTransfer?.items ?? [])].filter(
      (item) => item.kind === "file",
    ).length;
  };
  readonly #pageLeave = (): void => {
    this.#dragDepth = Math.max(0, this.#dragDepth - 1);
    if (this.#dragDepth === 0) this.dragCount = null;
  };
  readonly #pageOver = (event: DragEvent): void => {
    if (!this.#isFileDrag(event)) return;
    event.preventDefault();
    if (event.dataTransfer)
      event.dataTransfer.dropEffect = !this.picker && this.#canBatch() ? "copy" : "none";
  };
  readonly #pageDrop = (event: DragEvent): void => {
    this.#dragDepth = 0;
    this.dragCount = null;
    if (!this.#isFileDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    if (!this.picker) void this.#uploadBatch([...(event.dataTransfer?.files ?? [])]);
  };
  #uploadBatch(files: File[], camera = false): void {
    if (!files.length || !this.#canBatch()) return;
    this.#dragDepth = 0;
    this.dragCount = null;
    const language = currentContentLanguages().defaultLanguage;
    const takenAt = camera
      ? formatNumericMinute(new Date(), language === "en" ? "en-GB" : language)
      : "";
    const pending = files.map((file): BatchPhoto => ({
      file,
      names: {
        [language]: camera
          ? t("image.camera_name", language).replace("{time}", takenAt)
          : imageNameFromFilename(file.name, language, t("image.file")),
      },
      status: "queued",
    }));
    this.batch = this.batchRunning ? [...this.batch, ...pending] : pending;
    this.batchDismissed = false;
    if (!this.batchRunning) void this.#runBatch();
  }
  async #runBatch(): Promise<void> {
    const generation = ++this.#batchGeneration;
    this.batchRunning = true;
    this.#reportWriteState();
    try {
      while (this.isConnected && generation === this.#batchGeneration) {
        const index = this.batch.findIndex((item) => item.status === "queued");
        if (index === -1) break;
        const item = this.batch[index]!;
        this.#setBatchPhoto(index, { ...item, status: "uploading" });
        try {
          const result = await this.api.uploadImage(item.file, { names: item.names });
          if (!this.isConnected || generation !== this.#batchGeneration) return;
          if (result.created) this.#createdIds.add(result.image.id);
          this.#setBatchPhoto(index, {
            ...item,
            image: result.image,
            status: result.created ? "uploaded" : "reused",
          });
        } catch (error) {
          if (!this.isConnected || generation !== this.#batchGeneration) return;
          this.#setBatchPhoto(index, {
            ...item,
            status: "failed",
            error: codeOf(error),
            httpStatus: (error as { status?: number } | null)?.status,
          });
          continue;
        }
        await this.#load(true);
      }
    } finally {
      if (generation === this.#batchGeneration) {
        this.batchRunning = false;
        this.#reportWriteState();
      }
    }
  }
  #setBatchPhoto(index: number, item: BatchPhoto): void {
    const next = [...this.batch];
    next[index] = item;
    this.batch = next;
  }
  #retryUpload(item: BatchPhoto): void {
    if (!this.#canBatch()) return;
    this.batch = this.batch.map((row) =>
      row === item ? { file: row.file, names: row.names, status: "queued" } : row,
    );
    if (!this.batchRunning) void this.#runBatch();
  }
  #stopUpload(): void {
    this.batch = this.batch.map((item) =>
      item.status === "queued" ? { ...item, status: "not-sent" } : item,
    );
  }
  #batchImages(): LibraryImage[] {
    if (this.show !== "all" || this.search.trim() || this.offset > 0) return this.images;
    const images = new Map(this.images.map((image) => [image.id, image]));
    const extra = new Map<string, LibraryImage>();
    for (const item of this.batch)
      if (item.image && !images.has(item.image.id)) extra.set(item.image.id, item.image);
    return [...extra.values(), ...images.values()];
  }
  #rememberImage(image: LibraryImage): void {
    this.batch = this.batch.map((item) =>
      item.image?.id === image.id ? { ...item, image } : item,
    );
  }
  #forgetImage(id: string): void {
    this.#createdIds.delete(id);
    this.batch = this.batch.map((item) => {
      if (item.image?.id !== id) return item;
      const next = { ...item };
      delete next.image;
      return next;
    });
  }
  #batchChooser(camera = false) {
    const disabled = !this.#canBatch();
    return html`<wt-file-input
      name=${camera ? "camera-photo" : "image-files"}
      trigger
      ?multiple=${!camera}
      capture=${camera ? "environment" : nothing}
      accept=${PHOTO_TYPES}
      ?disabled=${disabled}
      @wt-change=${(event: CustomEvent<{ files: File[] }>) => {
        event.stopPropagation();
        this.#uploadBatch(event.detail.files, camera);
      }}
      ><wt-button
        slot="trigger"
        data-test=${camera ? "take-photo" : "upload"}
        variant=${camera || this.picker ? "secondary" : "primary"}
        icon=${camera ? "photo-camera" : "upload"}
        ?disabled=${disabled}
        >${t(camera ? "image.take_photo" : "image.upload_many")}</wt-button
      ></wt-file-input
    >`;
  }
  #renderBatch() {
    return renderUploadResults(
      this.batchDismissed ? [] : this.batch,
      this.batchRunning,
      this.#batchGeneration,
      {
        name: (image) => this.#text(image.names),
        stop: () => this.#stopUpload(),
        dismiss: () => {
          this.batchDismissed = true;
        },
        retry: (item) => this.#retryUpload(item),
        edit: (image) => this.#openPhoto(image, "edit"),
        frame: (image) => this.#openPhoto(image, "framing"),
        editDisabled: this.picker && this.batchRunning,
        canFrame: !this.picker,
      },
    );
  }
  #openPhoto(image: LibraryImage, view: "edit" | "framing" | null = null): void {
    this.photoRefusal = null;
    this.photoError = null;
    const preview = this.viewing;
    if (view) {
      this.#viewGeneration++;
      this.viewing = null;
      this.#edit(image, preview?.uses, view === "framing");
    } else void this.#view(image);
    if (!this.picker && this.#address.read("screen") === "images")
      void this.#history.writeStep(image.id, { view }, { start: true, replace: !!preview });
  }
  @state() private firstRead: FirstReadView = "quiet";
  #stopFirstRead?: () => void;
  @state() private images: LibraryImage[] = [];
  @state() private total = 0;
  @state() private unusedTotal = 0;
  @state() private show: ImageShow = "all";
  @state() private answeredSearch: string | null = null;
  @state() private confirmedEmptyLibrary = false;
  @state() private search = "";
  @state() private sort: ImageSort = "relevance";
  @state() private offset = 0;
  @state() private loadError: { error: unknown } | null = null;
  @state() private editor: {
    image: LibraryImage;
    names: Record<string, string>;
    file: File | null;
    framing: ImageFraming;
  } | null = null;
  @state() private framingOpen = false;
  @state() private reloading = false;
  #replacementUrl?: string;
  #baseline?: ImageDraft;
  readonly #feedback = new FormFeedback(this);
  @state() private editorUses: ImageUsage[] | null = null;
  @state() private editorUsesError: { error: unknown } | null = null;
  readonly #usesRead = new FirstListRead(
    this,
    () =>
      this.viewing
        ? !this.viewing.failure && !this.viewing.uses
        : !!this.editor && !this.editorUses && !this.editorUsesError,
    { locale: currentLocale },
  );
  /** The last save's refusal, until Save is pressed again or, for a field's, that field changes. */
  @state() private refusal: { field: string; code: string } | null = null;
  /** Why the last reload failed. Apart from `refusal`, whose conflict a failed read must not replace. */
  @state() private reloadFailure: { error: unknown } | null = null;
  @state() private deletion: { image: LibraryImage; uses: ImageUsage[] } | null = null;
  @state() private deleteError = false;
  readonly #deleteRefusal = new ListRefusalActions(this, ".grid", () => {
    this.deleteError = false;
  });
  @state() private photoDeleted = false;
  @state() private viewing: {
    image: LibraryImage;
    uses: ImageUsage[] | null;
    failure: { error: unknown } | null;
  } | null = null;
  @state() private busy = false;
  #reportWriteState(): void {
    this.dispatchEvent(
      new CustomEvent("image-write-state", {
        detail: { busy: this.busy || this.batchRunning },
        bubbles: true,
        composed: true,
      }),
    );
  }
  #editorGeneration = 0;
  #scope?: DraftScope<ImageDraft>;
  #leave?: LeaveCoordinator;
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.busy &&
    !this.framingOpen &&
    (await this.#leave!.request({ scopes: [this], reason, proceed() {} })) === "proceeded";
  #deleteGeneration = 0;
  #viewGeneration = 0;
  #searchTimer?: ReturnType<typeof setTimeout>;
  #unsubscribeLocale?: () => void;
  readonly #phone = matchMedia("(max-width: 48rem)");
  readonly #coarsePointer = matchMedia("(pointer: coarse)");
  readonly #resizeEditor = () => this.requestUpdate();
  readonly #queries = new QueryController(
    this,
    () => this.api.liveData,
    (error) => {
      this.loadError = { error };
    },
    () => {
      this.loadError = null;
    },
  );
  constructor() {
    super();
    new ContentLanguageController(this);
    new ChangeObserver(this, subscribeLocalDay);
  }
  override connectedCallback(): void {
    super.connectedCallback();
    this.#phone.addEventListener("change", this.#resizeEditor);
    this.#coarsePointer.addEventListener("change", this.#resizeEditor);
    if (this.editor) {
      this.#syncReplacement();
      this.#registerScope();
    }
    window.addEventListener("dragenter", this.#pageEnter);
    window.addEventListener("dragleave", this.#pageLeave);
    window.addEventListener("dragover", this.#pageOver);
    window.addEventListener("drop", this.#pageDrop);
    this.#unsubscribeLocale = subscribeLocale(() => {
      this.requestUpdate();
      this.offset = 0;
      void this.#load(true);
    });
    if (!this.picker) Object.assign(this, readListView());
    void this.#load();
  }
  override disconnectedCallback(): void {
    this.#phone.removeEventListener("change", this.#resizeEditor);
    this.#coarsePointer.removeEventListener("change", this.#resizeEditor);
    window.removeEventListener("dragenter", this.#pageEnter);
    window.removeEventListener("dragleave", this.#pageLeave);
    window.removeEventListener("dragover", this.#pageOver);
    window.removeEventListener("drop", this.#pageDrop);
    this.#batchGeneration++;
    this.batchRunning = false;
    this.batch = [];
    this.batchDismissed = false;
    this.dragCount = null;
    this.#dragDepth = 0;
    this.#createdIds.clear();
    this.#editorGeneration++;
    this.framingOpen = false;
    this.#releaseReplacement();
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    this.#deleteGeneration++;
    this.#viewGeneration++;
    this.viewing = null;
    this.#stopFirstRead?.();
    clearTimeout(this.#searchTimer);
    this.#searchTimer = undefined;
    this.#unsubscribeLocale?.();

    super.disconnectedCallback();
  }
  #text(value: Record<string, string>): string {
    return resolveEnabledContentText(value, currentLocale(), currentContentLanguages());
  }
  #usage(use: ImageUsage, kindShown = false) {
    const name = usageName(use, kindShown);
    const inactive =
      "active" in use && !use.active
        ? ` (${t(
            use.kind === "department_receipt"
              ? "image.deleted_department"
              : use.kind === "variant" && use.productActive
                ? "image.deleted_variant"
                : "image.deleted_product",
          )})`
        : "";
    if (use.kind === "department_receipt" && !use.active)
      return html`<span>${name}${inactive}</span>`;
    return html`<a
      href=${usageHref(use)}
      ?data-own-click=${!this.picker}
      @click=${this.picker ? nothing : this.#followUse}
      >${name}${inactive}</a
    >`;
  }

  #saveListView(
    guard: NavigationGuard | undefined = navigationGuardFor(window),
    followingUse = false,
  ): boolean {
    if (this.picker || !guard) return true;
    return saveListView(
      guard,
      {
        search: this.search,
        show: this.show,
        sort: this.sort,
        offset: this.#searchTimer === undefined ? this.offset : 0,
      },
      followingUse,
    );
  }
  @state() private photoRefusal: string | null = null;
  readonly #refusalActions = new ListRefusalActions(this, ".library-grid", () => {
    this.photoRefusal = null;
  });
  readonly #address = new UrlStateController(this, () => void this.#restorePhoto(), imagePath);
  readonly #history = new DialogEntryHistory(this.#address, "photo");
  async #restorePhoto(): Promise<void> {
    if (this.picker || this.#address.read("screen") !== "images") return;
    this.photoError = null;
    const id = this.#address.read("photo");
    if (id) this.photoRefusal = null;
    const view = this.#address.read("view");
    const edit = view === "edit" || view === "framing";
    if (id && (edit ? this.editor?.image.id : this.viewing?.image.id) === id) return;
    const generation = ++this.#viewGeneration;
    this.viewing = null;
    if (this.editor) this.#closeEditor(false);
    if (!id) return;
    try {
      const { image, uses } = await this.api.getImage(id);
      if (generation !== this.#viewGeneration) return;
      if (edit) this.#edit(image, uses, view === "framing");
      else this.viewing = { image, uses, failure: null };
    } catch (error) {
      if (generation !== this.#viewGeneration) return;
      const code = codeOf(error);
      if (code === "image.not_found" || code === "authorization.not_permitted") {
        this.photoRefusal = code === "image.not_found" ? t("image.unavailable") : codeMessage(code);
        await this.#address.write({ photo: null, view: null }, true);
      } else this.photoError = { error };
    }
  }
  @state() private photoError: { error: unknown } | null = null;
  readonly #followUse = async (event: MouseEvent): Promise<void> => {
    if (event.defaultPrevented || leftToBrowser(event)) return;
    const guard = navigationGuardFor(window);
    if (!guard) return;
    event.preventDefault();
    const href = (event.currentTarget as HTMLAnchorElement).href;
    // Replacing the editor address with the list closes the draft before navigation can ask.
    if (this.#leave && !(await this.#beforeClose("navigation"))) return;
    if (!this.#saveListView(guard, true)) return;
    await guard.write(href);
  };

  async #load(passive = false): Promise<void> {
    if (this.#searchTimer !== undefined) {
      clearTimeout(this.#searchTimer);
      this.#searchTimer = undefined;
      // This load sends the new search text, so it opens that search's first page.
      this.offset = 0;
    }
    this.loadError = null;
    this.answeredSearch = null;
    this.#saveListView();
    const { sort, direction } = SORT_OPTIONS[this.sort];
    const query: ImageQuery = {
      search: this.search,
      ...(this.show === "all" ? {} : { show: this.show }),
      language: currentLocale(),
      sort,
      ...(direction ? { direction } : {}),
      offset: this.offset,
      limit: PAGE_SIZE,
    };
    this.#stopFirstRead?.();
    this.firstRead = "quiet";
    const stop = (this.#stopFirstRead =
      this.images.length === 0 ? watchFirstRead((stage) => (this.firstRead = stage)) : undefined);
    let initial = !passive;
    try {
      await this.#queries.watch(
        "library",
        {
          key: `media:${JSON.stringify(query)}`,
          dependencies: QUERY_DEPENDENCIES.images.map((type) => ({ type })),
          refreshMs: 60_000,
          quietWhileConnected: true,
          read: async () => {
            const api = initial ? this.api : (this.api.background ?? this.api);
            initial = false;
            return api.listImages(query);
          },
        },
        (value) => {
          this.images = value.images;
          this.total = value.total;
          this.unusedTotal = value.unusedTotal;
          this.answeredSearch = query.search;
          this.confirmedEmptyLibrary =
            query.search === "" && query.show === undefined && value.total === 0;
          if (this.offset > 0 && this.offset >= value.total) {
            this.offset = Math.max(0, Math.ceil(value.total / PAGE_SIZE) - 1) * PAGE_SIZE;
            void this.#load(true);
          }
        },
      );
    } catch (error) {
      this.loadError = { error };
    } finally {
      stop?.();
      if (this.#stopFirstRead === stop) this.firstRead = "quiet";
    }
  }
  #bothOffline() {
    const failure = this.viewing ? this.viewing.failure : this.editor && this.editorUsesError;
    return isUnreachableReadError(failure?.error) && isUnreachableReadError(this.loadError?.error);
  }
  #usesFeedback(failure: { error: unknown } | null, retry: () => Promise<void>) {
    if (!failure) return this.#usesRead.render();
    return imageReadFailure(failure.error, t("image.uses_error"), () =>
      this.#bothOffline() ? Promise.all([this.#load(), retry()]) : retry(),
    );
  }
  #filter(): void {
    this.offset = 0;
    void this.#load();
  }
  #draft(): ImageDraft {
    return {
      file: this.editor!.file,
      framing: { ...this.editor!.framing },
      names: Object.fromEntries(
        Object.entries(this.editor!.names)
          .map(([language, value]) => [language, value.trim()] as const)
          .filter(([, value]) => value !== ""),
      ),
    };
  }
  #edit(image: LibraryImage, uses: ImageUsage[] | null = null, framing = false): void {
    if (this.picker && this.batchRunning) return;
    this.#editorGeneration++;
    this.#scope?.dispose();
    this.framingOpen = framing;
    this.#releaseReplacement();

    this.editor = {
      image,
      names: { ...image.names },
      file: null,
      framing: { ...image.framing },
    };
    this.#feedback.reset();
    this.refusal = null;
    this.reloadFailure = null;
    this.editorUses = uses;
    this.editorUsesError = null;
    if (uses === null) void this.#loadEditorUses(image.id, this.#editorGeneration);
    this.#baseline = this.#draft();
    this.#registerScope();
  }
  async #loadEditorUses(id: string, generation: number): Promise<void> {
    this.editorUsesError = null;
    try {
      const { uses } = await this.api.getImage(id);
      if (generation === this.#editorGeneration) this.editorUses = uses;
    } catch (error) {
      if (generation === this.#editorGeneration) this.editorUsesError = { error };
    }
  }
  #registerScope(): void {
    const draft = draftScopeFor<ImageDraft>(this, {
      id: this,
      parent: this.draftParent,
      current: () => this.#draft(),
      snapshot: (value) => ({
        names: { ...value.names },
        file: value.file,
        framing: { ...value.framing },
      }),
      equal: (a, b) =>
        a.file === b.file &&
        sameFraming(a.framing, b.framing) &&
        Object.keys(a.names).length === Object.keys(b.names).length &&
        Object.entries(a.names).every(([language, value]) => b.names[language] === value),
      restore: (value) => {
        if (!this.editor) return;
        this.editor = {
          ...this.editor,
          names: { ...value.names },
          file: value.file,
          framing: { ...value.framing },
        };
        this.#syncReplacement();
      },
    });
    this.#leave = draft.coordinator;
    this.#scope = draft.scope;
    this.#scope.commit(this.#baseline!);
  }
  #closeEditor(closeAddress = true): void {
    const id = this.editor?.image.id;
    if (this.busy) return;
    this.#editorGeneration++;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;

    this.editor = null;
    if (closeAddress && id && !this.picker) void this.#history.close(id, ["view"]);
    this.#baseline = undefined;
    this.framingOpen = false;
    this.#releaseReplacement();
  }
  #name(language: string, value: string): void {
    if (this.editor !== null)
      this.editor = { ...this.editor, names: { ...this.editor.names, [language]: value } };
    this.#scope?.changed();
    this.#dropRefusal(`name-${language}`);
  }
  #file(file: File | null): void {
    if (!this.editor || this.busy || this.framingOpen) return;
    this.editor = {
      ...this.editor,
      file,
      framing: { ...(file ? DEFAULT_FRAMING : this.editor.image.framing) },
    };
    this.#syncReplacement();
    this.#scope?.changed();
    this.#dropRefusal("file");
  }
  #releaseReplacement(): void {
    if (this.#replacementUrl) URL.revokeObjectURL(this.#replacementUrl);
    this.#replacementUrl = undefined;
  }
  #syncReplacement(): void {
    this.#releaseReplacement();
    if (this.editor?.file && this.isConnected)
      this.#replacementUrl = URL.createObjectURL(this.editor.file);
  }
  #source(): string {
    return this.#replacementUrl ?? `/media/${this.editor!.image!.sourceFilename}`;
  }
  async #closeFraming(framing?: ImageFraming): Promise<void> {
    if (framing && this.editor) {
      this.editor = { ...this.editor, framing: { ...framing } };
      this.#scope?.changed();
    }
    this.framingOpen = false;
    if (!this.picker && this.editor) leaveFramingAddress(this.#address, this.editor.image.id);
    await this.updateComplete;
    this.shadowRoot!.querySelector<HTMLElement>("[data-test=adjust-framing]")?.focus();
  }
  async #reloadPhoto(): Promise<void> {
    const editor = this.editor;
    if (!editor || this.busy || this.reloading) return;
    const generation = this.#editorGeneration;
    this.reloading = true;
    try {
      const { image, uses } = await this.api.getImage(editor.image.id);
      if (generation !== this.#editorGeneration || this.editor !== editor) return;
      this.reloadFailure = null;
      if (this.#leave)
        await this.#leave.request({
          scopes: [this],
          reason: "navigation",
          proceed: () => this.#edit(image, uses),
        });
      else this.#edit(image, uses);
    } catch (error) {
      if (generation === this.#editorGeneration) this.reloadFailure = { error };
    } finally {
      this.reloading = false;
    }
  }
  #dropRefusal(field: string): void {
    if (this.refusal?.field === field) this.refusal = null;
  }
  #languages(): string[] {
    const config = currentContentLanguages();
    return [
      config.defaultLanguage,
      ...config.languages.filter((code) => code !== config.defaultLanguage),
    ];
  }
  /** The fields the editor shows, each with what the form's own check finds once Save was pressed. */
  #checked(): Map<string, string> {
    const editor = this.editor!;
    const config = currentContentLanguages();
    const errors = new Map<string, string>([
      ["file", ""],
      ...this.#languages().map((language) => [`name-${language}`, ""] as const),
    ]);
    if (!this.#feedback.attempted) return errors;
    if (!editor.names[config.defaultLanguage]?.trim())
      errors.set(`name-${config.defaultLanguage}`, t("image.required"));
    return errors;
  }
  async #save(): Promise<void> {
    const editor = this.editor;
    if (editor === null || this.busy || this.framingOpen || saveActionState(this.#scope).unchanged)
      return;
    this.#feedback.press();
    this.refusal = null;
    this.reloadFailure = null;
    if ([...this.#checked().values()].some(Boolean)) {
      void this.#feedback.focus(this.shadowRoot!.querySelector("wt-modal")!);
      return;
    }
    this.busy = true;
    this.#reportWriteState();
    const generation = this.#editorGeneration;
    const submitted = this.#draft();
    const scope = this.#scope;
    const metadata: ImageMetadata = {
      names: Object.fromEntries(Object.entries(editor.names).filter(([, text]) => text.trim())),
    };
    try {
      const edit = {
        ...metadata,
        framing: editor.framing,
        expectedRevision: editor.image.revision,
      };
      const result = editor.file
        ? await this.api.updateImage(editor.image.id, edit, editor.file)
        : await this.api.updateImage(editor.image.id, edit);
      if (generation !== this.#editorGeneration) return;
      this.#rememberImage(result.image);
      if (this.editor) this.editor.image = result.image;
      scope?.commit(submitted);
      this.#baseline = submitted;
      if (this.editor !== editor) return;
      this.#scope?.dispose();
      this.#scope = undefined;
      this.#leave = undefined;

      this.editor = null;
      if (!this.picker) void this.#history.close(editor.image.id, ["view"]);
      this.#baseline = undefined;
      this.#releaseReplacement();
    } catch (error) {
      if (generation !== this.#editorGeneration) return;
      this.refusal = { field: refusalField(error), code: codeOf(error) };
    } finally {
      this.busy = false;
      this.#reportWriteState();
    }
    if (this.refusal) void this.#feedback.focus(this.shadowRoot!.querySelector("wt-modal")!);
    else await this.#load();
  }
  async #inspectDeletion(image: LibraryImage): Promise<void> {
    if (this.busy || (this.picker && this.batchRunning)) return;
    const generation = ++this.#deleteGeneration;
    this.deleteError = false;
    this.photoDeleted = false;
    try {
      const result = await this.api.getImage(image.id);
      if (this.isConnected && generation === this.#deleteGeneration)
        this.deletion = { image: result.image, uses: result.uses };
    } catch {
      if (this.isConnected && generation === this.#deleteGeneration) this.deleteError = true;
    }
  }
  async #view(image: LibraryImage): Promise<void> {
    const generation = ++this.#viewGeneration;
    this.viewing = { image, uses: null, failure: null };
    try {
      const { uses } = await this.api.getImage(image.id);
      if (generation === this.#viewGeneration) this.viewing = { image, uses, failure: null };
    } catch (error) {
      if (generation === this.#viewGeneration)
        this.viewing = { image, uses: null, failure: { error } };
    }
  }
  /** Closing by Close or a backdrop click leaves focus on the page body, so it is put back on the
   * thumbnail here. */
  async #closeViewer(id: string): Promise<void> {
    this.#viewGeneration++;
    this.viewing = null;
    if (!this.picker) void this.#history.close(id, ["view"]);
    await this.updateComplete;
    this.shadowRoot!.querySelector<HTMLElement>(`[data-test="preview-${CSS.escape(id)}"]`)?.focus();
  }
  #closeOnBackdrop(event: MouseEvent, id: string): void {
    const target = event.composedPath()[0];
    if (!(target instanceof HTMLDialogElement)) return;
    const box = target.getBoundingClientRect();
    if (
      event.clientX < box.left ||
      event.clientX > box.right ||
      event.clientY < box.top ||
      event.clientY > box.bottom
    )
      void this.#closeViewer(id);
  }
  #select(image: LibraryImage): void {
    if (this.batchRunning) return;
    this.#viewGeneration++;
    this.viewing = null;
    this.dispatchEvent(
      new CustomEvent("select-image", { detail: image, bubbles: true, composed: true }),
    );
  }
  #renderViewer() {
    const viewing = this.viewing;
    if (viewing === null) return nothing;
    const name = this.#text(viewing.image.names);
    return html`<wt-modal
      size="wide"
      open
      data-test="image-preview"
      heading=${name}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        void this.#closeViewer(viewing.image.id);
      }}
      @click=${(event: MouseEvent) => this.#closeOnBackdrop(event, viewing.image.id)}
    >
      <div class="viewer">
        <img
          src=${liveMediaImage(viewing.image.filename, "source")}
          alt=${name}
          @load=${(event: Event) => {
            const image = event.currentTarget as HTMLImageElement;
            image.parentElement!.style.setProperty(
              "--photo-ratio",
              String(image.naturalWidth / image.naturalHeight),
            );
          }}
          @error=${(event: Event) =>
            (event.currentTarget as HTMLImageElement).parentElement!.style.removeProperty(
              "--photo-ratio",
            )}
        />
        <section class="uses">
          <h3 id="uses-heading">${t("image.uses")}</h3>
          ${
            viewing.uses === null
              ? this.#usesFeedback(viewing.failure, () => this.#view(viewing.image))
              : viewing.uses.length === 0
                ? html`<wt-card>${emptyReadMessage(t("image.nothing_uses"))}</wt-card>`
                : html`<ul aria-labelledby="uses-heading">
                    ${viewing.uses.map((use) => html`<li>${this.#usage(use)}</li>`)}
                  </ul>`
          }
        </section>
      </div>
      <wt-form-actions slot="footer"
        ><wt-button
          slot="cancel"
          data-test="close-preview"
          variant="secondary"
          @click=${() => void this.#closeViewer(viewing.image.id)}
          >${t(this.picker ? "image.back" : "image.close")}</wt-button
        >${
          this.picker
            ? html`<wt-button
                data-test="select-preview"
                variant="primary"
                ?disabled=${this.batchRunning}
                @click=${() => this.#select(viewing.image)}
                >${t("image.select")}</wt-button
              >`
            : html`<wt-button
                data-test="edit-preview"
                variant="secondary"
                data-own-click
                .href=${photoHref(viewing.image.id, true)}
                @click=${(event: MouseEvent) => followPhoto(event, () => this.#openPhoto(viewing.image, "edit"))}
                >${t("action.edit")}</wt-button
              >`
        }</wt-form-actions
      >
    </wt-modal>`;
  }
  async #delete(): Promise<void> {
    const deletion = this.deletion;
    if (this.busy || deletion === null || deletion.uses.length > 0) return;
    this.busy = true;
    this.deleteError = false;
    try {
      const result = await this.api.deleteImage(deletion.image.id);
      if (!result.deleted) {
        this.deletion = { ...deletion, uses: result.uses };
        return;
      }
      this.#forgetImage(deletion.image.id);
      this.deletion = null;
      this.photoDeleted = true;
    } catch {
      this.deleteError = true;
      return;
    } finally {
      this.busy = false;
    }
    await this.updateComplete;
    await this.#load();
  }
  #renderDelete() {
    if (this.deletion === null) return nothing;
    const { image, uses } = this.deletion;
    const blocked = uses.length > 0;
    const copy: DeleteDialogCopy = {
      heading: t(blocked ? "image.delete_blocked" : "image.confirm"),
      targetDetail: blocked ? this.#usageCount(uses.length) : t("image.delete_unused"),
      irreversible: blocked ? undefined : t("image.confirm_help"),
      cancel: t(blocked ? "image.close" : "image.cancel"),
      confirm: t("image.delete"),
      retry: t("image.retry"),
      refusals: "",
      ends: "",
      removes: "",
      loading: "",
      item: ({ key }) => key,
      refusal: ({ code }) => codeMessage(code),
    };
    return html`<wt-delete-dialog
      open
      .impact=${{
        target: { id: image.id, name: this.#text(image.names) },
        refusals: [],
        ends: [],
        removes: [],
      }}
      .copy=${copy}
      .confirmDisabled=${blocked}
      .submitting=${this.busy}
      .actionError=${this.deleteError ? t("image.delete_error") : ""}
      @wt-delete-confirm=${() => void this.#delete()}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (!this.busy) this.deletion = null;
      }}
      ><img
        slot="media"
        class="delete-thumbnail"
        src=${liveMediaImage(image.filename, "square")}
        alt=""
      />
      ${
        blocked
          ? html`<div class="delete-uses">
              <p>${t("image.delete_blocked_help")}</p>
              ${this.#usageList(uses)}
            </div>`
          : nothing
      }
    </wt-delete-dialog>`;
  }
  #renderEditor() {
    const editor = this.editor;
    if (editor === null) return nothing;
    const config = currentContentLanguages();
    const languages = this.#languages();
    const checked = this.#checked();
    const invalid = [...checked.values()].some(Boolean);
    const refusal = this.refusal;
    const refusedField = refusal !== null && checked.has(refusal.field);
    const errors = new Map(checked);
    if (refusedField && !checked.get(refusal.field))
      errors.set(refusal.field, codeMessage(refusal.code));
    const fileError = errors.get("file") ?? "";
    const failure = this.reloadFailure;
    const deleted = failure && codeOf(failure.error) === "image.not_found";
    const bottom = deleted
      ? t("image.unavailable")
      : refusal && !refusedField
        ? `${t("image.save_error")} ${codeMessage(refusal.code)}`
        : "";
    const image = editor.image;
    const preview = liveMediaImage(image.filename, "square");
    const sourceName = editor.file?.name ?? image.originalFilename;
    const uploaded = formatRecentDate(image.createdAt, currentLocale());
    return html`<wt-modal
      class="photo-editor"
      size=${this.#phone.matches ? nothing : "compact"}
      ?full-screen=${this.#phone.matches}
      fixed-heading
      open
      heading=${t("image.edit")}
      .beforeClose=${this.#leave ? this.#beforeClose : undefined}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.#closeEditor();
      }}
      @keydown=${(event: KeyboardEvent) => {
        if (this.framingOpen) return;
        if (this.busy && event.key === "Escape") event.preventDefault();
        submitOnEnter(event, this.shadowRoot!.querySelector<HTMLElement>("[data-test=save]"));
      }}
    >
      <div class="edit-photo">
        <div class="photo-summary">
          ${
            editor.file || !sameFraming(editor.framing, image.framing)
              ? html`<media-photo-preview
                  .source=${this.#source()}
                  .framing=${editor.framing}
                  .label=${t("image.preview")}
                ></media-photo-preview>`
              : html`<img data-test="preview" src=${preview} alt=${t("image.preview")} />`
          }
          <div class="photo-links">
            <wt-button
              data-test="adjust-framing"
              variant="secondary"
              ?disabled=${this.busy}
              @click=${() => {
                this.framingOpen = true;
              }}
              >${t("image.adjust_framing")}</wt-button
            >
            <wt-file-input
              name="image-file"
              trigger
              accept="image/jpeg,image/png,image/webp"
              .files=${editor.file ? [editor.file] : []}
              error=${fileError}
              ?disabled=${this.busy}
              @wt-change=${(event: CustomEvent<{ files: File[] }>) => {
                event.stopPropagation();
                this.#file(event.detail.files[0] ?? null);
              }}
            >
              <wt-button
                slot="trigger"
                variant="secondary"
                ?disabled=${this.busy}
                aria-invalid=${fileError ? "true" : nothing}
                aria-description=${fileError || nothing}
                >${t("image.replace_photo")}</wt-button
              >
            </wt-file-input>
          </div>
          ${fileError ? html`<p class="error" data-replacement-error>${fileError}</p>` : nothing}
          <div class="photo-details">
            <p>
              ${editor.file ? nothing : `${image.width} × ${image.height} px`}${
                sourceName
                  ? html`${editor.file ? nothing : html` · ${t("image.source_from")} `}<span
                        data-test="photo-filename"
                        >${sourceName}</span
                      >`
                  : nothing
              }
            </p>
            <p>${t("image.uploaded_on").replace("{date}", uploaded)}</p>
          </div>
        </div>
        <div class="fields">
          <h3 class="photo-group">${t("image.name")}</h3>
          ${languages.map((language) => {
            const required = language === config.defaultLanguage;
            const base = contentLanguageCode(language);
            const inherited = required
              ? ""
              : (base === language ? "" : editor.names[base]?.trim()) ||
                editor.names[config.defaultLanguage]?.trim();
            return html`<wt-input
              name=${`name-${language}`}
              label=${contentLanguageDisplayName(language, currentLocale(), installedContentLanguagePresentation()) + (required ? ` (${t("image.default")})` : "")}
              .value=${editor.names[language] ?? ""}
              .inherited=${inherited ? { value: inherited, suffix: t("image.inherited") } : undefined}
              ?required=${required}
              ?disabled=${this.busy}
              error=${errors.get(`name-${language}`)!}
              @wt-change=${(event: CustomEvent<{ value: string }>) => this.#name(language, event.detail.value)}
            ></wt-input>`;
          })}
          ${this.#editorUseList(editor.image.id)}
        </div>
      </div>
      ${
        !deleted && refusal?.code === "image.changed"
          ? html`<wt-button
              data-test="reload-photo"
              variant="secondary"
              ?disabled=${this.reloading}
              @click=${() => void this.#reloadPhoto()}
              >${t("image.reload_photo")}</wt-button
            >`
          : nothing
      }
      ${
        failure && !deleted
          ? imageReadFailure(failure.error, t("image.reload_error"), () => this.#reloadPhoto())
          : nothing
      }
      <wt-form-actions slot="footer" .error=${bottom}
        ><wt-button
          slot="cancel"
          variant="secondary"
          ?disabled=${this.busy}
          @click=${() => {
            if (this.#leave)
              void this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel");
            else this.#closeEditor();
          }}
          >${t("image.cancel")}</wt-button
        ><wt-button
          data-test="save"
          variant=${saveActionState(this.#scope).variant}
          ?disabled=${saveActionState(this.#scope).unchanged || this.busy || this.framingOpen || !!deleted || invalid}
          @click=${() => void this.#save()}
          >${t("image.save")}</wt-button
        ></wt-form-actions
      >
      ${
        this.framingOpen
          ? html`<media-photo-framing-dialog
              .source=${this.#source()}
              .framing=${editor.framing}
              .draftParent=${this}
              .opener=${this.shadowRoot!.querySelector<HTMLElement>("[data-test=adjust-framing]")}
              @done=${(event: CustomEvent<{ framing: ImageFraming }>) => {
                event.stopPropagation();
                void this.#closeFraming(event.detail.framing);
              }}
              @close=${(event: Event) => {
                event.stopPropagation();
                void this.#closeFraming();
              }}
            ></media-photo-framing-dialog>`
          : nothing
      }
    </wt-modal>`;
  }
  #editorUseList(id: string) {
    const uses = this.editorUses;
    if (uses === null)
      return this.#usesFeedback(this.editorUsesError, () =>
        this.#loadEditorUses(id, this.#editorGeneration),
      );
    const heading = uses.length === 0 ? t("image.show_unused") : this.#usageCount(uses.length);
    return html`<section aria-labelledby="edit-photo-uses">
      <h3 id="edit-photo-uses" class="photo-group">${heading}</h3>
      ${uses.length ? this.#usageList(uses) : html`<wt-card>${emptyReadMessage(t("image.nothing_uses"))}</wt-card>`}
    </section>`;
  }
  #usageCount(count: number): string {
    return t(count === 1 ? "image.used_places_one" : "image.used_places").replace(
      "{count}",
      String(count),
    );
  }
  #usageList(uses: ImageUsage[]) {
    return html`<ul class="photo-use-list">
      ${uses.map((use) => html`<li>${this.#usage(use, true)}<span>${t(`image.use_kind_${use.kind}`)}</span></li>`)}
    </ul>`;
  }
  #photoCount() {
    if (this.answeredSearch === null || this.total === 0) return nothing;
    const one = this.total === 1;
    const key =
      this.show === "unused"
        ? "image.unused_count"
        : this.show === "low_resolution"
          ? "image.low_resolution_count"
          : "image.photo_count";
    return html`<p class="photo-count">
      ${t(one ? `${key}_one` : key).replace("{count}", String(this.total))}${this.show === "all" ? html`<span class="unused-count"> · ${t("image.unused_total").replace("{count}", String(this.unusedTotal))}</span>` : nothing}
    </p>`;
  }
  #pager() {
    if (this.total <= PAGE_SIZE) return nothing;
    return html`<nav aria-label=${t("image.page")}>
      <wt-button
        variant="secondary"
        icon="chevron-left"
        aria-label=${t("image.previous")}
        ?disabled=${this.offset === 0}
        @click=${() => {
          this.offset = Math.max(0, this.offset - PAGE_SIZE);
          void this.#load();
        }}
      ></wt-button
      ><span
        >${this.offset + 1}–${Math.min(this.offset + PAGE_SIZE, this.total)}<span
          class="pager-total"
        >
          ${t("image.page_total").replace("{count}", String(this.total))}</span
        ></span
      ><wt-button
        variant="secondary"
        icon="chevron-right"
        aria-label=${t("image.next")}
        ?disabled=${this.offset + PAGE_SIZE >= this.total}
        @click=${() => {
          this.offset += PAGE_SIZE;
          void this.#load();
        }}
      ></wt-button>
    </nav>`;
  }
  override render() {
    const images = this.#batchImages();
    const empty =
      !this.picker &&
      !this.loadError &&
      this.confirmedEmptyLibrary &&
      this.search === "" &&
      this.show === "all" &&
      images.length === 0;
    return html`<header class=${this.picker ? "picker-header" : "library-header"}>
        ${
          this.picker
            ? nothing
            : html`<div>
                <h1>${t("nav.images")}</h1>
                <p class="library-subtitle">${t("image.library_subtitle")}</p>
              </div>`
        }
        <div
          class=${empty ? "header-actions empty-library" : "header-actions"}
          data-test=${empty ? "empty-library" : nothing}
        >
          ${
            empty
              ? html`<wt-icon name="image" aria-hidden="true"></wt-icon>
                  <h2>${t("image.empty_library")}</h2>
                  <p class="empty-library-help">${t("image.empty_library_help")}</p>`
              : nothing
          }
          <div class="upload-actions">
            ${!this.picker && (this.#phone.matches || this.#coarsePointer.matches) ? this.#batchChooser(true) : nothing}
            ${this.#batchChooser()}
            <wt-help-tooltip
              mode="help-mode"
              aria-label=${t("image.upload_many")}
              guide-href=${guidePageHref({ page: "content-and-images", section: "upload" }, currentLocale())}
              >${t("image.upload_help")}</wt-help-tooltip
            >
          </div>
          ${this.picker ? nothing : html`<p>${t("image.formats")}<span class="library-drop-hint"> ${t(empty ? "image.empty_drop_hint" : "image.upload_drop_hint")}</span></p>`}
        </div>
      </header>
      ${this.#renderBatch()}
      ${
        empty
          ? nothing
          : html`<div class=${this.picker ? "filters" : "filters library-filters"}>
              <wt-input
                name="image-search"
                type="search"
                variant="outlined"
                placeholder=${t("image.search")}
                clear-label=${t("image.clear_search")}
                .value=${this.search}
                @wt-change=${(event: CustomEvent<{ value: string }>) => {
                  this.search = event.detail.value;
                  clearTimeout(this.#searchTimer);
                  this.#searchTimer = setTimeout(() => this.#filter(), 250);
                  this.#saveListView();
                }}
              ></wt-input>
              ${
                this.picker
                  ? nothing
                  : html`<wt-combobox
                      name="image-show"
                      label=${t("image.show")}
                      search="auto"
                      .options=${SHOW_OPTIONS.map((value) => ({
                        value,
                        label: t(`image.show_${value}`),
                      }))}
                      .value=${this.show}
                      @wt-change=${(event: CustomEvent<{ value: ImageShow }>) => {
                        event.stopPropagation();
                        if (this.show === event.detail.value) return;
                        this.show = event.detail.value;
                        this.#filter();
                      }}
                      ><wt-help-tooltip
                        slot="help"
                        mode="help-mode"
                        aria-label=${t("image.show_help_label")}
                        guide-href=${guidePageHref({ page: "content-and-images", section: "find" }, currentLocale())}
                        >${t("image.show_help")}</wt-help-tooltip
                      ></wt-combobox
                    >`
              }
              <wt-combobox
                name="image-sort"
                label=${t("image.sort")}
                search="auto"
                .options=${Object.entries(SORT_OPTIONS).map(([value, option]) => ({
                  value,
                  label: t(option.label),
                }))}
                .value=${this.sort}
                @wt-change=${(event: CustomEvent<{ value: ImageSort }>) => {
                  event.stopPropagation();
                  if (event.detail.value === this.sort) return;
                  this.sort = event.detail.value;
                  this.#filter();
                }}
              ></wt-combobox>
            </div>`
      }
      ${this.dragCount !== null ? html`<div class="drop-overlay" data-test="drop-overlay" role="status"><span>${this.dragCount ? t(this.dragCount === 1 ? "image.drop_count_one" : "image.drop_count").replace("{count}", String(this.dragCount)) : t("image.drop_unknown")}</span></div>` : nothing}
      ${this.photoError ? imageReadFailure(this.photoError.error, t("image.photo_load_error"), () => this.#restorePhoto()) : nothing}
      ${this.loadError && !this.#bothOffline() ? imageReadFailure(this.loadError.error, t("image.load_error"), () => this.#load()) : nothing}
      <div class="photo-status" role="status" data-test="photo-status">
        ${
          this.photoDeleted
            ? html`<wt-notice
                role="none"
                @wt-notice-gone=${() => {
                  this.photoDeleted = false;
                }}
                >${t("image.photo_deleted")}</wt-notice
              >`
            : nothing
        }
      </div>
      <div class="page-tools">${this.picker ? nothing : this.#photoCount()}${this.#pager()}</div>
      ${this.#refusalActions.render(this.photoRefusal, t("image.close"))}
      ${this.#deleteRefusal.render(this.deleteError && this.deletion === null ? t("image.delete_error") : null, t("image.close"))}
      <div class=${this.picker ? "grid" : "grid library-grid"}>
        ${images.map((image) => {
          const name = this.#text(image.names);
          return html`<article data-image=${image.id}>
            <div class="thumbnail">
              <a
                data-own-click
                href=${photoHref(image.id)}
                class="thumb"
                data-test=${`preview-${image.id}`}
                aria-label=${`${t("image.preview_open")}: ${name}`}
                @keydown=${pressLinkOnSpace}
                @click=${(event: MouseEvent) => followPhoto(event, () => this.#openPhoto(image))}
              >
                <img
                  src=${liveMediaImage(image.filename, "square")}
                  alt=${name}
                  loading="lazy" /></a
              >${this.#createdIds.has(image.id) ? html`<span data-new>${t("image.new")}</span>` : nothing}
            </div>
            <div class="tile-title">
              <div class="tile-details">
                <h2>${name}</h2>
                <p class="photo-use">
                  ${image.usageCount > 0 ? html`<wt-icon name="link"></wt-icon>${t("image.used_in").replace("{count}", String(image.usageCount))}` : t("image.show_unused")}
                </p>
                ${isLowResolution(image) ? html`<p class="photo-warning"><wt-icon name="warning"></wt-icon>${t("image.show_low_resolution")}</p>` : nothing}
              </div>
              <wt-row-actions
                @keydown=${pressLinkOnSpace}
                label=${`${t("image.actions")}: ${name}`}
              >
                ${itemEditLink({ test: `edit-${image.id}`, href: photoHref(image.id, true), disabled: this.picker && this.batchRunning, label: `${t("action.edit")}: ${name}`, content: t("action.edit"), open: () => this.#openPhoto(image, "edit") })}
                ${
                  this.picker
                    ? nothing
                    : itemEditLink({
                        test: `frame-${image.id}`,
                        href: framingHref(image.id),
                        disabled: false,
                        content: t("image.adjust_framing"),
                        icon: "image",
                        open: () => this.#openPhoto(image, "framing"),
                      })
                }
                ${rowActionTail(true, [
                  html`<wt-button
                    icon="menu-delete"
                    variant="danger"
                    data-test=${`delete-${image.id}`}
                    ?disabled=${this.picker && this.batchRunning}
                    aria-label=${`${t("image.delete_dialog")}: ${name}`}
                    @click=${() => void this.#inspectDeletion(image)}
                    >${t("image.delete_dialog")}</wt-button
                  >`,
                ])}
              </wt-row-actions>
            </div>
            ${this.picker ? html`<wt-button class="use" variant="secondary" data-test=${`select-${image.id}`} aria-label=${`${t("image.select")}: ${name}`} ?disabled=${this.batchRunning} @click=${() => this.#select(image)}>${t("image.select")}</wt-button>` : nothing}
          </article>`;
        })}
      </div>
      ${
        !empty && images.length === 0 && !this.loadError
          ? imageReadFeedback(
              this.firstRead,
              this.answeredSearch === this.search && this.total === 0,
              this.picker,
              this.search,
              this.show,
              () => {
                this.search = "";
                this.show = "all";
                this.#filter();
              },
            )
          : nothing
      }
      ${this.#pager()} ${this.#renderEditor()} ${this.#renderViewer()} ${this.#renderDelete()}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-image-library": ImageLibrary;
  }
}
