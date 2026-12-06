import type { LastOrdersState } from "@waitron/shared";
import type { EndedPeriod } from "./late-send.js";
import { nextCountdownChange } from "./release-reminder.js";

/** How a dish's tile draws its last orders: a clock within {@link CLOCK_WINDOW_MS} of its stop,
 * faded with the clock once stopped. */
export type DishMark = "normal" | "clock" | "stopped";

/** The order-store events of last orders; see `WorkingOrderEvent`. */
export type LastOrdersEvent = "last-orders" | "menu-state";

/** A menu-state poll of `zoneId`; `moved` when its service, setup or last orders changed since the
 * zone's previous poll. */
export interface MenuStatePolled {
  zoneId: string;
  moved: boolean;
}

export const CLOCK_WINDOW_MS = 10 * 60_000;

/** The key {@link LastOrders} answers a set menu's dish under: a set menu linked into two full
 * menus can stop differently in each, so the dish is named with the full menu version holding it. */
export function setMenuDishKey(menuVersionId: string, menuItemId: string): string {
  return `${menuVersionId}/${menuItemId}`;
}

/** How far the tablet's clock may move against its steady clock before the answer is read again. */
const DRIFT_MS = 60_000;

export interface DishLastOrders {
  menuId: string;
  /** The box's instant, in ms; null when no period's routing makes the dish. */
  stopsAt: number | null;
  station: { id: string; name: string } | null;
  /** Whether `stopsAt` is the station's own last orders. */
  ownStop: boolean;
  noPreparation: boolean;
}

/** One `GET /api/last-orders` answer, read against the box's clock: the box's time when it
 * answered, moved on by the tablet's steady clock, so neither a wrong tablet clock nor its
 * correction moves a stop. Every `at` is an instant on the box's clock. */
export class LastOrders {
  readonly #dishes = new Map<string, DishLastOrders>();
  readonly #boxAtRead: number;
  readonly #wallAtRead = Date.now();

  private constructor(
    readonly answer: LastOrdersState,
    private readonly steadyAtRead: number,
  ) {
    this.#boxAtRead = Date.parse(answer.now);
    const stations = new Map(answer.stations.map((station) => [station.id, station]));
    for (const dish of answer.dishes)
      this.#dishes.set(
        dish.menuVersionId === undefined
          ? dish.menuItemId
          : setMenuDishKey(dish.menuVersionId, dish.menuItemId),
        {
          menuId: dish.menuId,
          stopsAt: dish.stopsAt === null ? null : Date.parse(dish.stopsAt),
          station: dish.stationId === null ? null : (stations.get(dish.stationId) ?? null),
          ownStop: dish.ownStop,
          noPreparation: dish.noPreparation,
        },
      );
  }

  /** `steadyAt` is `performance.now()` when the answer arrived. */
  static read(answer: LastOrdersState, steadyAt = performance.now()): LastOrders {
    return new LastOrders(answer, steadyAt);
  }

  boxNow(steadyNow = performance.now()): number {
    return this.#boxAtRead + steadyNow - this.steadyAtRead;
  }

  /** Whether the tablet's clock and its steady clock disagree on the time since the read. */
  drifted(): boolean {
    const wall = Date.now() - this.#wallAtRead;
    return Math.abs(wall - (performance.now() - this.steadyAtRead)) > DRIFT_MS;
  }

  dish(menuItemId: string | undefined): DishLastOrders | undefined {
    return menuItemId === undefined ? undefined : this.#dishes.get(menuItemId);
  }

  dishState(menuItemId: string | undefined, at = this.boxNow()): DishMark {
    const stopsAt = this.dish(menuItemId)?.stopsAt ?? null;
    if (stopsAt === null) return "normal";
    const left = stopsAt - at;
    if (left <= 0) return "stopped";
    return left <= CLOCK_WINDOW_MS ? "clock" : "normal";
  }

  /** Whether a section holding these dishes draws the clock: only when every one of them does. */
  everyClocked(menuItemIds: readonly string[], at = this.boxNow()): boolean {
    return menuItemIds.length > 0 && menuItemIds.every((id) => this.dishState(id, at) !== "normal");
  }

  /** The mark of a dish whose station has stopped taking it, with when only when that was the
   * station's own last orders. A No preparation dish, which has no station, has none: it sends
   * without anyone being asked. */
  stoppedMark(menuItemId: string | undefined, at = this.boxNow()): EndedPeriod | undefined {
    const dish = this.dish(menuItemId);
    if (dish?.station == null || this.dishState(menuItemId, at) !== "stopped") return undefined;
    const menu = this.answer.menus.find((entry) => entry.menuId === dish.menuId);
    return {
      menuId: dish.menuId,
      periodName: menu?.periodName ?? "",
      station: dish.station.name,
      stationId: dish.station.id,
      ...(dish.ownStop ? { stopped: { at: dish.stopsAt!, timeZone: this.answer.timeZone } } : {}),
    };
  }

  /** The next instant a dish's mark changes or its countdown moves a minute; none once every stop
   * has passed. */
  nextChange(at = this.boxNow()): number | undefined {
    let next: number | undefined;
    for (const { stopsAt } of this.#dishes.values()) {
      if (stopsAt === null || stopsAt <= at) continue;
      const change =
        stopsAt - at > CLOCK_WINDOW_MS
          ? stopsAt - CLOCK_WINDOW_MS
          : nextCountdownChange(stopsAt, at);
      if (next === undefined || change < next) next = change;
    }
    return next;
  }
}
