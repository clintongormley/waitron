import type { ModuleNameTranslations, DashboardRequest } from "@waitron/dashboard-kit";
import { TranslationsApi } from "../api/translations-api.js";
import { translationCellKey } from "@waitron/menu/src/content-translation-types.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { draftScopeFor, saveActionState, type DraftScope, type LeaveReason } from "@waitron/ui";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { isRegionalContentLanguage, type ContentLanguages } from "@waitron/shared";
import type {
  TranslationBatch,
  TranslationRef,
  TranslationItem,
} from "@waitron/menu/src/content-translation-types.js";
import type { ContentSuggestionView } from "@waitron/menu/src/content-suggestion-types.js";
import { isUnreachableReadError } from "@waitron/dashboard-kit";
import { firstReadNotice } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { codeMessage, codeOf, paramsOf } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";
import { keepName, TranslationDrafts } from "./content-translations-model.js";
import type { TranslationWindowChange } from "./content-translations-window.js";
import "./content-translations-window.js";
import { detailRow, detailListStyles } from "@waitron/ui/src/detail-list.js";
import "./inherited-mark.js";
import {
  defaultLanguageHint,
  descriptionHint,
  formLanguageName,
  languageText,
  optionalTextFields,
  translations,
  type FieldContext,
} from "./form-fields.js";
import { sameValue } from "./product-editor-model.js";

type Texts = Record<string, string>;
export interface FormTranslationValue {
  customerName: Texts | null;
  abbreviation?: Texts;
  staffAbbreviation?: string;
  description?: Texts | null;
  reviewedNames?: TranslationBatch;
}

export type TranslationApi = Partial<
  Pick<
    import("../api/client.js").DashboardApi,
    "getContentTranslationTargets" | "getContentSuggestions" | "suggestDraftNames"
  >
>;
export function readProductTranslations(
  api: TranslationApi | undefined,
  languages: string[],
  value: { id?: string; inherited?: unknown },
  kind: TranslationRef["kind"] = value.inherited ? "variant" : "product",
) {
  if (!value.id || !api?.getContentTranslationTargets || languages.length < 2) return;
  return api
    .getContentTranslationTargets({
      languages,
      targets: [{ kind, id: value.id }],
    })
    .catch((error): "unreachable" | "failed" =>
      isUnreachableReadError(error) ? "unreachable" : "failed",
    );
}

export type TranslationRead = Awaited<ReturnType<typeof readProductTranslations>> | null;

export const translationActionStyles = css`
  ${detailListStyles}
  dl.details {
    grid-template-columns: fit-content(45%) minmax(0, 1fr);
    overflow-wrap: anywhere;
    padding-inline: var(--wt-space-3);
    margin-block-start: 0;
    white-space: pre-wrap;
  }
  dl.description dashboard-inherited-mark {
    display: block;
    padding-inline-start: calc(var(--wt-font-size-sm) + var(--wt-space-1));
    text-indent: calc(-1 * (var(--wt-font-size-sm) + var(--wt-space-1)));
  }
  .group-label {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
    text-transform: uppercase;
  }
  .translation-missing {
    color: var(--wt-color-text-muted);
  }
  @media (max-width: 599px) {
    dl.details.description {
      grid-template-columns: minmax(0, 1fr);
      row-gap: var(--wt-space-1);
    }
    dl.details.description > div + div > dt {
      margin-block-start: var(--wt-space-2);
    }
  }
  .translation-action.translation-warning {
    white-space: normal;
    gap: var(--wt-space-2);
    color: var(--wt-color-warning);
  }
  .translation-action {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-3);
    color: var(--wt-color-text-muted);
  }
`;

