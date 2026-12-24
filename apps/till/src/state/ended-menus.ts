import { chosenWhileClosed } from "./closed-order.js";
import type { MenuState } from "../api/client.js";
import type { TillProduct, TillZoneMenu } from "../api/menu-api.js";
import { answerReleases, heldAtEnd, type HeldMenu } from "./held-menu.js";
import type { LastOrders } from "./last-orders.js";

/** A zone's menu as offered to one order: an ended menu still offered carries `until`, the instant
 * its last dish stops; it and every other ended menu the order's last orders return carry their
 * period's name and their dishes already stopped, which only search shows; a menu held since its
 * period ended carries that period's name as `held` and `periodName`. */
export type OfferedMenu = TillZoneMenu & {
  readonly closedOrderKey?: string;
  readonly until?: string;
  readonly periodName?: string;
  readonly stopped?: readonly TillProduct[];
  readonly held?: string;
};

interface Offered {
  /** Each ended menu still offered, to its `until` and period's name. */
  menus: ReadonlyMap<string, { until: string; periodName: string }>;
  /** Each other ended menu the last orders return, to its period's name: search alone shows its
   * stopped dishes. */
  searched: ReadonlyMap<string, string>;
  /** The dishes of all those menus that have stopped. */
  stopped: ReadonlySet<string>;
}

/** Each ended menu the last orders return: offered while its `until` is still ahead of the box's
 * time now, else kept for search; and those menus' dishes already stopped. A menu the loaded menus
 * still sell as running is left out: the answer can arrive before the menus that end it, and the
 * order's menu is held only then. */
function offeredNow(lastOrders: LastOrders | undefined, loaded: readonly TillZoneMenu[]): Offered {
  const menus = new Map<string, { until: string; periodName: string }>();
  const searched = new Map<string, string>();
  const stopped = new Set<string>();
  if (lastOrders === undefined) return { menus, searched, stopped };
  const at = lastOrders.boxNow();
  const running = new Set(loaded.filter((menu) => menu.orderable).map((menu) => menu.id));
  for (const { menuId, periodName, ended, until } of lastOrders.answer.menus) {
    if (!ended || running.has(menuId)) continue;
    if (until !== null && Date.parse(until) > at) menus.set(menuId, { until, periodName });
    else searched.set(menuId, periodName);
  }
  for (const { menuId, menuItemId } of lastOrders.answer.dishes)
    if (
      (menus.has(menuId) || searched.has(menuId)) &&
      lastOrders.dishState(menuItemId, at) === "stopped"
    )
      stopped.add(menuItemId);
  return { menus, searched, stopped };
}

/**
 * One side's menus and grid as loaded, and as shown to its order: each ended menu its last orders
 * return with `until` still ahead is orderable, holding only the dishes not yet stopped; any other
 * ended menu they return stays unorderable, carrying its period's name and stopped dishes for
 * search. It shows again when the loaded menus or grid change, or when following the last orders
 * changes which ended menus or dishes are offered; otherwise the shown arrays stay the same, since
 * the menu browser re-indexes whenever it is handed new ones.
 */
export class EndedMenuOffers {
  menus: TillZoneMenu[] = [];
  products: TillProduct[] = [];
  #lastOrders?: LastOrders;
  #held?: HeldMenu;
  #key = "";
  #shown: OfferedMenu[] = [];

  constructor(
    private readonly showMenus: (menus: OfferedMenu[]) => void,
    private readonly showProducts: (products: TillProduct[]) => void,
  ) {}

  setMenus(menus: TillZoneMenu[]): void {
    this.menus = menus;
    this.#show(true, false);
  }

  setProducts(products: TillProduct[]): void {
    this.products = products;
    this.#show(false, true);
  }

