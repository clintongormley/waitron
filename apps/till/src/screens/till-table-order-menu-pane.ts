import { menuGrid } from "@waitron/ui";
import { customItemTile } from "../widgets/menu-tiles.js";
import { CustomItemEntry, type TableEntry } from "./custom-item-entry.js";
import { html, nothing, type TemplateResult } from "lit";
import { keyed } from "lit/directives/keyed.js";
import { compareDecimal, decimal, type BillSetMenuState } from "@waitron/shared";
import type { PartyBill } from "../api/floor-api.js";
import { billNumberLabel, shownBills } from "../state/bill-state.js";
import { lastOrdersClosed, menusOffered } from "../state/ended-menus.js";
import { LastOrdersRead } from "../state/last-orders-read.js";
import { newOrderItems } from "../state/new-order-count.js";
import { newOrderRise } from "../state/table-set-menu-bill.js";
import type { WorkingOrderStore } from "../state/working-order.js";
import type { MenuPick } from "../widgets/menu-browser.js";
import { roomBack } from "./till-table-order-top-bar.js";
import { menuSwitcher } from "../widgets/menu-switcher.js";
import { OrderMenuBrowser } from "../widgets/order-menu-browser.js";
import { menuReason, servicePeriod, zoneClosed } from "../widgets/service-period.js";
import {
  heldAsMenuSlides,
  menuSheetFoot,
  menuSheetNotices,
  tableMenuSheet,
} from "./table-menu-sheet.js";
import { paidTableFoot } from "./table-order-foot-options.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import type { TableOrderDraftDishes } from "./till-table-order-draft-dishes.js";
import type { TableOrderSetMenuDisplay } from "./till-table-order-set-menu-display.js";

export const tableEntryProperty = {
  attribute: false,
  hasChanged: (next?: TableEntry, previous?: TableEntry) =>
    next?.asks !== previous?.asks || next?.rates !== previous?.rates,
};

interface MenuPaneOptions {
  draftStore(): WorkingOrderStore | null;
  shownBill(): PartyBill | undefined;
  setMenus(): BillSetMenuState | undefined;
  setMenu(): Pick<TableOrderSetMenuDisplay, "courseNames" | "risePriced" | "quotedBill">;
  draftDishes(): Pick<TableOrderDraftDishes, "undoBar" | "lastAdded">;
  notices(): TemplateResult | typeof nothing;

  openNextRound(billId: string | undefined, pick: MenuPick): void;
  requestOrder(): void;
  money(amount: string): string;
}

export class TableOrderMenuPane {
  readonly entry: CustomItemEntry;
  readonly #lastOrders: LastOrdersRead;

