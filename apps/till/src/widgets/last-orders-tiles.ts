import type { ReactiveController, ReactiveControllerHost } from "lit";
import type { DocumentMember } from "@waitron/shared";
import { setMenuDishKey } from "../state/last-orders.js";
import type { OrderingCopy } from "../state/set-menus.js";
import type { WorkingOrderStore } from "../state/working-order.js";
import { listsSetMenu } from "./menu-index.js";
import { setMenuCourseOffers } from "./set-menu-filter.js";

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

export function visibleSetMenuDishKeys(
  members: readonly DocumentMember[],
  copies: readonly OrderingCopy[],
  heldFolders: readonly OrderingCopy[],
): string[] {
  return [
    ...copies.filter(({ copy }) => listsSetMenu(members, copy.menuId)),
    ...heldFolders,
  ].flatMap(({ copy, versionId }) =>
    setMenuCourseOffers(copy)
      .flat()
      .map((offer) => setMenuDishKey(versionId, offer.id)),
  );
}

/** Redraws the menu each time its order's last orders move: a new answer, or a stop passing. */
export class LastOrdersRedraw implements ReactiveController {
  #store?: WorkingOrderStore;
  #stop?: () => void;

  constructor(
    private readonly host: ReactiveControllerHost,
    private readonly store: () => WorkingOrderStore | undefined,
  ) {
    host.addController(this);
  }

  hostConnected(): void {
    this.#follow(this.store());
  }

  hostUpdated(): void {
    this.#follow(this.store());
  }

  hostDisconnected(): void {
    this.#follow(undefined);
  }

  #follow(store: WorkingOrderStore | undefined): void {
    if (store === this.#store) return;
    this.#stop?.();
    this.#store = store;
    this.#stop = store?.on("last-orders", () => this.host.requestUpdate());
  }
}
