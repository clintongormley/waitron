import { mainMenuOffers } from "@waitron/menu/src/placement-offer.js";
import type { MenuState, MenuUnavailable } from "../api/client.js";
import type { TillMenuOffer, TillProduct, TillZoneMenu, ZoneOffers } from "../api/menu-api.js";
import { menuOfferToTillProduct } from "../api/menu-api.js";
import { endedPeriodOf, type EndedPeriod } from "./late-send.js";
import type { LastOrders } from "./last-orders.js";
import { type BlockReason, lineBlock, withUnavailable } from "./menu-refresh.js";
import {
  lookupSetMenuLine,
  orderingCopies,
  ownSetMenuOffer,
  type OrderingCopy,
  type OwnSetMenuOffers,
  type SetMenuOfferLookup,
} from "./set-menus.js";
import type { OrderLine } from "./working-order.js";

/** Whether menu membership, versions, selection eligibility or ended periods differ from the loaded
 * snapshot. */
export function menusMoved(loaded: readonly TillZoneMenu[], polled: MenuState["menus"]): boolean {
  return (
    loaded.length !== polled.length ||
    polled.some((menu) => {
      const own = loaded.find((entry) => entry.id === menu.menuId);
      return (
        own?.versionId !== menu.versionId ||
        own.orderable !== menu.orderable ||
        own.endedPeriodName !== menu.endedPeriodName ||
        own.pricingMenuId !== menu.pricingMenuId
      );
    })
  );
}

type PriceMenu = Pick<
  TillZoneMenu,
  "id" | "orderable" | "isDefault" | "audience" | "endedPeriodName" | "pricingMenuId"
>;

export function pricingMenu(menus: readonly PriceMenu[], source?: PriceMenu) {
  if (source?.pricingMenuId || source?.endedPeriodName != null) return source.pricingMenuId;
  const running = menus.filter((row) => row.orderable && row.endedPeriodName === null);
  return (
    running.find((row) => row.pricingMenuId)?.pricingMenuId ??
    running.find((row) => row.isDefault && row.audience === "customer")?.id
  );
}

function sameInputs(last: readonly unknown[], next: readonly unknown[]): boolean {
  return last.every((input, place) => input === next[place]);
}

/** The offers a zone sells now: as loaded, or with the latest poll's unavailable set applied. */
export class ZoneOfferIndex {
  #mainByMenu = new Map<string, string | undefined>();
  #resolve = mainMenuOffers<TillMenuOffer>([]);

