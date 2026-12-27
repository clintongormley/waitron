import { html, nothing, type TemplateResult } from "lit";
import type { BillSetMenuState } from "@waitron/shared";
import type { MenuState } from "../api/client.js";
import type { TillProduct } from "../api/menu-api.js";
import {
  EMPTY_MENU_FILTERS,
  memoVisibleProducts,
  shownMenu,
  visibleProducts,
  type MenuFilters,
} from "../menu-filter.js";
import type { OrderSheetInsets } from "../screens/table-action-panel-placement.js";
import type { OfferedMenu } from "../state/ended-menus.js";
import type { LastOrders } from "../state/last-orders.js";
import { memoNewOrderByProduct } from "../state/new-order-count.js";
import type { OrderingCopy, OwnSetMenuOffers } from "../state/set-menus.js";
import type { WorkingOrderStore } from "../state/working-order.js";
import "./diet-filter.js";
import "./menu-browser.js";
import type { MenuPick } from "./menu-browser.js";
import { pricingProducts } from "./menu-index.js";
import { menuSwitcher } from "./menu-switcher.js";
import type { CountWords } from "./menu-tiles.js";

interface OrderMenuBrowserOptions {
  back?: Parameters<typeof menuSwitcher>[4];
  hasMenuBox: boolean;
  menus: readonly OfferedMenu[];
  service: MenuState["service"] | null;
  selectedMenuId: string;
  menuSelectionRequired: boolean;
  products: TillProduct[];
  filters: MenuFilters;
  selectFilters(filters: MenuFilters): void;
  setMenuBill: BillSetMenuState | undefined;
  setMenuCopies: readonly OrderingCopy[];
  ownSetMenuOffer: OwnSetMenuOffers | undefined;
  setMenuCourses: Readonly<Record<string, string>>;
  store: WorkingOrderStore;
  locked: boolean;
  openRoundFor?: (pick: MenuPick) => void;
  weighs: boolean;
  weighMessage: TemplateResult | typeof nothing;
  lastOrders: LastOrders | undefined;
  readOrderSheetInsets(): OrderSheetInsets;
  countWords: CountWords;
  customItem?: boolean;
  mergeUnitDishes: boolean;
  mergeableIds?: ReadonlySet<string>;
  wrapDishNames: boolean;
}

export class OrderMenuBrowser {
  readonly #browserProducts = memoVisibleProducts();
  readonly #unfilteredProducts = memoVisibleProducts();
  readonly #inOrder = memoNewOrderByProduct();

  render(options: OrderMenuBrowserOptions): TemplateResult {
    const { hasMenuBox, menus, selectedMenuId, products, filters, store } = options;
    const menu = !hasMenuBox
      ? undefined
      : options.menuSelectionRequired
        ? menus.find((menu) => menu.id === selectedMenuId && menu.orderable)
        : shownMenu(menus, selectedMenuId);
    const menuId = menu?.id ?? "";
    const served = products.filter((product) =>
      menus.some((menu) => menu.id === product.menuId && menu.orderable),
    );
    return html`<till-menu-browser
      order-menu
      .hasMenuBox=${hasMenuBox}
      .locked=${options.locked}
      .openRoundFor=${options.openRoundFor}
      .menu=${menu}
      .setMenuBill=${options.setMenuBill}
      .setMenuCopies=${options.setMenuCopies}
      .ownSetMenuOffer=${options.ownSetMenuOffer}
      .setMenuCourses=${options.setMenuCourses}
      .filters=${filters}
      .products=${this.#browserProducts(products, menuId, filters)}
      .unfilteredProducts=${this.#unfilteredProducts(products, menuId, EMPTY_MENU_FILTERS)}
      .menus=${menus}
      .pricingProducts=${pricingProducts(options)}
      .servedProducts=${visibleProducts(served, "", filters)}
      .unfilteredServedProducts=${visibleProducts(served, "", EMPTY_MENU_FILTERS)}
      .store=${store}
      .inOrder=${this.#inOrder(store.lines)}
      .lastOrders=${options.lastOrders}
      .readOrderSheetInsets=${options.readOrderSheetInsets}
      .weighMessage=${options.weighMessage}
      .weighs=${options.weighs}
      .countWords=${options.countWords}
      .customItem=${options.customItem ?? false}
      .mergeableIds=${options.mergeableIds}
      ?mergeUnitDishes=${options.mergeUnitDishes}
      ?wrap-dish-names=${options.wrapDishNames}
    >
      ${hasMenuBox ? menuSwitcher(menus, menuId, options.service, true, options.back) : nothing}
      ${
        menu === undefined
          ? nothing
          : html`<till-diet-filter
              slot="filters"
              .selected=${filters}
              @menu-filters-selected=${(event: CustomEvent<{ filters: MenuFilters }>) =>
                options.selectFilters(event.detail.filters)}
            ></till-diet-filter>`
      }
    </till-menu-browser>`;
  }
}
