import { html, nothing, type TemplateResult } from "lit";
import { keyed } from "lit/directives/keyed.js";
import { compareDecimal, decimal, type BillSetMenuState } from "@waitron/shared";
import type { PartyBill } from "../api/floor-api.js";
import { t } from "../i18n/t.js";
import {
  EMPTY_MENU_FILTERS,
  memoVisibleProducts,
  shownMenu,
  type MenuFilters,
} from "../menu-filter.js";
import { lastOrdersClosed, menusOffered } from "../state/ended-menus.js";
import { LastOrdersRead } from "../state/last-orders-read.js";
import { memoNewOrderByProduct, newOrderItems } from "../state/new-order-count.js";
import { newOrderRise } from "../state/table-set-menu-bill.js";
import type { WorkingOrderStore } from "../state/working-order.js";
import "../widgets/diet-filter.js";
import "../widgets/menu-browser.js";
import type { MenuPick } from "../widgets/menu-browser.js";
import { menuSwitcher } from "../widgets/menu-switcher.js";
import { servicePeriod, zoneClosed } from "../widgets/service-period.js";
import { menuSheetFoot, menuSheetNotices, tableMenuSheet } from "./table-menu-sheet.js";
import { paidTableFoot } from "./table-order-foot-options.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import type { TableOrderDraftDishes } from "./till-table-order-draft-dishes.js";
import type { TableOrderSetMenuDisplay } from "./till-table-order-set-menu-display.js";

interface MenuPaneOptions {
  draftStore(): WorkingOrderStore | null;
  shownBill(): PartyBill | undefined;
  setMenus(): BillSetMenuState | undefined;
  setMenu(): Pick<TableOrderSetMenuDisplay, "courseNames" | "risePriced" | "quotedBill">;
  draftDishes(): Pick<TableOrderDraftDishes, "undoBar" | "lastAdded">;
  notices(): TemplateResult | typeof nothing;
  isWeighing(): boolean;
  readOrderSheetInsets(): TillTableOrderScreen["orderSheetInsets"];
  openNextRound(billId: string | undefined, pick: MenuPick): void;
  requestOrder(): void;
  money(amount: string): string;
}

export class TableOrderMenuPane {
  readonly #lastOrders: LastOrdersRead;

