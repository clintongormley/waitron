import type { MenuState } from "../api/client.js";
import type { TillZoneMenu, ZoneOffers } from "../api/menu-api.js";
import type { EndedMenuOffers } from "./ended-menus.js";
import type { ZoneOfferIndex } from "./zone-offer-index.js";

export function chosenWhileClosed(
  service: MenuState["service"] | null,
  menu: { id: string; closedOrderKey?: string },
): boolean {
  const choice = service?.closedOrder;
  return (
    !!choice &&
    !!service?.zoneOpen &&
    !service.open &&
    choice.occurrenceKey === menu.closedOrderKey &&
    choice.menuIds.includes(menu.id)
  );
}

export class ClosedOrder {
  #choice?: { scope: string; key: string };
  original?: TillZoneMenu[];

  constructor(
    private readonly host: import("./till-menu-offers.js").TillMenuOffersHost,
    private readonly table: boolean,
    private readonly shown: EndedMenuOffers,
    private readonly index: ZoneOfferIndex,
  ) {}

  get expired() {
    return !!this.#choice && this.#choice.scope !== this.#scope();
  }

  get selection() {
    if (!this.#choice || this.expired) return;
    const id = this.table ? this.host.tableSelectedMenuId() : this.host.selectedMenuId();
    return this.shown.menus.find((menu) => menu.id === id && menu.orderable)?.id;
  }

  get confirmation() {
    const zoneId = this.table ? this.host.tableZoneId() : this.host.counterServiceZoneId();
    return zoneId && this.#choice && !this.expired
      ? { closedOrder: { zoneId, occurrenceKey: this.#choice.key } }
      : {};
  }

  #scope() {
    const h = this.host;
    return JSON.stringify(
      this.table
        ? [h.operatorSession(), h.tableZoneId(), h.tableOfferRequest(), h.activeTabId()]
        : [h.operatorSession(), h.counterServiceZoneId(), h.store().id],
    );
  }

  carry() {
    const choice = this.confirmation.closedOrder;
    if (!choice) return;
    return () => {
      if (
        choice.zoneId === this.host.tableZoneId() &&
        choice.occurrenceKey === this.host.tableService()?.closedOrder?.occurrenceKey
      )
        this.start();
    };
  }

  readonly start = () => {
    const service = this.table ? this.host.tableService() : this.host.counterService();
    const choice = service?.closedOrder;
    if (!choice || !service.zoneOpen || service.open) return;
    this.#choice = { scope: this.#scope(), key: choice.occurrenceKey };
    this.#apply(this.#menus(this.shown.menus, service));
    const selected = choice.menuIds[0]!;
    if (this.table) this.host.setTableSelectedMenuId(selected);
    else this.host.setSelectedMenuId(selected);
  };

  load<T extends Pick<ZoneOffers, "menus" | "service">>(offers: T, loaded: boolean): T {
    return { ...offers, menus: this.#menus(offers.menus, loaded ? offers.service : null) };
  }

  #menus(menus: TillZoneMenu[], service: MenuState["service"] | null) {
    const choice = service?.closedOrder;
    if (
      this.expired ||
      !choice ||
      service.open ||
      !service.zoneOpen ||
      this.#choice?.key !== choice.occurrenceKey
    ) {
      this.#choice = undefined;
      this.original = undefined;
      return menus;
    }
    this.original = menus;
    return menus.map((menu) =>
      choice.menuIds.includes(menu.id)
        ? {
            ...menu,
            closedOrderKey: choice.occurrenceKey,
            orderable: true,
            pricingMenuId: choice.mainMenuId,
            isDefault: menu.id === choice.menuIds[0],
          }
        : menu,
    );
  }

  clear() {
    if (this.original) this.#apply(this.original);
    this.#choice = undefined;
    this.original = undefined;
  }

  #apply(menus: TillZoneMenu[]) {
    this.index.selectMenus(menus);
    this.shown.setMenus(menus);
  }
}
