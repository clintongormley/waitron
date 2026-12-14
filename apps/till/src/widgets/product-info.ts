import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles, ContentLanguageController } from "@waitron/ui";
import type { TillProduct } from "../api/menu-api.js";
import { nutritionDietLabels } from "../diet-labels.js";
import { currentLocale, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { trackDialog } from "./track-dialog.js";
import { descriptionFor } from "./dish-format.js";
import { dishDetailsWindowStyles } from "./dish-details-window-styles.js";
import { lastOrdersNote, lastOrdersNoteStyles } from "./last-orders-line.js";
import { productName } from "./product-name.js";
import { hasSomethingToSell } from "./product-pick.js";
import { type DishNutrition } from "@waitron/ui/src/components/wt-dish-facts.js";
import "@waitron/ui/src/components/wt-dish-facts.js";
import "@waitron/ui/src/components/wt-form-actions.js";

export function dishFacts(
  product: TillProduct,
  header?: { name: string; subtitle: string; control: TemplateResult | typeof nothing },
) {
  const { allergens } = product;
  const description = descriptionFor(product.description ?? {}, "").trim();
  const status =
    allergens === null
      ? t("product_info.not_reviewed")
      : Object.keys(allergens).length === 0
        ? t("allergens.as_served_none")
        : undefined;
  return html`<wt-dish-facts
    .heading=${header?.name ?? ""}
    .subtitle=${header?.subtitle}
    .nutrition=${
      {
        allergens: allergens ?? {},
        diets: nutritionDietLabels(product.diet, product.dietaryDeclarations),
        locale: currentLocale(),
        contains: t("allergens.contains"),
        dietary: t("product_info.dietary"),
      } satisfies DishNutrition
    }
    >${header?.control ?? nothing}${description ? html`<p data-description>${description}</p>` : nothing}${
      status === undefined ? nothing : html`<p slot="nutrition-status">${status}</p>`
    }</wt-dish-facts
  >`;
}

@customElement("till-product-info")
export class TillProductInfo extends LitElement {
  constructor() {
    super();
    new ContentLanguageController(this);
    new LocaleChangeController(this);
  }
  static override styles = [
    baseStyles,
    dishDetailsWindowStyles,
    lastOrdersNoteStyles,
    css`
      wt-dish-facts {
        --wt-menu-row-padding-start: 0px;
      }
      wt-dish-facts::part(facts) {
        padding: 0;
      }
      [data-description] {
        margin: 0 0 var(--wt-space-3);
      }
    `,
  ];
  @property({ attribute: false }) product!: TillProduct;
  /** "Kitchen closed" while the station that makes the dish has stopped taking orders. */
  @property({ attribute: false }) closedWords?: string;

  #emit(name: "close-info" | "add-product"): void {
    this.dispatchEvent(
      new CustomEvent(name, { detail: this.product, bubbles: true, composed: true }),
    );
  }

  override render() {
    const product = this.product;
    return html`<wt-dialog
      ${trackDialog()}
      data-product-info
      .open=${true}
      .heading=${productName(product)}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.#emit("close-info");
      }}
    >
      ${this.closedWords === undefined ? nothing : lastOrdersNote(this.closedWords, "closed")}
      ${dishFacts(product)}
      <wt-form-actions slot="footer">
        <wt-button
          slot="cancel"
          variant="secondary"
          data-close
          @click=${() => this.#emit("close-info")}
          >${t("equipment.close")}</wt-button
        >
        <wt-button
          data-add
          ?disabled=${!hasSomethingToSell(product)}
          variant=${hasSomethingToSell(product) ? "primary" : "secondary"}
          @click=${() => this.#emit("add-product")}
          >${t("product_info.add")}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-product-info": TillProductInfo;
  }
}
