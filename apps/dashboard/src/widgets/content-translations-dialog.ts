import { translationFilters } from "./content-translations-filters.js";
import { translationDialogStyles } from "./content-translations-dialog-styles.js";
import { openTranslationReview } from "./content-translations-review.js";
import { dashboardReadNotice, dashboardReadNoticeStyles } from "./dashboard-read-notice.js";
import { FirstListRead } from "./first-list-read.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { installedContentLanguagePresentation } from "@waitron/country-packs";
import { LocaleChangeController } from "../state/locale-controller.js";
import { LitElement, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  contentLanguageDisplayName,
  type ContentLanguages,
  MENU_TRANSLATION_KINDS,
} from "@waitron/shared";
import { QueryController, tableNoMatches } from "@waitron/dashboard-kit";
import {
  baseStyles,
  draftScopeFor,
  saveActionState,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import {
  translationCellKey,
  type TranslationCellEdit,
  type TranslationCellRef,
  type TranslationReferenceQuery,
  type TranslationRef,
} from "@waitron/menu/src/content-translation-types.js";
import type { DashboardApi } from "../api/client.js";
import { QUERY_DEPENDENCIES } from "../api/live-queries.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { requestProductEdit } from "../navigation.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { sameValue } from "./product-editor-model.js";
import { TranslationDrafts, type ReviewChoice } from "./content-translations-model.js";
import { TranslationPages } from "./content-translations-pages.js";
import {
  ContentTranslationWindow,
  type TranslationWindowChange,
} from "./content-translations-window.js";
import { formatCount } from "./content-suggestions-bar.js";

type Batch = { edits: TranslationCellEdit[] };
type Refusal = { cell: TranslationCellRef; message: string };
@customElement("dashboard-content-translations-dialog")
export class ContentTranslationsDialog extends LitElement {
  constructor() {
    super();
    new LocaleChangeController(this);
  }
  static override styles = [
    dashboardReadNoticeStyles,
    baseStyles,
    emptyReadMessageStyles,
    translationDialogStyles,
  ];
  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) config: ContentLanguages | null = null;
  @property() language = "";
  @property() initialShow: TranslationReferenceQuery["show"] = "review";
  @property() reviewLanguage = "";
  @property({ attribute: false }) opener: HTMLElement | null = null;
  @property({ type: Boolean }) open = false;
  readonly #firstRead = new FirstListRead(this, () => this.open && (this.loading || this.reading));
  @state() private reader?: TranslationPages;
  @state() private loading = false;
  @state() private busy = false;
  @state() private reading = false;
  @state() private attempted = false;
  @state() private readError: { error: unknown } | null = null;
  @state() private actionError = "";
  @state() private refused: readonly Refusal[] = [];
  @state() private kind = "";
  @state() private search = "";
  @state() private width: "phone" | "desktop" = "desktop";
  @state() private uncertain: Batch | null = null;
  @state() private batchReview: readonly TranslationCellRef[] = [];
  #kinds: readonly TranslationRef["kind"][] = [];
  #generation = 0;
  #readSequence = 0;
  #searchTimer?: number;
  #pendingSearch?: string;
  #personal = "";
  #scope?: DraftScope<Batch>;
  #leave?: LeaveCoordinator;
  readonly #media = matchMedia("(max-width: 600px)");
  readonly #resize = () => {
    const width = this.#media.matches ? "phone" : "desktop";
    if (this.width === width) return;
    this.width = width;
  };
  readonly #queries = new QueryController(
    this,
    () => this.api?.liveData,
    (error) => {
      if (this.open) this.readError = { error };
    },
  );
  readonly #beforeClose = async (reason: LeaveReason) =>
    !this.busy &&
    (!this.#leave ||
      (await this.#leave.request({ scopes: [this], reason, proceed() {} })) === "proceeded");

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
    this.width = this.#media.matches ? "phone" : "desktop";
    this.#media.addEventListener("change", this.#resize);
    if (this.open && this.reader) void this.#resume();
  }
  override disconnectedCallback(): void {
    clearTimeout(this.#searchTimer);
    this.#pendingSearch = undefined;
    this.#generation++;
    this.#queries.release("translations");
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    this.#media.removeEventListener("change", this.#resize);
    this.busy = false;
    super.disconnectedCallback();
  }
  protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
    if (
      changed.has("open") ||
      (this.open &&
        (changed.has("initialShow") ||
          changed.has("reviewLanguage") ||
          (changed.has("language") &&
            !this.busy &&
            !this.uncertain &&
            !this.reader?.drafts.staged((_, origin) => origin === "personal" || origin === "undone")
              .length)))
    ) {
      clearTimeout(this.#searchTimer);
      this.#pendingSearch = undefined;
      this.#generation++;
      this.reader?.close();
      this.reader = undefined;
      this.#queries.release("translations");
      this.#scope?.dispose();
      this.#scope = undefined;
      this.#leave = undefined;
      this.busy = false;
      this.reading = false;
      this.attempted = false;
      this.readError = null;
      this.actionError = "";
      this.refused = [];
      this.uncertain = null;
      this.batchReview = [];
      this.search = "";
      this.kind = "";
      this.#kinds = [];
      this.#show = this.initialShow;
      this.#reviewLanguages = this.reviewLanguage ? [this.reviewLanguage] : undefined;
      this.#reviewTarget = undefined;
      if (this.open) void this.#open();
    }
    if (this.open && this.reader && !this.#scope) {
      const { scope, coordinator } = draftScopeFor<Batch>(this, {
        id: this,
        current: () => this.reader!.drafts.personalSubmission(),
        snapshot: (value) => structuredClone(value),
        equal: sameValue,
        restore: () => {
          const reader = this.reader!;
          reader.drafts = new TranslationDrafts(
            reader.page?.config ?? this.config!,
            reader.page?.rows.flatMap((row) => row.cells) ?? [],
            reader.review.offersFor(reader.index),
          );
          this.refused = [];
          this.attempted = false;
          this.uncertain = null;
          this.requestUpdate();
        },
      });
      this.#scope = scope;
      this.#leave = coordinator;
      scope.commit({ edits: [] });
    }
  }
  #show: TranslationReferenceQuery["show"] = "review";
  #reviewLanguages?: string[];
  #reviewTarget?: TranslationRef;
  async #open(): Promise<void> {
    const generation = this.#generation;
    this.loading = true;
    try {
      const config = this.config ?? (await this.api.getContentLanguages());
      if (generation !== this.#generation || !this.open || !this.isConnected) return;
      const client = this.api.background ?? this.api;
      const review = await openTranslationReview(
        client,
        config,
        this.#reviewLanguages ?? config.languages,
        this.api,
        {
          show: this.#show,
          ...(this.kind ? { kind: this.kind as TranslationRef["kind"] } : {}),
          ...(this.search.trim() ? { search: this.search.trim() } : {}),
        },
      );
      if (generation !== this.#generation || !this.open || !this.isConnected) return;
      const reader = new TranslationPages(client, config, review);
      this.reader = reader;
      await this.#read(() => reader.moveTo(reader.review.indexOf(this.#reviewTarget)));
      if (generation === this.#generation && this.open) await this.#watch(reader, generation);
    } catch (error) {
      if (generation === this.#generation && this.open) this.readError = { error };
    } finally {
      if (generation === this.#generation) this.loading = false;
    }
  }
  async #resume(): Promise<void> {
    const reader = this.reader!,
      generation = this.#generation;
    await this.#read(async () => {
      await reader.refresh();
      if (generation === this.#generation && this.open) this.#snapshot();
    });
    if (generation === this.#generation && this.open && this.isConnected)
      await this.#watch(reader, generation);
  }
  async #watch(reader: TranslationPages, generation: number): Promise<void> {
    let first = true;
    await this.#queries.watch(
      "translations",
      {
        key: JSON.stringify(["translation-editor", generation]),
        dependencies: QUERY_DEPENDENCIES.getContentTranslationTargets.map((type) => ({ type })),
        refreshMs: 60_000,
        quietWhileConnected: true,
        read: async () => {
          if (first) {
            first = false;
            return;
          }
          if (this.busy || this.reading || !reader.drafts.staged().length) return;
          const sequence = ++this.#readSequence;
          try {
            await reader.refresh();
          } finally {
            if (generation === this.#generation && sequence === this.#readSequence)
              this.reading = false;
          }
        },
      },
      () => {
        if (generation === this.#generation && this.open) this.#snapshot();
      },
    );
  }
  #snapshot(): void {
    const reader = this.reader!;
    if (reader.page) this.#kinds = reader.page.kinds ?? MENU_TRANSLATION_KINDS;
    this.readError = reader.readError === null ? null : { error: reader.readError };
    this.#notifyDraft();
    this.requestUpdate();
  }
  async #read(operation: () => Promise<void>): Promise<void> {
    const generation = this.#generation;
    const sequence = ++this.#readSequence;
    this.reading = true;
    try {
      await operation();
      if (
        generation === this.#generation &&
        sequence === this.#readSequence &&
        this.open &&
        this.isConnected
      )
        this.#snapshot();
    } finally {
      if (generation === this.#generation && sequence === this.#readSequence) this.reading = false;
    }
  }
  #change(event: CustomEvent<TranslationWindowChange>): void {
    event.stopPropagation();
    this.refused = this.refused.filter(
      (fault) => translationCellKey(fault.cell) !== translationCellKey(event.detail.cell),
    );
    this.#notifyDraft();
    this.requestUpdate();
  }
  async #advance(reader: TranslationPages, index: number) {
    this.#reviewTarget = reader.review.target(index);
    await this.#read(() => reader.moveTo(index));
    await this.updateComplete;
    const window = this.#window();
    await window?.updateComplete;
    if (reader === this.reader && this.shadowRoot?.activeElement?.localName !== "wt-combobox")
      window?.shadowRoot?.querySelector("a")?.focus();
  }
  async #move(index: number, filters?: Partial<TranslationReferenceQuery>) {
    const reader = this.reader!;
    if (
      this.busy ||
      (this.reading && !filters) ||
      this.uncertain ||
      !(await this.#beforeClose("navigation")) ||
      reader !== this.reader
    ) {
      this.requestUpdate();
      return;
    }
    this.refused = [];
    this.actionError = "";
    this.attempted = false;
    this.batchReview = [];
    if (filters) {
      this.#generation++;
      this.reading = false;
      this.#reviewTarget ??= reader?.page?.rows[0];
      this.#reviewLanguages = filters.languages ?? this.#reviewLanguages;
      this.#show = filters.show ?? this.#show;
      this.kind = filters.kind ?? this.kind;
      this.search = filters.search ?? this.search;
      this.#scope?.dispose();
      this.#scope = undefined;
      this.#leave = undefined;
      this.reader = undefined;
      await this.#open();
    } else await this.#advance(reader, index);
  }
  #notifyDraft(): void {
    this.#window()?.requestUpdate();
    const personal = JSON.stringify(this.reader!.drafts.personalSubmission());
    if (personal === this.#personal) return;
    this.#personal = personal;
    this.#scope?.changed();
  }
  #window(): ContentTranslationWindow | null {
    return this.shadowRoot?.querySelector("dashboard-content-translation-window") ?? null;
  }
  #count() {
    return this.reader?.drafts.staged().length ?? 0;
  }
  #state() {
    return saveActionState(undefined, {
      savableAtOpen: this.#count() > 0 || this.uncertain !== null,
    });
  }
  #keep(): Batch | null {
    if (this.uncertain || this.#count()) return null;
    const batch = this.reader?.drafts.keepSubmission();
    return batch?.edits.length ? batch : null;
  }
  #faults(): Refusal[] {
    return [
      ...this.refused,
      ...this.batchReview.map((cell) => ({ cell, message: t("translations.batch_review") })),
      ...(this.reader?.drafts.validate() ?? []).map((fault) => ({
        cell: fault.cell,
        message: t(`translations.${fault.message}`),
      })),
    ];
  }
  async #next(reader: TranslationPages): Promise<void> {
    this.dispatchEvent(new CustomEvent("translation-reviewed"));
    this.attempted = false;
    await this.#advance(
      reader,
      this.#show === "everything" && reader.index + 1 === reader.review.total
        ? reader.index
        : reader.index + 1,
    );
  }
  async #save(): Promise<void> {
    const reader = this.reader;
    const keep = this.#keep();
    if (
      !reader ||
      this.busy ||
      this.loading ||
      this.reading ||
      this.batchReview.length > 0 ||
      (!keep && this.#state().unchanged) ||
      this.#window()?.hasRejectedEdits
    )
      return;
    this.attempted = true;
    const invalid = !this.uncertain && reader.drafts.validate()[0];
    if (invalid) {
      await this.#reveal(invalid.cell);
      return;
    }
    const submitted = keep ?? this.uncertain ?? reader.drafts.submission();
    if (!submitted.edits.length) return;
    const generation = this.#generation;
    this.busy = true;
    this.actionError = "";
    this.refused = [];
    try {
      const result = await reader.review.save(submitted);
      if (generation !== this.#generation || !this.open || !this.isConnected) return;
      const leaving = this.#leave?.isAsking();
      reader.drafts.commit(submitted, result.saved);
      this.#scope?.commit({ edits: [] });
      this.uncertain = null;
      if (reader.drafts.personalSubmission().edits.length || this.#count()) {
        this.#scope?.changed();
        this.requestUpdate();
        return;
      }
      if (!leaving) {
        await this.#next(reader);
        return;
      }
      this.shadowRoot!.querySelector("wt-modal")!.closeAfter("saved");
      this.open = false;
      this.dispatchEvent(
        new CustomEvent("translations-saved", { detail: result, bubbles: true, composed: true }),
      );
    } catch (error) {
      if (generation !== this.#generation || !this.open || !this.isConnected) return;
      const params = (error as { params?: Record<string, unknown> } | null)?.params ?? {};
      const code = (error as { code?: unknown } | null)?.code;
      const unconfirmed =
        typeof code !== "string" || code.startsWith("connection.") || code === "server.internal";
      if (keep && unconfirmed) {
        await this.#read(() => reader.refresh());
        if (generation !== this.#generation || !this.open || !this.isConnected || reader.readError)
          return;
        if (reader.drafts.keepSubmission().edits.length)
          this.actionError = t("translations.uncertain");
        else await this.#next(reader);
        return;
      }
      this.uncertain = unconfirmed ? submitted : null;
      const message = this.uncertain
        ? t("translations.uncertain")
        : codeMessage(typeof params.causeCode === "string" ? params.causeCode : codeOf(error));
      const cell = submitted.edits.find(
        (edit) =>
          edit.kind === params.kind &&
          edit.id === params.id &&
          edit.language === params.language &&
          edit.field === params.field,
      );
      if (code === "content.translation_stale") {
        await this.#read(() => reader.refresh());
        if (
          generation === this.#generation &&
          !submitted.edits.some((edit) => reader.drafts.changed(edit))
        )
          this.actionError = message;
        return;
      }
      if (cell) {
        this.refused = [{ cell, message }];
        this.busy = false;
        await this.#reveal(cell);
      } else this.actionError = message;
    } finally {
      if (generation === this.#generation) this.busy = false;
    }
  }
  async #reviewBatch(): Promise<void> {
    const reader = this.reader,
      submitted = this.uncertain,
      generation = this.#generation;
    if (!reader || !submitted || this.busy || this.reading) return;
    if (!reader.drafts.beginReview(submitted)) return;
    await this.#read(() => reader.refresh());
    if (generation !== this.#generation || !this.open || !this.isConnected || reader.readError)
      return;
    this.batchReview = submitted.edits.map(({ kind, id, language, field }) => ({
      kind,
      id,
      language,
      field,
    }));
    this.uncertain = null;
    this.actionError = "";
    this.refused = [];
    this.#notifyDraft();
    this.requestUpdate();
  }
  async #reveal(cell: TranslationCellRef): Promise<void> {
    const generation = this.#generation;
    await this.updateComplete;
    if (generation !== this.#generation || !this.open || !this.isConnected) return;
    if (await this.#window()?.focusCell(cell)) return;
    const panel = [...this.shadowRoot!.querySelectorAll<HTMLElement>("[data-review]")].find(
      (element) => element.dataset.review === translationCellKey(cell),
    );
    panel?.focus();
  }
  #reviewCell(cell: TranslationCellRef, choice: ReviewChoice): void {
    if (this.busy || this.reading || this.uncertain || !this.reader) return;
    const current = this.reader.drafts.current(cell);
    if (!current || (choice === "keep" && !this.reader.drafts.canKeep(cell))) return;
    this.reader.drafts.review([current], new Map([[translationCellKey(cell), choice]]));
    this.batchReview = this.batchReview.filter(
      (ref) => translationCellKey(ref) !== translationCellKey(cell),
    );
    this.refused = this.refused.filter(
      (fault) => translationCellKey(fault.cell) !== translationCellKey(cell),
    );
    this.#notifyDraft();
    this.requestUpdate();
  }
  #reviews() {
    const draft = this.reader?.drafts;
    if (!draft) return nothing;
    return draft
      .staged()
      .filter(
        (cell) =>
          draft.changed(cell) ||
          this.batchReview.some((ref) => translationCellKey(ref) === translationCellKey(cell)),
      )
      .map((cell) => {
        const old = draft.baseline(cell)!,
          current = draft.current(cell);
        const name = `${old.staffText ?? cell.id} · ${this.#name(cell.language)} · ${t(cell.field === "name" ? "units.name" : "units.abbreviation")}`;
        return html`<section
          class="review"
          data-review=${translationCellKey(cell)}
          role="group"
          aria-label=${name}
          tabindex="-1"
        >
          <p>${name}</p>
          <p>
            ${t(this.batchReview.some((ref) => translationCellKey(ref) === translationCellKey(cell)) ? "translations.batch_review" : "translations.changed")}
          </p>
          <dl>
            <dt>${t("translations.old")}</dt>
            <dd lang=${cell.language}>${old.effectiveText ?? ""}</dd>
            <dt>${t("translations.current")}</dt>
            <dd lang=${cell.language}>${current?.effectiveText ?? ""}</dd>
            <dt>${t("translations.draft")}</dt>
            <dd lang=${cell.language}>${draft.value(cell)}</dd>
          </dl>
          <div class="review-actions">
            ${(["keep", "replace", "discard"] as const).map(
              (choice) =>
                html`<wt-button
                  data-choice=${choice}
                  variant=${choice === "keep" && draft.canKeep(cell) ? "primary" : "secondary"}
                  ?disabled=${this.busy || this.reading || this.uncertain !== null || (choice === "keep" && !draft.canKeep(cell))}
                  @click=${() => this.#reviewCell(cell, choice)}
                  >${t(`translations.${choice}`)}</wt-button
                >`,
            )}
          </div>
        </section>`;
      });
  }
  #openProduct(row: TranslationRef): void {
    const proceed = () => requestProductEdit(this, row.id);
    if (this.#leave) void this.#leave.request({ scopes: [this], reason: "navigation", proceed });
    else proceed();
  }
  #closed(event: Event): void {
    event.stopPropagation();
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new CustomEvent("translations-closed", { bubbles: true, composed: true }));
  }
  #name(language: string, standalone = true): string {
    return contentLanguageDisplayName(
      language,
      currentLocale(),
      installedContentLanguagePresentation(),
      standalone,
    );
  }
  override render() {
    const reader = this.reader,
      draft = reader?.drafts;
    const config = reader?.page?.config ?? this.config;
    const opening = this.#show === "outdated" && (this.loading || this.reading);
    const keep = this.#keep() !== null || (opening && !this.uncertain && !this.#count());
    const action = keep ? { variant: "secondary" as const, unchanged: false } : this.#state();
    const faults = this.#faults();
    const locked = this.busy || this.uncertain !== null;
    const review = reader?.review;
    const last = this.#show === "everything" && review && reader.index + 1 === review.total;
    const finished = review && reader.index === review.total;
    const closeOnly = finished;
    const compact = closeOnly && review?.total !== 0 && !this.kind && !this.search.trim();
    const fields =
      reader && config
        ? html`<dashboard-content-translation-window
            .rows=${reader.page?.rows ?? []}
            .actions=${review ? this.shadowRoot?.querySelector("wt-form-actions") : null}
            .languages=${review?.languages ?? config.languages}
            .width=${this.width}
            .drafts=${draft!}
            .disabled=${locked || this.batchReview.length > 0}
            .errors=${this.attempted ? faults : this.refused}
            @translation-change=${this.#change}
            @translation-open=${(event: CustomEvent<{ row: TranslationRef }>) => {
              event.stopPropagation();
              this.#openProduct(event.detail.row);
            }}
            >${
              review
                ? html`<div class="position">
                    <wt-icon-button
                      data-test="previous"
                      icon="chevron-left"
                      label=${t("translations.previous")}
                      ?disabled=${locked || this.reading || !reader.index}
                      @click=${() => void this.#move(reader.index - 1)}
                    ></wt-icon-button>
                    ${fill("translations.position", { position: formatCount(reader.index + 1), total: formatCount(review.total) })}
                  </div>`
                : nothing
            }</dashboard-content-translation-window
          >`
        : nothing;
    return html`<wt-modal
      data-test="translations-dialog"
      size=${compact ? "compact" : "wide"}
      .height=${!compact && this.width === "desktop" ? "medium" : undefined}
      .open=${this.open}
      .opener=${this.opener}
      .beforeClose=${this.#beforeClose}
      heading=${t("translations.review_title")}
      @wt-close=${this.#closed}
    >
      ${
        config && !compact
          ? translationFilters(
              config,
              {
                languages: this.#reviewLanguages ?? config.languages,
                show: this.#show,
                kind: this.kind as TranslationRef["kind"],
                search: this.#pendingSearch ?? this.search,
              },
              this.#kinds,
              finished && review.total ? undefined : review?.total,
              locked,
              (code) => this.#name(code),
              (update) => {
                clearTimeout(this.#searchTimer);
                const apply = () => {
                  const search = this.#pendingSearch;
                  this.#pendingSearch = undefined;
                  void this.#move(0, { search, ...update });
                };
                if (update.search === undefined) apply();
                else {
                  this.#pendingSearch = update.search;
                  this.#searchTimer = window.setTimeout(apply, 200);
                }
              },
            )
          : nothing
      }
      ${
        closeOnly
          ? html`<div data-test="complete">
              ${emptyReadMessage(
                !review.total && (this.search.trim() || this.kind || this.#show === "everything")
                  ? tableNoMatches()
                  : !review.total && this.#show === "missing"
                    ? t("content_gaps.none")
                    : t("translations.review_complete"),
              )}
            </div>`
          : nothing
      }
      ${
        this.readError
          ? html`<div data-test="read-error">
              ${dashboardReadNotice(this.readError.error, () => (reader ? this.#read(() => reader.refresh()) : this.#open()), this.#show === "missing" ? t("content_gaps.load_error") : this.#show === "review" ? t("suggestions.load_error") : undefined, this.loading || this.reading)}
            </div>`
          : nothing
      }
      ${review && !finished ? html`${fields} ${this.#reviews()}` : nothing}
      ${this.loading || this.reading ? this.#firstRead.render() : nothing}
      <wt-form-actions slot="footer" .error=${this.actionError}>
        ${
          this.uncertain
            ? html`<wt-button
                data-test="review-batch"
                slot="secondary"
                variant="secondary"
                ?disabled=${this.busy || this.reading}
                @click=${() => void this.#reviewBatch()}
                >${t("translations.review_batch")}</wt-button
              >`
            : nothing
        }
        ${!finished && !last ? html`<wt-button data-test="skip" slot="secondary" variant="secondary" ?disabled=${!review || locked || this.reading || !!this.readError} @click=${() => reader && void this.#move(reader.index + 1)}>${t("add_to_menus.skip")}</wt-button>` : nothing}
        <wt-button
          data-test="close"
          slot="cancel"
          variant="secondary"
          ?disabled=${this.busy}
          @click=${() => void this.shadowRoot!.querySelector("wt-modal")!.requestClose("navigation")}
          >${t("action.close")}</wt-button
        >
        ${
          closeOnly
            ? nothing
            : html`<wt-button
                data-test="save"
                variant=${action.variant}
                ?loading=${this.busy}
                ?disabled=${action.unchanged || this.loading || this.reading || this.batchReview.length > 0 || Boolean(this.#window()?.hasRejectedEdits) || (!this.uncertain && this.attempted && faults.some((fault) => !this.refused.includes(fault)))}
                @click=${(event: MouseEvent) => {
                  if (!keep || event.detail <= 1) void this.#save();
                }}
                >${t(keep ? "translations.keep_as_is" : this.uncertain ? "translations.retry_batch" : last ? "action.save" : "translations.save_next")}</wt-button
              >`
        }
      </wt-form-actions>
    </wt-modal>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-content-translations-dialog": ContentTranslationsDialog;
  }
}
