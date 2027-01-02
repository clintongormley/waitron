import { EMPTY_REQUIRED } from "@waitron/ui";
import { LocaleChangeController } from "../state/locale-controller.js";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  fieldFeedbackStyles,
  draftScopeFor,
  focusFirstInvalid,
  FormFeedback,
  saveActionState,
  submitOnEnter,
  type ColourUser,
} from "@waitron/ui";
import type { DraftScope, LeaveCoordinator, LeaveReason } from "@waitron/ui";
import { sameValue } from "./product-editor-model.js";
import { isCalendarColour, type CalendarColour, type ContentLanguages } from "@waitron/shared";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "./image-upload.js";
import "@waitron/ui/src/components/wt-colour-chooser.js";
import { menuColourChoices, menuColourUsedByLabel } from "./menu-colour-choices.js";
import { textField } from "./form-fields.js";
import type { ImageUploader } from "./image-upload.js";
import type { SectionDetails, SectionInput } from "../api/client.js";
import { codeMessage, codeOf, fieldOf } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import {
  NameTranslations,
  translatedField,
  translationActionStyles,
  type TranslationApi,
} from "./form-translations.js";
type Draft = SectionInput & { reviewedNames?: import("@waitron/menu").TranslationBatch };
@customElement("dashboard-section-details-form")
export class SectionDetailsForm extends LitElement {
  constructor() {
    super();
    new LocaleChangeController(this);
  }