  basketOffer(line: OrderLine) {
    const offer = this.byId.get(line.product.menuItemId ?? "");
    if (!offer || line.workingOrderLineId !== undefined || line.setMenuId !== undefined)
      return offer;
    return this.#resolve(
      this.#mainByMenu.get(offer.menuId) ?? null,
      offer,
      line.product.variantId ?? null,
    );
  }

  #loaded: TillMenuOffer[] = [];
  #loadedSetMenus: NonNullable<ZoneOffers["setMenus"]> = [];
  #sellingVersions = new Set<string>();
  setMenus: NonNullable<ZoneOffers["setMenus"]> = [];
  /** The set last applied, as a sorted key, so an unchanged poll answer rebuilds nothing. */
  #unavailableKey: string | null = null;
  /** The offers with the latest unavailable set applied, kept rather than rebuilt at each read. */
  live: TillMenuOffer[] = [];
  byId = new Map<string, TillMenuOffer>();
  versions = new Map<string, string>();
  readonly menuOfVersion = new Map<string, string>();
  selectable = new Set<string>();
  /** Each menu whose period ended earlier today, to that period's name. */
  ended = new Map<string, string>();
  /** False after a load that failed, when there is nothing to judge a line against. */
  loaded = false;
  liveFields: string | undefined;

  /** Whether a menu version or the menu pricing its dishes changed. */
  load(
    zoneOffers: Pick<ZoneOffers, "offers" | "menus" | "liveFields" | "setMenus">,
    loaded = true,
  ): boolean {
    const previous = this.#mainByMenu;
    const versions = this.versions;
    this.selectMenus(zoneOffers.menus);
    this.#loaded = zoneOffers.offers;
    this.#loadedSetMenus = zoneOffers.setMenus ?? [];
    this.setMenus = this.#loadedSetMenus;
    this.#unavailableKey = null;
    this.#setLive(zoneOffers.offers);
    this.versions = new Map(zoneOffers.menus.map((menu) => [menu.id, menu.versionId]));
    for (const menu of zoneOffers.menus) this.menuOfVersion.set(menu.versionId, menu.id);
    this.liveFields = zoneOffers.liveFields;
    this.loaded = loaded;
    return (
      versions.size !== this.versions.size ||
      zoneOffers.menus.some(
        ({ id, versionId }) =>
          versions.get(id) !== versionId || previous.get(id) !== this.#mainByMenu.get(id),
      )
    );
  }

  /** Whether the set differs from the one last applied; only then is it applied. */
  selectMenus(menus: TillZoneMenu[]) {
    this.#mainByMenu = new Map(menus.map((menu) => [menu.id, pricingMenu(menus, menu)]));
    this.selectable = new Set(menus.filter((menu) => menu.orderable).map((menu) => menu.id));
    this.ended = new Map(
      menus.flatMap((menu) =>
        menu.endedPeriodName === null ? [] : [[menu.id, menu.endedPeriodName] as const],
      ),
    );
    this.#sellingVersions = new Set(
      menus.filter((menu) => menu.orderable).map((menu) => menu.versionId),
    );
  }

  setUnavailable(unavailable: MenuUnavailable): boolean {
    const key = JSON.stringify([
      [...unavailable.products].sort(),
      [...unavailable.optionLabels].sort(),
    ]);
    if (key === this.#unavailableKey) return false;
    this.#unavailableKey = key;
    this.#setLive(withUnavailable(this.#loaded, unavailable));
    this.setMenus = this.#loadedSetMenus.map((copy) => ({
      ...copy,
      offers: withUnavailable(copy.offers, unavailable),
    }));
    return true;
  }

  #setLive(live: TillMenuOffer[]): void {
    this.live = live;
    this.#resolve = mainMenuOffers(live);
    this.byId = new Map(live.map((offer) => [offer.id, offer]));
  }

  products(): TillProduct[] {
    return this.live.map((offer) => menuOfferToTillProduct(offer, this.versions.get(offer.menuId)));
  }

  #ordering?: { inputs: readonly unknown[]; copies: readonly OrderingCopy[] };
  /** Kept apart from {@link #ordering}, so a lookup for another bill does not hand the menu
   * browser a new array. */
  #lookupCopies?: { inputs: readonly unknown[]; byMenu: ReadonlyMap<string, OrderingCopy> };

  #orderingInputs(bill: Parameters<typeof orderingCopies>[0]): readonly unknown[] {
    return [bill?.setMenus, bill?.setMenuCopies, this.setMenus, this.#sellingVersions];
  }

  /** The same array while its inputs are unchanged: the menu browser re-indexes its menu, and
   * re-judges every set menu against the filter, whenever it is handed a new one. */
  ordering(bill: Parameters<typeof orderingCopies>[0]): readonly OrderingCopy[] {
    const inputs = this.#orderingInputs(bill);
    const last = this.#ordering;
    if (last !== undefined && sameInputs(last.inputs, inputs)) return last.copies;
    const copies = orderingCopies(bill, this.setMenus, this.#sellingVersions);
    this.#ordering = { inputs, copies };
    return copies;
  }

  /** The bill's ordering copies by set menu, rebuilt only when asked with other inputs than the
   * last call's: the till asks for a lookup for each line it judges. */
  #copiesByMenu(bill: Parameters<typeof orderingCopies>[0]): ReadonlyMap<string, OrderingCopy> {
    const inputs = this.#orderingInputs(bill);
    const last = this.#lookupCopies;
    if (last !== undefined && sameInputs(last.inputs, inputs)) return last.byMenu;
    const copies = orderingCopies(bill, this.setMenus, this.#sellingVersions);
    const byMenu = new Map(copies.map((row) => [row.copy.menuId, row]));
    this.#lookupCopies = { inputs, byMenu };
    return byMenu;
  }

  setMenuLookup(bill?: Parameters<typeof orderingCopies>[0]): SetMenuOfferLookup {
    const copies = this.#copiesByMenu(bill);
    return (line) => {
      const { setMenuId, menuItemId, menuVersionId } = line;
      if (setMenuId === undefined) return undefined;
      const recorded = Object.hasOwn(bill?.setMenus?.recorded ?? {}, setMenuId);
      const held =
        menuVersionId === null || recorded
          ? undefined
          : this.setMenus.find(
              (copy) => copy.menuId === setMenuId && copy.versionIds.includes(menuVersionId),
            );
      const selected =
        held !== undefined && menuVersionId !== null
          ? { copy: held, versionId: menuVersionId }
          : copies.get(setMenuId);
      // Bill reads apply availability to recorded copies, including dishes absent from the zone.
      const offer = selected?.copy.offers.find((dish) => dish.id === menuItemId);
      if (selected === undefined || offer === undefined) return undefined;
      const sold = { offer, versionId: selected.versionId };
      return { ...sold, own: ownSetMenuOffer(line, sold, bill, this) };
    };
  }

  /** For the declarations a line shows, whether or not it can still be sold. */
  ownSetMenuLookup(bill?: Parameters<typeof orderingCopies>[0]): OwnSetMenuOffers {
    const lookup = this.setMenuLookup(bill);
    return (line) => ownSetMenuOffer(line, lookup(line), bill, this);
  }

  /** Why each line cannot be sold as it stands. A line with no menu version is the server's to price
   * from the live version, so a missing offer marks only a line that came from a versioned one. */
  blocks(
    lines: readonly OrderLine[],
    setMenuOffer?: SetMenuOfferLookup,
  ): (BlockReason | undefined)[] {
    return lines.map((line) => {
      if (!this.loaded || line.workingOrderLineId !== undefined) return undefined;
      if (line.setMenuId !== undefined)
        return lineBlock(line, lookupSetMenuLine(line, setMenuOffer)?.offer)?.reason;
      const offer = this.basketOffer(line);
      if (offer === undefined && line.product.menuVersionId === undefined) return undefined;
      return (
        lineBlock(line, offer)?.reason ??
        (offer !== undefined && !this.selectable.has(offer.menuId) && !this.ended.has(offer.menuId)
          ? "period_ended"
          : undefined)
      );
    });
  }

  /** The ended period, or stopped station, each line is marked with; nothing while the offers
   * could not be read. */
  endedPeriods(lines: readonly OrderLine[], lastOrders?: LastOrders): (EndedPeriod | undefined)[] {
    return lines.map((line) => (this.loaded ? endedPeriodOf(line, this, lastOrders) : undefined));
  }
}

export function defaultZoneMenu(
  zone: Pick<ZoneOffers, "menus"> & Partial<Pick<ZoneOffers, "defaultMenuId">>,
) {
  return zone.defaultMenuId === undefined
    ? (zone.menus.find((menu) => menu.isDefault)?.id ?? null)
    : zone.defaultMenuId;
}