export function translatedField(
  context: FieldContext,
  key: string,
  label: string,
  value: Texts,
  change: (value: Texts) => void,
  fallback: string | null | Texts | undefined | ((language: string) => string),
  readDescription?: () => Texts,
  read?: TranslationRead,
  reviewed?: TranslationBatch,
  keep?: (batch: TranslationBatch) => void,
  field: "name" | "abbreviation" = "name",
) {
  const [main = "en"] = context.locales;
  const parent = typeof fallback === "object" ? fallback : undefined;
  const hint = typeof fallback === "function" ? fallback : descriptionHint(value, parent, main);
  return html`${optionalTextFields(
    { ...context, locales: context.locales.slice(0, 1) },
    key,
    label,
    value,
    change,
    typeof fallback === "string" ? fallback : hint,
    main,
    readDescription ? { textarea: { readValue: readDescription } } : {},
  )}${translationRows(context.locales, key, value, (language) => context.error(`${key}-${language}`), (readDescription && parent) || typeof fallback === "function" ? hint : undefined, !!readDescription, read, field, context.busy, reviewed, keep)}`;
}

function translationRows(
  locales: readonly string[],
  key: string,
  value: Texts,
  fieldError: (language: string) => string,
  hint: ((language: string) => string) | undefined,
  description: boolean,
  read: TranslationRead,
  field: "name" | "abbreviation",
  busy?: boolean,
  reviewed?: TranslationBatch,
  keep?: (batch: TranslationBatch) => void,
) {
  const [main = "en", ...others] = locales;
  const rows = others.flatMap((language) => {
    const text = languageText(value, language).trim();
    const inherited = hint ? hint(language) : defaultLanguageHint(value, language, undefined);
    const saved = translationData(read)?.rows[0]?.cells.find(
      (cell) => cell.language === language && cell.field === field,
    );
    const warning =
      saved?.was !== undefined &&
      saved.text === text &&
      !reviewed?.edits.some((edit) => edit.language === language && edit.field === field)
        ? html`<div class="translation-warning translation-action">
            ${t("translations.out_of_date")}
            ${
              keep && saved.eligible
                ? html`<wt-button
                    variant="secondary"
                    size="sm"
                    aria-label=${[t("translations.keep_as_is"), formLanguageName(language)].join(", ")}
                    ?disabled=${busy}
                    @click=${(event: Event) => {
                      const root = (event.currentTarget as HTMLElement).getRootNode() as ShadowRoot;
                      keep({ edits: [...(reviewed?.edits ?? []), keepName(saved)] });
                      queueMicrotask(() =>
                        root
                          .querySelector<HTMLElement>(
                            ".translation-action:not(.translation-warning) wt-button",
                          )
                          ?.focus(),
                      );
                    }}
                    >${t("translations.keep_as_is")}</wt-button
                  >`
                : nothing
            }
          </div>`
        : nothing;
    const error = fieldError(language);
    if (description && !languageText(value, main).trim() && !text && !inherited && !error)
      return [];
    const shown =
      text ||
      (inherited
        ? html`<dashboard-inherited-mark spoken=${t("inherit.suffix")}
            >${inherited}</dashboard-inherited-mark
          >`
        : html`<span class="translation-missing">${t("translations.filter_missing")}</span>`);
    return [
      detailRow(
        formLanguageName(language),
        html`${shown}${warning}${error ? html`<div class="error">${error}</div>` : nothing}`,
      ),
    ];
  });
  return rows.length ? html`<dl class="details ${key}">${rows}</dl>` : nothing;
}

export function translationsChanged(
  value: FormTranslationValue,
  saved?: FormTranslationValue | null,
) {
  return (
    !!value.reviewedNames ||
    !sameValue(translations(value.customerName ?? {}), translations(saved?.customerName ?? {})) ||
    !sameValue(translations(value.description ?? {}), translations(saved?.description ?? {}))
  );
}

function currentOffers(read: TranslationRead, value: FormTranslationValue & { name: string }) {
  if (!read || typeof read === "string" || !read.offers?.length) return [];
  const saved = read.rows[0];
  const main = read.config.defaultLanguage;
  const original = saved?.cells.find(
    (cell) => cell.language === main && cell.field === "name",
  )?.text;
  return saved?.name === value.name.trim() &&
    (original ?? "") === (value.customerName?.[main]?.trim() ?? "")
    ? read.offers
    : [];
}

