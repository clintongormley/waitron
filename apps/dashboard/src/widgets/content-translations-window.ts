import "@waitron/ui/src/components/wt-spinner.js";
import "@waitron/ui/src/components/wt-icon-button.js";
import { photoHref, reasonHref } from "@waitron/dashboard-modules";
import { courseAddress } from "../screens/courses-address.js";
import { unitAddress } from "../screens/units-address.js";
import { installedContentLanguagePresentation } from "@waitron/country-packs";
import { LocaleChangeController } from "../state/locale-controller.js";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { baseStyles, encodePathSegment } from "@waitron/ui";
import {
  contentLanguageCode,
  contentLanguageDisplayName,
  isRegionalContentLanguage,
} from "@waitron/shared";
import {
  translationCellKey,
  type TranslationCell,
  type TranslationCellRef,
  type TranslationItem,
} from "@waitron/menu/src/content-translation-types.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-button.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { leftToBrowser, optionEditorPath, setMenuAddress } from "../navigation.js";
import { structurePath } from "../screens/menu-section-address.js";
import { descriptionHint, inheritedValue, optionalTextFields } from "./form-fields.js";
import type { TranslationDrafts } from "./content-translations-model.js";

export function languageWindow(
  languages: readonly string[],
  anchor: string,
  width: "phone" | "desktop",
  focused: string | null,
): string[] {
  const count = width === "phone" ? 1 : 4;
  const start = Math.min(
    Math.max(0, languages.indexOf(anchor)),
    Math.max(0, languages.length - count),
  );
  const selected = new Set(languages.slice(Math.max(0, start - 1), start + count + 1));
  if (focused && languages.includes(focused)) selected.add(focused);
  return languages.filter((language) => selected.has(language));
}

export function translationColumns(
  languages: readonly string[],
  anchor: string,
  width: "phone" | "desktop",
  focused: string | null,
  main: string | undefined,
): string[] {
  return main && languages.includes(anchor)
    ? [...new Set([main, anchor])]
    : languageWindow(languages, anchor, width, focused);
}

const rowKey = (row: Pick<TranslationItem, "kind" | "id">) => JSON.stringify([row.kind, row.id]);

export function translationEditorHref(
  row: Pick<TranslationItem, "kind" | "id" | "parent" | "href">,
): string {
  const id = encodeURIComponent(row.id);
  const parent = encodeURIComponent(row.parent?.id ?? "");
  switch (row.kind) {
    case "product":
    case "variant":
      return `/products/product/${id}`;
    case "option_list":
      return `/options/list/${encodePathSegment(row.id)}`;
    case "option_label":
      return optionEditorPath(row.parent?.id ?? "", row.id);
    case "extra_list":
      return `/extras/list/${encodePathSegment(row.id)}`;
    case "set_menu":
      return setMenuAddress(row.parent?.id ?? "");
    case "section":
      if (row.parent?.kind === "set_menu") return setMenuAddress(row.parent.id);
      return structurePath(row.parent?.id ?? "", null, null, { key: "edit-section", id: row.id });
    case "menu":
    case "included_menu":
      return `/menus/menu/${parent}/view/structure`;
    case "unit":
      return unitAddress("unit", row.id);
    case "course":
      return courseAddress("names", row.id);
    case "image":
      return photoHref(row.id, true);
    case "adjustment_reason":
      return reasonHref(row.id);
    default:
      return row.href ?? "";
  }
}

export interface TranslationWindowChange {
  cell: TranslationCellRef;
  value: string;
  accepted: boolean;
}

