import { isUnreachableReadError } from "@waitron/dashboard-kit";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { LitElement, css, html, nothing } from "lit";
import {
  translatedField,
  translationActionStyles,
  NameTranslations,
  productTranslations,
  translationAction,
  type TranslationApi,
  type FormTranslationValue,
} from "./form-translations.js";
import { customElement, property, state } from "lit/decorators.js";

import {
  baseStyles,
  ContentLanguageController,
  currentContentLanguages,
  draftScopeFor,
  focusFirstInvalid,
  formatDecimalInput,
  EMPTY_REQUIRED,
  FormFeedback,
  saveActionState,
  submitOnEnter,
} from "@waitron/ui";
import type { DraftScope, LeaveCoordinator, LeaveReason } from "@waitron/ui";
import { sameValue } from "./product-editor-model.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-switch.js";
import type { DashboardApi } from "../api/client.js";
import type { Unit, UnitInput } from "../api/catalog-api.js";
import type { ExtraOfferUsage } from "@waitron/menu/src/extra-usage.js";
import { takesExtras } from "@waitron/menu/src/unit-extras.js";
import { unitPresentation } from "@waitron/menu/src/unit-presentation.js";
import { codeMessage, codeOf, paramsOf } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";
import { switchHintStyles, switchWithHint } from "./switch-hint.js";

type UnitField = "name" | "precision" | "abbreviation" | "staffName" | "staffAbbreviation";
type TranslatedField = `${"name" | "abbreviation"}-${string}`;
type UnitDraft = Omit<UnitInput, "precision"> & { precision: number | string };
/** `name` and `abbreviation` mark the first locale's input; `_form`, and a translated field whose
 * language the form does not show, are shown in the bottom message alone. */
export type UnitFormErrors = Partial<Record<UnitField | TranslatedField | "_form", string>>;

const DECIMAL_EXAMPLES = ["250", "2.5", "1.25", "1.250"];

export function unitDecimalExample(precision: number, abbreviation: string): string {
  const example = formatDecimalInput(DECIMAL_EXAMPLES[precision] ?? "250", currentLocale());
  return [example, abbreviation.trim()].filter(Boolean).join(" ");
}

/** A refused unit write, keyed by this form's fields. */
export function unitRefusalErrors(error: unknown): UnitFormErrors {
  const code = codeOf(error);
  const message = codeMessage(code, currentLocale(), paramsOf(error));
  const params =
    (error as { params?: { field?: unknown; language?: unknown } } | null)?.params ?? {};
  if (code === "unit.precision_invalid") return { precision: message };
  if (code === "unit.name_taken" && params.field === "staffName") return { staffName: message };
  if (
    (code === "unit.invalid" || code === "management.request_invalid") &&
    (params.field === "staffName" || params.field === "staffAbbreviation")
  )
    return { [params.field]: message };
  if (
    code === "unit.translation_required" &&
    (params.field === "name" || params.field === "abbreviation") &&
    typeof params.language === "string"
  )
    return { [`${params.field}-${params.language}`]: message };
  if (
    code === "management.request_invalid" &&
    (params.field === "name" || params.field === "abbreviation" || params.field === "precision")
  )
    return { [params.field]: message };
  return { _form: message };
}

/** It owns a copy of its draft, never its host's object. */
@customElement("dashboard-unit-form")
export class UnitForm extends LitElement {
  constructor() {
    super();
    new ContentLanguageController(this);
  }

