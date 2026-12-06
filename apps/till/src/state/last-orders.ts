import type { LastOrdersState } from "@waitron/shared";

/** How a dish's tile draws its last orders: a clock within {@link CLOCK_WINDOW_MS} of its stop,
 * faded with the clock once stopped. */
export type DishStop = "normal" | "clock" | "stopped";

export const CLOCK_WINDOW_MS = 10 * 60_000;

export interface DishLastOrders {
  menuId: string;
  /** The box's instant, in ms; null when it does not stop before the business day ends. */
  stopsAt: number | null;
  station: { id: string; name: string } | null;
  noPreparation: boolean;
}

/** One `GET /api/last-orders` answer, read against the box's clock: the tablet's clock may be
 * wrong, so every moment is the till's clock moved by how far the box's differed when it answered. */
export class LastOrders {
  readonly #dishes = new Map<string, DishLastOrders>();
  readonly #offsetMs: number;

  private constructor(
    readonly answer: LastOrdersState,
    receivedAt: number,
  ) {
    this.#offsetMs = Date.parse(answer.now) - receivedAt;
    const stations = new Map(answer.stations.map((station) => [station.id, station]));
    for (const dish of answer.dishes)
      this.#dishes.set(dish.menuItemId, {
        menuId: dish.menuId,
        stopsAt: dish.stopsAt === null ? null : Date.parse(dish.stopsAt),
        station: dish.stationId === null ? null : (stations.get(dish.stationId) ?? null),
        noPreparation: dish.noPreparation,
      });
  }

  /** `receivedAt` is the till's clock when the answer arrived. */
  static read(answer: LastOrdersState, receivedAt = Date.now()): LastOrders {
    return new LastOrders(answer, receivedAt);
  }

  boxNow(tillNow = Date.now()): number {
    return tillNow + this.#offsetMs;
  }

  dish(menuItemId: string | undefined): DishLastOrders | undefined {
    return menuItemId === undefined ? undefined : this.#dishes.get(menuItemId);
  }

  dishState(menuItemId: string | undefined, tillNow = Date.now()): DishStop {
    const stopsAt = this.dish(menuItemId)?.stopsAt ?? null;
    if (stopsAt === null) return "normal";
    const left = stopsAt - this.boxNow(tillNow);
    if (left <= 0) return "stopped";
    return left <= CLOCK_WINDOW_MS ? "clock" : "normal";
  }

  /** Whether a section holding these dishes draws the clock: only when every one of them does. */
  everyClocked(menuItemIds: readonly string[], tillNow = Date.now()): boolean {
    return (
      menuItemIds.length > 0 && menuItemIds.every((id) => this.dishState(id, tillNow) !== "normal")
    );
  }

  /** Whether any of these dishes still has a stop ahead, so the minute timer has a change to draw. */
  stopAhead(menuItemIds: readonly (string | undefined)[], tillNow = Date.now()): boolean {
    const now = this.boxNow(tillNow);
    return menuItemIds.some((id) => {
      const stopsAt = this.dish(id)?.stopsAt ?? null;
      return stopsAt !== null && stopsAt > now;
    });
  }
}