  static override styles = [
    baseStyles,
    fieldFeedbackStyles,
    translationActionStyles,
    css`
      .fields {
        display: grid;
        gap: var(--wt-space-4);
      }
      fieldset.names {
        display: grid;
        gap: var(--wt-space-3);
        min-width: 0;
        margin: 0;
        padding: 0;
        border: 0;
      }
      legend {
        margin-bottom: var(--wt-space-2);
        padding: 0;
      }
    `,
  ];
  @property({ type: Boolean }) open = false;
  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) languages: ContentLanguages = {
    defaultLanguage: "en",
    languages: ["en"],
  };
  @property({ attribute: false }) value: (SectionDetails & Pick<Draft, "reviewedNames">) | null =
    null;
  /** The colour a create opens on; never applied to a stored section. */
  @property({ attribute: false }) startColor: CalendarColour | null = null;
  @property({ attribute: false }) colourUsers: readonly ColourUser[] = [];
  @property({ attribute: false }) draftParent?: object;
  @property() heading = "";
  @property() nameLabel = "";
  @property({ attribute: false }) validateName?: (name: string) => string;
  @property({ attribute: false }) api?: ImageUploader & TranslationApi;
  @property() kind: "menu" | "section" = "section";
  @property({ type: Boolean }) unsaved = false;
  #translations = new NameTranslations(this, "section");
  readonly #load = () =>
    this.#translations.load(
      this.api,
      this.languages.languages,
      this.unsaved ? undefined : this.value?.id,
    );
  readonly #change = (names: Record<string, string>) => {
    const changed = this.languages.languages.filter(
      (language) => names[language] !== this.names[language],
    );
    this.names = names;
    this.#scope?.changed();
    this.#feedback.dismiss("names", ...changed.map((language) => `names-${language}`));
  };
  @property({ attribute: false }) refusal: unknown = null;
  @property({ attribute: false }) fieldErrors: Record<string, string> = {};
  @state() private names: Record<string, string> = {};
  @state() private internalName = "";
  @state() private image: string | null = null;
  @state() private color: CalendarColour | null = null;
  readonly #feedback = new FormFeedback(this);
  @state() private pickerOpen = false;
  #scope?: DraftScope<Draft>;
  #baseline?: SectionInput;
  #leave?: LeaveCoordinator;
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.busy &&
    !this.pickerOpen &&
    (await this.#leave!.request({ scopes: [this], reason, proceed() {} })) === "proceeded";

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    super.disconnectedCallback();
  }

  protected override willUpdate(changes: PropertyValues<this>): void {
    if (
      (changes.has("open") && this.open) ||
      (changes.has("value") &&
        this.value?.id !== (changes.get("value") as SectionDetails | null | undefined)?.id)
    ) {
      this.#scope?.dispose();
      this.#scope = undefined;
      this.#baseline = undefined;
      this.#translations = new NameTranslations(this, this.kind, this.value?.names);
      this.#translations.reviewedNames = this.value?.reviewedNames;
      if (this.open) void this.#load();
      this.names = { ...this.value?.names };
      this.internalName = this.value?.internalName ?? "";
      for (const locale of this.languages.languages) this.names[locale] ??= "";
      this.image = this.value?.image ?? null;
      this.color = this.value ? (this.value.color ?? null) : this.startColor;
      this.#feedback.reset();
    }
    if (changes.has("fieldErrors") || changes.has("refusal")) this.#feedback.newRefusal();
    if (!this.open) {
      this.#scope?.dispose();
      this.#scope = undefined;
      this.#leave = undefined;
    } else if (!this.#scope && this.isConnected) {
      this.#baseline ??= structuredClone(this.#submissionValue());
      const { coordinator, scope } = draftScopeFor<Draft>(this, {
        id: this,
        parent: this.draftParent,
        current: () => this.#submissionValue(),
        snapshot: (value) => structuredClone(value),
        equal: sameValue,
        restore: (value) => {
          this.internalName = value.internalName;
          this.#translations.reviewedNames = value.reviewedNames;
          this.names = { ...value.names };
          this.image = value.image ?? null;
          this.color = value.color ?? null;
        },
      });
      this.#leave = coordinator;
      this.#scope = scope;
      scope.commit(this.#baseline);
    }
  }
  protected override updated(changes: PropertyValues<this>): void {
    if (changes.has("fieldErrors") && this.#fieldKeys(this.fieldErrors).length > 0)
      void focusFirstInvalid(this.shadowRoot!);
  }
  #validate(): Record<string, string> {
    const error = this.internalName.trim()
      ? this.validateName?.(this.internalName.trim())
      : EMPTY_REQUIRED;
    return error ? { internalName: error } : {};
  }

  /** The keys of `errors` that a field this form shows displays. */
  #fieldKeys(errors: Record<string, string>): string[] {
    const shown = new Set([
      "internalName",
      "color",
      "image",
      ...this.languages.languages.map((locale) => `names-${locale}`),
    ]);
    return Object.entries(errors)
      .filter(([key, message]) => Boolean(message) && shown.has(key))
      .map(([key]) => key);
  }
  #errors(): Record<string, string> {
    const refused = this.#feedback.remaining({
      ...this.fieldErrors,
      ...(this.refusal ? { [fieldOf(this.refusal)]: codeMessage(codeOf(this.refusal)) } : {}),
    });
    return { ...refused, ...(this.#feedback.attempted ? this.#validate() : {}) };
  }
  #emit(
    event: Event,
    type: "wt-submit" | "wt-cancel",
    detail: SectionInput | Record<string, never>,
  ): void {
    event.stopPropagation();
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }
  #submit(event: Event): void {
    event.stopPropagation();
    if (this.busy || this.pickerOpen) return;
    if (saveActionState(this.#scope).unchanged) return;
    this.#feedback.press(
      ...Object.keys(this.fieldErrors),
      ...(this.refusal ? [fieldOf(this.refusal)] : []),
    );
    if (Object.keys(this.#validate()).length > 0) {
      void this.#feedback.focus(this.shadowRoot!);
      return;
    }
    this.#emit(event, "wt-submit", this.#submissionValue());
  }
  #submissionValue(): Draft {
    return {
      ...this.#translations.review(this.names),
      internalName: this.internalName.trim(),
      names: Object.fromEntries(
        Object.entries(this.names)
          .map(([language, text]) => [language, text.trim()])
          .filter(([, text]) => text),
      ),
      image: this.image,
      color: this.color,
    };
  }
  commitSaved(submitted: SectionInput): void {
    this.#baseline = structuredClone(submitted);
    this.#scope?.commit(submitted);
  }
  closeSaved(submitted: SectionInput): void {
    this.commitSaved(submitted);
    this.open = false;
    this.shadowRoot!.querySelector("wt-modal")!.closeAfter("saved");
  }
  #cancel(event: Event): void {
    event.stopPropagation();
    if (this.busy || this.pickerOpen || !this.open) return;
    if (this.#leave) void this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel");
    else this.#emit(event, "wt-cancel", {});
  }
  override render() {
    const errors = this.#errors();
    const context = {
      busy: this.busy,
      locales: this.languages.languages,
      error: (key: string) => errors[key] ?? "",
    };
    const fieldKeys = new Set(this.#fieldKeys(errors));
    const bottom = this.#feedback.message(errors, fieldKeys);
    const invalid = this.#feedback.attempted && Object.keys(this.#validate()).length > 0;
    const action = saveActionState(this.#scope);
    return html`<wt-modal
      size="standard"
      .open=${this.open}
      .dismissible=${!this.busy}
      .beforeClose=${this.#leave ? this.#beforeClose : undefined}
      heading=${this.heading}
      @keydown=${(event: KeyboardEvent) => {
        if (this.busy && event.key === "Escape") event.preventDefault();
      }}
      @wt-close=${(event: Event) => {
        if (!this.busy && !this.pickerOpen && this.open) this.#emit(event, "wt-cancel", {});
        else event.stopPropagation();
      }}
    >
      <div
        ?inert=${this.busy}
        class="fields"
        @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.shadowRoot!.querySelector<HTMLElement>('[data-test="save"]'))}
      >
        ${textField(
          context,
          "internalName",
          this.nameLabel || t("sections.internal_name"),
          this.internalName,
          (value) => {
            this.internalName = value;
            this.#scope?.changed();
            this.#feedback.dismiss("internalName");
          },
          true,
          t("sections.internal_name_help"),
        )}
        <fieldset class="names">
          <legend class="group-label" data-test="customer-names-heading">
            ${t("sections.customer_names")}
          </legend>
          ${translatedField(
            { ...context, fallbackAsInherited: true },
            "names",
            t("sections.customer_name"),
            this.names,
            this.#change,
            this.internalName,
            undefined,
            this.#translations.read,
            this.#translations.reviewedNames,
            this.#translations.keep(() => this.#change(this.names)),
          )}
          ${this.#translations.actions(this.languages.languages, this.internalName, this.names, this.busy, this.#change, this.#load)}
          ${errors.names ? html`<p class="error">${errors.names}</p>` : nothing}
        </fieldset>
        <wt-colour-chooser
          name="section-color"
          label=${t("editor.color")}
          .value=${this.color ?? ""}
          .choices=${menuColourChoices(this.colourUsers)}
          .usedByLabel=${menuColourUsedByLabel}
          .disabled=${this.busy}
          .error=${errors.color ?? ""}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            const { value } = event.detail;
            this.color = isCalendarColour(value) ? value : null;
            this.#scope?.changed();
            this.#feedback.dismiss("color");
          }}
        ></wt-colour-chooser>
        <dashboard-image-upload
          .draftParent=${this}
          .api=${this.api}
          .invalid=${Boolean(errors.image)}
          .error=${errors.image ?? ""}
          .image=${this.image}
          @image-picker-state=${(event: CustomEvent<{ open: boolean }>) => {
            event.stopPropagation();
            this.pickerOpen = event.detail.open;
          }}
          @image-changed=${(event: CustomEvent<{ image: string | null }>) => {
            event.stopPropagation();
            this.image = event.detail.image;
            this.#scope?.changed();
            this.#feedback.dismiss("image");
          }}
        ></dashboard-image-upload>
      </div>
      <wt-form-actions slot="footer" .error=${this.open ? bottom : ""}
        ><wt-button
          slot="cancel"
          data-test="cancel"
          variant="secondary"
          .disabled=${this.busy}
          @click=${this.#cancel}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          data-test="save"
          variant=${action.variant}
          .disabled=${action.unchanged || this.busy || this.pickerOpen || invalid}
          @click=${(event: Event) => this.#submit(event)}
          >${t("action.save")}</wt-button
        ></wt-form-actions
      >
    </wt-modal>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-section-details-form": SectionDetailsForm;
  }
}