  static override styles = [
    firstReadNoticeStyles,
    baseStyles,
    switchHintStyles,
    translationActionStyles,
    css`
      fieldset > [data-first-read-failed],
      [data-test="measure-usage-unavailable"] {
        margin-block-start: var(--wt-space-3);
      }
      fieldset {
        min-inline-size: 0;
        margin: 0 0 var(--wt-space-5);
        padding: 0;
        border: 0;
      }
      fieldset:first-of-type {
        margin-block-start: calc(var(--wt-space-4) + var(--wt-space-1));
      }
      legend {
        padding: 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
        letter-spacing: var(--wt-letter-spacing-caps);
        text-transform: uppercase;
      }
      .hint {
        margin: var(--wt-space-1) 0 var(--wt-space-3);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      legend + .pair {
        margin-block-start: var(--wt-space-3);
      }
      .pair {
        display: grid;
        grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
        gap: var(--wt-space-3);
      }
      .guests > div {
        min-inline-size: 0;
      }
      @media (width < 640px) {
        .guests {
          grid-template-columns: minmax(0, 1fr);
        }
      }
      .measure {
        display: block;
        margin-block-start: var(--wt-space-4);
      }
      .switch-with-hint {
        margin-block-end: var(--wt-space-3);
      }
      @media (width >= 640px) {
        .pair {
          grid-template-columns: minmax(0, 1fr) minmax(0, calc((100% - var(--wt-space-3)) / 3));
        }
        wt-combobox {
          inline-size: 66.666%;
        }
      }
    `,
  ];