  /** With `idle` (the order holds nothing), an answer that does not offer the held menu releases
   * it; says whether it did. */
  follow(lastOrders: LastOrders | undefined, idle = false): boolean {
    this.#lastOrders = lastOrders;
    if (idle && this.#held !== undefined && answerReleases(this.#held, lastOrders))
      return this.release();
    this.#show(false, false);
    return false;
  }

  /** The held menu's id, while one is held. */
  get heldMenuId(): string | undefined {
    return this.#held?.menuId;
  }

  /** Holds the menu shown when its period ends (see {@link heldAtEnd}), for the table open
   * `opening` if given; a menu already held stays. */
  holdAtEnd(
    before: MenuState["service"] | null | undefined,
    after: MenuState["service"],
    selectedId: string,
    lastOrders: LastOrders | undefined,
    opening?: number,
  ): void {
    if (this.#held !== undefined) return;
    const held = heldAtEnd(before, after, this.#shown, selectedId, lastOrders);
    if (held === undefined) return;
    this.#held = opening === undefined ? held : { ...held, opening };
    this.#show(true, true);
  }

  /** Releases a menu held for another table open than `opening`. */
  releaseUnless(opening: number): void {
    if (this.#held?.opening !== undefined && this.#held.opening !== opening) this.release();
  }

  /** Lets the order follow its new menus; says whether a menu was held. */
  release(): boolean {
    if (this.#held === undefined) return false;
    this.#held = undefined;
    this.#show(true, true);
    return true;
  }

  /** Whether the product comes from an ended menu still offered to the order, or held since its
   * period ended, or is a stopped dish search shows. */
  offersEnded(product: TillProduct): boolean {
    return this.#shown.some(
      (menu) =>
        pricesFrom(menu, product) &&
        (menu.until !== undefined || menu.held !== undefined || isStoppedOf(menu, product)),
    );
  }

  #show(menusLoaded: boolean, productsLoaded: boolean): void {
    const offered = offeredNow(this.#lastOrders, this.menus);
    const held = this.#held;
    const key = JSON.stringify([
      [...offered.menus],
      [...offered.searched],
      [...offered.stopped],
      held?.menuId,
    ]);
    const moved = key !== this.#key;
    this.#key = key;
    const ends = offered.menus.size + offered.searched.size > 0;
    if (moved || menusLoaded || (productsLoaded && ends)) {
      const stoppedOf = (menuId: string) =>
        this.products.filter(
          (product) => product.menuId === menuId && offered.stopped.has(product.menuItemId ?? ""),
        );
      this.#shown = this.menus.map((menu) => {
        const ended = offered.menus.get(menu.id);
        const periodName = offered.searched.get(menu.id);
        if (menu.id === held?.menuId)
          return {
            ...menu,
            ...ended,
            periodName: ended?.periodName ?? periodName ?? held.period,
            orderable: true,
            held: held.period,
          };
        if (periodName !== undefined) return { ...menu, periodName, stopped: stoppedOf(menu.id) };
        if (ended === undefined) return menu;
        return { ...menu, orderable: true, ...ended, stopped: stoppedOf(menu.id) };
      });
      this.showMenus(!ends && held === undefined ? this.menus : this.#shown);
    }
    if (moved || productsLoaded) {
      const grid = this.products.filter(
        (product) =>
          !offered.menus.has(product.menuId ?? "") ||
          product.menuId === held?.menuId ||
          !offered.stopped.has(product.menuItemId ?? ""),
      );
      this.showProducts(grid.length === this.products.length ? this.products : grid);
    }
  }
}

function isStoppedOf(menu: OfferedMenu, product: TillProduct): boolean {
  return menu.stopped?.some((dish) => dish.menuItemId === product.menuItemId) === true;
}

function pricesFrom(menu: OfferedMenu, product: TillProduct): boolean {
  return (
    menu.id === product.menuId ||
    (menu.pricingMenuId !== undefined && menu.pricingMenuId === product.menuId)
  );
}

/** Whether `product` can be added from `menus`: its menu is orderable, or it is a stopped dish of
 * an ended menu that search shows. */
export function sellsFrom(menus: readonly OfferedMenu[], product: TillProduct): boolean {
  return menus.some(
    (menu) => pricesFrom(menu, product) && (menu.orderable || isStoppedOf(menu, product)),
  );
}

/** The menu to show for `chosen`: `chosen` while it is orderable; else the first ended menu still
 * offered when no running menu is orderable; else, when `chosen` is an ended menu no longer
 * offered, the running default (or no menu without one), as a zone's default is chosen when no
 * choice is remembered; else `chosen`. */
export function endedChoice(chosen: string, menus: readonly OfferedMenu[]): string {
  const orderable = menus.filter((menu) => menu.orderable);
  if (orderable.some((menu) => menu.id === chosen)) return chosen;
  const running = orderable.filter((menu) => menu.until === undefined);
  if (running.length === 0) return orderable[0]?.id ?? chosen;
  if (!menus.some((menu) => menu.id === chosen && menu.periodName !== undefined)) return chosen;
  return running.find((menu) => menu.isDefault)?.id ?? "";
}

export function menusOffered(
  service: MenuState["service"] | null | undefined,
  menus: readonly OfferedMenu[],
): boolean {
  return (
    service != null &&
    menus.some(
      (menu) =>
        menu.orderable &&
        (service.open ||
          chosenWhileClosed(service, menu) ||
          menu.until !== undefined ||
          menu.held !== undefined),
    )
  );
}

/** Whether the order's last orders go unread: no period is running, none ended earlier today and
 * no menu is held. */
export function lastOrdersClosed(
  service: MenuState["service"] | null | undefined,
  menus: readonly OfferedMenu[],
): boolean {
  return (
    service?.open === false &&
    !menus.some((menu) => menu.endedPeriodName !== null || menu.held !== undefined)
  );
}
