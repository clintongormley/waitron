/** The box refused a send's new custom line for want of its approval: the PIN is wrong, changed or
 * throttled, or the person whose permission let it in no longer holds `order.custom_item`
 * (`apps/server/src/custom-item-approval.ts`). */
export function isCustomItemRefusal(error: unknown): boolean {
  const { code, permission } = (error ?? {}) as { code?: unknown; permission?: unknown };
  return code === "authorization.not_permitted" && permission === "order.custom_item";
}