  @property({ type: Boolean, reflect: true }) open = false;
  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) locales: string[] = [];
  @property({ attribute: false }) value: Unit | null = null;
  @property({ attribute: false }) draftParent?: object;
  @property({ attribute: false }) fieldErrors: UnitFormErrors = {};
  @property({ attribute: false }) api?: Pick<
    DashboardApi,
    "getUnitExtraUsage" | "getUnitAttachedExtrasCount"
  > &
    TranslationApi;

  #translations = new NameTranslations(this, "unit");
  #load = () => this.#translations.load(this.api, this.locales, this.value?.id);
  @state() private editingTranslations = false;
  @state() private staged = false;
  @state() private names: Record<string, string> = {};
  @state() private abbreviations: Record<string, string> = {};
  @state() private staffName = "";
  @state() private staffAbbreviation = "";
  @state() private precision = "0";
  @state() private measure = false;
  readonly #feedback = new FormFeedback(this);
  @state() private precisionUsage: ExtraOfferUsage[] = [];
  @state() private precisionUsageUnavailable: false | "failed" | "unreachable" = false;
  #usageGeneration = 0;
  @state() private measureUsage = 0;
  @state() private measureUsageUnavailable: false | "failed" | "unreachable" = false;
  #measureGeneration = 0;
  #measureRead?: Promise<void>;
  #scope?: DraftScope<UnitDraft>;
  #baseline?: UnitDraft;
  #leave?: LeaveCoordinator;
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.busy &&
    (await this.#leave!.request({ scopes: [this], reason, proceed() {} })) === "proceeded";

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.#clearMeasureUsage();
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    super.disconnectedCallback();
  }

  protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
    const needsDraft = changed.has("open") || changed.has("value");
    if (
      this.open &&
      (needsDraft || (changed.has("locales") && !sameValue(changed.get("locales"), this.locales)))
    ) {
      const previous = this.#translations;
      this.#translations = new NameTranslations(this, "unit");
      if (!needsDraft) this.#translations.reviewedNames = previous.reviewedNames;
      void this.#load();
    }
    if (this.open && needsDraft) {
      this.editingTranslations = this.staged = false;
      this.#clearMeasureUsage();
      this.#usageGeneration++;
      this.precisionUsage = [];
      this.precisionUsageUnavailable = false;
      this.names = {
        ...(this.value?.name ?? {}),
      };
      this.abbreviations = {
        ...(this.value?.abbreviation ?? {}),
      };
      this.staffName = this.value?.staffName ?? "";
      this.staffAbbreviation = this.value?.staffAbbreviation ?? "";
      this.precision = String(this.value?.precision ?? 0);
      this.measure = this.value?.measure === true;
      this.#feedback.reset();
      this.#scope?.dispose();
      this.#scope = undefined;
      this.#baseline = undefined;
    }
    if (changed.has("fieldErrors") || (this.open && needsDraft)) this.#feedback.newRefusal();
    if (!this.open) {
      this.#clearMeasureUsage();
      this.#scope?.dispose();
      this.#scope = undefined;
      this.#leave = undefined;
    } else if (this.isConnected && !this.#scope) {
      this.#baseline ??= structuredClone(this.#comparisonValue());
      const { coordinator, scope } = draftScopeFor<UnitDraft>(this, {
        id: this,
        parent: this.draftParent,
        current: () => this.#comparisonValue(),
        snapshot: (value) => structuredClone(value),
        equal: sameValue,
        restore: (value) => {
          this.#translations.reviewedNames = value.reviewedNames;
          this.names = { ...value.name };
          this.abbreviations = { ...value.abbreviation };
          this.staffName = value.staffName;
          this.staffAbbreviation = value.staffAbbreviation;
          this.precision = String(value.precision);
          this.measure = value.measure;
        },
      });
      this.#leave = coordinator;
      this.#scope = scope;
      scope.commit(this.#baseline);
    }
  }

  protected override updated(changed: Map<PropertyKey, unknown>): void {
    if (changed.has("fieldErrors") && this.#fieldKeys(this.fieldErrors).length > 0)
      void focusFirstInvalid(this.shadowRoot!);
    else if (changed.has("open") && this.open && this.value === null)
      void this.shadowRoot!.querySelector("wt-modal")!.updateComplete.then(() => {
        if (this.open && this.value === null)
          this.shadowRoot!.querySelector<HTMLElement>("[data-test=staffName]")?.focus();
      });
  }

  #validate(): Partial<Record<UnitField, string>> {
    const precision = Number(this.precision);
    const errors: Partial<Record<UnitField, string>> = {};
    if (this.staffName.trim() === "") {
      errors.staffName = EMPTY_REQUIRED;
    }
    if (this.staffAbbreviation.trim() === "") {
      errors.staffAbbreviation = EMPTY_REQUIRED;
    }
    if (this.precision.trim() === "") errors.precision = EMPTY_REQUIRED;
    else if (!Number.isInteger(precision) || precision < 0 || precision > 3) {
      errors.precision = t("units.precision_invalid");
    }
    return errors;
  }

  /** The keys of `errors` that a field this form shows displays. */
  #fieldKeys(errors: UnitFormErrors): string[] {
    const shown = new Set([
      "name",
      "abbreviation",
      "precision",
      "staffName",
      "staffAbbreviation",
      ...this.locales.flatMap((locale) => [`name-${locale}`, `abbreviation-${locale}`]),
    ]);
    return Object.entries(errors)
      .filter(([key, message]) => Boolean(message) && shown.has(key))
      .map(([key]) => key);
  }

  #errors(): UnitFormErrors {
    const refused = this.#feedback.remaining(this.fieldErrors);
    return { ...refused, ...(this.#feedback.attempted ? this.#validate() : {}) };
  }

  #changeStaff(
    field: "staffName" | "staffAbbreviation",
    event: CustomEvent<{ value: string }>,
  ): void {
    event.stopPropagation();
    this[field] = event.detail.value;
    this.#scope?.changed();
    this.#feedback.dismiss(field);
  }

  #changePrecision(event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    this.precision = event.detail.value;
    this.#scope?.changed();
    this.#feedback.dismiss("precision");
    void this.#readPrecisionUsage();
  }

  #changeMeasure(event: CustomEvent<{ checked: boolean }>): void {
    event.stopPropagation();
    this.measure = event.detail.checked;
    this.#scope?.changed();
    this.#measureRead = this.#readMeasureUsage();
  }

  #clearMeasureUsage(): void {
    this.#measureGeneration++;
    this.#measureRead = undefined;
    this.measureUsage = 0;
    this.measureUsageUnavailable = false;
  }

  async #readMeasureUsage(): Promise<void> {
    this.#clearMeasureUsage();
    const unit = this.value;
    if (
      !this.open ||
      !this.measure ||
      !unit ||
      !this.api ||
      !takesExtras({ ...unit, hardwareUnit: unit.hardwareUnit ?? null })
    )
      return;
    const generation = this.#measureGeneration;
    try {
      const { dishCount } = await this.api.getUnitAttachedExtrasCount(unit.id);
      if (generation === this.#measureGeneration) this.measureUsage = dishCount;
    } catch (error) {
      if (generation === this.#measureGeneration)
        this.measureUsageUnavailable = isUnreachableReadError(error) ? "unreachable" : "failed";
    }
  }

  async #readPrecisionUsage(): Promise<void> {
    const generation = ++this.#usageGeneration;
    this.precisionUsage = [];
    this.precisionUsageUnavailable = false;
    const id = this.value?.id;
    if (!this.open || !id || !this.api || this.precision === String(this.value?.precision)) return;
    try {
      const usage = await this.api.getUnitExtraUsage(id);
      if (generation === this.#usageGeneration && this.open && this.value?.id === id)
        this.precisionUsage = usage;
    } catch (error) {
      if (generation === this.#usageGeneration && this.open && this.value?.id === id)
        this.precisionUsageUnavailable = isUnreachableReadError(error) ? "unreachable" : "failed";
    }
  }

  async #submit(event: Event): Promise<void> {
    event.stopPropagation();
    if (this.busy) return;
    if (saveActionState(this.#scope).unchanged) return;
    this.#feedback.press(...Object.keys(this.fieldErrors));
    if (Object.keys(this.#validate()).length > 0) {
      void this.#feedback.focus(this.shadowRoot!);
      return;
    }
    if (this.#measureRead) {
      const warned = this.measureUsage > 0 || this.measureUsageUnavailable;
      const generation = this.#measureGeneration;
      await this.#measureRead;
      if (generation !== this.#measureGeneration) return;
      if (!warned && (this.measureUsage > 0 || this.measureUsageUnavailable)) return;
    }
    const value = this.#submissionValue();
    this.dispatchEvent(
      new CustomEvent("wt-submit", { detail: { value }, bubbles: true, composed: true }),
    );
  }

  #submissionValue(): UnitInput {
    const name = { ...this.names };
    for (const locale of this.locales) {
      const translation = this.names[locale]?.trim() ?? "";
      if (translation === "") delete name[locale];
      else name[locale] = translation;
    }
    const abbreviation = { ...this.abbreviations };
    for (const locale of this.locales) {
      const translation = this.abbreviations[locale]?.trim() ?? "";
      if (translation === "") delete abbreviation[locale];
      else abbreviation[locale] = translation;
    }
    return {
      staffName: this.staffName.trim(),
      staffAbbreviation: this.staffAbbreviation.trim(),
      name,
      abbreviation,
      ...this.#translations.review(name, abbreviation),
      measure: this.measure,
      precision: Number(this.precision),
    };
  }

  #comparisonValue(): UnitDraft {
    const value = this.#submissionValue();
    return {
      ...value,
      precision: this.#validate().precision ? this.precision : value.precision,
    };
  }

  commitSaved(submitted: UnitInput): void {
    this.#baseline = structuredClone(submitted);
    this.#scope?.commit(submitted);
  }

  closeSaved(submitted: UnitInput): void {
    this.commitSaved(submitted);
    this.open = false;
    this.shadowRoot!.querySelector("wt-modal")!.closeAfter("saved");
  }

  #cancel(event: Event): void {
    event.stopPropagation();
    if (this.busy || !this.open) return;
    if (this.#leave) void this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel");
    else this.#reportCancel();
  }

  #reportCancel(): void {
    if (this.busy || !this.open) return;
    this.dispatchEvent(new CustomEvent("wt-cancel", { detail: {}, bubbles: true, composed: true }));
  }

  override render() {
    const errors = this.#errors();
    const fieldKeys = new Set(this.#fieldKeys(errors));
    const bottom = this.#feedback.message(errors, fieldKeys);
    const invalid = this.#feedback.attempted && Object.keys(this.#validate()).length > 0;
    const saveAction = saveActionState(this.#scope);
    const measureHint = t("units.measure_hint").replace(
      "{abbr}",
      () => this.staffAbbreviation.trim() || "g",
    );
    return html`
      <wt-modal
        size="standard"
        heading=${this.value ? t("units.edit") : t("units.create")}
        .open=${this.open}
        .beforeClose=${this.#leave ? this.#beforeClose : undefined}
        @wt-close=${(event: Event) => {
          event.stopPropagation();
          this.#reportCancel();
        }}
        @keydown=${(event: KeyboardEvent) =>
          submitOnEnter(event, this.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]"))}
      >
        <fieldset>
          <legend>${t("units.for_staff")}</legend>
          <div class="pair">
            ${(["staffName", "staffAbbreviation"] as const).map(
              (field) => html`
                <wt-input
                  data-test=${field}
                  name=${field}
                  label=${t(field === "staffName" ? "units.name" : "units.abbreviation")}
                  required
                  error=${errors[field] ?? ""}
                  .value=${this[field]}
                  @wt-change=${(event: CustomEvent<{ value: string }>) => this.#changeStaff(field, event)}
                ></wt-input>
              `,
            )}
          </div>
        </fieldset>
        <fieldset>
          <legend>${t("units.for_guests")}</legend>
          <p class="hint">${t("units.for_guests_hint")}</p>
          ${this.#guestFields(errors)}
        </fieldset>
        <fieldset>
          <legend>${t("units.selling")}</legend>
          <wt-combobox
            preserve-order
            data-test="precision"
            name="precision"
            label=${t("units.precision")}
            required
            search="auto"
            searchPlaceholder=${t("categories.combobox_search")}
            noResultsLabel=${t("categories.combobox_no_results")}
            .options=${DECIMAL_EXAMPLES.map((_, precision) => ({
              value: String(precision),
              label: `${precision} — ${unitDecimalExample(precision, this.staffAbbreviation)}`,
            }))}
            .value=${this.precision}
            error=${errors.precision ?? ""}
            ?disabled=${this.busy}
            @wt-change=${this.#changePrecision}
          ></wt-combobox>
          ${
            this.precisionUsage.length
              ? html`<p data-test="precision-usage-warning">
                  ${t("units.precision_usage_warning")}
                  ${this.precisionUsage.map((product) =>
                    product.lists.map(
                      (list) =>
                        html`<span>${product.productName}: ${list.name}</span>${
                            list.menus.length
                              ? html` (${list.menus.map((menu) => menu.name).join(", ")})`
                              : nothing
                          } `,
                    ),
                  )}
                </p>`
              : nothing
          }
          ${
            this.precisionUsageUnavailable &&
            !(
              this.precisionUsageUnavailable === "unreachable" &&
              this.measureUsageUnavailable === "unreachable"
            )
              ? firstReadNotice(
                  this.precisionUsageUnavailable === "unreachable"
                    ? "unreachable"
                    : { failed: t("units.precision_usage_unavailable") },
                  readStateCopy(currentLocale()),
                  () => this.#readPrecisionUsage(),
                  true,
                )
              : nothing
          }
          ${switchWithHint(
            html`<wt-switch
              class="measure"
              name="measure"
              data-test="measure"
              label=${t("units.measure")}
              description=${measureHint}
              .checked=${this.measure}
              ?disabled=${this.busy}
              @wt-change=${this.#changeMeasure}
            ></wt-switch>`,
            measureHint,
          )}
          ${this.measureUsage > 0 ? html`<p role="status" data-test="measure-usage-warning">${t(this.measureUsage === 1 ? "units.measure_usage_warning_one" : "units.measure_usage_warning").replace("{count}", String(this.measureUsage))}</p>` : nothing}
          ${
            this.measureUsageUnavailable
              ? html`<div data-test="measure-usage-unavailable">
                  ${firstReadNotice(
                    this.measureUsageUnavailable === "unreachable"
                      ? "unreachable"
                      : {
                          failed: `${t("units.measure_usage_unavailable")} ${t("units.measure_consequence")}`,
                        },
                    {
                      ...readStateCopy(currentLocale()),
                      connectionDetail: t("units.measure_consequence"),
                    },
                    () =>
                      Promise.all([
                        this.measureUsageUnavailable === "unreachable" &&
                          this.precisionUsageUnavailable === "unreachable" &&
                          this.#readPrecisionUsage(),
                        (this.#measureRead = this.#readMeasureUsage()),
                      ]),
                    true,
                  )}
                </div>`
              : nothing
          }
        </fieldset>
        <wt-form-actions slot="footer" .error=${bottom}>
          <wt-button
            slot="cancel"
            data-test="cancel"
            variant="secondary"
            ?disabled=${this.busy}
            @click=${this.#cancel}
            >${t("action.cancel")}</wt-button
          >
          <wt-button
            data-test="submit"
            variant=${saveAction.variant}
            ?disabled=${saveAction.unchanged || this.busy || invalid}
            @click=${this.#submit}
            >${t("action.save")}</wt-button
          >
        </wt-form-actions>
      </wt-modal>
    `;
  }

  #guestFields(errors: UnitFormErrors) {
    const { read } = this.#translations;
    const value = {
      name: this.staffName,
      customerName: this.names,
      staffAbbreviation: this.staffAbbreviation,
      abbreviation: this.abbreviations,
      ...this.#translations.review(this.names, this.abbreviations),
    };
    const update = (field: "name" | "abbreviation", texts: Record<string, string>) => {
      const key = field === "name" ? "names" : "abbreviations";
      for (const language of this.locales) {
        if (texts[language] !== this[key][language])
          this.#feedback.dismiss(field, `${field}-${language}`);
      }
      this[key] = texts;
      this.#scope?.changed();
    };
    const done = (result: FormTranslationValue) => {
      this.#translations.reviewedNames = result.reviewedNames;
      update("name", result.customerName ?? {});
      update("abbreviation", result.abbreviation ?? {});
      this.staged = true;
      this.editingTranslations = false;
    };
    const submitted = this.#submissionValue();
    const changed =
      !sameValue(submitted.name, this.value?.name ?? {}) ||
      !sameValue(submitted.abbreviation, this.value?.abbreviation ?? {});
    return html`<div class="pair guests">
        ${(["name", "abbreviation"] as const).map(
          (field) =>
            html`<div>
              ${translatedField(
                {
                  locales: this.locales,
                  busy: this.busy,
                  fallbackAsInherited: true,
                  error: (key) =>
                    errors[key as TranslatedField] ??
                    (key === `${field}-${this.locales[0]}` ? errors[field] : "") ??
                    "",
                },
                field,
                t(field === "name" ? "units.name" : "units.abbreviation"),
                field === "name" ? this.names : this.abbreviations,
                (texts) => update(field, texts),
                (locale) => this.#fallback(locale)[field],
                undefined,
                read,
                field,
              )}
            </div>`,
        )}
      </div>
      ${this.locales.length > 1 ? translationAction(read, value, this.busy, !!value.reviewedNames || (this.staged && changed), () => (this.editingTranslations = true), this.#load) : nothing}
      ${this.open && this.editingTranslations ? productTranslations(this, "unit", this.locales, value, typeof read === "object" ? (read ?? undefined) : undefined, undefined, done, () => (this.editingTranslations = false)) : nothing}`;
  }

  #fallback(language: string): { name: string; abbreviation: string } {
    return unitPresentation(
      {
        name: this.names,
        abbreviation: this.abbreviations,
        staffName: this.staffName.trim(),
        staffAbbreviation: this.staffAbbreviation.trim(),
      },
      language,
      currentContentLanguages(),
    );
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-unit-form": UnitForm;
  }
}