@customElement("dashboard-content-translation-window")
export class ContentTranslationWindow extends LitElement {
  constructor() {
    super();
    new LocaleChangeController(this);
  }
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        min-inline-size: 0;
      }
      .row {
        padding-block: var(--wt-space-3);
        border-block-end: var(--wt-field-line-width) solid var(--wt-color-border);
      }
      :host([main]:not([main=""])) {
        border: var(--wt-field-line-width) solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
      }
      :host([main]:not([main=""])) .row:last-child {
        border-block-end: 0;
      }
      :host([main]:not([main=""])) .row,
      .head {
        display: grid;
        grid-template-columns: minmax(8ch, 1fr) minmax(0, 7fr);
        gap: var(--wt-space-3);
        align-items: center;
        padding: var(--wt-space-2) var(--wt-space-3);
      }
      .head {
        background: var(--wt-color-field-fill);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
        border-start-start-radius: var(--wt-radius-md);
        border-start-end-radius: var(--wt-radius-md);
      }
      :host([main]:not([main=""])) .name,
      :host([width="phone"]) .head,
      :host([width="desktop"]) .main-label {
        display: none;
      }
      :host([width="phone"][main]:not([main=""])) .row {
        display: block;
      }
      .name {
        overflow-wrap: anywhere;
        margin-block: 0 var(--wt-space-3);
      }
      a {
        display: inline-flex;
        align-items: center;
        min-block-size: var(--wt-tap-min);
        color: var(--wt-color-primary-text);
      }
      .fields {
        display: grid;
        grid-template-columns: repeat(var(--translation-columns), minmax(0, 1fr));
        align-items: center;
        gap: var(--wt-space-3);
      }
      :host([width="desktop"]) .row:has(.fields.review) {
        display: grid;
        grid-template-columns: minmax(0, auto) minmax(35%, 1fr);
        column-gap: var(--wt-space-3);
      }
      .staff-note,
      .fields.review {
        grid-column: 1 / -1;
        margin-block-start: var(--wt-space-3);
      }
      .item-link {
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
        overflow-wrap: anywhere;
      }
      .item-details {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--wt-space-2);
      }
      .item-details.form {
        grid-column: 1 / -1;
        min-block-size: var(--wt-space-6);
      }
      .item-details span {
        font-size: var(--wt-font-size-sm);
      }
      .row:has(.fields.review) {
        border-block-end: 0;
      }
      .fields.review .language {
        gap: var(--wt-space-2);
      }
      .fields.review {
        gap: var(--wt-space-4) var(--wt-space-5);
        align-items: start;
      }
      :host([width="phone"]) .fields {
        grid-template-columns: minmax(0, 1fr);
      }
      .translation-field {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
      }
      .translation-field wt-input {
        flex: 1;
        min-inline-size: 0;
      }
      .language {
        display: grid;
        gap: var(--wt-space-3);
        min-inline-size: 0;
      }
      .staff-note {
        color: var(--wt-color-warning);
        overflow-wrap: anywhere;
      }
      wt-input::part(help-text) {
        color: var(--wt-color-warning);
        font-size: var(--wt-font-size-md);
      }
      .image-file {
        color: var(--wt-color-text-muted);
        overflow-wrap: anywhere;
      }
    `,
  ];
  @property({ attribute: false }) contextName?: string | null;
  @property({ type: Boolean }) fieldsOnly = false;
  @property({ attribute: false }) descriptions?: Record<string, string>;
  @property({ attribute: false }) parentDescriptions?: Record<string, string> | null;
  @property({ attribute: false }) rows: readonly TranslationItem[] = [];
  @property({ attribute: false }) languages: readonly string[] = [];
  @property({ attribute: false }) actions?: HTMLElementTagNameMap["wt-form-actions"] | null;
  @property({ attribute: false }) translating?: ReadonlySet<string>;
  @property() anchor = "";
  @property({ reflect: true }) main = "";
  @property({ reflect: true }) width: "phone" | "desktop" = "desktop";
  @property({ attribute: false }) drafts!: TranslationDrafts;
  @property({ type: Boolean }) disabled = false;
  @property({ attribute: false }) errors: readonly { cell: TranslationCellRef; message: string }[] =
    [];
  @state() private focused: TranslationCellRef | null = null;
  @state() private rejected = new Map<string, string>();
  #focusedRow?: TranslationItem;
  #selection?: {
    node: HTMLInputElement;
    start: number | null;
    end: number | null;
    direction: "forward" | "backward" | "none" | null;
  };

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed);
    if (changed.has("drafts")) {
      this.focused = null;
      this.#focusedRow = undefined;
      this.rejected = new Map();
      this.#selection = undefined;
      return;
    }
    const control = this.shadowRoot?.activeElement;
    const native = control?.shadowRoot?.activeElement;
    this.#selection =
      native instanceof HTMLInputElement
        ? {
            node: native,
            start: native.selectionStart,
            end: native.selectionEnd,
            direction: native.selectionDirection,
          }
        : undefined;
  }
  get hasRejectedEdits(): boolean {
    return this.rejected.size > 0;
  }
  override disconnectedCallback(): void {
    if (this.actions) this.actions.jumpTargets = [];
    super.disconnectedCallback();
  }
  protected override updated(changed: PropertyValues): void {
    super.updated(changed);
    if (
      this.actions &&
      (changed.has("rows") ||
        changed.has("width") ||
        changed.has("languages") ||
        changed.has("actions"))
    ) {
      this.actions.jumpTargets =
        this.width === "phone"
          ? [...this.renderRoot.querySelectorAll<HTMLElement>(".language > strong")]
          : [];
    }
    const held = this.#selection;
    this.#selection = undefined;
    if (held?.node.isConnected && held.node.getRootNode() instanceof ShadowRoot) {
      held.node.focus({ preventScroll: true });
      held.node.setSelectionRange(held.start, held.end, held.direction ?? undefined);
    }
  }
  async focusCell(cell: TranslationCellRef): Promise<boolean> {
    await this.updateComplete;
    const name = `translation-${cell.kind}-${cell.id}-${cell.language}-${cell.field}`;
    const control = [...this.shadowRoot!.querySelectorAll("wt-input")].find(
      (input) => input.name === name,
    );
    if (!control) return false;
    await control.updateComplete;
    const native = control.shadowRoot!.querySelector("input")!;
    native.focus();
    return control.shadowRoot!.activeElement === native;
  }
  #focus(row: TranslationItem, cell: TranslationCell): void {
    this.#focusedRow = row;
    if (!this.focused || translationCellKey(this.focused) !== translationCellKey(cell)) {
      this.focused = { kind: cell.kind, id: cell.id, language: cell.language, field: cell.field };
      this.dispatchEvent(
        new CustomEvent("translation-focus", {
          detail: { cell: this.focused },
          bubbles: true,
          composed: true,
        }),
      );
    }
  }
  #blur(): void {
    queueMicrotask(() => {
      if (this.shadowRoot?.activeElement?.tagName === "WT-INPUT") return;
      this.focused = null;
      this.#focusedRow = undefined;
      this.dispatchEvent(
        new CustomEvent("translation-focus", {
          detail: { cell: null },
          bubbles: true,
          composed: true,
        }),
      );
    });
  }
  #edit(cell: TranslationCell, event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    const accepted = this.drafts.edit(cell, event.detail.value);
    const rejected = new Map(this.rejected);
    if (accepted) rejected.delete(translationCellKey(cell));
    else rejected.set(translationCellKey(cell), event.detail.value);
    this.rejected = rejected;
    this.dispatchEvent(
      new CustomEvent<TranslationWindowChange>("translation-change", {
        detail: {
          cell: { kind: cell.kind, id: cell.id, language: cell.language, field: cell.field },
          value: event.detail.value,
          accepted,
        },
        bubbles: true,
        composed: true,
      }),
    );
    this.requestUpdate();
  }
  #restore(cell: TranslationCell): void {
    if (this.drafts.reviewing) {
      this.drafts.undoSuggestion(cell);
      void this.focusCell(cell);
    } else this.drafts.unstage(cell);
    const rejected = new Map(this.rejected);
    rejected.delete(translationCellKey(cell));
    this.rejected = rejected;
    this.dispatchEvent(
      new CustomEvent<TranslationWindowChange>("translation-change", {
        detail: { cell, value: this.drafts.value(cell), accepted: true },
        bubbles: true,
        composed: true,
      }),
    );
  }
  override render() {
    if (!this.drafts) return nothing;
    const languages = this.drafts.reviewing
      ? this.languages
      : translationColumns(
          this.languages,
          this.anchor,
          this.width,
          this.focused?.language ?? null,
          this.main || undefined,
        );
    let rows = this.rows.slice(0, 50);
    const held = this.#focusedRow;
    if (this.focused && held && !rows.some((row) => rowKey(row) === rowKey(held)))
      rows = [held, ...rows.slice(0, 49)];
    const columnName = (language: string) =>
      contentLanguageDisplayName(language, currentLocale(), installedContentLanguagePresentation());
    const heading = (language: string) =>
      language === this.drafts.defaultLanguage
        ? fill("translations.main_heading", { language: columnName(language) })
        : columnName(language);
    const regionalBases = new Map(
      languages
        .filter(isRegionalContentLanguage)
        .map((language) => [language, contentLanguageCode(language)]),
    );
    const overflow = !this.drafts.reviewing && this.drafts.staged().length > 100;
    const staged = new Set(this.drafts.staged().map(translationCellKey));
    return html`${
      this.main && rows.length
        ? html`<div class="head" aria-hidden="true">
            <span>${t("content_gaps.kind")}</span>
            <div class="fields" style=${`--translation-columns: ${languages.length}`}>
              ${languages.map(
                (language) =>
                  html`<span
                    >${
                      language === this.main && this.anchor !== this.main
                        ? fill("translations.main_heading", { language: columnName(language) })
                        : columnName(language)
                    }</span
                  >`,
              )}
            </div>
          </div>`
        : nothing
    }${repeat(
      rows,
      rowKey,
      (row) =>
        html`<section
          class="row"
          data-translation-row=${rowKey(row)}
          role="group"
          aria-label=${row.parent ? `${row.parent.name} › ${row.name}` : row.name}
        >
          ${this.drafts.reviewing ? nothing : html`<p class="name">${row.parent ? `${row.parent.name} › ${row.name}` : row.name}</p>`}
          ${
            this.fieldsOnly
              ? nothing
              : html`<a
                  class=${this.drafts.reviewing ? "item-link" : nothing}
                  href=${translationEditorHref(row)}
                  aria-label=${`${this.main ? `${t(`content_gaps.kind_${row.kind}`)} · ` : ""}${fill("content_gaps.open_named", { name: row.parent && row.parent.name !== row.name ? `${row.parent.name} › ${row.name}` : row.name })}`}
                  @click=${(event: MouseEvent) => {
                    if ((row.kind !== "product" && row.kind !== "variant") || leftToBrowser(event))
                      return;
                    event.preventDefault();
                    this.dispatchEvent(
                      new CustomEvent("translation-open", {
                        detail: { row },
                        bubbles: true,
                        composed: true,
                      }),
                    );
                  }}
                  >${this.drafts.reviewing ? row.name : this.main ? t(`content_gaps.kind_${row.kind}`) : t("content_gaps.open")}</a
                >`
          }
          ${
            this.drafts.reviewing
              ? html`<div class=${this.fieldsOnly ? "item-details form" : "item-details"}>
                  <span class="image-file"
                    ><span>${t(`content_gaps.kind_${row.kind}`)}</span
                    >${this.contextName ? ` · ${this.contextName}` : this.contextName === undefined && row.parent && row.parent.name !== row.name ? ` · ${row.parent.name}` : nothing}</span
                  >
                  <slot></slot>
                </div>`
              : nothing
          }
          ${this.drafts.staffFix ? html`<div class="staff-note">${fill("suggestions.fix_internal", { wrong: this.drafts.staffFix.wrong, right: this.drafts.staffFix.right })}</div>` : nothing}
          <div
            class=${this.drafts.reviewing ? "fields review" : "fields"}
            style=${`--translation-columns: ${this.drafts.reviewing ? 2 : languages.length}`}
          >
            ${repeat(
              languages,
              (language) => language,
              (language) =>
                html`<div
                  class="language"
                  lang=${language}
                  role=${this.drafts.reviewing ? "group" : nothing}
                  aria-label=${this.drafts.reviewing ? heading(language) : nothing}
                >
                  ${this.drafts.reviewing ? html`<strong tabindex="-1" lang=${currentLocale()}>${heading(language)}</strong>` : nothing}
                  ${
                    language === this.main && this.anchor !== this.main
                      ? html`<div class="main-reference">
                          <strong class="main-label"
                            >${fill("translations.main_heading", { language: columnName(language) })}</strong
                          >
                          ${row.cells
                            .filter((cell) => cell.language === language)
                            .map((cell) =>
                              cell.kind === "image" && cell.effectiveDefaultText === null
                                ? html`<div class="image-file" lang=${currentLocale()}>
                                    ${fill("translations.unnamed_image", { name: row.name })}
                                  </div>`
                                : html`<div>
                                    ${cell.effectiveText ?? cell.effectiveDefaultText ?? cell.staffText}
                                  </div>`,
                            )}
                        </div>`
                      : repeat(
                          row.cells.filter((cell) => cell.language === language),
                          translationCellKey,
                          (cell) => {
                            const key = translationCellKey(cell);
                            const fault = this.errors.find(
                              (error) => translationCellKey(error.cell) === key,
                            )?.message;
                            const origin = this.drafts.origin(cell);
                            const active = origin !== null;
                            const undo = this.drafts.canUndoSuggestion(cell);
                            const was = undo && this.drafts.baseline(cell)?.text;
                            const mainChanged = cell.was
                              ? `${fill(cell.field === "name" ? "translations.main_name_changed" : "translations.main_abbreviation_changed", { language: contentLanguageDisplayName(this.drafts.defaultLanguage, currentLocale(), installedContentLanguagePresentation(), false) })} ${fill("suggestions.was", { name: cell.was })}`
                              : "";
                            const main = this.drafts.defaultLanguage;
                            const unnamedImage =
                              cell.kind === "image" &&
                              (this.fieldsOnly
                                ? !this.drafts.value({ ...cell, language: main }).trim()
                                : cell.effectiveDefaultText === null);
                            const fieldName =
                              row.kind === "unit" ||
                              row.kind === "image" ||
                              row.kind === "adjustment_reason"
                                ? t(cell.field === "name" ? "units.name" : "units.abbreviation")
                                : t("editor.customer_name");
                            const hideLabel =
                              Boolean(this.main) && this.width === "desktop" && row.kind !== "unit";
                            const mainImageLanguage = this.drafts.reviewing
                              ? this.drafts.defaultLanguage
                              : this.main;
                            const needsMainImageName =
                              unnamedImage && mainImageLanguage && language !== mainImageLanguage;
                            const reason = cell.kind === "adjustment_reason";
                            const base = reason
                              ? language.split("-")[0]
                              : regionalBases.get(language);
                            const fallback = (code: string) => {
                              const source = this.drafts.current({ ...cell, language: code });
                              return source
                                ? this.drafts.value(source).trim() || source.inheritedText?.trim()
                                : reason
                                  ? undefined
                                  : cell.effectiveDefaultText?.trim();
                            };
                            const inherited = inheritedValue(
                              cell.inheritedText?.trim() ||
                                (base && base !== language && fallback(base)) ||
                                (!reason &&
                                  (language !== main
                                    ? fallback(main)
                                    : !unnamedImage &&
                                      !cell.text &&
                                      cell.effectiveDefaultText?.trim())) ||
                                (unnamedImage ? "" : (cell.staffText ?? "")),
                              hideLabel,
                            );
                            const placeholder = needsMainImageName
                              ? t("translations.add_main_image_name")
                              : unnamedImage
                                ? t("translations.enter_image_name")
                                : "";
                            return html`${
                                unnamedImage && !this.fieldsOnly && language === mainImageLanguage
                                  ? html`<div class="image-file" lang=${currentLocale()}>
                                      ${fill("translations.image_file", { name: row.name })}
                                    </div>`
                                  : nothing
                              }
                              <div class="translation-field">
                                <wt-input
                                  name=${`translation-${cell.kind}-${cell.id}-${cell.language}-${cell.field}`}
                                  lang=${language}
                                  ?hide-label=${hideLabel}
                                  label=${this.drafts.reviewing ? fieldName : `${columnName(language)}${row.kind === "unit" ? ` · ${fieldName}` : ""}`}
                                  placeholder=${inherited ? "" : placeholder}
                                  .suggestion=${undo && (origin === "suggested" || origin === "fix") ? t("suggestions.suggested") : ""}
                                  .inherited=${inherited}
                                  help-text=${mainChanged}
                                  .value=${this.rejected.get(key) ?? this.drafts.value(cell)}
                                  .error=${fault || (this.rejected.has(key) ? t("translations.input_unavailable") : "")}
                                  ?disabled=${this.disabled || !cell.eligible || (overflow && !active)}
                                  @focusin=${() => this.#focus(row, cell)}
                                  @focusout=${() => this.#blur()}
                                  @wt-change=${(event: CustomEvent<{ value: string }>) => this.#edit(cell, event)}
                                >
                                  ${this.translating?.has(language) ? html`<wt-spinner slot="end"></wt-spinner>` : nothing}
                                  ${
                                    undo
                                      ? html`<wt-icon-button
                                          slot="end"
                                          icon="undo"
                                          label=${t("suggestions.undo")}
                                          ?disabled=${this.disabled}
                                          @click=${() => this.#restore(cell)}
                                        ></wt-icon-button>`
                                      : nothing
                                  }
                                </wt-input>
                                ${
                                  !this.drafts.reviewing && staged.has(key)
                                    ? html`<wt-button
                                        data-unstage=${key}
                                        variant="link"
                                        size=${this.width === "phone" ? "md" : "sm"}
                                        ?disabled=${this.disabled}
                                        aria-label=${fill("translations.unstage_named", { name: row.name, language: columnName(language), field: t(cell.field === "name" ? "units.name" : "units.abbreviation") })}
                                        @click=${() => this.#restore(cell)}
                                        >${t("translations.unstage")}</wt-button
                                      >`
                                    : nothing
                                }
                              </div>
                              ${
                                this.drafts.unnamed &&
                                cell.field === "name" &&
                                !this.drafts.value(cell).trim()
                                  ? html`<div class="image-file" lang=${currentLocale()}>
                                      ${t("suggestions.placeholder")}
                                    </div>`
                                  : nothing
                              }
                              ${
                                was
                                  ? html`<div class="image-file">
                                      ${fill("suggestions.was", { name: was })}
                                    </div>`
                                  : nothing
                              }
                              ${
                                !cell.eligible
                                  ? html`<p data-unavailable=${key}>
                                      ${t("translations.unavailable")}
                                    </p>`
                                  : nothing
                              }`;
                          },
                        )
                  }
                  ${
                    this.descriptions
                      ? optionalTextFields(
                          { locales: [language], busy: this.disabled, error: () => "" },
                          "description",
                          t("editor.description"),
                          this.descriptions,
                          (value) => {
                            this.descriptions = value;
                            this.dispatchEvent(
                              new CustomEvent("description-change", { detail: value }),
                            );
                          },
                          descriptionHint(
                            this.descriptions,
                            this.parentDescriptions,
                            this.drafts.defaultLanguage,
                          ),
                          undefined,
                          { omitLanguage: true, textarea: { readValue: () => this.descriptions! } },
                        )
                      : nothing
                  }
                </div>`,
            )}
          </div>
        </section>`,
    )}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-content-translation-window": ContentTranslationWindow;
  }
}