export function translationData(read: TranslationRead) {
  return read && typeof read === "object" ? read : undefined;
}

export function translationAction(
  read: TranslationRead,
  value: FormTranslationValue & { name: string },
  busy: boolean,
  staged: boolean,
  open: () => void,
  retry: () => Promise<void>,
) {
  return html`<div class="translation-action">
      <wt-button
        variant="secondary"
        ?disabled=${busy || read === null || typeof read === "string"}
        @click=${open}
      >
        ${t("content_languages.edit_translations")}
      </wt-button>
      <span role="status"
        >${staged || value.reviewedNames ? t("translations.not_saved") : currentOffers(read, value).length ? t("translations.waiting_review") : nothing}</span
      >
    </div>
    ${
      typeof read === "string"
        ? firstReadNotice(
            read === "unreachable" ? read : { failed: t("suggestions.load_error") },
            readStateCopy(currentLocale()),
            retry,
            true,
          )
        : nothing
    }`;
}

export function productTranslations(
  parent: object,
  kind: TranslationRef["kind"],
  languages: string[],
  value: FormTranslationValue & { name: string },
  read: TranslationRead,
  draft:
    | {
        api?: TranslationApi;
        category?: string | null;
        inherited?: { name: string; description?: Texts | null } | null;
      }
    | undefined,
  done: (value: FormTranslationValue) => void,
  cancel: () => void,
  inheritedNames?: Texts,
) {
  const page = translationData(read);
  const product = { kind, id: "", name: value.name, owners: null } as const;
  const saved = page?.rows[0];
  const fields = kind === "unit" ? (["name", "abbreviation"] as const) : (["name"] as const);
  const item: TranslationItem = saved
    ? {
        ...saved,
        name: value.name,
        cells: saved.cells.map((cell) => ({
          ...cell,
          staffText: cell.field === "name" ? value.name : (value.staffAbbreviation ?? null),
          // Inactive lists stay editable in their own form but are excluded from bulk review.
          ...(cell.unavailableReason === "inactive" &&
          (kind === "option_list" || kind === "option_label" || kind === "extra_list")
            ? { eligible: true, unavailableReason: null }
            : {}),
          ...(value.reviewedNames?.edits.some(
            (edit) => edit.language === cell.language && edit.field === cell.field,
          )
            ? { was: undefined }
            : {}),
        })),
      }
    : {
        ...product,
        cells: languages.flatMap((language) =>
          fields.map((field) => ({
            ...product,
            language,
            field,
            eligible: true,
            text: null,
            effectiveText: null,
            defaultText: null,
            inheritedText: inheritedNames?.[language] ?? null,
            effectiveDefaultText: null,
            inheritedDefaultText: null,
            staffText: field === "name" ? value.name : (value.staffAbbreviation ?? null),
            unavailableReason: null,
            expected: "",
          })),
        ),
      };
  return html`<dashboard-form-translations
    .draftParent=${parent}
    .config=${page?.config ?? { languages, defaultLanguage: languages[0] }}
    .offers=${currentOffers(page, value)}
    .api=${draft?.api}
    .category=${draft?.category ?? null}
    .parentName=${draft?.inherited?.name}
    .parentDescriptions=${draft?.inherited?.description}
    .item=${item}
    .value=${value}
    .done=${done}
    .cancel=${cancel}
  ></dashboard-form-translations>`;
}

export class NameTranslations {
  read?: TranslationRead;
  reviewedNames?: TranslationBatch;
  private editing = false;
  private staged = false;

  constructor(
    private host: LitElement,
    private kind: TranslationRef["kind"],
    private original?: Texts | null,
    private inheritedNames?: Texts,
  ) {}

  async load(api: TranslationApi | undefined, languages: string[], id?: string) {
    const pending = readProductTranslations(api, languages, { id }, this.kind);
    if (!pending) return;
    this.read = null;
    this.host.requestUpdate();
    this.read = await pending;
    this.host.requestUpdate();
  }

