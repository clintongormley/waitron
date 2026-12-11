import type { WorkingOrderStore } from "../state/working-order.js";

/** Tells the screen that a dish was refused because the order takes no edits. Only the edit lock
 * says so: `sending` alone ends by itself, without the person doing anything. */
export function sayEditRefused(host: HTMLElement, store: WorkingOrderStore): void {
  if (store.editsLocked)
    host.dispatchEvent(new Event("order-edit-refused", { bubbles: true, composed: true }));
}
