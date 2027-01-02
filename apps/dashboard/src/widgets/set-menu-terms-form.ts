import { EMPTY_REQUIRED } from "@waitron/ui";
import { invalidFieldsMessage } from "@waitron/dashboard-kit";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  draftScopeFor,
  focusFirstInvalid,
  FormFeedback,
  leaveCoordinatorFor,
  type LeaveReason,
  saveActionState,
  submitOnEnter,
  type DraftScope,
} from "@waitron/ui";
import {
  MAX_SET_MENU_AMOUNT_CENTS,
  centsToDecimal,
  stringToCents,
  type ContentLanguages,
} from "@waitron/shared";
import { isProductPrice } from "@waitron/menu/src/price-limits.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-modal.js";
import type { DashboardApi, SetMenuDetails } from "../api/client.js";
import type { MenuSummary } from "../api/menu-api.js";
import { codeMessage, codeOf, fieldOf } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import { NameTranslations, translatedField, translationActionStyles } from "./form-translations.js";
import { priceField, textField } from "./form-fields.js";
import { sameValue } from "./product-editor-model.js";

type Value = Pick<SetMenuDetails, "id" | "rootSectionId" | "name" | "names" | "price">;
type Draft = {
  reviewedNames?: import("@waitron/menu").TranslationBatch;
  name: string;
  names: Record<string, string>;
  setPrice: string;
};