  review(names: Texts, abbreviations?: Texts): { reviewedNames?: TranslationBatch } {
    if (!this.reviewedNames) return {};
    const edits = this.reviewedNames.edits.map((edit) => ({
      ...edit,
      text: (edit.field === "name" ? names : abbreviations)?.[edit.language]?.trim() || null,
    }));
    return { reviewedNames: { edits } };
  }

  keep(change: () => void) {
    return (batch: TranslationBatch) => {
      this.reviewedNames = batch;
      change();
      this.host.requestUpdate();
    };
  }

  customerField(
    context: FieldContext,
    key: string,
    label: string,
    name: string,
    names: Texts,
    update: (names: Texts, ...keys: string[]) => void,
    retry: () => Promise<void>,
  ) {
    const change = (next: Texts) =>
      update(
        next,
        ...context.locales
          .filter((language) => next[language] !== names[language])
          .map((language) => `${key}-${language}`),
      );
    return html`${translatedField(
      context,
      key,
      label,
      names,
      change,
      name,
      undefined,
      this.read,
      this.reviewedNames,
      this.keep(() => change(names)),
    )}
    ${this.actions([...context.locales], name, names, context.busy, change, retry)}`;
  }

  actions(
    languages: string[],
    name: string,
    names: Texts,
    busy: boolean,
    change: (names: Texts) => void,
    retry: () => Promise<void>,
    draftParent: object = this.host,
  ) {
    if (languages.length < 2) return nothing;
    const value = { name, customerName: names, ...this.review(names) };
    const toggle = (open: boolean) => {
      this.editing = open;
      this.host.requestUpdate();
    };
    return html`${translationAction(
      this.read,
      value,
      busy,
      !!value.reviewedNames ||
        (this.staged && translationsChanged(value, { customerName: this.original ?? null })),
      () => toggle(true),
      retry,
    )}
    ${
      this.editing
        ? productTranslations(
            draftParent,
            this.kind,
            languages,
            value,
            typeof this.read === "object" ? (this.read ?? undefined) : undefined,
            undefined,
            (result) => {
              this.reviewedNames = result.reviewedNames;
              this.staged = true;
              change(result.customerName ?? {});
              toggle(false);
            },
            () => toggle(false),
            this.inheritedNames,
          )
        : nothing
    }`;
  }
}

@customElement("dashboard-form-translations")
export class FormTranslations extends LitElement {
  @property({ attribute: false }) config!: ContentLanguages;
  @property({ attribute: false }) item!: TranslationItem;
  @property({ attribute: false }) offers: ContentSuggestionView[] = [];
  @property({ attribute: false }) value!: FormTranslationValue;
  @property({ attribute: false }) parentDescriptions?: Texts | null;
  @property({ attribute: false }) draftParent?: object;
  @property({ attribute: false }) done!: (value: FormTranslationValue) => void;
  @property({ attribute: false }) cancel!: () => void;

  @property({ attribute: false }) api?: TranslationApi;
  @property({ attribute: false }) category?: string | null;
  @property({ attribute: false }) parentName?: string;
  #paid = false;
  #request?: AbortController;
  #pending?: Set<string>;
  #error = "";

  #drafts!: TranslationDrafts;
  #descriptions!: Texts;
  #scope?: DraftScope<FormTranslationValue>;
  #beforeClose?: (reason: LeaveReason) => Promise<boolean>;
  readonly #media = matchMedia("(max-width: 600px)");
  readonly #refresh = () => this.requestUpdate();

