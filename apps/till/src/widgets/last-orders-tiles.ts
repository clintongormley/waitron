import type { ReactiveController, ReactiveControllerHost } from "lit";
import type { DocumentMember } from "@waitron/shared";
import { TickingClock } from "@waitron/ui";
import type { LastOrders } from "../state/last-orders.js";
import type { TillProduct } from "../api/menu-api.js";

/** Every dish under a section, its inner sections' included. */
export function sectionMenuItemIds(members: readonly DocumentMember[]): string[] {
  return members.flatMap((member) =>
    member.kind === "product"
      ? [member.menuItemId]
      : member.kind === "section"
        ? sectionMenuItemIds(member.members)
        : [],
  );
}

/**
 * Redraws the menu each minute while a shown dish still has a stop ahead, and only when a shown
 * dish's mark has moved or a dish is counting down, so a menu with nothing changing keeps no timer.
 */
export class LastOrdersTicker implements ReactiveController {
  readonly #clock: TickingClock;
  #drawn = "";

  constructor(
    host: ReactiveControllerHost,
    private readonly lastOrders: () => LastOrders | undefined,
    private readonly shown: () => readonly TillProduct[],
  ) {
    this.#clock = new TickingClock(host, 60_000, () => this.#moved(), { startOnConnect: false });
    host.addController(this);
  }

  hostUpdated(): void {
    const state = this.lastOrders();
    const ids = this.#ids();
    this.#drawn = this.#marks(state, ids);
    if (state?.stopAhead(ids)) this.#clock.start();
    else this.#clock.stop();
  }

  #ids(): (string | undefined)[] {
    return this.shown().map((product) => product.menuItemId);
  }

  #marks(state: LastOrders | undefined, ids: readonly (string | undefined)[]): string {
    return state === undefined ? "" : ids.map((id) => state.dishState(id)).join();
  }

  #moved(): boolean {
    const state = this.lastOrders();
    const marks = this.#marks(state, this.#ids());
    return marks !== this.#drawn || marks.includes("clock");
  }
}
