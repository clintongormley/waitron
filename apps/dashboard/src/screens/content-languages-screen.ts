import { suggestionPages } from "../widgets/content-translations-review.js";
import { focusAsHeading } from "@waitron/ui/src/heading-focus.js";
import "@waitron/ui/src/components/wt-placeholder.js";
import { firstReadNotice } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { phoneRowJoined } from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import { isUnreachableReadError } from "@waitron/dashboard-kit";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import { installedContentLanguagePresentation } from "@waitron/country-packs";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  numberFormat,
  languageDisplayName,
  contentLanguageDisplayName,
  isRegionalContentLanguage,
  resolveContentText,
  type ContentLanguages,
} from "@waitron/shared";
import {
  baseStyles,
  DialogEntryHistory,
  encodePathSegment,
  navigationGuardFor,
  pageTitleStyles,
  rowLinkChevron,
  setContentLanguages,
  UrlStateController,
  type DataTableColumn,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-data-table.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import "@waitron/ui/src/components/wt-icon.js";
import { ListRefusalActions } from "@waitron/ui/src/list-refusal-actions.js";
import type { TranslationLanguageRules } from "../api/translations-api.js";
import type {
  ContentSuggestionRead,
  DashboardApi,
  LanguageTranslationGapCount,
  SuggestionRunView,
} from "../api/client.js";
import { DashboardQueries } from "../api/query-controller.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { dashboardPath, leftToBrowser, venueLanguagesAddress } from "../navigation.js";
import { guideHref } from "../help-guide.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import "../widgets/content-accept-dialog.js";
import { pageToast, pageToastStyles, syncPageToast } from "../widgets/page-toast.js";
import type {
  TranslationCellEdit,
  TranslationReferenceQuery,
} from "@waitron/menu/src/content-translation-types.js";
import { saveAcceptedNames } from "../widgets/content-accept-save.js";
import { formatCount, runActive } from "../widgets/content-suggestions-bar.js";
import "../widgets/content-translations-dialog.js";

function sameFinishedRun(a: SuggestionRunView | null, b: SuggestionRunView | null): boolean {
  if (a === null || b === null) return a === b;
  return !runActive(a) && !runActive(b) && a.finishedAt === b.finishedAt;
}

const contentName = (code: string) =>
  contentLanguageDisplayName(code, currentLocale(), installedContentLanguagePresentation());
const baseName = (code: string) =>
  languageDisplayName(code, currentLocale(), false, installedContentLanguagePresentation());

const languageName = (code: string) => html`<span part="language-name">${contentName(code)}</span>`;

type InitialShow = TranslationReferenceQuery["show"];
type CountView = Exclude<InitialShow, "everything">;
type LanguageView = CountView | null;
const languageHref = (code: string, view: LanguageView) =>
  `/translations/language/${encodePathSegment(code)}${view ? `/view/${view}` : ""}`;

@customElement("dashboard-content-languages-screen")
export class ContentLanguagesScreen extends LitElement {
  static override styles = [
    pageToastStyles,
    dashboardReadNoticeStyles,
    FirstListRead.styles,
    ListRefusalActions.styles,
    baseStyles,
    pageTitleStyles,
    css`
      :host {
        display: block;
        max-inline-size: 900px;
      }
      .help,
      .settings,
      wt-data-table::part(language-meta) {
        color: var(--wt-color-text-muted);
      }
      .settings a {
        color: var(--wt-color-primary-text);
      }
      [data-first-read-failed] + [data-test="gaps-error"] {
        margin-block-start: var(--wt-space-3);
      }
      wt-data-table {
        margin-block: var(--wt-space-4);
      }
      wt-data-table::part(gaps-loading) {
        display: inline-block;
        block-size: var(--wt-font-size-sm);
        inline-size: calc(2 * var(--wt-space-6));
      }
      wt-data-table::part(language-name) {
        color: var(--wt-color-text);
        font-weight: var(--wt-font-weight-bold);
        overflow-wrap: anywhere;
      }
      wt-data-table::part(language-meta) {
        white-space: normal;
      }
      wt-data-table:where(:not([phone-rows]))::part(language-meta) {
        display: block;
      }
      wt-data-table::part(main-language),
      wt-data-table::part(required-language) {
        display: inline-flex;
        align-items: center;
        gap: var(--wt-space-1);
        padding-inline: var(--wt-space-2);
        border-radius: var(--wt-radius-full);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
      }
      wt-data-table::part(main-language) {
        background: var(--wt-color-surface-lifted);
        color: var(--wt-color-primary-text);
      }
      wt-data-table::part(required-language) {
        background: var(--wt-color-field-fill);
      }
      wt-data-table::part(language-cell) {
        height: calc(var(--wt-tap-min) + var(--wt-space-3));
        padding-block: var(--wt-space-1);
        vertical-align: middle;
      }
      wt-data-table::part(language-detail),
      wt-data-table::part(language-counts) {
        align-items: center;
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-2);
      }
      wt-data-table::part(missing-count),
      wt-data-table::part(amber-count) {
        white-space: nowrap;
      }
      wt-data-table::part(missing-count) {
        --wt-action-text: var(--wt-color-primary-text);
      }
      wt-data-table::part(amber-count) {
        --wt-action-text: var(--wt-color-warning);
        --wt-action-background: var(--wt-color-notice-warning-tint);
        --wt-action-border-color: var(--wt-color-warning);
      }
      .warning {
        padding: var(--wt-space-3);
        border: var(--wt-field-line-width) solid var(--wt-color-warning);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-notice-warning-tint);
        color: var(--wt-color-notice-text);
      }
    `,
  ];
  @property({ attribute: false }) api!: DashboardApi;
  @property({ type: Boolean }) canViewVenue = false;
  @state() private initialShow: InitialShow = "review";
  @state() private suggestions: ContentSuggestionRead | null = null;
  @state() private suggestionReadError: { error: unknown } | null = null;
  @state() private suggestionActionError = "";
  @state() private confirmationFailed: { error: unknown; opener: HTMLElement } | null = null;
  @state() private accepting = false;
  @state() private accepted = "";
  @state() private selection: {
    main: string;
    opener: HTMLElement;
    blanks: TranslationCellEdit[];
    replacements: TranslationCellEdit[];
    corrections: TranslationCellEdit[];
  } | null = null;
  @state() private startingRun = false;
  @state() private nothingMissing = false;
  #nothingSaw: SuggestionRunView | null = null;
  #suggestionReads = 0;
  #runReplacedAt = 0;
  #connection = 0;
  #remainder = "";
  readonly #suggestionQueries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.suggestionReadError = { error };
    },
  );
  readonly #url = new UrlStateController(this, () => this.#restoreAddress(), dashboardPath);
  readonly #languageEntry = new DialogEntryHistory(this.#url, "language");
  @state() private config: ContentLanguages | null = null;
  @state() private rules: TranslationLanguageRules | null = null;
  @state() private loadFailed: { error: unknown } | null = null;
  readonly #firstRead = new FirstListRead(
    this,
    () => !(this.config && this.rules) && !this.loadFailed,
  );
  @state() private translating = false;
  @state() private languageLinkUnavailable = false;
  readonly #listRefusals = new ListRefusalActions(
    this,
    'wt-data-table[data-test="languages"]',
    () => {
      this.languageLinkUnavailable = false;
    },
  );
  @state() private translationLanguage = "";
  @state() private opener: HTMLElement | null = null;
  @state() private gaps: LanguageTranslationGapCount[] | null = null;
  @state() private gapsFailed: { error: unknown } | null = null;
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.loadFailed = { error };
    },
    () => {
      this.loadFailed = null;
      if (this.#loadStopped) void this.#load();
    },
  );
  #loadStopped = false;
  readonly #gapRead = new FirstListRead(this, () => !this.gaps && !this.gapsFailed);
  readonly #gapQueries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.gapsFailed = { error };
    },
  );
  override connectedCallback(): void {
    super.connectedCallback();
    void this.#load();
    void this.#loadGaps();
    void this.#watchSuggestions();
  }

  override disconnectedCallback(): void {
    this.#connection++;
    this.accepting = false;
    this.selection = null;
    this.confirmationFailed = null;
    this.startingRun = false;
    super.disconnectedCallback();
  }

  async #watchSuggestions(): Promise<void> {
    try {
      await this.#suggestionQueries.watchSent(
        "getContentSuggestions",
        [{}],
        async (read) => {
          const sequence = ++this.#suggestionReads;
          return { sequence, value: await read() };
        },
        ({ sequence, value }) => {
          this.suggestionReadError = null;
          if (sequence <= this.#runReplacedAt && this.suggestions)
            value = { ...value, run: this.suggestions.run };
          else if (this.nothingMissing && !sameFinishedRun(value.run ?? null, this.#nothingSaw))
            this.nothingMissing = false;
          if (!value.run?.waiting) {
            this.#remainder = "";
            this.confirmationFailed = null;
            const bar = this.shadowRoot?.querySelector("dashboard-content-suggestions-bar");
            if (bar?.shadowRoot?.activeElement?.closest("wt-banner"))
              focusAsHeading(this.shadowRoot!.querySelector("h1")!);
          }
          this.suggestions = value;
        },
        { passive: true },
      );
    } catch {
      // The query shows the failure and stays subscribed for the next answer.
    }
  }

  async #confirmNames(opener: HTMLElement) {
    if (this.accepting || !this.suggestions) return;
    const connection = this.#connection;
    this.accepting = true;
    this.#remainder = "";
    this.suggestionActionError = "";
    this.accepted = "";
    this.confirmationFailed = null;
    try {
      const main = this.suggestions.config.defaultLanguage;
      const blanks: TranslationCellEdit[] = [];
      const replacements: TranslationCellEdit[] = [];
      const corrections: TranslationCellEdit[] = [];
      for await (const page of suggestionPages(this.api, this.suggestions)) {
        if (connection !== this.#connection) return;
        for (const { offered, cell, expected, fix, text } of page.suggestions) {
          if (!offered || !cell || !expected) continue;
          const group = !fix ? blanks : cell.language === main ? corrections : replacements;
          group.push({ ...cell, expected, text: fix?.right ?? text });
        }
      }
      if (blanks.length || replacements.length || corrections.length)
        this.selection = { main, opener, blanks, replacements, corrections };
      else void this.#watchSuggestions();
    } catch (error) {
      if (connection === this.#connection) this.confirmationFailed = { error, opener };
    } finally {
      if (connection === this.#connection) this.accepting = false;
    }
  }

  async #acceptNames(edits: TranslationCellEdit[]) {
    if (this.accepting) return;
    const connection = this.#connection;
    this.accepting = true;
    const api = this.api;
    const result = await saveAcceptedNames(
      edits,
      (batch) => api.saveContentTranslations(batch),
      (part) => api.getContentTranslationCells(part),
    );
    if (connection !== this.#connection) return;
    this.accepting = false;
    this.shadowRoot!.querySelector("dashboard-content-accept-dialog")?.close();
    const { format } = numberFormat(currentLocale(), {});
    if (result.accepted)
      this.accepted = fill(
        result.accepted === 1 ? "suggestions.accepted_one" : "suggestions.accepted",
        { count: format(result.accepted) },
      );
    if ("error" in result) {
      const left = edits.length - result.accepted;
      const cause = (result.error as { params?: { causeCode?: unknown } } | null)?.params
        ?.causeCode;
      this.suggestionActionError = result.uncertain
        ? t("translations.uncertain") +
          " " +
          fill("suggestions.unconfirmed", { count: format(result.unconfirmed) }) +
          (left > result.unconfirmed
            ? " " + fill("suggestions.unsent", { count: format(left - result.unconfirmed) })
            : "")
        : codeMessage(typeof cause === "string" ? cause : codeOf(result.error));
      if (!result.uncertain)
        this.#remainder =
          " " +
          fill(left === 1 ? "suggestions.left_one" : "suggestions.left", { count: format(left) });
    }
    this.#refreshTranslations();
  }

  #refreshTranslations(): void {
    void this.#watchSuggestions();
    void this.#loadGaps();
  }

  async #startRun(): Promise<void> {
    if (
      this.startingRun ||
      this.suggestions?.service !== "on" ||
      runActive(this.suggestions.run ?? null)
    )
      return;
    const connection = this.#connection;
    this.startingRun = true;
    this.#remainder = "";
    this.suggestionActionError = "";
    this.nothingMissing = false;
    try {
      const { run } = await this.api.startContentSuggestions();
      if (connection !== this.#connection) return;
      this.#runReplacedAt = this.#suggestionReads;
      this.#nothingSaw = this.suggestions.run ?? null;
      this.nothingMissing = run === null;
      if (run !== null) this.suggestions = { ...this.suggestions, run };
    } catch (error) {
      if (connection === this.#connection) this.suggestionActionError = codeMessage(codeOf(error));
    } finally {
      if (connection === this.#connection) this.startingRun = false;
    }
  }

  async #loadGaps(keepFailure = false): Promise<void> {
    if (!keepFailure) this.gapsFailed = null;
    try {
      await this.#gapQueries.watch("getContentTranslationGaps", [], (value) => {
        this.gaps = value;
        this.gapsFailed = null;
      });
    } catch (error) {
      this.gapsFailed = { error };
    }
  }

  async #load(keepFailure = false): Promise<void> {
    if (!keepFailure) this.loadFailed = null;
    this.#loadStopped = false;
    try {
      await this.#queries.watch("getContentLanguageRules", [], (rules) => {
        this.rules = rules;
      });
      await this.#queries.watch("getContentLanguages", [], (value) => {
        this.config = value;
        this.loadFailed = null;
        setContentLanguages(value);
        this.#restoreAddress();
      });
    } catch (error) {
      this.#loadStopped = true;
      this.loadFailed = { error };
    }
  }

  #openAddress(code: string, view: LanguageView, opener: HTMLElement): void {
    this.#listRefusals.clear();
    this.opener = opener;
    void this.#languageEntry.writeStep(code, { dashboard: "translations", view }, { start: true });
    if (!navigationGuardFor(window)) this.#restoreAddress();
  }

  #restoreAddress(): void {
    if (this.#url.read("dashboard") !== "translations") return;
    const code = this.#url.read("language");
    if (code === null) {
      if (this.translationLanguage) this.translating = false;
      return;
    }
    if (!this.config || !this.rules) return;
    const view = this.#url.read("view");
    const show =
      view === "review" || view === "missing" || view === "outdated" ? view : "everything";
    if (this.translating && this.initialShow === show && this.translationLanguage === code) return;
    if (!this.config.languages.includes(code)) {
      if (this.loadFailed) return;
      this.translating = false;
      this.languageLinkUnavailable = true;
      void this.#url.write({ language: null, view: null }, true);
      return;
    }
    this.languageLinkUnavailable = false;
    this.#open(code, show, this.opener);
  }

  #closed(): void {
    this.translating = false;
    if (this.translationLanguage) {
      void this.#languageEntry.close(this.translationLanguage, ["view"]);
    }
  }

  #open(language: string, show: InitialShow, opener: HTMLElement | null = null): void {
    if (!this.config || !this.rules) return;
    this.opener = opener;
    this.initialShow = show;
    this.translationLanguage = language;
    this.translating = true;
  }

  #warning(config: ContentLanguages, rules: TranslationLanguageRules) {
    if (this.gapsFailed) return nothing;
    const area =
      rules.requiredNote && resolveContentText(rules.requiredNote.area, currentLocale(), "en");
    return (this.gaps ?? [])
      .filter(
        ({ language, count }) =>
          count > 0 &&
          (!area || language !== config.defaultLanguage) &&
          rules.required.includes(language) &&
          config.languages.includes(language),
      )
      .map(
        ({ language, count }) =>
          html`<p class="warning" role="note" data-test=${`required-gaps-${language}`}>
            ${fill(
              area
                ? count === 1
                  ? "content_gaps.area_warning_one"
                  : "content_gaps.area_warning"
                : count === 1
                  ? "content_gaps.required_warning_one"
                  : "content_gaps.required_warning",
              {
                area: area ?? "",
                count: formatCount(count),
                language: area ? contentName(language) : baseName(language),
                main: baseName(config.defaultLanguage),
              },
            )}
          </p>`,
      );
  }

  #renderConfig(config: ContentLanguages, rules: TranslationLanguageRules) {
    const collator = new Intl.Collator(currentLocale());
    const warning = (code: string) =>
      Number(rules.required.includes(code) && this.#count(code) > 0);
    const others = config.languages
      .filter((code) => code !== config.defaultLanguage)
      .map((code) => ({ code, name: contentName(code) }))
      .sort((a, b) => warning(b.code) - warning(a.code) || collator.compare(a.name, b.name));
    return html` ${this.#warning(config, rules)}
      ${
        this.gapsFailed && !isUnreachableReadError(this.gapsFailed.error)
          ? html`<div data-test="gaps-error">
              ${dashboardReadNotice(this.gapsFailed.error, () => this.#loadGaps(), t("content_gaps.load_error"))}
            </div>`
          : nothing
      }
      ${
        this.#gapRead.view === "waiting"
          ? firstReadNotice("waiting", readStateCopy(currentLocale()), undefined, true)
          : nothing
      }
      <wt-data-table
        data-test="languages"
        wrap-to-fit
        aria-label=${t("content_languages.enabled")}
        .rows=${[config.defaultLanguage, ...others.map(({ code }) => code)]}
        .columns=${this.#languageColumns(config, rules)}
        .phoneRow=${(code: string) => ({
          title: languageName(code),
          detail:
            this.suggestions?.run?.waitingByLanguage?.[code] || this.#outOfDate(code)
              ? html`<span part="language-detail"
                  >${this.#languageBadge(code, config, rules)}${this.#names(code, rules)}</span
                >`
              : phoneRowJoined(
                  [this.#languageBadge(code, config, rules), this.#names(code, rules)],
                  " · ",
                ),
        })}
        .rowKey=${(code: string) => code}
        .rowHref=${(code: string) => languageHref(code, null)}
        .rowClick=${(code: string, opener: HTMLElement) => this.#openAddress(code, null, opener)}
        .rowClickLabel=${(code: string) => `${t("content_languages.edit_all")}: ${contentName(code)}`}
        .rowCellParts=${() => "language-cell"}
        >${this.#listRefusals.render(
          this.languageLinkUnavailable ? t("content_languages.link_unavailable") : null,
          t("action.close"),
          "row-refusal",
        )}</wt-data-table
      >
      <p class="settings">
        ${t("content_languages.settings_hint")}
        ${
          this.canViewVenue
            ? html`<a
                data-test="venue-languages-link"
                href="/venue-settings/view/languages"
                @click=${(event: MouseEvent) => {
                  if (leftToBrowser(event)) return;
                  event.preventDefault();
                  void this.#url.write(venueLanguagesAddress);
                }}
                >${t("content_languages.settings_link")}</a
              >`
            : t("content_languages.settings_link")
        }
      </p>`;
  }

  #completeness(code: string): string {
    if (isRegionalContentLanguage(code))
      return fill("content_languages.inherits", {
        language: baseName(code),
      });
    const entry = this.gaps?.find((entry) => entry.language === code);
    const count = entry?.missing ?? entry?.count;
    return count === undefined
      ? t("content_gaps.loading")
      : count === 0
        ? t("content_gaps.none")
        : fill("content_gaps.count", { count: formatCount(count) });
  }

  #count(code: string): number {
    if (this.gapsFailed || isRegionalContentLanguage(code)) return 0;
    const entry = this.gaps?.find((entry) => entry.language === code);
    return entry?.missing ?? entry?.count ?? 0;
  }

  #outOfDate(code: string): number {
    if (this.gapsFailed) return 0;
    return this.gaps?.find((entry) => entry.language === code)?.outOfDate ?? 0;
  }

  #countLink(code: string, view: CountView, label: string, amber = false) {
    return html`<wt-button
      part=${amber ? "amber-count" : "missing-count"}
      size="sm"
      data-test=${`${view}-translations-${code}`}
      data-own-click
      .href=${languageHref(code, view)}
      aria-label=${`${contentName(code)}, ${label}`}
      @click=${(event: MouseEvent) => {
        if (leftToBrowser(event)) return;
        event.preventDefault();
        this.#openAddress(code, view, event.currentTarget as HTMLElement);
      }}
      >${label} <wt-icon name="chevron-right" aria-hidden="true"></wt-icon>
    </wt-button>`;
  }

  #names(code: string, rules: TranslationLanguageRules) {
    const waiting = this.suggestions?.run?.waitingByLanguage?.[code];
    const outOfDate = this.#outOfDate(code);
    if (!waiting && !outOfDate) return this.#gaps(code, rules);
    return html`<span part="language-counts"
      >${waiting ? this.#countLink(code, "review", fill("translations.review_count", { count: formatCount(waiting) })) : nothing}
      ${this.#count(code) || isRegionalContentLanguage(code) ? this.#gaps(code, rules) : nothing}
      ${outOfDate ? this.#countLink(code, "outdated", fill("translations.outdated_count", { count: formatCount(outOfDate) }), true) : nothing}</span
    >`;
  }

  #gaps(code: string, rules: TranslationLanguageRules) {
    if (this.gapsFailed && !isRegionalContentLanguage(code)) return nothing;
    if (!this.gaps && !isRegionalContentLanguage(code))
      return this.#gapRead.view === "quiet"
        ? nothing
        : html`<wt-placeholder part="gaps-loading"></wt-placeholder>`;
    return this.#count(code)
      ? this.#countLink(code, "missing", this.#completeness(code), rules.required.includes(code))
      : html`<span part="language-meta">${this.#completeness(code)}</span>`;
  }

  #languageBadge(code: string, config: ContentLanguages, rules: TranslationLanguageRules) {
    if (code === config.defaultLanguage)
      return html`<span part="main-language">${t("content_languages.default")}</span>`;
    if (!rules.required.includes(code)) return nothing;
    const locale = currentLocale();
    const area = rules.requiredNote && resolveContentText(rules.requiredNote.area, locale, "en");
    const required = area
      ? fill("venue_languages.required_in", { area })
      : t("content_languages.required");
    return html`<span part="language-meta required-language">
      ${required}
      ${
        rules.requiredNote
          ? html`<wt-help-tooltip
              mode="help-mode"
              placement="inline"
              aria-label=${required}
              guide-href=${guideHref("content.languages")}
              guide-label=${t("venue_languages.guide")}
              >${resolveContentText(rules.requiredNote.reason, locale, "en")}</wt-help-tooltip
            >`
          : nothing
      }
    </span>`;
  }

  #languageColumns(
    config: ContentLanguages,
    rules: TranslationLanguageRules,
  ): DataTableColumn<string>[] {
    return [
      {
        key: "language",
        label: t("content_languages.language"),
        cell: (code) =>
          html`<span part="language-name">${contentName(code)}</span>
            ${this.#languageBadge(code, config, rules)}`,
      },
      {
        key: "completeness",
        label: t("content_languages.names"),
        cell: (code) => this.#names(code, rules),
      },
      {
        key: "edit",
        label: t("content_languages.edit_all"),
        hideHeadingLabel: true,
        pinned: "end",
        align: "end",
        cell: rowLinkChevron,
      },
    ];
  }

  protected override updated(): void {
    syncPageToast(this.renderRoot.querySelector("wt-toast"));
  }

  override render() {
    const configUnreachable = isUnreachableReadError(this.loadFailed?.error);
    const gapsUnreachable = isUnreachableReadError(this.gapsFailed?.error);
    const failed = this.confirmationFailed;
    const suggestionFailure = failed ?? this.suggestionReadError;
    const suggestionsUnreachable =
      isUnreachableReadError(suggestionFailure?.error) ||
      isUnreachableReadError(this.suggestionReadError?.error);
    const retrySuggestions = async () => {
      await this.#watchSuggestions();
      if (failed && !this.suggestionReadError) await this.#confirmNames(failed.opener);
    };
    return html`<dashboard-content-suggestions-bar
        page
        .service=${this.suggestions?.service ?? null}
        .run=${this.suggestions?.run ?? null}
        .busy=${this.startingRun}
        .nothing=${this.nothingMissing}
        .error=${this.suggestionActionError + this.#remainder}
        .cloudOrigin=${this.suggestions?.cloudOrigin ?? null}
        .loadingNames=${this.accepting && !this.selection}
        .reviewDisabled=${!this.config || !this.rules || (this.accepting && !this.selection)}
        @accept-all=${(event: CustomEvent<HTMLElement>) => void this.#confirmNames(event.detail)}
        @translate-all=${() => void this.#startRun()}
        @review-suggestions=${() => this.#open("", "review")}
        ><h1 slot="heading">${t("content_languages.title")}</h1>
        <p class="help" slot="intro">
          ${
            this.config
              ? fill("content_languages.help", {
                  main: baseName(this.config.defaultLanguage),
                })
              : nothing
          }
        </p>
      </dashboard-content-suggestions-bar>
      ${pageToast(!!this.accepted, this.accepted, () => {
        this.accepted = "";
      })}
      ${
        this.selection
          ? html`<dashboard-content-accept-dialog
              .main=${this.selection.main}
              .opener=${this.selection.opener}
              .blanks=${this.selection.blanks}
              .replacements=${this.selection.replacements}
              .corrections=${this.selection.corrections}
              .busy=${this.accepting}
              @wt-close=${() => {
                this.selection = null;
                if (!this.suggestions?.run?.waiting)
                  focusAsHeading(this.shadowRoot!.querySelector("h1")!);
              }}
              @accept-names=${(event: CustomEvent<TranslationCellEdit[]>) => void this.#acceptNames(event.detail)}
            ></dashboard-content-accept-dialog>`
          : nothing
      }
      ${
        configUnreachable || gapsUnreachable || suggestionsUnreachable
          ? dashboardReadNotice({ code: "connection.failed" }, () =>
              Promise.all([
                configUnreachable && this.#load(true),
                gapsUnreachable && this.#loadGaps(true),
                suggestionsUnreachable && retrySuggestions(),
              ]),
            )
          : nothing
      }
      ${
        suggestionFailure && !suggestionsUnreachable
          ? dashboardReadNotice(
              suggestionFailure.error,
              retrySuggestions,
              t("suggestions.load_error"),
            )
          : nothing
      }
      ${
        this.loadFailed && !configUnreachable
          ? dashboardReadNotice(
              this.loadFailed.error,
              () => this.#load(),
              t("content_languages.load_error"),
            )
          : nothing
      }
      ${
        this.config && this.rules
          ? html`${this.#renderConfig(this.config, this.rules)}
              <dashboard-content-translations-dialog
                .api=${this.api}
                .config=${this.config}
                .open=${this.translating}
                .language=${this.translationLanguage || this.config.defaultLanguage}
                .opener=${this.opener}
                .initialShow=${this.initialShow}
                .reviewLanguage=${this.translationLanguage}
                @translation-reviewed=${this.#refreshTranslations}
                @translations-closed=${(event: Event) => {
                  event.stopPropagation();
                  this.#closed();
                }}
                @translations-saved=${(event: Event) => {
                  event.stopPropagation();
                  this.#closed();
                  void this.#loadGaps();
                }}
              ></dashboard-content-translations-dialog>`
          : this.loadFailed
            ? nothing
            : this.#firstRead.render()
      }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-content-languages-screen": ContentLanguagesScreen;
  }
}
