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
import { runActive } from "../widgets/content-suggestions-bar.js";
import "../widgets/content-translations-dialog.js";

function sameFinishedRun(a: SuggestionRunView | null, b: SuggestionRunView | null): boolean {
  if (a === null || b === null) return a === b;
  return !runActive(a) && !runActive(b) && a.finishedAt === b.finishedAt;
}

const contentName = (code: string) =>
  contentLanguageDisplayName(code, currentLocale(), installedContentLanguagePresentation());
const baseName = (code: string) =>
  languageDisplayName(code, currentLocale(), false, installedContentLanguagePresentation());

const languageHref = (code: string, allNames: boolean) =>
  `/translations/language/${encodePathSegment(code)}${allNames ? "" : "/view/missing"}`;

@customElement("dashboard-content-languages-screen")
export class ContentLanguagesScreen extends LitElement {
  static override styles = [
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
      wt-data-table {
        margin-block: var(--wt-space-4);
      }
      wt-data-table::part(language-name) {
        color: var(--wt-color-text);
        font-weight: var(--wt-font-weight-bold);
        overflow-wrap: anywhere;
      }
      wt-data-table::part(language-meta) {
        display: block;
        white-space: normal;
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
      wt-data-table::part(missing-count),
      wt-data-table::part(required-count) {
        white-space: nowrap;
      }
      @media (max-width: 600px) {
        wt-data-table::part(table-head) {
          display: none;
        }
        wt-data-table::part(language-name),
        wt-data-table::part(required-language) {
          display: block;
        }
        wt-data-table::part(language-meta) {
          font-size: var(--wt-font-size-sm);
        }
        wt-data-table::part(required-language) {
          padding-inline: 0;
          font-weight: inherit;
          background: transparent;
        }
      }
      wt-data-table::part(missing-count) {
        --wt-action-text: var(--wt-color-primary-text);
      }
      wt-data-table::part(required-count) {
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
  @state() private narrow = false;
  @state() private allNames = false;
  @state() private review: "suggestions" | "fixes" | null = null;
  @state() private suggestions: ContentSuggestionRead | null = null;
  @state() private suggestionReadError: { error: unknown } | null = null;
  @state() private suggestionActionError = "";
  @state() private startingRun = false;
  @state() private nothingMissing = false;
  #nothingSaw: SuggestionRunView | null = null;
  #suggestionReads = 0;
  #runReplacedAt = 0;
  #connection = 0;
  readonly #suggestionQueries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.suggestionReadError = { error };
    },
  );
  readonly #url = new UrlStateController(this, () => this.#restoreAddress(), dashboardPath);
  readonly #languageEntry = new DialogEntryHistory(this.#url, "language");
  readonly #phone = matchMedia("(max-width: 600px)");
  readonly #resize = () => {
    this.narrow = this.#phone.matches;
  };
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
  readonly #gapQueries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.gapsFailed = { error };
    },
  );
  override connectedCallback(): void {
    super.connectedCallback();
    this.#resize();
    this.#phone.addEventListener("change", this.#resize);
    void this.#load();
    void this.#loadGaps();
    void this.#watchSuggestions();
  }

  override disconnectedCallback(): void {
    this.#phone.removeEventListener("change", this.#resize);
    this.#connection++;
    this.startingRun = false;
    super.disconnectedCallback();
  }

  async #watchSuggestions(): Promise<void> {
    try {
      await this.#suggestionQueries.watchSent(
        "getContentSuggestions",
        [{}, true],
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
          this.suggestions = value;
        },
        { passive: true },
      );
    } catch {
      // The query shows the failure and stays subscribed for the next answer.
    }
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

  #openAddress(code: string, allNames: boolean, opener: HTMLElement): void {
    this.#listRefusals.clear();
    this.opener = opener;
    void this.#languageEntry.writeStep(
      code,
      { dashboard: "translations", view: allNames ? null : "missing" },
      { start: true },
    );
    if (!navigationGuardFor(window)) this.#restoreAddress();
  }

  #restoreAddress(): void {
    if (this.#url.read("dashboard") !== "translations") return;
    const code = this.#url.read("language");
    if (code === null) {
      if (this.review === null) this.translating = false;
      return;
    }
    if (!this.config || !this.rules) return;
    const allNames = this.#url.read("view") !== "missing";
    if (
      this.translating &&
      this.review === null &&
      this.translationLanguage === code &&
      this.allNames === allNames
    )
      return;
    if (!this.config.languages.includes(code)) {
      if (this.loadFailed) return;
      this.translating = false;
      this.languageLinkUnavailable = true;
      void this.#url.write({ language: null, view: null }, true);
      return;
    }
    this.languageLinkUnavailable = false;
    this.#open(code, allNames, null, this.opener);
  }

  #closed(): void {
    this.translating = false;
    if (this.review === null) {
      void this.#languageEntry.close(this.translationLanguage, ["view"]);
    }
  }

  #open(
    language: string,
    allNames: boolean,
    review: typeof this.review = null,
    opener: HTMLElement | null = null,
  ): void {
    if (!this.config || !this.rules) return;
    this.opener = opener;
    this.review = review;
    this.translationLanguage = language;
    this.allNames = allNames;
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
                count: String(count),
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
      <wt-data-table
        data-test="languages"
        wrap-to-fit
        aria-label=${t("content_languages.enabled")}
        .rows=${[config.defaultLanguage, ...others.map(({ code }) => code)]}
        .columns=${this.#languageColumns(config, rules)}
        .rowKey=${(code: string) => code}
        .rowHref=${(code: string) => languageHref(code, true)}
        .rowClick=${(code: string, opener: HTMLElement) => this.#openAddress(code, true, opener)}
        .rowClickLabel=${(code: string) => `${t("content_languages.edit_all")}: ${contentName(code)}`}
        .rowCellParts=${() => "language-cell"}
        >${this.#listRefusals.render(
          this.languageLinkUnavailable ? t("content_languages.link_unavailable") : null,
          t("action.close"),
          "row-refusal",
        )}</wt-data-table
      >
      ${
        this.gapsFailed && !isUnreachableReadError(this.gapsFailed.error)
          ? html`<div data-test="gaps-error">
              ${dashboardReadNotice(this.gapsFailed.error, () => void this.#loadGaps(), t("content_gaps.load_error"))}
            </div>`
          : nothing
      }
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
    if (this.gapsFailed) return t("content_gaps.load_error");
    const count = this.gaps?.find((entry) => entry.language === code)?.count;
    return count === undefined
      ? t("content_gaps.loading")
      : count === 0
        ? t("content_gaps.none")
        : fill("content_gaps.count", { count: String(count) });
  }

  #count(code: string): number {
    if (this.gapsFailed || isRegionalContentLanguage(code)) return 0;
    return this.gaps?.find((entry) => entry.language === code)?.count ?? 0;
  }

  #missing(code: string, rules: TranslationLanguageRules) {
    return html`<wt-button
      part=${rules.required.includes(code) ? "required-count" : "missing-count"}
      size="sm"
      data-test=${`missing-translations-${code}`}
      data-own-click
      .href=${languageHref(code, false)}
      aria-label=${`${contentName(code)}, ${this.#completeness(code)}`}
      @click=${(event: MouseEvent) => {
        if (leftToBrowser(event)) return;
        event.preventDefault();
        this.#openAddress(code, false, event.currentTarget as HTMLElement);
      }}
      >${this.#completeness(code)} <wt-icon name="chevron-right" aria-hidden="true"></wt-icon>
    </wt-button>`;
  }

  #editAll(code: string) {
    return html`<wt-button variant="link" inert data-test=${`edit-translations-${code}`}
      >${t("content_languages.edit_all")}</wt-button
    >`;
  }

  #languageColumns(
    config: ContentLanguages,
    rules: TranslationLanguageRules,
  ): DataTableColumn<string>[] {
    const locale = currentLocale();
    const area =
      rules.requiredNote && resolveContentText(rules.requiredNote.area, currentLocale(), "en");
    const required = area
      ? fill("venue_languages.required_in", { area })
      : t("content_languages.required");
    return [
      {
        key: "language",
        label: t("content_languages.language"),
        cell: (code) => {
          const main = code === config.defaultLanguage;
          const needsChip = !main && rules.required.includes(code);
          const status = this.#completeness(code);
          return html`
            <span part="language-name">${contentName(code)}</span>
            ${
              main
                ? html`<span part=${this.narrow ? "language-meta" : "main-language"}>
                    ${t("content_languages.default")}${this.narrow && !this.gapsFailed && !this.#count(code) ? ` · ${status.toLocaleLowerCase(locale)}` : ""}
                  </span>`
                : nothing
            }
            ${
              needsChip
                ? html`<span part="language-meta required-language">
                    ${required}${this.narrow && status === t("content_gaps.none") ? ` · ${status.toLocaleLowerCase(locale)}` : ""}
                    ${
                      rules.requiredNote
                        ? html`<wt-help-tooltip
                            mode="help-mode"
                            aria-label=${required}
                            guide-href=${guideHref("content.languages")}
                            guide-label=${t("venue_languages.guide")}
                            >${resolveContentText(rules.requiredNote.reason, locale, "en")}</wt-help-tooltip
                          >`
                        : nothing
                    }
                  </span>`
                : nothing
            }
            ${this.narrow && !main && !needsChip && !this.#count(code) ? html`<span part="language-meta">${status}</span>` : nothing}
          `;
        },
      },
      ...(!this.narrow
        ? [
            {
              key: "completeness",
              label: t("content_languages.names"),
              cell: (code: string) =>
                this.#count(code)
                  ? this.#missing(code, rules)
                  : html`<span part="language-meta">${this.#completeness(code)}</span>`,
            },
          ]
        : []),
      {
        key: "edit",
        label: t("content_languages.edit_all"),
        hideHeadingLabel: true,
        pinned: "end",
        align: "end",
        cell: (code) =>
          this.#count(code) === 0
            ? rowLinkChevron()
            : this.narrow
              ? this.#missing(code, rules)
              : this.#editAll(code),
      },
    ];
  }

  override render() {
    const configUnreachable = isUnreachableReadError(this.loadFailed?.error);
    const gapsUnreachable = isUnreachableReadError(this.gapsFailed?.error);
    const suggestionsUnreachable = isUnreachableReadError(this.suggestionReadError?.error);
    const suggestionWarning =
      this.suggestionReadError && !suggestionsUnreachable
        ? codeMessage(codeOf(this.suggestionReadError.error))
        : "";
    return html`<dashboard-content-suggestions-bar
        page
        .service=${this.suggestions?.service ?? null}
        .run=${this.suggestions?.run ?? null}
        .busy=${this.startingRun}
        .nothing=${this.nothingMissing}
        .error=${this.suggestionActionError || suggestionWarning}
        .cloudOrigin=${this.suggestions?.cloudOrigin ?? null}
        .waitingFixes=${this.suggestions?.waitingFixes ?? 0}
        .reviewDisabled=${!this.config || !this.rules}
        @translate-all=${() => void this.#startRun()}
        @review-suggestions=${() => this.#open(this.config?.defaultLanguage ?? "", true, "suggestions")}
        @review-fixes=${() => this.#open(this.config?.defaultLanguage ?? "", true, "fixes")}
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
      ${
        configUnreachable || gapsUnreachable || suggestionsUnreachable
          ? dashboardReadNotice({ code: "connection.failed" }, () =>
              Promise.all([
                configUnreachable && this.#load(true),
                gapsUnreachable && this.#loadGaps(true),
                suggestionsUnreachable && this.#watchSuggestions(),
              ]),
            )
          : nothing
      }
      ${
        this.loadFailed && !configUnreachable
          ? dashboardReadNotice(
              this.loadFailed.error,
              () => void this.#load(),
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
                .language=${this.translationLanguage}
                .allNames=${this.allNames}
                .opener=${this.opener}
                .languageView=${this.review === null}
                .reviewFixesOnOpen=${this.review === "fixes"}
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
