import type { MenuState } from "../api/client.js";
import type { TillZoneMenu } from "../api/menu-api.js";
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

export class ClosedCounterOrder {
  #choice?: { id: string; zone: string; session: number; key: string };
  original?: TillZoneMenu[];

  constructor(
    private readonly host: {
      store(): { id: string };
      counterServiceZoneId(): string;
      operatorSession(): number;
      counterService(): MenuState["service"] | null;
      setSelectedMenuId(id: string): void;
    },
    private readonly shown: EndedMenuOffers,
    private readonly index: ZoneOfferIndex,
  ) {}

  get expired() {
    const c = this.#choice;
    return (
      !!c &&
      (c.id !== this.host.store().id ||
        c.zone !== this.host.counterServiceZoneId() ||
        c.session !== this.host.operatorSession())
    );
  }

  readonly start = () => {
    const service = this.host.counterService();
    const choice = service?.closedOrder;
    if (!choice || !service.zoneOpen || service.open) return;
    this.#choice = {
      id: this.host.store().id,
      zone: this.host.counterServiceZoneId(),
      session: this.host.operatorSession(),
      key: choice.occurrenceKey,
    };
    this.#apply(this.load(this.shown.menus, service));
    this.host.setSelectedMenuId(choice.mainMenuId);
  };

  load(menus: TillZoneMenu[], service: MenuState["service"] | null) {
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
            isDefault: menu.id === choice.mainMenuId,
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
