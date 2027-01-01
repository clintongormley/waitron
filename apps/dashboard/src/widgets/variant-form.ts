import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { DraftScope, LeaveCoordinator, LeaveReason } from "@waitron/ui";
import { comparablePrice, sameValue } from "./product-editor-model.js";
import {
  baseStyles,
  EMPTY_REQUIRED,
  FormFeedback,
  submitOnEnter,
  draftScopeFor,
  saveActionState,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "./image-upload.js";
import type { ImageUploader } from "./image-upload.js";
import type { EditorVariant as ProductEditorVariant } from "./product-editor-model.js";
import {
  productTranslations,
  readProductTranslations,
  translatedField,
  translationAction,
  translationsChanged,
  translationActionStyles,
  type TranslationRead,
} from "./form-translations.js";
import { t } from "../i18n/t.js";
import { isProductPrice } from "@waitron/menu/src/price-limits.js";
import {
  nonBlankNames,
  priceField,
  priceLabel,
  switchField,
  textField,
  type FieldContext,
} from "./form-fields.js";

/**
 * The pricing unit is the PRODUCT's, so this window names it beside the price and offers no control
 * for it. The whole variant travels back to the product editor as one `wt-submit`, so a variant is
 * only saved when the product is.
 */
@customElement("dashboard-variant-form")
export class VariantForm extends LitElement {
  static override styles = [
    baseStyles,
    translationActionStyles,
    css`
      :host {
        display: block;
      }
      .fields {
        display: grid;
        gap: var(--wt-space-3);
      }
    `,
  ];
  @property({ type: Boolean }) open = false;
  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) draftParent?: object;
  @property({ attribute: false }) locales: string[] = [];
  @property({ attribute: false }) value: ProductEditorVariant | null = null;
  /** The product's staff name as its form holds it now, saved or not; blank leaves the plain heading. */
  @property({ attribute: false }) productName = "";
  @property() unitLabel = "";
  /** The product's price, which a blank price sells at. */
  @property() basePrice = "";
  /** The product's photo, which a variant with no photo of its own shows. */
  @property({ attribute: false }) category?: string;
  @property({ attribute: false }) inheritedImage: string | null = null;
  @property({ attribute: false }) api?: ImageUploader &
    Parameters<typeof readProductTranslations>[0];
  @state() private page?: TranslationRead;
  @state() private editing = false;
  @state() private staged = false;
  private reviewedNames?: ProductEditorVariant["reviewedNames"];

  private async loadTranslations() {
    const value = this.value;
    const pending =
      this.open &&
      value &&
      readProductTranslations(this.api, this.locales, { id: value.id, inherited: true });
    this.page = pending ? null : undefined;
    if (!pending) return;
    const page = await pending;
    if (this.value === value) this.page = page;
  }
  readonly #feedback = new FormFeedback(this);
  @state() private name = "";
  @state() private unitPrice = "";
  @state() private available = true;
  @state() private kitchenName = "";
  @state() private customerName: Record<string, string> = {};
  @state() private image: string | null = null;
  /** The saved variant's id, or undefined for one that has never been stored. */
  #variantId: string | undefined;
  /** Carried through unchanged: this window never makes a variant Active or Inactive. */
  #active = true;
  /** The field a refused submit puts focus in, applied in `updated` so the message beside it is on
   * screen by the time the keyboard lands there. */
  #focusField: string | null = null;

  #scope?: DraftScope<ProductEditorVariant>;
  #leave?: LeaveCoordinator;
  #baseline?: ProductEditorVariant;
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.busy &&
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

  override updated(): void {
    const name = this.#focusField;
    if (name === null) return;
    this.#focusField = null;
    this.shadowRoot?.querySelector<HTMLElement>(`[name="${name}"]`)?.focus();
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if ((changed.has("open") && this.open) || changed.has("value")) {
      const value = this.value;
      this.reviewedNames = value?.reviewedNames;
      this.staged = !!this.reviewedNames;
      this.editing = false;
      void this.loadTranslations();
      this.#variantId = value?.id;
      this.#active = value?.active ?? true;
      this.name = value?.name ?? "";
      this.unitPrice = value?.unitPrice ?? "";
      this.available = value?.available ?? true;
      this.kitchenName = value?.kitchenName ?? "";
      this.customerName = { ...value?.customerName };
      this.image = value?.image ?? null;
      this.#feedback.reset();
      this.#focusField = null;
      this.#scope?.dispose();
      this.#scope = undefined;
      this.#baseline = undefined;
    }
    if (!this.open) {
      this.#scope?.dispose();
      this.#scope = undefined;
      this.#leave = undefined;
    } else if (this.isConnected && !this.#scope) {
      this.#baseline ??= this.#currentValue();
      const { coordinator, scope } = draftScopeFor<ProductEditorVariant>(this, {
        id: this,
        parent: this.draftParent,
        current: () => this.#currentValue(),
        snapshot: (value) => structuredClone(value),
        equal: (a, b) =>
          sameValue(
            { ...a, unitPrice: comparablePrice(a.unitPrice) },
            { ...b, unitPrice: comparablePrice(b.unitPrice) },
          ),
        restore: (value) => {
          this.reviewedNames = value.reviewedNames;
          this.name = value.name;
          this.unitPrice = value.unitPrice ?? "";
          this.customerName = { ...value.customerName };
          this.kitchenName = value.kitchenName ?? "";
          this.available = value.available;
          this.image = value.image;
        },
      });
      this.#leave = coordinator;
      this.#scope = scope;
      scope.commit(this.#baseline);
    }
  }

  /** Keyed in render order, so the first key is the field focus lands in. */
  #validate(): Record<string, string> {
    const errors: Record<string, string> = {};
    if (!this.name.trim()) errors.name = EMPTY_REQUIRED;
    if (this.unitPrice.trim() !== "" && !isProductPrice(this.unitPrice))
      errors.unitPrice = t("editor.price_invalid");
    return errors;
  }

  #fields(errors: Partial<Record<string, string>>): FieldContext {
    return {
      fallbackAsInherited: true,
      numberFeedback: this.#feedback,
      busy: this.busy,
      locales: this.locales,
      error: (key) => errors[key] ?? "",
    };
  }

  #cancel(event: Event): void {
    event.stopPropagation();
    if (this.busy || !this.open) return;
    if (this.#leave) void this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel");
    else this.#reportCancel();
  }

  #reportCancel(): void {
    if (!this.open || this.busy) return;
    this.dispatchEvent(new CustomEvent("wt-cancel", { detail: {}, bubbles: true, composed: true }));
  }

  #save(event: Event): void {
    event.stopPropagation();
    if (this.busy) return;
    if (saveActionState(this.#scope).unchanged) return;
    this.#feedback.press();
    const errors = this.#validate();
    // A refused submit leaves every field as it was, so one bad value is corrected on its own rather
    // than retyped with the rest — and focus MOVES to the first one reported, in render order,
    // because a refusal that leaves the keyboard on Save says nothing a keyboard user can act on.
    const [first] = Object.keys(errors);
    if (first !== undefined) {
      this.#focusField = first;
      return;
    }
    const value = this.#currentValue();
    this.dispatchEvent(
      new CustomEvent("wt-submit", { detail: { value }, bubbles: true, composed: true }),
    );
  }

  closeSaved(submitted: ProductEditorVariant): void {
    this.#scope?.commit(submitted);
    this.open = false;
    this.shadowRoot!.querySelector("wt-modal")!.closeAfter("saved");
  }

  #currentValue(): ProductEditorVariant {
    const unitPrice = this.unitPrice.trim() === "" ? null : this.unitPrice;
    const customerName = nonBlankNames(this.customerName);
    const value: ProductEditorVariant = {
      ...(this.#variantId === undefined ? {} : { id: this.#variantId }),
      ...(this.reviewedNames ? { reviewedNames: this.reviewedNames } : {}),
      name: this.name.trim(),
      customerName: Object.keys(customerName).length ? customerName : null,
      kitchenName: this.kitchenName.trim() || null,
      image: this.image,
      unitPrice,
      available: this.available,
      active: this.#active,
    };
    return value;
  }

  #imageField() {
    if (!this.api) return nothing;
    return html`<dashboard-image-upload
      .api=${this.api}
      .image=${this.image}
      .inheritedImage=${this.inheritedImage}
      @image-changed=${(event: CustomEvent<{ image: string | null }>) => {
        event.stopPropagation();
        this.image = event.detail.image;
        this.#scope?.changed();
      }}
      @image-picker-state=${(event: Event) => {
        // The library picker opens over THIS window, so its open state stops here: the product
        // editor behind it suspends itself on its own image picker, not on a variant's.
        event.stopPropagation();
      }}
    ></dashboard-image-upload>`;
  }

  #heading(): string {
    const product = this.productName.trim();
    if (!product) return t(this.value ? "editor.edit_variant" : "editor.add_variant");
    return t(this.value ? "editor.edit_variant_of" : "editor.add_variant_to").replace(
      "{name}",
      () => product,
    );
  }

  #form() {
    const errors = this.#feedback.validation(this.#validate());
    const invalid = Object.keys(errors).length > 0;
    const fields = this.#fields(errors);
    const saveAction = saveActionState(this.#scope);
    return html`<wt-modal
      size="standard"
      .open=${this.open}
      .dismissible=${!this.busy}
      .beforeClose=${this.#leave ? this.#beforeClose : undefined}
      heading=${this.#heading()}
      @wt-close=${(event: Event) => {
        if (event.target !== event.currentTarget) return;
        event.stopPropagation();
        this.#reportCancel();
      }}
      @keydown=${(event: KeyboardEvent) => {
        if (this.busy && event.key === "Escape") event.preventDefault();
        submitOnEnter(
          event,
          this.shadowRoot!.querySelector<HTMLElement>('[data-test="variant-save"]'),
        );
      }}
    >
      <div class="fields">
        ${textField(
          fields,
          "name",
          t("editor.name"),
          this.name,
          (name) => {
            this.name = name;
            this.#scope?.changed();
          },
          true,
        )}
        ${priceField(
          fields,
          "unitPrice",
          priceLabel(this.unitLabel),
          this.unitPrice,
          (unitPrice) => {
            this.unitPrice = unitPrice;
            this.#scope?.changed();
          },
          false,
          this.basePrice,
        )}
        ${switchField(fields, "available", t("editor.available"), this.available, (available) => {
          this.available = available;
          this.#scope?.changed();
        })}
        ${textField(
          fields,
          "kitchenName",
          t("editor.kitchen_name"),
          this.kitchenName,
          (name) => {
            this.kitchenName = name;
            this.#scope?.changed();
          },
          false,
          this.name,
        )}
        ${translatedField(
          fields,
          "customerName",
          t("editor.customer_name"),
          this.customerName,
          (customerName) => {
            this.customerName = customerName;
            this.#scope?.changed();
          },
          this.name,
          undefined,
          this.page,
          this.reviewedNames,
          (batch) => {
            this.reviewedNames = batch;
            this.#scope?.changed();
            this.requestUpdate();
          },
        )}
        ${
          this.locales.length > 1
            ? translationAction(
                this.page,
                this.#currentValue(),
                this.busy,
                this.staged && translationsChanged(this.#currentValue(), this.value),
                () => (this.editing = true),
                () => this.loadTranslations(),
              )
            : nothing
        }
        ${this.#imageField()}
      </div>
      <wt-form-actions slot="footer"
        ><wt-button
          data-test="variant-cancel"
          slot="cancel"
          variant="secondary"
          .disabled=${this.busy}
          @click=${(event: Event) => this.#cancel(event)}
          >${t("action.cancel")}</wt-button
        ><wt-button
          data-test="variant-save"
          variant=${saveAction.variant}
          .disabled=${saveAction.unchanged || this.busy || invalid}
          @click=${(event: Event) => this.#save(event)}
          >${t("action.save")}</wt-button
        ></wt-form-actions
      ></wt-modal
    >`;
  }

  override render() {
    return html`${this.#form()}${
      this.open && this.editing
        ? productTranslations(
            this,
            "variant",
            this.locales,
            this.#currentValue(),
            this.page,
            { name: this.productName },
            (value) => {
              this.reviewedNames = value.reviewedNames;
              this.customerName = { ...value.customerName };
              this.staged = true;
              this.editing = false;
              this.#scope?.changed();
            },
            () => (this.editing = false),
          )
        : nothing
    }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-variant-form": VariantForm;
  }
}
