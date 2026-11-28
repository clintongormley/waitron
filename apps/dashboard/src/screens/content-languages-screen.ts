import { installedContentLanguagePresentation } from "@waitron/country-packs";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  languageDisplayName,
  contentLanguageDisplayName,
  isRegionalContentLanguage,
  type ContentLanguageRules,
  type ContentLanguages,
} from "@waitron/shared";
import {
  baseStyles,
  pageTitleStyles,
  setContentLanguages,
  type DataTableColumn,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-data-table.js";
import "@waitron/ui/src/components/wt-disclosure.js";
import type { DashboardApi, LanguageTranslationGapCount } from "../api/client.js";
import { DashboardQueries } from "../api/query-controller.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import "../widgets/content-translations-dialog.js";
import { receiptLanguageWarning } from "../widgets/receipt-language.js";

@customElement("dashboard-content-languages-screen")
export class ContentLanguagesScreen extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    css`
      :host {
        display: block;
      }
      .help {
        max-width: 60ch;
        color: var(--wt-color-text-muted);
      }
      wt-card {
        display: block;
        max-width: 60ch;
        margin-top: var(--wt-space-4);
      }
      wt-data-table::part(language-name) {
        color: var(--wt-color-text);
        font-weight: var(--wt-font-weight-bold);
        overflow-wrap: anywhere;
      }
      wt-data-table::part(language-meta) {
        display: block;
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-text-muted);
        white-space: normal;
      }
      .warning {
        max-width: 60ch;
        margin: var(--wt-space-4) 0 0;
        padding: var(--wt-space-2) var(--wt-space-3);
        border-inline-start: var(--wt-space-1) solid var(--wt-color-warning);
        background: var(--wt-color-surface);
        color: var(--wt-color-text);
      }
    `,
  ];
  @property({ attribute: false }) api!: DashboardApi;
  @state() private config: ContentLanguages | null = null;
  @state() private rules: ContentLanguageRules | null = null;
  @state() private loadFailed = false;
  @state() private translating = false;
  @state() private translationLanguage = "";
  @state() private gaps: LanguageTranslationGapCount[] | null = null;
  @state() private gapsFailed = false;
  @state() private receiptLanguage: string | null = null;
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    () => {
      this.loadFailed = true;
    },
    () => {
      this.loadFailed = false;
      if (this.#loadStopped) void this.#load();
    },
  );
  #loadStopped = false;
  readonly #gapQueries = new DashboardQueries(
    this,
    () => this.api,
    () => {
      this.gapsFailed = true;
    },
  );
  /** Only for the receipt-language warning, so a failed read hides the warning and nothing else. */
  readonly #receiptQueries = new DashboardQueries(
    this,
    () => this.api,
    () => {
      this.receiptLanguage = null;
    },
  );

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#load();
    void this.#loadGaps();
    void this.#loadReceiptLanguage();
  }

  async #loadReceiptLanguage(): Promise<void> {
    try {
      await this.#receiptQueries.watch("getReceiptLanguage", [], (value) => {
        this.receiptLanguage = value.language;
      });
    } catch {
      this.receiptLanguage = null;
    }
  }

  async #loadGaps(): Promise<void> {
    this.gapsFailed = false;
    try {
      await this.#gapQueries.watch("getContentTranslationGaps", [], (value) => {
        this.gaps = value;
        this.gapsFailed = false;
      });
    } catch {
      this.gapsFailed = true;
    }
  }

  async #load(): Promise<void> {
    this.loadFailed = false;
    this.#loadStopped = false;
    try {
      await this.#queries.watch("getContentLanguageRules", [], (rules) => {
        this.rules = rules;
      });
      await this.#queries.watch("getContentLanguages", [], (value) => {
        this.config = value;
        this.loadFailed = false;
        setContentLanguages(value);
      });
    } catch {
      this.#loadStopped = true;
      this.loadFailed = true;
    }
  }

  #renderConfig(config: ContentLanguages, rules: ContentLanguageRules) {
    const locale = currentLocale();
    const name = (code: string) =>
      contentLanguageDisplayName(code, locale, installedContentLanguagePresentation());
    const collator = new Intl.Collator(locale);
    const others = config.languages
      .filter((code) => code !== config.defaultLanguage)
      .map((code) => ({ code, name: name(code) }))
      .sort((a, b) => collator.compare(a.name, b.name));
    return html`${this.receiptLanguage === null ? nothing : receiptLanguageWarning(this.receiptLanguage, config)}
      <wt-card>
        <wt-data-table
          data-test="languages"
          wrap-to-fit
          aria-label=${t("content_languages.enabled")}
          .rows=${[config.defaultLanguage, ...others.map(({ code }) => code)]}
          .columns=${this.#languageColumns(config, rules)}
          .rowKey=${(code: string) => code}
        ></wt-data-table>
        ${
          this.gapsFailed
            ? html`<p role="alert" data-test="gaps-error">${t("content_gaps.load_error")}</p>
                <wt-button
                  data-test="gaps-retry"
                  variant="secondary"
                  @click=${() => void this.#loadGaps()}
                  >${t("content_languages.retry")}</wt-button
                >`
            : nothing
        }
      </wt-card>`;
  }

  #languageColumns(
    config: ContentLanguages,
    rules: ContentLanguageRules,
  ): DataTableColumn<string>[] {
    const name = (code: string) =>
      contentLanguageDisplayName(code, currentLocale(), installedContentLanguagePresentation());
    return [
      {
        key: "language",
        label: t("content_languages.language"),
        cell: (code) => html`
          <span part="language-name" class="field-value">${name(code)}</span>
          ${code === config.defaultLanguage ? html`<span part="language-meta">${t("content_languages.default")}</span>` : nothing}
          ${rules.required.includes(code) ? html`<span part="language-meta">${t("content_languages.required")}</span>` : nothing}
        `,
      },
      {
        key: "completeness",
        label: t("content_languages.completeness"),
        cell: (code) => {
          if (isRegionalContentLanguage(code))
            return fill("content_languages.inherits", {
              language: languageDisplayName(
                code,
                currentLocale(),
                false,
                installedContentLanguagePresentation(),
              ),
            });
          if (this.gapsFailed) return t("content_gaps.load_error");
          const report = this.gaps?.find((entry) => entry.language === code);
          return !report
            ? t("content_gaps.loading")
            : report.count === 0
              ? t("content_gaps.none")
              : html`${t("content_gaps.count").replace("{count}", String(report.count))}
                ${rules.required.includes(code) ? html`<span part="language-meta" role="note" data-test=${`required-gaps-${code}`}>${fill(report.count === 1 ? "content_gaps.required_warning_one" : "content_gaps.required_warning", { count: String(report.count), language: languageDisplayName(code, currentLocale(), false, installedContentLanguagePresentation()) })}</span>` : nothing}`;
        },
      },
      {
        key: "actions",
        label: t("content_languages.actions"),
        pinned: "end",
        cell: (code) =>
          isRegionalContentLanguage(code)
            ? nothing
            : html`<wt-row-actions label=${`${t("content_languages.actions")}: ${name(code)}`}>
                <wt-button
                  icon="menu-translations"
                  data-test=${`edit-translations-${code}`}
                  @click=${() => {
                    this.translationLanguage = code;
                    this.translating = true;
                  }}
                  >${t("content_languages.edit_translations_dialog")}</wt-button
                >
              </wt-row-actions>`,
      },
    ];
  }

  override render() {
    return html`<h1>${t("content_languages.title")}</h1>
      <p class="help">${t("content_languages.help")}</p>
      ${
        this.loadFailed
          ? html`<p role="alert">${t("content_languages.load_error")}</p>
              <wt-button data-test="retry" variant="secondary" @click=${() => void this.#load()}
                >${t("content_languages.retry")}</wt-button
              >`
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
                @translations-closed=${(event: Event) => {
                  event.stopPropagation();
                  this.translating = false;
                }}
                @translations-saved=${(event: Event) => {
                  event.stopPropagation();
                  this.translating = false;
                  void this.#loadGaps();
                }}
              ></dashboard-content-translations-dialog>`
          : this.loadFailed
            ? nothing
            : html`<p role="status">${t("content_languages.loading")}</p>`
      }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-content-languages-screen": ContentLanguagesScreen;
  }
}
