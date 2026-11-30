import type { WorkingOrderStore } from "./working-order.js";

/** The box refused a send's new custom line for want of its approval: the PIN is wrong, changed or
 * throttled, or the person whose permission let it in no longer holds `order.custom_item`
 * (`apps/server/src/custom-item-approval.ts`). */
export function isCustomItemRefusal(error: unknown): boolean {
  const { code, permission } = (error ?? {}) as { code?: unknown; permission?: unknown };
  return code === "authorization.not_permitted" && permission === "order.custom_item";
}

/** Whether Pay must first ask for a supervisor's PIN: a custom line with no id would go as new, no
 * approval is held, and the person lacks `order.custom_item`. A stored basket with no change sends
 * no lines. */
export function asksCustomItemPin(
  store: Pick<
    WorkingOrderStore,
    "holdsNewCustomLine" | "customItemApproval" | "persisted" | "dirty"
  >,
  permissions: readonly string[],
): boolean {
  return (
    store.holdsNewCustomLine &&
    store.customItemApproval === undefined &&
    !permissions.includes("order.custom_item") &&
    !(store.persisted && !store.dirty)
  );
}
