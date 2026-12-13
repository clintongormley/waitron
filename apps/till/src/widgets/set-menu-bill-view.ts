import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-disclosure.js";
import "@waitron/ui/src/components/wt-icon.js";
import { formatMoney, sumDecimals } from "@waitron/shared";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { currentLocale, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import type { BillDish, BillMenu, TableSetMenuBill } from "../state/table-set-menu-bill.js";
import {
  type BillDiscountsView,
  discountFoot,
  discountsUnder,
  setMenuDiscountsUnder,
} from "./bill-discount-row.js";
import { quantityText } from "./dish-format.js";
import "./notice-warning-icon.js";
import { quantityCell } from "./row-text.js";
import { setMenuCourseName } from "./set-menu-presentation.js";

const money = (amount: BillDish["amount"] | string) => formatMoney(amount, currentLocale());
const savedIds = (dishes: readonly BillDish[]) =>
  dishes.flatMap(({ lineIds = [], extraIds = [] }) => [...lineIds, ...extraIds]);
const menuDishes = (menu: BillMenu) => menu.places.flatMap(({ dishes }) => dishes);

@customElement("till-set-menu-bill-view")
export class TillSetMenuBillView extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      .row {
        display: grid;
        grid-template-columns:
          calc(var(--wt-space-6) + var(--wt-space-1)) calc(var(--wt-space-5) + var(--wt-space-1))
          minmax(0, 1fr) auto var(--wt-tap-min);
      }
      :host([review]) .row:not(.total) {
        grid-template-columns:
          var(--wt-space-4) calc(var(--wt-space-5) + var(--wt-space-1)) minmax(0, 1fr)
          auto;
        padding-inline-end: var(--wt-space-4);
      }
      .row,
      wt-disclosure::part(header) {
        align-items: center;
        min-height: calc(var(--wt-tap-min) + var(--wt-space-2));
        padding-block: var(--wt-space-1);
        font-size: var(--wt-text-control-font-size);
        border-bottom: 1px solid var(--wt-color-border);
        overflow-wrap: anywhere;
      }
      .row {
        background: var(--wt-color-surface);
      }
      wt-disclosure {
        --wt-disclosure-header-bg: var(--wt-color-surface);
      }
      wt-disclosure::part(section) {
        padding: 0;
      }
      wt-disclosure::part(header),
      wt-disclosure::part(body) {
        padding-inline: 0;
      }
      wt-disclosure::part(header) {
        grid-template-columns: minmax(0, 1fr) var(--wt-tap-min);
        grid-template-rows: auto;
        column-gap: 0;
      }
      wt-disclosure::part(chevron) {
        justify-self: center;
      }
      [slot="heading"] {
        display: grid;
        /* A course heading's side padding, so both start their words at one edge. */
        grid-template-columns: var(--wt-space-4) auto minmax(0, 1fr) auto;
        align-items: center;
      }
      [slot="heading"] > .quantity {
        ${quantityCell}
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
      div.row:not(.total) .name,
      .amount {
        font-size: calc((var(--wt-text-control-font-size) + var(--wt-font-size-md)) / 2);
      }
      div.row:not(.total, .free) .name {
        font-weight: var(--wt-font-weight-medium);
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
      .total {
        display: flex;
        justify-content: space-between;
        padding-inline: var(--wt-space-4);
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
      }
      .total .amount {
        font-size: inherit;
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
      .comp {
        padding-block: var(--wt-space-2);
        padding-inline: var(--wt-space-4) var(--wt-space-3);
      }
      :host(:not([review])) [data-set-menu-discount] {
        --till-discount-inset: var(--wt-space-4);
      }
    `,
  ];

  @property({ attribute: false }) bill?: TableSetMenuBill;
  @property({ attribute: false }) priceStatus?: "pending" | "unavailable";
  @property({ attribute: false }) courseNames: Readonly<Record<string, string>> = {};
  @property({ attribute: false }) compMenu?: (lineId: string, name: string) => void;
  @property({ type: Boolean }) busy = false;
  @property({ type: Boolean, reflect: true }) review = false;
  /** The bill's pending discounts: a set menu's and its dishes' under it, a dish's outside a set
   * menu under that dish, the rest above Total. */
  @property({ attribute: false }) discounts: BillDiscountsView | null = null;

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  #dish(dish: BillDish, course?: string) {
    const more = [
      ...(course === undefined || this.review ? [] : [course]),
      ...dish.options,
      ...(dish.unsent ? [t("set_menu.unsent")] : []),
      ...(dish.cancelled ? [t("table.cancelled_charged")] : []),
    ];
    const amount = money(dish.amount);
    const own =
      course === undefined
        ? discountsUnder(this.discounts, savedIds([dish]), false, dish.extraIds)
        : nothing;
    return html`<div class=${course === undefined ? "row" : "row plate"} data-bill-dish>
        ${course === undefined ? html`<span class="quantity">${quantityText(dish.quantity)}</span>` : nothing}
        <span class="name"
          >${dish.name}${more.length === 0 ? nothing : html`<span class="more">${more.join(" · ")}</span>`}</span
        >
        ${
          course === undefined || Number(dish.amount) !== 0
            ? html`<span class="amount">${course === undefined ? amount : "+" + amount}</span>`
            : nothing
        }
      </div>
      ${own}`;
  }

  #menu(menu: BillMenu, actionName: string) {
    const comp = t("comp.title");
    const heading = html`<span class="name">${menu.name}</span>
      <span class="amount">${money(menu.amount)}</span>`;
    const places = menu.places.map(({ term, dishes }) => {
      const course = setMenuCourseName(term.courseIds, this.courseNames);
      return html`${dishes.map((dish) => this.#dish(dish, course))}
      ${Array.from(
        { length: Math.max(0, term.count - dishes.length) },
        () => html`
          <div class="row plate free">
            <span class="name"
              >${course}<span class="more">${t("set_menu.still_to_order")}</span></span
            >
          </div>
        `,
      )}`;
    });
    if (this.review)
      return html`<section data-bill-menu>
        <div class="row"><span class="quantity">1</span>${heading}</div>
        ${places}
      </section>`;
    return html`<wt-disclosure data-bill-menu open>
      <span slot="heading">${heading}</span>
      ${places}
      ${
        menu.saved && this.compMenu !== undefined
          ? html`<div class="comp">
              <wt-button
                variant="secondary"
                size="sm"
                data-comp-menu
                aria-label=${comp + " · " + actionName}
                ?disabled=${this.busy}
                @click=${() => this.compMenu?.(menu.key, actionName)}
                >${comp}</wt-button
              >
            </div>`
          : nothing
      }
    </wt-disclosure>`;
  }

  override render() {
    if (this.priceStatus !== undefined)
      return html`<section aria-label=${t("set_menu.view_bill")}>
        <p class="notice" role="status">
          ${
            this.priceStatus === "unavailable"
              ? html`<wt-icon name="staff-notice-warning" size="lg" aria-hidden="true"></wt-icon>`
              : nothing
          }
          ${t(this.priceStatus === "pending" ? "set_menu.updating_prices" : "set_menu.prices_unavailable")}
        </p>
      </section>`;
    const bill = this.bill;
    if (bill === undefined) return nothing;
    const groups = new Map<string, BillMenu[]>();
    for (const menu of bill.menus) {
      const rows = groups.get(menu.kind) ?? [];
      rows.push(menu);
      groups.set(menu.kind, rows);
    }
    const named = (menus: readonly BillMenu[]) =>
      menus.map((menu, index) => ({
        menu,
        name: menus.length === 1 ? menu.name : menu.name + " " + (index + 1),
      }));
    const under = ({ menu, name }: { menu: BillMenu; name: string }) => {
      const dishes = savedIds(menuDishes(menu));
      return html`${setMenuDiscountsUnder(this.discounts, menu.key, name)}${discountsUnder(this.discounts, dishes, false, dishes)}`;
    };
    // A set menu keeps its own and its dishes' discounts outside it, as a folded type does its
    // menus', so they show while it is closed.
    const renderMenus = (menus: readonly BillMenu[], folded: boolean) =>
      repeat(
        named(menus),
        ({ menu }) => menu.key,
        (one) => html`${this.#menu(one.menu, one.name)}${folded ? nothing : under(one)}`,
      );
    const menus = repeat(
      groups,
      ([kind]) => kind,
      ([, rows]) =>
        this.review || bill.menus.length <= 6
          ? renderMenus(rows, false)
          : html` <wt-disclosure data-bill-menu-kind>
                <span slot="heading">
                  <span class="quantity">${rows.length}</span
                  ><span class="name">${rows[0]!.name}</span>
                  <span class="amount"
                    >${money(sumDecimals(rows.flatMap(({ amount, places }) => [amount, ...places.flatMap(({ dishes }) => dishes.map((dish) => dish.amount))])))}</span
                  >
                </span>
                ${renderMenus(rows, true)}
              </wt-disclosure>
              ${named(rows).map(under)}`,
    );
    return html`<section aria-label=${t("set_menu.view_bill")}>
      ${bill.exact ? nothing : html`<p class="notice" data-not-cheapest><wt-icon name="info" size="lg" aria-hidden="true"></wt-icon>${t("set_menu.bill_not_cheapest")}</p>`}
      ${menus} ${bill.other.map((dish) => this.#dish(dish))}
      ${
        this.discounts === null
          ? nothing
          : discountFoot(
              this.discounts,
              bill.menus.map(({ key }) => key),
              new Set(savedIds([...bill.menus.flatMap(menuDishes), ...bill.other])),
            )
      }
      ${
        this.review
          ? nothing
          : html`<div class="row total">
              <span class="name">${t("label.total")}</span
              ><span class="amount">${money(bill.total)}</span>
            </div>`
      }
    </section>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-set-menu-bill-view": TillSetMenuBillView;
  }
}