  override connectedCallback() {
    super.connectedCallback();
    this.#media.addEventListener("change", this.#refresh);
    this.#reset();
    void this.api?.getContentSuggestions?.().then(
      ({ service }) => {
        this.#paid = service === "on";
        this.requestUpdate();
      },
      () => {},
    );

    const { scope, coordinator } = draftScopeFor(this, {
      id: this,
      parent: this.draftParent,
      current: () => this.#result(),
      snapshot: (value) => structuredClone(value),
      equal: sameValue,
      restore: () => this.#reset(),
    });
    this.#scope = scope;
    if (coordinator)
      this.#beforeClose = async (reason) =>
        (await coordinator.request({ scopes: [this], reason, proceed() {} })) === "proceeded";
  }

  override disconnectedCallback() {
    this.#media.removeEventListener("change", this.#refresh);
    this.#request?.abort();
    this.#scope?.dispose();
    super.disconnectedCallback();
  }

  #reset() {
    this.#descriptions = { ...this.value.description };
    const cells = this.item.cells.map((cell) => {
      const text =
        (cell.field === "name" ? this.value.customerName : this.value.abbreviation)?.[
          cell.language
        ] ?? null;
      return { ...cell, text, effectiveText: text || cell.inheritedText };
    });
    const waiting = this.offers.filter(
      (offer) =>
        !this.value.reviewedNames?.edits.some(
          (edit) => edit.field === "name" && edit.language === offer.language,
        ),
    );
    this.#drafts = new TranslationDrafts(this.config, cells, waiting);
  }

  #result(): FormTranslationValue {
    const customerName = { ...this.value.customerName };
    const abbreviation = { ...this.value.abbreviation };
    const reviewed = new Map(
      this.value.reviewedNames?.edits.map((edit) => [translationCellKey(edit), edit]),
    );
    for (const edit of this.#drafts.submission().edits) {
      (edit.field === "name" ? customerName : abbreviation)[edit.language] = edit.text ?? "";
      if (!this.item.id) continue;
      const key = translationCellKey(edit);
      const saved = this.item.cells.find((cell) => translationCellKey(cell) === key);
      if (
        saved?.text === edit.text &&
        !this.offers.some((offer) => edit.field === "name" && offer.language === edit.language)
      )
        reviewed.delete(key);
      else reviewed.set(key, edit);
    }
    return {
      customerName: translations(customerName),
      ...(this.value.abbreviation ? { abbreviation: translations(abbreviation) ?? {} } : {}),
      description: translations(this.#descriptions),
      ...(reviewed.size ? { reviewedNames: { edits: [...reviewed.values()] } } : {}),
    };
  }

  #change() {
    this.#scope?.changed();
    this.requestUpdate();
  }

  #names() {
    return Object.fromEntries(
      this.item.cells.flatMap((cell) => {
        const text = this.#drafts.value(cell).trim();
        return cell.eligible &&
          !isRegionalContentLanguage(cell.language) &&
          (text || !cell.inheritedText)
          ? [[cell.language, text]]
          : [];
      }),
    );
  }

  async #translate() {
    const { kind, id, name, parent } = this.item;
    if (!this.api?.suggestDraftNames || this.#request || (kind !== "product" && kind !== "variant"))
      return;
    const names = this.#names();
    const request = (this.#request = new AbortController());
    this.#pending = new Set(Object.keys(names).filter((language) => !names[language]));
    this.#error = "";
    this.requestUpdate();
    try {
      const reply = await this.api.suggestDraftNames(
        {
          kind,
          ...(id ? { id } : {}),
          staffName: name.trim(),
          names,
          category: this.category === undefined ? (parent?.name ?? null) : this.category,
          ...(kind === "variant" ? { parent: this.parentName } : {}),
        },
        request.signal,
      );
      if (request.signal.aborted) return;
      this.#drafts.unnamed = reply.placeholder;
      const window = this.shadowRoot!.querySelector("dashboard-content-translation-window")!;
      const focus = this.shadowRoot!.activeElement?.parentElement === window;
      const filled = this.item.cells.filter(
        (cell) => this.#pending?.has(cell.language) && reply.names[cell.language],
      );
      for (const cell of filled) this.#drafts.suggestBlank(cell, reply.names[cell.language]!);
      if (focus && filled[0]) void window.focusCell(filled[0]);
    } catch (error) {
      if (!request.signal.aborted)
        this.#error = codeMessage(codeOf(error), currentLocale(), paramsOf(error));
    } finally {
      this.#pending = undefined;
      this.#request = undefined;
      this.#change();
    }
  }

  override firstUpdated() {
    this.requestUpdate();
  }

  override render() {
    const phone = this.#media.matches;
    const action = saveActionState(this.#scope, {
      savableAtOpen: this.#drafts.staged().length > 0,
    });
    return html`<wt-modal
      open
      size="wide"
      style=${this.value.description === undefined ? nothing : "--wt-modal-medium-height: 680px"}
      .height=${phone ? undefined : "medium"}
      heading=${this.item.name || t("content_languages.edit_translations")}
      .beforeClose=${this.#beforeClose}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.#request?.abort();
        this.cancel();
      }}
    >
      <dashboard-content-translation-window
        fieldsOnly
        @keydown=${(event: KeyboardEvent) => {
          if (event.key === "Enter") event.stopPropagation();
        }}
        .rows=${[this.item]}
        .contextName=${this.item.kind === "product" ? this.category : this.parentName}
        .languages=${this.config.languages}
        .drafts=${this.#drafts}
        .width=${phone ? "phone" : "desktop"}
        .actions=${this.shadowRoot?.querySelector("wt-form-actions")}
        .descriptions=${this.value.description === undefined ? undefined : this.#descriptions}
        .parentDescriptions=${this.parentDescriptions}
        .translating=${this.#pending}
        @translation-change=${(event: CustomEvent<TranslationWindowChange>) => {
          this.#error = "";
          if (this.#pending) {
            this.#pending = new Set(this.#pending);
            this.#pending.delete(event.detail.cell.language);
          }
          this.#change();
        }}
        @description-change=${(event: CustomEvent<Texts>) => {
          this.#error = "";
          this.#descriptions = event.detail;
          this.#change();
        }}
      >
        ${
          this.#paid &&
          this.item.name.trim() &&
          (this.item.kind === "product" ||
            (this.item.kind === "variant" && this.parentName?.trim())) &&
          Object.values(this.#names()).includes("")
            ? html`<wt-button
                size="sm"
                variant=${action.unchanged ? "primary" : "secondary"}
                ?loading=${!!this.#request}
                @click=${this.#translate}
                >${t("suggestions.translate")}</wt-button
              >`
            : nothing
        }
      </dashboard-content-translation-window>
      <wt-form-actions slot="footer" .error=${this.#error}>
        <wt-button
          slot="cancel"
          variant="secondary"
          @click=${() => void this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel")}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          variant=${action.variant}
          ?disabled=${action.unchanged}
          @click=${() => {
            this.shadowRoot!.querySelector("wt-modal")!.closeAfter("saved");
            this.done(this.#result());
          }}
          >${t("action.done")}</wt-button
        >
      </wt-form-actions>
    </wt-modal>`;
  }
}

export function moduleNameTranslations(request: DashboardRequest): ModuleNameTranslations {
  return (host, kind, id, original, languages, draftParent) => {
    let editor = new NameTranslations(host, kind, original);
    const api = new TranslationsApi(request);
    const load = () => editor.load(api, languages, id);
    void load();
    return {
      review: (names) => editor.review(names),
      render(locales, name, names, busy, change, error) {
        if (!sameValue(languages, locales)) {
          languages = locales;
          const previous = editor;
          editor = new NameTranslations(host, kind, original);
          editor.reviewedNames = previous.reviewedNames;
          void load();
        }

        return html`<style>
            ${translationActionStyles.cssText}
          </style>
          ${translationRows(
            locales,
            "name",
            names,
            error,
            undefined,
            false,
            editor.read,
            "name",
            busy,
            editor.reviewedNames,
            editor.keep(() => change(names)),
          )}
          ${editor.actions(locales, name, names, busy, change, load, draftParent)}`;
      },
    };
  };
}
