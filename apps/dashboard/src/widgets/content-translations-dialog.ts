import { translationFilters, translationFilter } from "./content-translations-filters.js";
import { translationDialogStyles } from "./content-translations-dialog-styles.js";
import { openTranslationReview } from "./content-translations-review.js";
import { dashboardReadNotice, dashboardReadNoticeStyles } from "./dashboard-read-notice.js";
import { FirstListRead } from "./first-list-read.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { installedContentLanguagePresentation } from "@waitron/country-packs";
import { LocaleChangeController } from "../state/locale-controller.js";
import { LitElement, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import type { ContentSuggestionView } from "@waitron/menu/src/content-suggestion-types.js";
import {
  contentLanguageDisplayName,
  isRegionalContentLanguage,
  mainContentLanguages,
  type ContentLanguages,
  MENU_TRANSLATION_KINDS,
} from "@waitron/shared";
import { QueryController, tableNoMatches } from "@waitron/dashboard-kit";
import {
  baseStyles,
  draftScopeFor,
  saveActionState,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-switch.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import {
  translationCellKey,
  type TranslationCellEdit,
  type TranslationCellRef,
  type MissingIn,
  type TranslationReferenceQuery,
  type TranslationRef,
} from "@waitron/menu/src/content-translation-types.js";
import type { DashboardApi } from "../api/client.js";
import { QUERY_DEPENDENCIES } from "../api/live-queries.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { leftToBrowser, requestProductEdit } from "../navigation.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { sameValue } from "./product-editor-model.js";
import {
  TranslationDrafts,
  type DraftSelection,
  type ReviewChoice,
} from "./content-translations-model.js";
import { TranslationPages, type TranslationSelection } from "./content-translations-pages.js";
import {
  ContentTranslationWindow,
  translationEditorHref,
  translationColumns,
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
  @property({ type: Boolean }) allNames = false;
  @property({ type: Boolean }) languageView = false;
  @property({ type: Boolean }) reviewNames = false;
  @property({ attribute: false }) opener: HTMLElement | null = null;
  @state() private showEveryLanguage = false;
  @property({ type: Boolean }) open = false;
  readonly #firstRead = new FirstListRead(
    this,
    () => this.open && (this.loading || (this.reviewNames && this.reading)),
  );
  @state() private reader?: TranslationPages;
  @state() private loading = false;
  @state() private busy = false;
  @state() private reading = false;
  @state() private attempted = false;
  @state() private readError: { error: unknown } | null = null;
  @state() private actionError = "";
  @state() private refused: readonly Refusal[] = [];
  @state() private missing = "";
  @state() private kind = "";
  @state() private search = "";
  @state() private anchor = "";
  @state() private staged = false;
  @state() private width: "phone" | "desktop" = "desktop";
  @state() private uncertain: Batch | null = null;
  @state() private batchReview: readonly TranslationCellRef[] = [];
  @state() private suggestionAction = "";
  @state() private staleSuggestions = new Set<string>();
  readonly #discardedSuggestions = new Set<string>();
  @state() private suggestionError = "";
  #showChanged = false;
  #generation = 0;
  #readSequence = 0;
  #personal = "";
  #scope?: DraftScope<Batch>;
  #leave?: LeaveCoordinator;
  readonly #media = matchMedia("(max-width: 600px)");
  readonly #resize = () => {
    const width = this.#media.matches ? "phone" : "desktop";
    if (this.width === width) return;
    this.width = width;
    if (this.reader && this.open) void this.#select({ width });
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
    this.#generation++;
    this.#queries.release("translations");
    this.#queries.release("suggestion-run");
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
        ["initialShow", "reviewLanguage", "language", "allNames"].some((key) => changed.has(key)))
    ) {
      this.#generation++;
      this.reader?.close();
      this.reader = undefined;
      this.#queries.release("translations");
      this.#queries.release("suggestion-run");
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
      this.suggestionError = "";
      this.staleSuggestions = new Set();
      this.search = "";
      this.kind = "";
      this.staged = false;
      this.anchor = this.language;
      this.showEveryLanguage = !this.languageView;
      this.missing = this.allNames ? "all" : this.language;
      this.#show = this.initialShow;
      this.#reviewLanguages = this.reviewLanguage ? [this.reviewLanguage] : undefined;
      this.#reviewTarget = undefined;
      this.#showChanged = false;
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
          );
          reader.drafts.suggest(reader.suggestions?.suggestions ?? [], this.#selection());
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
      const reader = new TranslationPages(
        {
          items: (query) => client.getContentTranslationTargets(query),
          cells: (refs) => client.getContentTranslationCells(refs),
          suggestions: (query) => client.getContentSuggestions(query),
        },
        config,
        this.language,
        () => this.#selection(),
      );
      if (this.reviewNames) {
        reader.review = await openTranslationReview(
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
        this.reader = reader;
        await this.#read(() => reader.moveTo(reader.review!.indexOf(this.#reviewTarget)));
        return;
      }
      this.reader = reader;
      await reader.open({
        width: this.width,
        languageView: this.languageView,
        ...(this.allNames ? { missing: { mode: "all" } } : {}),
      });
      if (generation !== this.#generation || !this.open || !this.isConnected) return;
      this.#snapshot();
      await this.#watch(reader, generation);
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
      await reader.refreshSuggestions();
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
    let firstSuggestions = true;
    await this.#queries.watch(
      "suggestion-run",
      {
        key: JSON.stringify(["translation-suggestions", generation]),
        dependencies: QUERY_DEPENDENCIES.getContentSuggestions.map((type) => ({ type })),
        refreshMs: 60_000,
        read: async () => {
          if (firstSuggestions) {
            firstSuggestions = false;
            return;
          }
          await reader.refreshSuggestions();
        },
      },
      () => {
        if (generation === this.#generation && this.open) this.#snapshot();
      },
    );
  }
  #snapshot(): void {
    const reader = this.reader!;
    for (const id of this.#discardedSuggestions) reader.drafts.discardSuggestion(id);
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
  async #select(selection: Partial<TranslationSelection>): Promise<void> {
    if (!this.reader || this.busy || this.uncertain) return;
    await this.#read(() => this.reader!.select(selection));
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
    this.#reviewTarget = reader.review?.target(index);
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
      this.readError = null;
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
  #selection(): DraftSelection | undefined {
    if (!this.languageView) return;
    const page = this.reader?.page;
    const languages = this.showEveryLanguage
      ? translationColumns(page?.config.languages ?? [], this.anchor, this.width, null, undefined)
      : [this.anchor];
    const visible = new Set(
      page?.rows.flatMap((row) =>
        row.cells
          .filter((cell) => cell.eligible && languages.includes(cell.language))
          .map(translationCellKey),
      ),
    );
    return (cell, origin) =>
      origin === "suggested"
        ? visible.has(translationCellKey(cell))
        : this.showEveryLanguage || cell.language === this.anchor;
  }
  #count() {
    return this.reader?.drafts.staged(this.#selection()).length ?? 0;
  }
  #state() {
    return saveActionState(undefined, {
      savableAtOpen: this.#count() > 0 || this.uncertain !== null,
    });
  }
  #faults(): Refusal[] {
    return [
      ...this.refused,
      ...this.batchReview.map((cell) => ({ cell, message: t("translations.batch_review") })),
      ...(this.reader?.drafts.validate(this.#selection()) ?? []).map((fault) => ({
        cell: fault.cell,
        message: t(`translations.${fault.message}`),
      })),
    ];
  }
  async #save(): Promise<void> {
    const reader = this.reader;
    if (
      !reader ||
      this.busy ||
      this.suggestionAction ||
      this.loading ||
      this.reading ||
      this.batchReview.length > 0 ||
      this.#state().unchanged ||
      this.#window()?.hasRejectedEdits
    )
      return;
    this.attempted = true;
    const invalid = !this.uncertain && reader.drafts.validate(this.#selection())[0];
    if (invalid) {
      await this.#reveal(invalid.cell);
      return;
    }
    const submitted = this.uncertain ?? reader.drafts.submission(this.#selection());
    if (!submitted.edits.length) return;
    const generation = this.#generation;
    this.busy = true;
    this.actionError = "";
    this.refused = [];
    try {
      const result = await (reader.review
        ? reader.review.save(submitted)
        : this.api.saveContentTranslations(submitted));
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
      if (reader.review && !leaving) {
        this.dispatchEvent(new CustomEvent("translation-reviewed"));
        this.attempted = false;
        await this.#advance(
          reader,
          this.#show === "everything" && reader.index + 1 === reader.review.total
            ? reader.index
            : reader.index + 1,
        );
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
      this.uncertain =
        typeof code !== "string" || code.startsWith("connection.") || code === "server.internal"
          ? submitted
          : null;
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
      if (reader.review && code === "content.translation_stale") {
        await this.#read(() => reader.refresh());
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
    if (!reader || !submitted || this.busy || this.reading || this.suggestionAction) return;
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
    const generation = this.#generation,
      reader = this.reader;
    if (!reader) return;
    this.staged = true;
    if (cell.language !== this.anchor) this.showEveryLanguage = true;
    this.anchor = cell.language;
    await this.#read(() => reader.reveal(cell, this.languageView && !this.showEveryLanguage));
    if (generation !== this.#generation || !this.open || !this.isConnected) return;
    await this.updateComplete;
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
  #suggestionCurrent(generation: number, reader: TranslationPages, api: DashboardApi): boolean {
    return (
      generation === this.#generation &&
      this.reader === reader &&
      this.api === api &&
      this.open &&
      this.isConnected
    );
  }
  async #useFix(view: ContentSuggestionView): Promise<void> {
    const reader = this.reader;
    if (
      !reader ||
      !view.cell ||
      !view.fix ||
      view.stale ||
      this.busy ||
      this.reading ||
      this.uncertain ||
      this.suggestionAction
    )
      return;
    const generation = this.#generation,
      api = this.api;
    const current = () => this.#suggestionCurrent(generation, reader, api);
    const query = reader.suggestionQuery;
    this.suggestionAction = view.id;
    this.suggestionError = "";
    try {
      const client = api.background ?? api;
      const page = await client.getContentTranslationCells([view.cell]);
      if (!current()) return;
      const latest = await client.getContentSuggestions({
        ...query,
        ...(query.after === undefined ? {} : { configuration: page.configuration }),
      });
      if (!current()) return;
      if (reader.page?.configuration !== page.configuration) {
        await reader.select({});
        if (!current()) return;
      }
      const fresh = page.cells.find(
        (cell) => translationCellKey(cell) === translationCellKey(view.cell!),
      );
      const checked = latest.suggestions.find((suggestion) => suggestion.id === view.id);
      if (
        !fresh ||
        latest.configuration !== page.configuration ||
        reader.page?.configuration !== page.configuration ||
        !checked ||
        !sameValue(checked.fix, view.fix) ||
        !sameValue(checked.cell, view.cell)
      ) {
        this.staleSuggestions = new Set([...this.staleSuggestions, view.id]);
        return;
      }
      reader.receiveCells(page);
      const outcome = reader.drafts.useFix(checked, fresh);
      if (
        outcome === "staged" &&
        this.languageView &&
        !this.showEveryLanguage &&
        fresh.language !== this.anchor
      )
        await this.#reveal(fresh);
      if (outcome === "stale") this.staleSuggestions = new Set([...this.staleSuggestions, view.id]);
      if (outcome === "full") this.suggestionError = t("suggestions.fix_capacity");
      this.#notifyDraft();
      this.requestUpdate();
    } catch (error) {
      if (current()) this.suggestionError = codeMessage(codeOf(error));
    } finally {
      this.suggestionAction = "";
    }
  }
  async #discardSuggestion(view: ContentSuggestionView): Promise<void> {
    if (this.busy || this.uncertain || this.suggestionAction) return;
    const generation = this.#generation,
      api = this.api;
    this.suggestionAction = view.id;
    this.suggestionError = "";
    try {
      try {
        await api.discardContentSuggestion(view.id);
      } catch (error) {
        if (codeOf(error) !== "content.suggestion_not_found") throw error;
      }
      this.#discardedSuggestions.add(view.id);
      this.reader?.drafts.discardSuggestion(view.id);
      this.#notifyDraft();
      this.requestUpdate();
    } catch (error) {
      if (generation === this.#generation && this.open && this.isConnected && this.api === api)
        this.suggestionError = codeMessage(codeOf(error));
    } finally {
      this.suggestionAction = "";
    }
  }
  #suggestionNotes() {
    const reader = this.reader;
    if (!reader?.suggestions) return nothing;
    return repeat(
      reader.suggestions.suggestions.filter((view) => !this.#discardedSuggestions.has(view.id)),
      (view) => view.id,
      (view) => {
        const row = { kind: view.kind, id: view.itemId, ...view.item };
        const name = row.name;
        const origin = view.cell ? reader.drafts.origin(view.cell) : null;
        const stale =
          view.stale || this.staleSuggestions.has(view.id) || (!!view.fix && origin === "personal");
        const canFix =
          !!view.cell &&
          !!view.fix &&
          view.fix.field === view.cell.language &&
          view.cell.field === "name" &&
          !!view.expected &&
          !stale &&
          origin !== "personal" &&
          origin !== "fix";
        const locked = this.busy || this.uncertain !== null || !!this.suggestionAction;
        return html`<section
          class="review"
          data-suggestion=${view.id}
          role="group"
          aria-label=${name}
        >
          <p>${name}${view.language ? ` · ${this.#name(view.language)}` : ""}</p>
          ${origin === "suggested" ? html`<p>${t("suggestions.suggested")}</p>` : nothing}
          ${view.placeholder ? html`<p>${t("suggestions.placeholder")}</p>` : nothing}
          ${
            view.fix
              ? html`<p>
                  ${
                    view.fix.field === "internal"
                      ? fill("suggestions.fix_internal", {
                          wrong: view.fix.wrong,
                          right: view.fix.right,
                        })
                      : fill("suggestions.fix_language", {
                          language: this.#name(view.fix.field),
                          wrong: view.fix.wrong,
                          right: view.fix.right,
                        })
                  }
                </p>`
              : nothing
          }
          ${stale ? html`<p role="status">${t("suggestions.stale")}</p>` : nothing}
          <div class="review-actions">
            ${html`<a
              href=${translationEditorHref(row)}
              @click=${(event: MouseEvent) => {
                if ((row.kind !== "product" && row.kind !== "variant") || leftToBrowser(event))
                  return;
                event.preventDefault();
                this.#openProduct(row);
              }}
              >${t("content_gaps.open")}</a
            >`}
            ${
              view.fix && view.cell
                ? html`<wt-button
                    data-test="use-fix"
                    variant=${canFix ? "primary" : "secondary"}
                    ?disabled=${locked || this.reading || !canFix}
                    ?loading=${this.suggestionAction === view.id}
                    @click=${() => void this.#useFix(view)}
                    >${t("suggestions.use_fix")}</wt-button
                  >`
                : nothing
            }
            <wt-button
              data-test="discard-suggestion"
              variant="secondary"
              ?disabled=${locked}
              ?loading=${this.suggestionAction === view.id}
              aria-label=${fill("suggestions.discard_named", { name })}
              @click=${() => void this.#discardSuggestion(view)}
              >${t("suggestions.discard")}</wt-button
            >
          </div>
        </section>`;
      },
    );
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
    const count = this.#count();
    const action = this.#state();
    const faults = this.#faults();
    const locked = this.busy || this.uncertain !== null;
    const review = reader?.review;
    const last = this.#show === "everything" && review && reader.index + 1 === review.total;
    const finished = review && reader.index === review.total;
    const pageButtons =
      !!reader?.canNext ||
      !!reader?.canPrevious ||
      (!this.languageView && reader?.page?.rows.length !== 0);
    const regionalView = this.languageView && isRegionalContentLanguage(this.language);
    const language = this.#name(this.language, currentLocale().startsWith("en"));
    const intro = !this.languageView
      ? t("translations.help")
      : this.allNames || this.loading || this.missing !== this.language
        ? t("translations.save_together")
        : fill(
            reader?.page?.total === 1
              ? "translations.language_intro_one"
              : "translations.language_intro",
            {
              language,
              count: String(reader?.page?.total ?? 0),
            },
          );
    const complete =
      reader?.page?.total === 0 &&
      config?.languages.includes(this.missing) &&
      !this.kind &&
      !this.search.trim() &&
      !this.staged;
    const closeOnly =
      finished ||
      (this.languageView &&
        !this.#showChanged &&
        complete &&
        !this.loading &&
        !this.readError &&
        count === 0 &&
        !reader?.suggestions?.run?.waiting &&
        !reader?.suggestionError &&
        !reader?.suggestions?.suggestions.length);
    const compact = closeOnly && review?.total !== 0;
    const fields =
      reader && config
        ? html`<dashboard-content-translation-window
            .rows=${reader.page?.rows ?? []}
            .actions=${review ? this.shadowRoot?.querySelector("wt-form-actions") : null}
            .languages=${review?.languages ?? config.languages}
            .anchor=${this.anchor}
            .main=${this.languageView && !this.showEveryLanguage ? config.defaultLanguage : ""}
            .width=${this.width}
            .drafts=${draft!}
            .disabled=${locked || this.batchReview.length > 0}
            .errors=${this.attempted ? faults : this.refused}
            @translation-change=${this.#change}
            @translation-open=${(event: CustomEvent<{ row: TranslationRef }>) => {
              event.stopPropagation();
              this.#openProduct(event.detail.row);
            }}
            @translation-focus=${(event: CustomEvent<{ cell: TranslationCellRef | null }>) => {
              event.stopPropagation();
              reader.focus(event.detail.cell);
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
      ?data-review-names=${this.reviewNames}
      .height=${!compact && (this.languageView || this.reviewNames) && this.width === "desktop" ? "medium" : undefined}
      .open=${this.open}
      .opener=${this.opener}
      .beforeClose=${this.#beforeClose}
      heading=${this.reviewNames ? t("translations.review_title") : this.languageView ? fill("translations.language_title", { language }) : t("content_languages.edit_translations")}
      @wt-close=${this.#closed}
      @keydown=${(event: KeyboardEvent) => !this.reviewNames && submitOnEnter(event, this.shadowRoot!.querySelector<HTMLElement>("[data-test=save]"))}
    >
      ${
        this.reviewNames && config && !(finished && review.total)
          ? translationFilters(
              config,
              {
                languages: this.#reviewLanguages ?? config.languages,
                show: this.#show,
                kind: this.kind as TranslationRef["kind"],
                search: this.search,
              },
              reader?.page?.kinds,
              review?.total,
              locked,
              (code) => this.#name(code),
              (update) => void this.#move(0, update),
            )
          : nothing
      }
      ${
        closeOnly
          ? html`<div data-test="complete">
              ${emptyReadMessage(
                finished
                  ? !review.total &&
                    (this.search.trim() || this.kind || this.#show === "everything")
                    ? tableNoMatches()
                    : this.#show === "missing"
                      ? t("content_gaps.none")
                      : t("translations.review_complete")
                  : fill("content_gaps.complete", { language: this.#name(this.missing, false) }),
              )}
            </div>`
          : this.reviewNames
            ? nothing
            : html`<p class="help">${intro}</p>`
      }
      ${
        closeOnly || this.reviewNames
          ? nothing
          : html` <dashboard-content-suggestions-bar
              reviewOnly
              .run=${reader?.suggestions?.run ?? null}
              .error=${this.suggestionError || (reader?.suggestionError ? codeMessage(codeOf(reader.suggestionError)) : "")}
              .reviewDisabled=${locked || this.reading || Boolean(this.suggestionAction)}
            ></dashboard-content-suggestions-bar>`
      }
      ${
        this.readError
          ? html`<div data-test="read-error">
              ${dashboardReadNotice(this.readError.error, () => (reader ? this.#read(() => reader.refresh()) : this.#open()), t(this.reviewNames ? "suggestions.load_error" : "content_gaps.load_error"), this.reading)}
            </div>`
          : nothing
      }
      ${review && !finished ? html`${fields} ${this.#reviews()}` : nothing}
      ${
        !review && reader && config && !closeOnly
          ? html` <div class="filters" ?data-regional=${regionalView && !this.showEveryLanguage}>
                ${
                  regionalView && !this.showEveryLanguage
                    ? nothing
                    : translationFilter(
                        locked,
                        "missing",
                        this.missing,
                        t(this.languageView ? "translations.show" : "translations.missing_in"),
                        [
                          {
                            value: "any",
                            label: t(
                              this.languageView
                                ? "translations.missing_any"
                                : "translations.any_language",
                            ),
                          },
                          { value: "all", label: t("translations.all_names") },
                          ...mainContentLanguages(config.languages).map((language) => ({
                            value: language,
                            label: this.languageView
                              ? fill("translations.missing_language", {
                                  language: this.#name(language, false),
                                })
                              : this.#name(language),
                          })),
                        ],
                        (value) => {
                          this.#showChanged = true;
                          this.missing = value;
                          this.staged = false;
                          const missing: MissingIn =
                            value === "any"
                              ? { mode: "any" }
                              : value === "all"
                                ? { mode: "all" }
                                : { mode: "language", language: value };
                          if (
                            this.languageView &&
                            !this.showEveryLanguage &&
                            missing.mode === "language"
                          )
                            this.anchor = missing.language;
                          void this.#select({
                            missing,
                            staged: false,
                            anchor: this.anchor,
                          });
                        },
                      )
                }
                ${translationFilter(
                  locked,
                  "kind",
                  this.kind,
                  t("content_gaps.kind"),
                  [
                    { value: "", label: t("content_gaps.kind_all") },
                    ...(reader.page ? (reader.page.kinds ?? MENU_TRANSLATION_KINDS) : []).map(
                      (kind) => ({
                        value: kind,
                        label: t(`content_gaps.kind_${kind}`),
                      }),
                    ),
                  ],
                  (value) => {
                    this.kind = value;
                    this.staged = false;
                    void this.#select({
                      kind: (value as TranslationRef["kind"]) || undefined,
                      staged: false,
                    });
                  },
                )}
                <wt-input
                  name="search"
                  type="search"
                  variant="outlined"
                  clear-label=${t("search.clear")}
                  placeholder=${t("content_gaps.search")}
                  hide-label
                  .value=${this.search}
                  ?disabled=${locked}
                  @wt-change=${(event: CustomEvent<{ value: string }>) => {
                    event.stopPropagation();
                    this.search = event.detail.value;
                    this.staged = false;
                    void this.#select({ search: this.search, staged: false });
                  }}
                ></wt-input>
                ${
                  this.showEveryLanguage
                    ? translationFilter(
                        locked,
                        "jump",
                        this.anchor,
                        t("translations.jump"),
                        config.languages.map((language) => ({
                          value: language,
                          label: this.#name(language),
                        })),
                        (value) => {
                          this.anchor = value;
                          void this.#select({ anchor: value });
                        },
                      )
                    : nothing
                }
              </div>
              ${count >= 100 ? html`<p role=${count > 100 ? "alert" : "status"}>${t(count > 100 ? "translations.capacity" : "translations.batch_full")}</p>` : nothing}
              ${draft!.waitingCount > 0 && draft!.suggestedCount > 0 ? html`<p data-test="suggestion-capacity" role="status">${fill("suggestions.capacity", { shown: String(draft!.suggestedCount) })}</p>` : nothing}
              ${this.loading ? this.#firstRead.render() : nothing} ${fields}
              <div class="counts">
                ${
                  this.languageView
                    ? html`<wt-switch
                        name="show-every-language"
                        label=${t("translations.show_every_language")}
                        .checked=${this.showEveryLanguage}
                        ?disabled=${locked || this.reading}
                        @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
                          event.stopPropagation();
                          this.showEveryLanguage = event.detail.checked;
                          const returningToRegion = regionalView && !this.showEveryLanguage;
                          if (returningToRegion) {
                            this.anchor = this.language;
                            this.missing = "all";
                          } else if (!this.showEveryLanguage) {
                            this.anchor = config.languages.includes(this.missing)
                              ? this.missing
                              : this.language;
                          }
                          void this.#select({
                            languageView: !this.showEveryLanguage,
                            anchor: this.anchor,
                            ...(returningToRegion ? { missing: { mode: "all" } } : {}),
                          });
                        }}
                      ></wt-switch>`
                    : nothing
                }
                ${
                  !this.languageView || count > 0
                    ? html`
                        <div class="review-actions">
                          <span data-test="edited-count"
                            >${fill("translations.edited", { count: String(count) })}${this.languageView ? html`<span aria-hidden="true"> ·</span>` : nothing}</span
                          >
                          <wt-button
                            data-test="show-edited"
                            variant=${this.languageView ? "link" : count ? "primary" : "secondary"}
                            ?disabled=${locked || (!count && !this.staged)}
                            @click=${() => {
                              this.staged = !this.staged;
                              void this.#select({ staged: this.staged });
                            }}
                            >${t(this.staged ? "translations.show_all" : "translations.show_edited")}</wt-button
                          >
                        </div>
                        ${
                          !this.languageView || reader.hiddenCount > 0
                            ? html`<span data-test="hidden-count"
                                >${fill("translations.hidden", { count: String(reader.hiddenCount) })}</span
                              >`
                            : nothing
                        }
                      `
                    : nothing
                }
                ${
                  !this.languageView || draft!.staged().some((cell) => draft!.changed(cell))
                    ? html`
                        <wt-button
                          data-test="review"
                          variant="secondary"
                          ?disabled=${this.reading || locked}
                          @click=${() => void this.#read(() => reader.refresh())}
                          >${t("translations.review_latest")}</wt-button
                        >
                      `
                    : nothing
                }
              </div>
              ${this.#reviews()} ${this.#suggestionNotes()}
              ${reader.page?.rows.length === 0 ? html`<div data-test="complete">${emptyReadMessage(this.search.trim() || this.kind || this.staged || !config.languages.includes(this.missing) ? tableNoMatches() : fill("content_gaps.complete", { language: this.#name(this.missing, false) }))}</div>` : nothing}
              ${
                pageButtons || reader.suggestions?.next
                  ? html`<div class="pages">
                      ${
                        pageButtons
                          ? html`<wt-button
                                data-test="previous"
                                variant="secondary"
                                ?disabled=${locked || this.reading || !reader.canPrevious}
                                @click=${() => void this.#read(() => reader.previous())}
                                >${t("translations.previous")}</wt-button
                              >
                              <span>${reader.position + 1}</span>
                              <wt-button
                                data-test="next"
                                variant="secondary"
                                ?disabled=${locked || this.reading || !reader.canNext}
                                @click=${() => void this.#read(() => reader.next())}
                                >${t("translations.next")}</wt-button
                              >`
                          : nothing
                      }
                      ${reader.suggestions?.next ? html`<wt-button data-test="next-suggestions" variant="secondary" ?disabled=${locked || this.reading} @click=${() => void this.#read(() => reader.nextSuggestions())}>${t("translations.more_suggestions")}</wt-button>` : nothing}
                    </div>`
                  : nothing
              }`
          : this.loading || (this.reviewNames && this.reading)
            ? this.#firstRead.render()
            : nothing
      }
      <wt-form-actions slot="footer" .error=${this.actionError}>
        ${
          this.uncertain
            ? html`<wt-button
                data-test="review-batch"
                slot="secondary"
                variant="secondary"
                ?disabled=${this.busy || this.reading || Boolean(this.suggestionAction)}
                @click=${() => void this.#reviewBatch()}
                >${t("translations.review_batch")}</wt-button
              >`
            : nothing
        }
        ${this.reviewNames && !finished && !last ? html`<wt-button data-test="skip" slot="secondary" variant="secondary" ?disabled=${!review || locked || this.reading || !!this.readError} @click=${() => reader && void this.#move(reader.index + 1)}>${t("add_to_menus.skip")}</wt-button>` : nothing}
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
                ?loading=${this.reviewNames && this.busy}
                ?disabled=${action.unchanged || this.loading || (!this.reviewNames && this.busy) || Boolean(this.suggestionAction) || this.reading || this.batchReview.length > 0 || count > 100 || Boolean(this.#window()?.hasRejectedEdits) || (!this.uncertain && this.attempted && faults.some((fault) => !this.refused.includes(fault)))}
                @click=${() => void this.#save()}
                >${t(this.uncertain ? "translations.retry_batch" : last ? "action.save" : this.reviewNames ? "translations.save_next" : "translations.save")}</wt-button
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
