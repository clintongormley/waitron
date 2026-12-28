import type { FinishRight } from "../state/bill-windows.js";

/** A refusal without a named permission asks for the earlier-day correction right. */
export function finishRightLacking(error: unknown): FinishRight | undefined {
  const { code, permission } = (error ?? {}) as { code?: unknown; permission?: unknown };
  if (code === "adjustment.approval_required") return "adjustment.approve";
  if (code !== "authorization.not_permitted") return undefined;
  return permission === undefined || permission === "sale.rectify"
    ? "sale.rectify"
    : permission === "adjustment.approve" || permission === "payment.take"
      ? permission
      : undefined;
}
