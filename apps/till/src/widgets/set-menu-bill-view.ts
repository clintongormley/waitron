import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-icon.js";
import { formatMoney } from "@waitron/shared";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { styleMap } from "lit/directives/style-map.js";
import { currentLocale, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import {
  billMenusByKind,
  namedBillMenus,
  type BillDish,
  type BillMenu,
  type TableSetMenuBill,
} from "../state/table-set-menu-bill.js";
import {
  type BillDiscountsView,
  discountFoot,
  discountsUnder,
  setMenuDiscountsUnder,
} from "./bill-discount-row.js";
import { quantityText, snapshotDescriptionFor } from "./dish-format.js";
import { rowQuantitiesText } from "./row-quantities.js";
import { quantityCell, quantitySizerStyles, rowQuantity } from "./row-text.js";
import { setMenuCourseName } from "./set-menu-presentation.js";

const dishQuantity = (dish: BillDish) => quantityText(dish.quantity, dish.unitName);
const money = (amount: BillDish["amount"] | string) => formatMoney(amount, currentLocale());
const savedIds = (dishes: readonly BillDish[]) =>
  dishes.flatMap(({ lineIds = [], extraIds = [] }) => [...lineIds, ...extraIds]);
const menuDishes = (menu: BillMenu) => menu.places.flatMap(({ dishes }) => dishes);
// The hidden measure keeps a menu's name, and its included and unfilled rows, in the names' column.
const emptyQuantity = html`<span class="quantity" aria-hidden="true"
  >${rowQuantity("", false)}</span
>`;

@customElement("till-set-menu-bill-view")
export class TillSetMenuBillView extends LitElement {
  static override styles = [
    baseStyles,
    quantitySizerStyles,
    css`
      :host {
        display: block;
        min-width: 0;
        --bill-quantity-track: calc(var(--wt-space-5) + var(--wt-space-1));
      }
      section[data-measured] {
        --bill-quantity-track: fit-content(40%);
      }
      section[data-measured] .row > .quantity {
        ${quantityCell}
      }
      .row {
        display: grid;
        grid-template-columns: var(--wt-space-4) var(--bill-quantity-track) minmax(0, 1fr) auto;
        padding-inline-end: var(--wt-space-4);
        align-items: center;
        min-height: calc(var(--wt-tap-min) + var(--wt-space-2));
        padding-block: var(--wt-space-1);
        font-size: var(--wt-text-control-font-size);
        border-bottom: 1px solid var(--wt-color-border);
        overflow-wrap: anywhere;
        background: var(--wt-color-surface);
      }
      .plate {
        padding-inline-start: calc(var(--wt-space-5) - var(--wt-space-1) / 2);
        background: var(--wt-color-bg);
      }
      .quantity {
        grid-column: 2;
        font-variant-numeric: tabular-nums;
        font-weight: var(--wt-font-weight-bold);
      }
      .name {
        grid-column: 3;
        min-width: 0;
      }
      .row .name,
      .amount {
        font-size: calc((var(--wt-text-control-font-size) + var(--wt-font-size-md)) / 2);
      }
      .row:not(.free) .name {
        font-weight: var(--wt-font-weight-medium);
      }
      .row.heading .name,
      .row.heading .amount {
        font-weight: var(--wt-font-weight-bold);
      }
      .more,
      .free,
      .notice {
        color: var(--wt-color-text-muted);
      }
      .more {
        display: block;
        font-weight: var(--wt-font-weight-normal);
        font-size: calc((var(--wt-font-size-sm) + var(--wt-font-size-md)) / 2);
      }
      .amount {
        grid-column: 4;
        margin-inline-start: var(--wt-space-2);
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      .notice {
        display: flex;
        align-items: flex-start;
        gap: var(--wt-space-2);
        margin: var(--wt-space-2) var(--wt-space-3);
        padding: calc((var(--wt-space-2) + var(--wt-space-3)) / 2) var(--wt-space-3);
        background: var(--wt-color-surface);
        font-size: var(--wt-font-size-md);
        line-height: 1.5;
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
      }
      .notice wt-icon {
        flex: none;
        color: inherit;
      }
    `,
  ];

  @property({ attribute: false }) bill?: TableSetMenuBill;
  @property({ attribute: false }) courseNames: Readonly<Record<string, string>> = {};
  /** The bill's pending discounts: a set menu's and its dishes' under it, a dish's outside a set
   * menu under that dish, the rest below the dishes. */
  @property({ attribute: false }) discounts: BillDiscountsView | null = null;

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  #dish(dish: BillDish, included = false) {
    const more = [
      ...dish.options,
      ...(dish.unsent ? [t("set_menu.unsent")] : []),
      ...(dish.cancelled ? [t("table.cancelled_charged")] : []),
    ];
    const amount = money(dish.amount);
    const own = !included
      ? discountsUnder(this.discounts, savedIds([dish]), false, dish.extraIds)
      : nothing;
    return html`<div class=${!included ? "row" : "row plate"} data-bill-dish>
        ${
          included
            ? emptyQuantity
            : html`<span class="quantity"
                >${rowQuantity(dishQuantity(dish), dish.unitName !== undefined)}</span
              >`
        }
        <span class="name"
          >${dish.name}${more.length === 0 ? nothing : html`<span class="more">${more.join(" · ")}</span>`}</span
        >
        ${
          !included || Number(dish.amount) !== 0
            ? html`<span class="amount">${!included ? amount : "+" + amount}</span>`
            : nothing
        }
      </div>
      ${own}`;
  }

  #menu(menu: BillMenu) {
    const heading = html`<span class="name">${menu.name}</span>
      <span class="amount">${money(menu.amount)}</span>`;
    const places = menu.places.map(({ term, dishes }) => {
      const course = setMenuCourseName(term.courseIds, this.courseNames);
      return html`${dishes.map((dish) => this.#dish(dish, true))}
      ${Array.from(
        { length: Math.max(0, term.count - dishes.length) },
        () => html`
          <div class="row plate free">
            ${emptyQuantity}
            <span class="name"
              >${course}<span class="more">${t("set_menu.still_to_order")}</span></span
            >
          </div>
        `,
      )}`;
    });
    return html`<section data-bill-menu>
      <div class="row heading">${emptyQuantity}${heading}</div>
      ${places}
    </section>`;
  }

  override render() {
    const bill = this.bill;
    if (bill === undefined) return nothing;
    const menus = [...billMenusByKind(bill.menus).values()].flatMap(namedBillMenus);
    const measured = bill.other.some(
      ({ unitName }) => unitName !== undefined && snapshotDescriptionFor(unitName, "") !== "",
    );
    const quantities = measured ? rowQuantitiesText(bill.other.map(dishQuantity)) : undefined;
    return html`<section
      aria-label=${t("set_menu.view_bill")}
      ?data-measured=${measured}
      style=${styleMap({ "--row-quantities": quantities })}
    >
      ${bill.exact ? nothing : html`<p class="notice" data-not-cheapest><wt-icon name="info" size="lg" aria-hidden="true"></wt-icon>${t("set_menu.bill_not_cheapest")}</p>`}
      ${repeat(
        menus,
        ({ menu }) => menu.key,
        ({ menu, name }) => {
          const dishes = savedIds(menuDishes(menu));
          return html`${this.#menu(menu)}${setMenuDiscountsUnder(this.discounts, menu.key, name)}${discountsUnder(this.discounts, dishes, false, dishes)}`;
        },
      )}
      ${bill.other.map((dish) => this.#dish(dish))}
      ${
        this.discounts === null
          ? nothing
          : discountFoot(
              this.discounts,
              bill.menus.map(({ key }) => key),
              new Set(savedIds([...bill.menus.flatMap(menuDishes), ...bill.other])),
            )
      }
    </section>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-set-menu-bill-view": TillSetMenuBillView;
  }
}