  constructor(
    private readonly screen: TillTableOrderScreen,
    private readonly options: MenuPaneOptions,
  ) {
    this.#lastOrders = new LastOrdersRead(screen, () => ({
      api: screen.api,
      zoneId: screen.zoneId,
      billId: screen.orderId,
      store: options.draftStore(),
      closed: lastOrdersClosed(screen.service, screen.menus),
    }));
  }

  /** A filtered grid must leave the saved order's names visible. */
  readonly #browserProducts = memoVisibleProducts();
  readonly #searchProducts = memoVisibleProducts();
  readonly #unfilteredProducts = memoVisibleProducts();
  readonly #unfilteredSearchProducts = memoVisibleProducts();
  readonly #inOrder = memoNewOrderByProduct();

  render(draft: WorkingOrderStore, onOrder: boolean): TemplateResult {
    const { screen, options } = this;
    const separate = !screen.wide;
    return tableMenuSheet({
      wide: !separate,
      hidden: onOrder,
      embedded: screen.embedded,
      header: separate
        ? html`${onOrder ? nothing : menuSheetNotices(options.notices())}
            <div class="menu-sheet-service">${zoneClosed(screen.service, screen.zoneName)}</div>`
        : this.#servicePeriod(),
      body: this.#gridBody(draft),
      footer: separate
        ? html`${onOrder ? nothing : options.draftDishes().undoBar("menu")}
          ${options.draftDishes().lastAdded(draft)} ${this.#menuFoot(draft)}`
        : nothing,
      footerHidden: options.isWeighing(),
    });
  }

  #menuBrowser(store: WorkingOrderStore): TemplateResult {
    const { screen, options } = this;
    const menu = screen.menuSelectionRequired
      ? screen.menus.find((menu) => menu.id === screen.selectedMenuId && menu.orderable)
      : shownMenu(screen.menus, screen.selectedMenuId);
    const hasMenuBox = screen.menus.some((each) => each.orderable);
    const paid =
      screen.wide && screen.orderingAllowed && options.shownBill()?.status === "settled"
        ? paidTableFoot(screen, store)
        : undefined;
    const next = paid && screen.nextRoundMenu?.(paid.emptyBillId);
    const copies = next?.copies ?? screen.setMenuCopies;
    if (menu === undefined && copies.length === 0 && !hasMenuBox) return html``;
    return html`<till-menu-browser
      .hasMenuBox=${hasMenuBox}
      .locked=${store.sending || !screen.orderingAllowed || (paid === undefined ? store.editsLocked : screen.newBillBusy)}
      .openRoundFor=${paid === undefined ? undefined : (pick: MenuPick) => options.openNextRound(paid.emptyBillId, pick)}
      .menu=${menu}
      .setMenuBill=${next === undefined ? options.setMenus() : next.state}
      .setMenuCopies=${copies}
      .ownSetMenuOffer=${next?.ownOffer ?? screen.ownSetMenuOffer}
      .setMenuCourses=${options.setMenu().courseNames}
      .filters=${screen.selectedFilters}
      .products=${this.#browserProducts(screen.products, menu?.id ?? "", screen.selectedFilters)}
      .unfilteredProducts=${this.#unfilteredProducts(screen.products, menu?.id ?? "", EMPTY_MENU_FILTERS)}
      .menus=${screen.menus}
      .servedProducts=${this.#searchProducts(
        screen.products.filter((product) =>
          screen.menus.some((menu) => menu.id === product.menuId && menu.orderable),
        ),
        "",
        screen.selectedFilters,
      )}
      .unfilteredServedProducts=${this.#unfilteredSearchProducts(
        screen.products.filter((product) =>
          screen.menus.some((menu) => menu.id === product.menuId && menu.orderable),
        ),
        "",
        EMPTY_MENU_FILTERS,
      )}
      .store=${store}
      .inOrder=${this.#inOrder(store.lines)}
      .lastOrders=${this.#lastOrders.state}
      .readOrderSheetInsets=${options.readOrderSheetInsets}
      weighs
    >
      ${hasMenuBox ? menuSwitcher(screen.menus, menu?.id ?? "", screen.service, true) : nothing}
      ${
        menu === undefined
          ? nothing
          : html`<till-diet-filter
              slot="filters"
              .selected=${screen.selectedFilters}
              @menu-filters-selected=${(event: CustomEvent<{ filters: MenuFilters }>) => {
                screen.selectedFilters = event.detail.filters;
              }}
            ></till-diet-filter>`
      }
    </till-menu-browser>`;
  }

  #menuFoot(store: WorkingOrderStore): TemplateResult {
    const setMenu = this.options.setMenu();
    const rise = setMenu.risePriced ? newOrderRise(store.lines, setMenu.quotedBill) : decimal("0");
    const amount = compareDecimal(rise, decimal("0")) > 0 ? this.options.money(rise) : null;
    return menuSheetFoot(newOrderItems(store.lines), amount, this.options.requestOrder);
  }

  #servicePeriod() {
    const { screen } = this;
    const receipt =
      screen.receiptEquipment !== undefined
        ? screen.receiptEquipment
        : screen.deviceEquipment?.roles.find((role) => role.role === "receipt")?.resolved;
    return servicePeriod(screen.service, screen.departmentName, screen.zoneName, receipt);
  }

  #gridBody(draft: WorkingOrderStore): TemplateResult | typeof nothing {
    const { screen } = this;
    if (screen.service === null) return nothing;
    if (menusOffered(screen.service, screen.menus))
      return html`${keyed(screen.orderId, this.#menuBrowser(draft))}`;
    return html`${menuSwitcher(screen.menus, "", screen.service, false)}
    ${screen.service.open ? html`<p role="status" data-last-orders-ended>${t("menu.last_orders_ended")}</p>` : nothing}
    ${screen.service.open && screen.setMenuCopies.length > 0 ? keyed(screen.orderId, this.#menuBrowser(draft)) : nothing}`;
  }
}