@customElement("dashboard-set-menu-terms-form")
export class SetMenuTermsForm extends LitElement {
  static override styles = [
    baseStyles,
    translationActionStyles,
    css`
      form,
      fieldset {
        display: grid;
        gap: var(--wt-space-3);
        min-width: 0;
      }
      form > wt-form-actions {
        --wt-form-actions-in-place: true;
      }
      form {
        max-width: var(--wt-form-max-width);
      }
      fieldset {
        border: 0;
        margin: 0;
        padding: 0;
      }
      legend {
        padding: 0;
        margin-bottom: var(--wt-space-2);
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @property({ type: Boolean }) creating = false;
  @property({ attribute: false }) value: Value | null = null;
  @property({ attribute: false }) languages: ContentLanguages = {
    defaultLanguage: "en",
    languages: ["en"],
  };
  @state() private draft: Draft = {
    name: "",
    names: {},
    setPrice: "",
  };
  @state() private saving = false;
  @state() private refusal: Record<string, string> = {};

  readonly #feedback = new FormFeedback(this);
  #scope?: DraftScope<Draft>;
  #baseline?: Draft;
  #translations = new NameTranslations(this, "set_menu");
  readonly #load = () =>
    this.#translations.load(this.api, this.languages.languages, this.value?.rootSectionId);
  readonly #names = (names: Draft["names"]) => {
    const edited = this.languages.languages.filter((key) => names[key] !== this.draft.names[key]);
    this.#change("names", names, ...edited.map((key) => "names-" + key));
  };
  #closedBySave = false;

  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> => {
    if (this.saving) return false;
    const leave = leaveCoordinatorFor(this);
    return (
      !leave || (await leave.request({ scopes: [this], reason, proceed() {} })) === "proceeded"
    );
  };

  override connectedCallback(): void {
    super.connectedCallback();
    this.#scope = draftScopeFor<Draft>(this, {
      id: this,
      current: () => this.#submitted(),
      snapshot: (value) => structuredClone(value),
      equal: sameValue,
      restore: (value) => {
        this.#translations.reviewedNames = value.reviewedNames;
        this.draft = value;
        this.refusal = {};
        this.#feedback.reset();
      },
    }).scope;
    if (this.#baseline) this.#scope.commit(this.#baseline);
  }

  override disconnectedCallback(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    super.disconnectedCallback();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has("value")) {
      if (changed.has("languages") && !sameValue(changed.get("languages"), this.languages))
        void this.#load();
      return;
    }
    const value = this.value;
    this.#translations = new NameTranslations(this, "set_menu", value?.names);
    void this.#load();
    this.draft = {
      name: value?.name ?? "",
      names: value?.names ?? {},
      setPrice: value?.price ?? "",
    };
    this.#baseline = this.#submitted();
    this.#scope?.commit(this.#baseline);
    this.refusal = {};
    this.#feedback.reset();
  }

  #submitted(): Draft {
    return {
      ...this.draft,
      ...this.#translations.review(this.draft.names),
      name: this.draft.name.trim(),
      setPrice: isProductPrice(this.draft.setPrice)
        ? centsToDecimal(stringToCents(this.draft.setPrice)).toString()
        : this.draft.setPrice,
      names: Object.fromEntries(
        Object.entries(this.draft.names)
          .map(([language, name]) => [language, name.trim()])
          .filter(([, name]) => name),
      ),
    };
  }

  #change<K extends keyof Draft>(key: K, value: Draft[K], ...fields: string[]): void {
    this.draft = { ...this.draft, [key]: value };
    this.#feedback.dismiss(key, ...fields);
    this.#scope?.changed();
  }

  #validate(): Record<string, string> {
    const errors: Record<string, string> = {};
    if (!this.draft.name.trim()) errors.name = EMPTY_REQUIRED;
    const price = this.draft.setPrice;
    if (!price.trim()) errors.setPrice = EMPTY_REQUIRED;
    else if (!isProductPrice(price) || stringToCents(price) > MAX_SET_MENU_AMOUNT_CENTS)
      errors.setPrice = codeMessage("set_menu.invalid", undefined, { field: "setPrice" });
    return errors;
  }

  async #save(event: Event): Promise<void> {
    event.preventDefault();
    const menuId = this.creating ? null : this.value?.id;
    const baseline = this.#baseline;
    if (
      (menuId !== null && !menuId) ||
      !baseline ||
      this.saving ||
      saveActionState(this.#scope).unchanged
    )
      return;
    this.#feedback.press(...Object.keys(this.refusal));
    if (Object.keys(this.#validate()).length) {
      void this.#feedback.focus(this.shadowRoot!);
      return;
    }
    const submitted = this.#submitted();
    this.saving = true;
    this.refusal = {};
    try {
      let created: MenuSummary | undefined;
      if (menuId === null) {
        const { name, ...terms } = submitted;
        created = await this.api.createMenu(name, { kind: "set_menu", ...terms });
      } else {
        const { name: internalName, ...terms } = Object.fromEntries(
          (Object.keys(submitted) as (keyof Draft)[])
            .filter(
              (key) =>
                (key === "names" && submitted.reviewedNames) ||
                !sameValue(baseline[key], submitted[key]),
            )
            .map((key) => [key, submitted[key]]),
        ) as Partial<Draft>;
        await this.api.updateMenuDetails(menuId, {
          ...(internalName === undefined ? {} : { internalName }),
          ...terms,
        });
      }
      if (
        submitted.reviewedNames ||
        !sameValue(submitted.names, baseline.names) ||
        submitted.name !== baseline.name
      ) {
        this.#translations = new NameTranslations(this, "set_menu", submitted.names);
        delete submitted.reviewedNames;
        void this.#load();
      }
      this.#baseline = submitted;
      this.#scope?.commit(submitted);
      if (created) {
        const dialog = this.renderRoot.querySelector("wt-modal")!;
        this.#closedBySave = true;
        dialog.closeAfter("saved");
        await dialog.updateComplete;
      }
      this.dispatchEvent(
        new CustomEvent("set-menu-terms-saved", {
          detail: created ? { menuId: created.id, created } : { menuId },
          bubbles: true,
          composed: true,
        }),
      );
    } catch (error) {
      const code = codeOf(error);
      const field = code === "menu.name_taken" ? "name" : fieldOf(error);
      this.#feedback.newRefusal();
      this.refusal = {
        [field]:
          code === "menu.name_taken"
            ? t("menus.set_menu_name_taken")
            : codeMessage(code, undefined, { field }),
      };
      await this.updateComplete;
      void focusFirstInvalid(this.shadowRoot!);
    } finally {
      this.saving = false;
    }
  }

  override render() {
    const validation = this.#feedback.validation(this.#validate());
    const errors = { ...this.#feedback.remaining(this.refusal), ...validation };
    const context = {
      busy: this.saving,
      locales: this.languages.languages,
      fallbackAsInherited: true,
      numberFeedback: this.#feedback,
      error: (key: string) => errors[key] ?? "",
    };
    const fieldKeys = new Set(
      [
        "name",
        "setPrice",
        ...this.languages.languages.map((language) => `names-${language}`),
      ].filter((key) => errors[key]),
    );
    const action = saveActionState(this.#scope);
    const actions = html`<wt-form-actions
      slot=${this.creating ? "footer" : nothing}
      .error=${this.#feedback.message(errors, fieldKeys, this.creating ? undefined : invalidFieldsMessage)}
    >
      ${
        this.creating
          ? html`<wt-button
              slot="cancel"
              variant="secondary"
              .disabled=${this.saving}
              @click=${() => void this.renderRoot.querySelector("wt-modal")!.requestClose("cancel")}
              >${t("action.cancel")}</wt-button
            >`
          : nothing
      }
      <wt-button
        data-test="save"
        variant=${action.variant}
        .disabled=${action.unchanged || this.saving || Object.keys(validation).length > 0}
        .loading=${this.saving}
        @click=${this.#save}
        >${t("action.save")}</wt-button
      >
    </wt-form-actions>`;
    const form = html`<form
      novalidate
      @submit=${this.#save}
      @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.shadowRoot!.querySelector('[data-test="save"]'))}
    >
      ${textField(context, "name", t("menus.name"), this.draft.name, (name) => this.#change("name", name), true)}
      <fieldset>
        <legend class="group-label">${t("sections.customer_names")}</legend>
        ${translatedField(
          context,
          "names",
          t("sections.customer_name"),
          this.draft.names,
          this.#names,
          this.draft.name,
          undefined,
          this.#translations.read,
          this.#translations.reviewedNames,
          this.#translations.keep(() => this.#names(this.draft.names)),
        )}
        ${this.#translations.actions(this.languages.languages, this.draft.name, this.draft.names, this.saving, this.#names, this.#load)}
      </fieldset>
      ${priceField(context, "setPrice", t("menus.set_menu_price"), this.draft.setPrice, (price) => this.#change("setPrice", price), true)}
      ${this.creating ? nothing : actions}
    </form>`;
    return this.creating
      ? html`<wt-modal
          size="standard"
          .open=${true}
          .dismissible=${!this.saving}
          .beforeClose=${this.#beforeClose}
          heading=${t("menus.add_set_menu")}
          @wt-close=${(event: Event) => {
            event.stopPropagation();
            if (!this.#closedBySave)
              this.dispatchEvent(
                new CustomEvent("set-menu-terms-cancelled", { bubbles: true, composed: true }),
              );
          }}
          >${form}${actions}</wt-modal
        >`
      : form;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-set-menu-terms-form": SetMenuTermsForm;
  }
}
