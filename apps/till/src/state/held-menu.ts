import type { MenuState } from "../api/client.js";
import type { OfferedMenu } from "./ended-menus.js";
import type { LastOrders } from "./last-orders.js";

/** The menu an order showed when its period ended, kept in place with that period's name. */
export interface HeldMenu {
  readonly menuId: string;
  readonly period: string;
  /** The table open it was held for; another open of the table shows the new menus. */
  readonly opening?: number;
}

/**
 * The menu to hold when the order's offers move from `before` to `after`: the menu shown, when a
 * period was running and has ended or given way to another, and the order has a last-orders answer
 * (without one the station rule is not applied, and the order follows its period).
 */
export function heldAtEnd(
  before: MenuState["service"] | null | undefined,
  after: MenuState["service"],
  menus: readonly OfferedMenu[],
  selectedId: string,
  lastOrders: LastOrders | undefined,
): HeldMenu | undefined {
  if (lastOrders === undefined || !before?.open || before.periodName === null) return undefined;
  if (before.periodOccurrenceKey === after.periodOccurrenceKey) return undefined;
  const shown = menus.find((menu) => menu.id === selectedId && menu.orderable);
  return shown === undefined ? undefined : { menuId: shown.id, period: before.periodName };
}

/** Whether `lastOrders` was read after the held menu's period ended and does not offer it to the
 * order: an answer read while it ran lists it as running, and one offering it lists it as ended. */
export function answerReleases(held: HeldMenu, lastOrders: LastOrders | undefined): boolean {
  return (
    lastOrders !== undefined &&
    !lastOrders.answer.menus.some(({ menuId }) => menuId === held.menuId)
  );
}
