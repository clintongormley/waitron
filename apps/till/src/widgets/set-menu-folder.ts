import { css, html, LitElement, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles, menuTileClock, visuallyHiddenStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import { formatMoney, type ServedSetMenuCopy, type ServedSetMenuOffer } from "@waitron/shared";
import { currentLocale, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { EMPTY_MENU_FILTERS } from "../menu-filter.js";
import type { TillProduct } from "../api/menu-api.js";
import { setMenuDishKey, type LastOrders } from "../state/last-orders.js";
import { dishLastOrdersWords } from "./last-orders-line.js";
import { setMenuChoice, setMenuChoiceState, setMenuCourseOffers } from "./set-menu-filter.js";
import { setMenuCourseName, setMenuPrice } from "./set-menu-presentation.js";

export interface PickSetMenuDishDetail {
  setMenuId: string;
  versionId: string;
  offer: ServedSetMenuOffer;
}

@customElement("till-set-menu-folder")
export class TillSetMenuFolder extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host,
      section {
        display: grid;
        gap: var(--wt-space-2);
      }
      h2,
      h3 {
        margin: 0;
      }
      h3 {
        font-size: var(--wt-font-size-md);
      }
      .dishes {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-2);
      }
      .dishes span {
        text-wrap: balance;
      }
      wt-icon.last-orders {
        width: var(--wt-font-size-md);
        height: var(--wt-font-size-md);
      }
      /* As a stopped dish's menu tile: faded, and still tappable. */
      wt-button[data-last-orders="stopped"]::part(button) {
        color: var(--wt-color-text-muted);
      }
      .last-orders-words {
        ${visuallyHiddenStyles}
      }
    `,
  ];

  @property({ attribute: false }) copy: ServedSetMenuCopy | null = null;
  @property() versionId = "";
  @property({ attribute: false }) courseNames: Readonly<Record<string, string>> = {};
  @property({ type: Boolean }) busy = false;
  /** The dish a tap on a choice would add, or undefined when the menu filter rules it out. */
  @property({ attribute: false }) choiceOf: (
    pick: PickSetMenuDishDetail,
  ) => TillProduct | undefined = (pick) => setMenuChoice(pick, EMPTY_MENU_FILTERS);
  /** Redrawn with the menu browser, whose `choiceOf` is new at each of its renders. */
  @property({ attribute: false }) lastOrders?: LastOrders;

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  override render() {
    const copy = this.copy;
    if (copy === null) return nothing;
    const groups = setMenuCourseOffers(copy);
    return html`
      <h2>${copy.name} · ${formatMoney(copy.terms.price, currentLocale())}</h2>
      ${copy.terms.lines.map(
        ({ count, courseIds }, index) => html`
          <section>
            <h3>
              ${count > 1 ? `${count} × ` : ""}${setMenuCourseName(courseIds, this.courseNames)}
            </h3>
            <div class="dishes">
              ${groups[index]!.map((offer) => this.#dish(copy.menuId, offer))}
            </div>
          </section>
        `,
      )}
    `;
  }

  #dish(setMenuId: string, offer: ServedSetMenuOffer) {
    const hasVariants = Object.keys(offer.variantCountsAs).length > 0;
    const choice = this.choiceOf({ setMenuId, versionId: this.versionId, offer });
    const state = setMenuChoiceState(choice);
    const key = setMenuDishKey(this.versionId, offer.id);
    const mark = this.lastOrders?.dishState(key) ?? "normal";
    const words = dishLastOrdersWords(this.lastOrders, key);
    const prices = hasVariants
      ? (choice?.variants ?? offer.variants).map((variant) => variant.unitPrice)
      : [offer.unitPrice];
    return html`<wt-button
      variant="secondary"
      ?disabled=${this.busy || state !== "pickable"}
      data-last-orders=${mark === "normal" ? nothing : mark}
      @click=${() =>
        this.dispatchEvent(
          new CustomEvent<PickSetMenuDishDetail>("pick-set-menu-dish", {
            detail: { setMenuId, versionId: this.versionId, offer },
            bubbles: true,
            composed: true,
          }),
        )}
      >${mark === "normal" ? nothing : menuTileClock()}<span
        >${offer.name}
        ${[...new Set(prices)].map((price) => setMenuPrice(price, "set_menu.included")).join(" / ")}
        ${state === "sold_out" ? ` · ${t("menu.sold_out")}` : nothing}
        ${state === "filtered_out" ? ` · ${t("menu.filtered_out")}` : nothing}${
          words === undefined ? nothing : html`<span class="last-orders-words">, ${words}</span>`
        }</span
      >
    </wt-button>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-set-menu-folder": TillSetMenuFolder;
  }
}