  constructor(
    private readonly screen: TillTableOrderScreen,
    private readonly options: MenuPaneOptions,
  ) {
    this.entry = new CustomItemEntry(screen, {
      store: () => options.draftStore()!,
      stations: () => screen.stations,
      takeaway: () => screen.dining === "takeaway",
      rates: () => screen.customEntry!.rates,
      asks: () => screen.customEntry!.asks,
      enabled: () => screen.orderingAllowed && !!screen.customEntry,
      table: () => screen.customEntry,
    });
    this.#lastOrders = new LastOrdersRead(screen, () => ({
      api: screen.api,
      zoneId: screen.zoneId,
      billId: screen.orderId,
      store: options.draftStore(),
      closed: lastOrdersClosed(screen.service, screen.menus),
    }));
  }

  readonly #browser = new OrderMenuBrowser();

  render(draft: WorkingOrderStore, onOrder: boolean): TemplateResult {
    const { screen, options } = this;
    const separate = !screen.wide;
    const offered = menusOffered(screen.service, screen.menus);
    return tableMenuSheet({
      wide: !separate,
      hidden: onOrder,
      embedded: screen.embedded,
      header: separate
        ? html`${heldAsMenuSlides(onOrder ? nothing : menuSheetNotices(options.notices()))}
            <div class="menu-sheet-service">
              ${offered ? zoneClosed(screen.service, screen.zoneName) : nothing}
            </div>`
        : this.#servicePeriod(offered),
      body: this.#gridBody(draft),
      footer: separate
        ? html`${onOrder ? nothing : options.draftDishes().undoBar("menu")}
          ${options.draftDishes().lastAdded(draft)} ${this.#menuFoot(draft)}`
        : nothing,
      footerHidden: screen.weigher !== null,
    });
  }

  #menuBrowser(store: WorkingOrderStore, back?: ReturnType<typeof roomBack>): TemplateResult {
    const { screen, options } = this;
    const hasMenuBox = screen.menus.some((each) => each.orderable);
    const paid =
      screen.wide && screen.orderingAllowed && options.shownBill()?.status === "settled"
        ? paidTableFoot(screen, store)
        : undefined;
    const next = paid && screen.nextRoundMenu?.(paid.emptyBillId);
    const copies = next?.copies ?? screen.setMenuCopies;
    if (!hasMenuBox && copies.length === 0) return html``;
    return this.#browser.render({
      back,
      hasMenuBox,
      customItem: hasMenuBox && screen.orderingAllowed && !!screen.customEntry,
      menus: screen.menus,
      service: screen.service,
      selectedMenuId: screen.selectedMenuId,
      menuSelectionRequired: screen.menuSelectionRequired,
      products: screen.products,
      filters: screen.selectedFilters,
      selectFilters: (filters) => {
        screen.selectedFilters = filters;
      },
      setMenuBill: next === undefined ? options.setMenus() : next.state,
      setMenuCopies: copies,
      ownSetMenuOffer: next?.ownOffer ?? screen.ownSetMenuOffer,
      setMenuCourses: options.setMenu().courseNames,
      store,
      locked:
        store.sending ||
        !screen.orderingAllowed ||
        (paid === undefined ? store.editsLocked : screen.newBillBusy),
      openRoundFor:
        paid === undefined ? undefined : (pick) => options.openNextRound(paid.emptyBillId, pick),
      weighs: true,
      weighMessage: screen.wide ? nothing : screen.footRefusals,
      lastOrders: this.#lastOrders.state,
      readOrderSheetInsets: screen.readOrderSheetInsets,
      countWords: "unsent",
      mergeUnitDishes: false,
      wrapDishNames: false,
    });
  }

  #menuFoot(store: WorkingOrderStore): TemplateResult {
    const setMenu = this.options.setMenu();
    const rise = setMenu.risePriced ? newOrderRise(store.lines, setMenu.quotedBill) : decimal("0");
    const amount = compareDecimal(rise, decimal("0")) > 0 ? this.options.money(rise) : null;
    const bill = this.options.shownBill();
    const name =
      shownBills(this.screen.bills).length < 2 || bill === undefined
        ? undefined
        : (bill.billName ?? billNumberLabel(bill));
    return menuSheetFoot(
      newOrderItems(store.lines),
      amount,
      this.options.requestOrder,
      name,
      this.screen.weigher !== null ? nothing : this.screen.footRefusals,
    );
  }

  #servicePeriod(offered: boolean) {
    const { screen } = this;
    const receipt =
      screen.receiptEquipment !== undefined
        ? screen.receiptEquipment
        : screen.deviceEquipment?.roles.find((role) => role.role === "receipt")?.resolved;
    return servicePeriod(
      screen.service,
      screen.departmentName,
      screen.zoneName,
      receipt,
      offered,
      screen.canPrintReceipt,
    );
  }

  #gridBody(draft: WorkingOrderStore): TemplateResult | typeof nothing {
    const { screen } = this;
    if (screen.service === null) return nothing;
    const back =
      !screen.wide && !screen.lines.length && !draft.lineCount ? roomBack(screen) : undefined;
    if (menusOffered(screen.service, screen.menus))
      return html`${keyed(screen.orderId, this.#menuBrowser(draft, back))}`;
    return html`${menuSwitcher(screen.menus, "", screen.service, false, back)}
    ${menuReason(screen.service, screen.departmentName, screen.zoneName, screen.menuEditor, screen.continueOrder)}
    ${screen.service.open && screen.service.zoneOpen && screen.orderingAllowed && screen.customEntry ? menuGrid(customItemTile(screen, draft.sending || draft.editsLocked)) : nothing}
    ${screen.service.open && screen.setMenuCopies.length > 0 ? keyed(screen.orderId, this.#menuBrowser(draft)) : nothing}`;
  }
}
