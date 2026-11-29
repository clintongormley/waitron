import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import {
  installedContentLanguagePresentation,
  RECIPIENT_COUNTRY_CODES,
} from "@waitron/country-packs";
import {
  contentLanguageChoices,
  contentLanguageCode,
  contentLanguageDisplayName,
  languageDisplayName,
  isRegionalContentLanguage,
  mainContentLanguages,
  offeredReceiptLanguages,
  resolveContentText,
  sameContentLanguages,
  wordingLanguage,
  type ContentLanguages,
} from "@waitron/shared";
import {
  baseStyles,
  draftScopeFor,
  FormFeedback,
  saveActionState,
  submitOnEnter,
  UrlStateController,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
  type WtButton,
  type WtModal,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import "@waitron/ui/src/components/wt-modal.js";
import type { DashboardApi } from "../api/client.js";
import { DashboardQueries } from "../api/query-controller.js";
import type { VenueLanguages } from "../api/venue-api.js";
import { guideHref } from "../help-guide.js";
import { codeMessage, codeOf, paramsOf } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { dashboardPath, leftToBrowser } from "../navigation.js";
import { receiptLanguageName, receiptLanguageWarning } from "../widgets/receipt-language.js";
import { settingsCard, settingsCardStyles, settingsRows } from "../widgets/settings-card.js";

type Addition = { id: number; language: string; version: string };

function contentName(code: string, standalone = true): string {
  const locale = currentLocale();
  const presentation = installedContentLanguagePresentation();
  const name = contentLanguageDisplayName(code, locale, presentation);
  return standalone
    ? name
    : name.replace(
        languageDisplayName(code, locale, true, presentation),
        languageDisplayName(code, locale, false, presentation),
      );
}

function otherLanguages(codes: readonly string[], main: string): string[] {
  const collator = new Intl.Collator(currentLocale());
  return codes
    .filter((code) => code !== main)
    .sort((a, b) => collator.compare(contentName(a), contentName(b)));
}

function originalLanguages(opening: VenueLanguages): string[] {
  return [...new Set([...opening.content.languages, ...opening.contentRules.required])];
}

function requiredLanguage(model: VenueLanguages, code: string) {
  const note = model.requiredNote;
  if (!note || !model.contentRules.required.includes(code)) return nothing;
  const locale = currentLocale();
  const label = fill("venue_languages.required_in", {
    area: resolveContentText(note.area, locale, "en"),
  });
  return html`<span class="required">
    ${label}
    <wt-help-tooltip
      mode="help-mode"
      aria-label=${label}
      guide-href=${guideHref("content.languages")}
      guide-label=${t("venue_languages.guide")}
      >${resolveContentText(note.reason, locale, "en")}</wt-help-tooltip
    >
  </span>`;
}

type LanguageDraft = ContentLanguages & { receiptLanguage: string };

function receiptCopies(copies: string[]) {
  if (copies.length === 0) return nothing;
  const languages = new Intl.ListFormat(currentLocale()).format(
    copies.map((code) => receiptLanguageName(code, false)),
  );
  return html`<p class="hint" data-test="receipt-copies">
    ${fill("venue_languages.receipt_copies", { languages })}
  </p>`;
}

function fixedReceiptNote(model: VenueLanguages) {
  const fixed = model.receiptLanguage.fixed;
  if (!fixed) return nothing;
  const locale = currentLocale();
  const label = model.requiredNote
    ? fill("venue_languages.required_in", {
        area: resolveContentText(model.requiredNote.area, locale, "en"),
      })
    : t("venue_languages.receipt_required");
  return html`<span class="required">
    ${label}
    <wt-help-tooltip
      mode="help-mode"
      aria-label=${label}
      guide-href=${guideHref("content.languages")}
      guide-label=${t("venue_languages.guide")}
    >
      ${resolveContentText(fixed.reason, locale, "en")}
    </wt-help-tooltip>
  </span>`;
}

function storedReceiptNote({ language, fixed }: VenueLanguages["receiptLanguage"]) {
  return fixed && fixed.locale !== language
    ? html`<p class="warning" role="note" data-test="stored-differs">
        ${fill("receipts.language_stored", {
          stored: receiptLanguageName(language, false),
          fixed: receiptLanguageName(fixed.locale, false),
        })}
      </p>`
    : nothing;
}

function languageNotice(model: VenueLanguages) {
  const { foreignLanguageNotice, official } = model.contentRules;
  if (!foreignLanguageNotice) return nothing;
  const foreign = mainContentLanguages(model.content.languages).filter(
    (code) => !official.includes(code),
  );
  if (foreign.length >= foreignLanguageNotice.minimumForeign) return nothing;
  const text = resolveContentText(foreignLanguageNotice.text, currentLocale(), "en");
  return text
    ? html`<p class="warning" role="note" data-test="foreign-language-notice">${text}</p>`
    : nothing;
}

@customElement("dashboard-venue-languages-panel")
export class VenueLanguagesPanel extends LitElement {
  static override styles = [
    baseStyles,
    settingsCardStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      p {
        margin: 0;
      }
      .hint {
        margin-block-start: var(--wt-space-1);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .language-list {
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        margin: var(--wt-space-2) 0;
        padding: 0;
        list-style: none;
      }
      .language-row {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: center;
        gap: var(--wt-space-2);
        min-block-size: calc(var(--wt-tap-min) + var(--wt-space-2));
        padding: var(--wt-space-1) var(--wt-space-3);
      }
      .language-row + .language-row {
        border-block-start: 1px solid var(--wt-color-border);
      }
      .language-row:not(.adding) {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
      }
      .language-row wt-combobox {
        flex: 1 1 calc(var(--wt-form-max-width) / 3);
        min-width: 0;
      }
      .language-row[data-new] {
        background: var(--wt-color-row-added);
      }
      .language-row[data-removed] .name {
        color: var(--wt-color-text-muted);
        text-decoration: line-through;
      }
      .required {
        display: inline-flex;
        align-items: center;
        gap: var(--wt-space-1);
        border-radius: var(--wt-radius-lg);
        padding-inline: var(--wt-space-2);
        background: var(--wt-color-field-fill);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
        line-height: var(--wt-space-5);
      }
      .required wt-help-tooltip {
        position: static;
        margin: 0;
      }
      .required wt-help-tooltip::part(guide) {
        font-weight: var(--wt-font-weight-bold);
        text-decoration: none;
      }
      [data-test="customer-languages"] p {
        line-height: var(--wt-space-5);
      }
      form {
        display: grid;
        gap: var(--wt-space-4);
      }
      .editor {
        --wt-modal-medium-height: fit-content;
      }
      .receipt-section-label {
        display: block;
        margin-block-end: var(--wt-space-2);
      }
      .fixed-receipt {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--wt-space-2);
        border: 1px dashed var(--wt-color-field-line);
        border-radius: var(--wt-radius-sm);
        padding: var(--wt-space-2) var(--wt-space-3);
      }
      .fixed-receipt .hint {
        margin-block-start: 0;
      }
      .receipt-error {
        color: var(--wt-color-danger);
        margin-block-start: var(--wt-space-1);
      }
      .main-choice wt-combobox {
        --wt-field-max-width: none;
      }
      .effects {
        border: 1px solid var(--wt-color-primary);
        border-radius: var(--wt-radius-md);
        padding: var(--wt-space-3);
        background: var(--wt-color-surface-lifted);
        background: var(--wt-color-surface-lifted-subtle);
      }
      .effects ul {
        margin: var(--wt-space-2) 0 0;
        padding-inline-start: var(--wt-space-5);
      }
      .effects li + li {
        margin-block-start: var(--wt-space-2);
      }
      .warning {
        padding: var(--wt-space-2);
        border-inline-start: var(--wt-space-1) solid var(--wt-color-warning);
        margin-block-start: var(--wt-space-2);
      }
      .translations {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        border-block-start: 1px solid var(--wt-color-border);
        margin-block-start: var(--wt-space-4);
        padding-block-start: var(--wt-space-3);
        color: var(--wt-color-primary-text);
        font-weight: var(--wt-font-weight-bold);
        text-decoration: none;
      }
      .translations-label {
        text-decoration: underline;
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @property({ type: Boolean }) readOnly = false;
  @property({ type: Boolean }) canTranslate = false;
  @state() private model?: VenueLanguages;
  @state() private draft?: LanguageDraft;
  @state() private busy = false;
  @state() private readError = "";
  @state() private saveError = "";
  @state() private receiptError = "";
  @state() private missing = 0;
  #removed = new Set<string>();
  #additions: Addition[] = [];
  #nextAddition = 0;
  #opening?: VenueLanguages;
  #scope?: DraftScope<LanguageDraft>;
  #leave?: LeaveCoordinator;
  #place = 0;
  #shownPlace = 0;
  readonly #feedback = new FormFeedback(this);
  readonly #url = new UrlStateController(this, () => {}, dashboardPath);
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.readError = codeMessage(codeOf(error));
    },
  );

  constructor() {
    super();
    this.addEventListener("venue-settings-hidden", () => {
      if (!this.busy && saveActionState(this.#scope).unchanged) this.#close();
    });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#load();
  }

  override disconnectedCallback(): void {
    this.#close();
    super.disconnectedCallback();
  }

  override updated(changed: Map<PropertyKey, unknown>): void {
    if (changed.has("canTranslate")) {
      if (this.canTranslate) {
        void this.#queries
          .watch("getContentTranslationGaps", [], (counts) => {
            this.missing = counts.reduce((total, { count }) => total + count, 0);
          })
          .catch(() => {});
      } else {
        this.#queries.release("getContentTranslationGaps");
        this.missing = 0;
      }
    }
    if (changed.has("readOnly") && this.readOnly) this.#close();
  }

  async #load(): Promise<void> {
    await this.#queries
      .watchSent(
        "getVenueLanguages",
        [],
        async (read) => {
          const place = ++this.#place;
          return { place, value: await read() };
        },
        ({ place, value }) => {
          if (place < this.#shownPlace) return;
          this.#shownPlace = place;
          this.model = value;
          this.readError = "";
        },
      )
      .catch(() => {});
  }

  #begin(): void {
    if (!this.model || this.draft || this.readOnly) return;
    this.#opening = this.model;
    const opening = this.#opening;
    const stored = { ...opening.content, receiptLanguage: opening.receiptLanguage.language };
    this.draft = stored;
    const { scope, coordinator } = draftScopeFor<LanguageDraft>(this, {
      id: this,
      current: () => this.draft!,
      snapshot: (selection) => selection,
      equal: (a, b) => a.receiptLanguage === b.receiptLanguage && sameContentLanguages(a, b),
      restore: () => this.#close(),
    });
    this.#scope = scope;
    this.#leave = coordinator;
    scope.commit(stored);
    this.#replace({
      ...stored,
      languages: originalLanguages(opening),
      receiptLanguage: opening.receiptLanguage.fixed?.locale ?? stored.receiptLanguage,
    });
  }

  #replace(selection: LanguageDraft): void {
    if (!this.draft || this.busy) return;
    if (this.draft.receiptLanguage !== selection.receiptLanguage) this.receiptError = "";
    this.draft = selection;
    this.saveError = "";
    this.#scope?.changed();
  }

  #close(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    this.#opening = undefined;
    this.draft = undefined;
    this.busy = false;
    this.saveError = "";
    this.receiptError = "";
    this.#removed.clear();
    this.#additions = [];
  }

  readonly #beforeClose = async (reason: LeaveReason) =>
    !this.#leave ||
    !this.#scope ||
    (await this.#leave.request({ scopes: [this], reason, proceed() {} })) === "proceeded";

  #updateLanguages(): void {
    const opening = this.#opening;
    const draft = this.draft;
    if (!opening || !draft || this.busy) return;
    const original = originalLanguages(opening).filter((code) => !this.#removed.has(code));
    const added = this.#additions.flatMap(({ language, version }) =>
      version ? [language, version] : language ? [language] : [],
    );
    const codes = [...new Set([...original, ...added])];
    const enabled = new Set([...codes, ...codes.map(contentLanguageCode)]);
    const main = enabled.has(draft.defaultLanguage)
      ? draft.defaultLanguage
      : opening.content.defaultLanguage;
    enabled.add(main);
    this.#replace({
      ...draft,
      defaultLanguage: main,
      languages: [main, ...[...enabled].filter((code) => code !== main)],
    });
  }

  #updateAddition(id: number, next?: Addition): void {
    this.#additions = next
      ? this.#additions.map((row) => (row.id === id ? next : row))
      : this.#additions.filter((row) => row.id !== id);
    this.#updateLanguages();
  }

  #customerChoices(opening: VenueLanguages, draft: ContentLanguages) {
    const required = opening.contentRules.required;
    const others = otherLanguages(originalLanguages(opening), draft.defaultLanguage).sort(
      (a, b) => Number(required.includes(b)) - Number(required.includes(a)),
    );
    const enabled = draft.languages;
    const official = opening.contentRules.official;
    const options = this.#additions.length
      ? contentLanguageChoices(currentLocale(), installedContentLanguagePresentation())
          .filter(({ code }) => !this.#removed.has(code))
          .sort((a, b) => Number(official.includes(b.code)) - Number(official.includes(a.code)))
          .map(({ code, name }) => ({
            value: code,
            label: name,
            group: t(
              official.includes(code)
                ? "content_languages.official_group"
                : "content_languages.other_group",
            ),
          }))
      : [];
    return html`<div>
      <strong>${t("venue_languages.customers")}</strong>
      <ul class="language-list">
        ${others.map((code) => {
          const present = enabled.includes(code);
          const base = contentLanguageCode(code);
          const versions = enabled.filter(
            (other) => other !== code && contentLanguageCode(other) === code,
          );
          return html`<li
            class="language-row"
            ?data-removed=${!present}
            ?data-new=${!opening.content.languages.includes(code)}
          >
            <div>
              <span class="name">${contentName(code)}</span> ${requiredLanguage(opening, code)}
              ${isRegionalContentLanguage(code) ? html`<span class="hint"> · ${fill("venue_languages.inherits", { language: contentName(base, false) })}</span>` : nothing}
              ${
                versions.length
                  ? html`<p class="hint">
                      ${fill("content_languages.remove_versions", {
                        languages: new Intl.ListFormat(currentLocale()).format(
                          versions.map((code) => contentName(code, false)),
                        ),
                      })}
                    </p>`
                  : nothing
              }
            </div>
            ${
              opening.contentRules.required.includes(code)
                ? nothing
                : html`<wt-button
                    variant="ghost"
                    icon=${present ? "menu-delete" : "undo"}
                    data-test=${present ? "remove-" + code : "undo-" + code}
                    aria-label=${(present ? t("action.remove") : t("venue_languages.undo")) + " " + contentName(code)}
                    ?disabled=${this.busy || versions.length > 0}
                    @click=${() => {
                      if (present) {
                        this.#removed.add(code);
                        this.#additions = this.#additions.filter((row) => row.language !== code);
                      } else {
                        this.#removed.delete(code);
                        this.#removed.delete(base);
                      }
                      this.#updateLanguages();
                    }}
                    >${t(present ? "action.remove" : "venue_languages.undo")}</wt-button
                  >`
            }
          </li>`;
        })}
        ${repeat(
          this.#additions,
          (row) => row.id,
          (row) => {
            const versions =
              row.language && !row.language.includes("-")
                ? RECIPIENT_COUNTRY_CODES.map((region) => row.language + "-" + region)
                    .filter(
                      (code) =>
                        code === row.version ||
                        (!enabled.includes(code) && !this.#removed.has(code)),
                    )
                    .map((code) => ({ value: code, label: contentName(code) }))
                    .sort((a, b) => a.label.localeCompare(b.label, currentLocale()))
                : [];
            return html`<li class="language-row adding" data-new>
              <wt-combobox
                name="language"
                label=${t("content_languages.language")}
                placeholder=${t("content_languages.choose")}
                search="auto"
                .options=${options}
                .value=${row.language}
                ?disabled=${this.busy}
                @wt-change=${(event: CustomEvent<{ value: string }>) =>
                  this.#updateAddition(row.id, {
                    ...row,
                    language: event.detail.value,
                    version: "",
                  })}
              ></wt-combobox>
              <wt-combobox
                name="regionalVersion"
                label=${t("venue_languages.regional_version")}
                placeholder=${t("venue_languages.no_version")}
                show-empty-option
                search="auto"
                .options=${[{ value: "", label: t("venue_languages.no_version") }, ...versions]}
                .value=${row.version}
                ?disabled=${this.busy || versions.length === 0}
                @wt-change=${(event: CustomEvent<{ value: string }>) =>
                  this.#updateAddition(row.id, { ...row, version: event.detail.value })}
              ></wt-combobox>
              <wt-button
                variant="ghost"
                icon="menu-delete"
                ?disabled=${this.busy}
                @click=${() => this.#updateAddition(row.id)}
              >
                ${t("action.remove")}
              </wt-button>
            </li>`;
          },
        )}
      </ul>
      <wt-button
        icon="menu-add"
        data-test="add-language"
        ?disabled=${this.busy}
        @click=${() => {
          this.#additions = [
            ...this.#additions,
            { id: this.#nextAddition++, language: "", version: "" },
          ];
          this.requestUpdate();
        }}
        >${t("content_languages.add")}</wt-button
      >
    </div>`;
  }

  async #save(): Promise<void> {
    const { draft } = this;
    const opening = this.#opening;
    if (!draft || !opening || this.busy || saveActionState(this.#scope).unchanged) return;
    this.busy = true;
    this.saveError = "";
    this.receiptError = "";
    const { receiptLanguage, ...content } = draft;
    const storedReceipt = opening.receiptLanguage.language;
    try {
      const answer = await this.api.putVenueLanguages({
        ...(!sameContentLanguages(opening.content, content) && {
          content: { expected: opening.content, value: content },
        }),
        ...(receiptLanguage !== storedReceipt && {
          receiptLanguage: { expected: storedReceipt, value: receiptLanguage },
        }),
      });
      if (!this.isConnected) return;
      this.#shownPlace = ++this.#place;
      this.model = answer;
      if (opening === this.#opening) {
        this.#scope?.commit(draft);
        this.renderRoot.querySelector<WtModal>("wt-modal")?.closeAfter("saved");
        this.#close();
      }
      this.api.liveData?.invalidate([{ type: "settings.venue" }]);
    } catch (error) {
      if (opening !== this.#opening) return;
      this.busy = false;
      const code = codeOf(error);
      const params = paramsOf(error);
      const message =
        code === "venue.detail_changed"
          ? t("venue_details.changed")
          : codeMessage(code, undefined, params);
      if (params?.field === "receiptLanguage") {
        this.receiptError =
          code === "management.request_invalid" ? t("receipts.language_invalid") : message;
        if (code === "receipt.language_orders_open") {
          const nextStep = opening.receiptLanguage.fixed
            ? "venue_languages.fixed_orders_open_next"
            : "venue_languages.orders_open_next";
          this.receiptError = `${message} ${t(nextStep)}`;
        }
        if (opening.receiptLanguage.fixed) {
          await this.updateComplete;
          const correction = this.renderRoot.querySelector<WtButton>(
            "[data-test=receipt-correction]",
          );
          await correction?.updateComplete;
          if (opening === this.#opening) correction?.focus();
        } else {
          await this.#feedback.focus(this.renderRoot.querySelector("form")!);
        }
      } else this.saveError = message;
      if (code === "venue.detail_changed")
        this.api.liveData?.invalidate([{ type: "settings.venue" }]);
    }
  }

  #effects(opening: VenueLanguages, draft: LanguageDraft) {
    const main = draft.defaultLanguage;
    const oldMain = opening.content.defaultLanguage;
    const kitchen = wordingLanguage(opening.kitchenLanguages, main, "en");
    return html`<div class="effects" data-test="language-effects">
      <strong>${t("venue_languages.effects")}</strong>
      <ul>
        ${
          kitchen !== opening.kitchenLanguage
            ? html`<li>
                <b>${t("venue_languages.kitchen")}</b> ${fill(
                  kitchen === main
                    ? "venue_languages.kitchen_prints"
                    : "venue_languages.kitchen_fallback",
                  {
                    language: receiptLanguageName(kitchen, false),
                    main: receiptLanguageName(main, false),
                  },
                )}
              </li>`
            : nothing
        }
        ${
          main !== oldMain
            ? html`<li>
                  <b>${t("venue_languages.new_receipts")}</b>
                  ${fill("venue_languages.new_receipt_names", { language: receiptLanguageName(main, false) })}
                </li>
                <li>
                  <b>${t("venue_languages.blank_names")}</b>
                  ${fill("venue_languages.blank_change", { language: receiptLanguageName(main, false), old: receiptLanguageName(oldMain, false) })}
                </li>`
            : nothing
        }
        ${draft.languages
          .filter((code) => !opening.content.languages.includes(code))
          .map((code) => {
            const language = contentName(code, false);
            const [before, after] = t("venue_languages.added_offer").split("{language}");
            return html`<li>
              ${before}<b>${language}</b>${after}
              ${
                code === main
                  ? nothing
                  : fill("venue_languages.added_fallback", {
                      language,
                      main: contentName(main, false),
                    })
              }
            </li>`;
          })}
        ${opening.content.languages
          .filter((code) => !draft.languages.includes(code))
          .map(
            (code) => html`<li><b>${contentName(code)}</b> ${t("venue_languages.removed")}</li>`,
          )}
        ${
          draft.receiptLanguage !== opening.receiptLanguage.language
            ? html`<li>
                <b>${t("venue_languages.receipts")}</b> ${fill("venue_languages.receipt_default", {
                  language: receiptLanguageName(draft.receiptLanguage, false),
                })}
              </li>`
            : nothing
        }
      </ul>
    </div>`;
  }

  #receiptChoice(opening: VenueLanguages, draft: LanguageDraft) {
    const { fixed, choices, language } = opening.receiptLanguage;
    const selected = draft.receiptLanguage;
    const staged = selected !== language;
    const copies = offeredReceiptLanguages(
      selected,
      choices,
      opening.contentSaved || !sameContentLanguages(opening.content, draft) ? draft.languages : [],
    ).slice(1);
    return html`<div class="main-choice">
      <strong class="receipt-section-label">${t("venue_languages.receipt")}</strong>
      ${
        fixed
          ? html`
              <div class="fixed-receipt">
                <div>
                  <p class="hint">${t("venue_languages.receipt_label")}</p>
                  <p>
                    ${receiptLanguageName(selected)}
                    ${selected === fixed.locale ? fixedReceiptNote(opening) : nothing}
                  </p>
                </div>
                ${
                  language !== fixed.locale
                    ? html`<wt-button
                        variant="ghost"
                        data-test="receipt-correction"
                        icon=${staged ? "undo" : "redo"}
                        .ariaDescription=${this.receiptError || null}
                        ?disabled=${this.busy}
                        @click=${() => this.#replace({ ...draft, receiptLanguage: staged ? language : fixed.locale })}
                        >${staged ? t("venue_languages.undo") : fill("venue_languages.use_receipt_language", { language: receiptLanguageName(fixed.locale, false) })}</wt-button
                      >`
                    : nothing
                }
              </div>
              ${this.receiptError ? html`<p class="receipt-error" data-test="receipt-error">${this.receiptError}</p>` : nothing}
              ${storedReceiptNote(opening.receiptLanguage)}
            `
          : html`<wt-combobox
              name="receiptLanguage"
              label=${t("venue_languages.receipt_label")}
              required
              search="never"
              .options=${[...new Set([...choices, language])].map((value) => ({ value, label: receiptLanguageName(value) }))}
              .value=${selected}
              .error=${this.receiptError}
              ?disabled=${this.busy}
              @wt-change=${(event: CustomEvent<{ value: string }>) => this.#replace({ ...draft, receiptLanguage: event.detail.value })}
            ></wt-combobox>`
      }
      ${receiptCopies(copies)} ${receiptLanguageWarning(selected, draft)}
    </div>`;
  }

  #editor(opening: VenueLanguages, draft: LanguageDraft) {
    const action = saveActionState(this.#scope);
    return html`<wt-modal
      class="editor"
      size="standard"
      height="medium"
      .open=${true}
      heading=${t("venue_languages.title")}
      .dismissible=${!this.busy}
      .beforeClose=${this.#beforeClose}
      @wt-close=${(event: Event) => {
        if (event.target !== event.currentTarget) return;
        event.stopPropagation();
        this.#close();
      }}
    >
      <form
        @submit=${(event: SubmitEvent) => {
          event.preventDefault();
          void this.#save();
        }}
        @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.renderRoot.querySelector<HTMLElement>("[data-test=save]"))}
      >
        <div class="main-choice">
          <wt-combobox
            name="defaultLanguage"
            label=${t("venue_languages.main")}
            required
            autofocus
            .options=${mainContentLanguages(draft.languages).map((code) => ({ value: code, label: contentName(code) }))}
            .value=${draft.defaultLanguage}
            ?disabled=${this.busy}
            @wt-change=${(event: CustomEvent<{ value: string }>) => {
              const defaultLanguage = event.detail.value;
              this.#replace({
                ...draft,
                defaultLanguage,
                languages: [
                  defaultLanguage,
                  ...draft.languages.filter((code) => code !== defaultLanguage),
                ],
              });
            }}
          ></wt-combobox>
          <p class="hint" data-test="main-language-hint">${t("venue_languages.main_hint")}</p>
        </div>
        ${this.#customerChoices(opening, draft)} ${this.#receiptChoice(opening, draft)}
        ${action.unchanged ? nothing : this.#effects(opening, draft)}
      </form>
      <wt-form-actions slot="footer" .error=${this.saveError}>
        <wt-button
          slot="cancel"
          data-test="cancel"
          ?disabled=${this.busy}
          @click=${() => void this.renderRoot.querySelector<WtModal>("wt-modal")?.requestClose("cancel")}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          data-test="save"
          variant=${action.variant}
          ?disabled=${action.unchanged || this.busy}
          @click=${() => void this.#save()}
          >${t("action.save")}</wt-button
        >
      </wt-form-actions>
    </wt-modal>`;
  }

  override render() {
    const { model, draft } = this;
    return html`${settingsCard({
      id: "venue-languages",
      dataTest: "languages-card",
      heading: t("venue_languages.title"),
      editing: !!draft,
      action:
        this.readOnly || !model
          ? nothing
          : html`<wt-button data-test="edit" @click=${() => this.#begin()}
              >${t("action.edit")}</wt-button
            >`,
      body: model
        ? html`
            ${settingsRows([
              {
                label: t("venue_languages.main"),
                dataTest: "main-language",
                value: html` ${contentName(model.content.defaultLanguage)}
                  ${requiredLanguage(model, model.content.defaultLanguage)}
                  <p class="hint">${t("venue_languages.main_hint")}</p>`,
              },
              {
                label: t("venue_languages.customers"),
                dataTest: "customer-languages",
                value: html` ${otherLanguages(model.content.languages, model.content.defaultLanguage).map((code) => html`<p>${contentName(code)} ${requiredLanguage(model, code)}</p>`)}`,
              },
              {
                label: t("venue_languages.receipt"),
                dataTest: "receipt-language",
                value: html`${receiptLanguageName(model.receiptLanguage.language)}
                ${model.receiptLanguage.language === model.receiptLanguage.fixed?.locale ? fixedReceiptNote(model) : nothing}
                ${storedReceiptNote(model.receiptLanguage)}
                ${receiptCopies(model.receiptLanguage.copies)}`,
              },
            ])}
            ${languageNotice(model)}
            ${receiptLanguageWarning(model.receiptLanguage.language, model.content)}
            ${
              this.canTranslate
                ? html`<a
                    data-test="translations"
                    class="translations"
                    href="/content-languages"
                    @click=${(event: MouseEvent) => {
                      if (leftToBrowser(event)) return;
                      event.preventDefault();
                      void this.#url.write({ dashboard: "content-languages" });
                    }}
                  >
                    <span class="translations-label">
                      ${this.missing > 0 ? fill("venue_languages.missing", { count: String(this.missing) }) : t("content_languages.completeness")}
                    </span>
                    <span aria-hidden="true">→</span>
                  </a>`
                : nothing
            }
          `
        : this.readError
          ? html`<p role="alert">${this.readError}</p>
              <wt-button @click=${() => void this.#load()}>${t("venue_settings.retry")}</wt-button>`
          : html`<p role="status">${t("content_languages.loading")}</p>`,
    })}
    ${draft && this.#opening ? this.#editor(this.#opening, draft) : nothing}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-venue-languages-panel": VenueLanguagesPanel;
  }
}
