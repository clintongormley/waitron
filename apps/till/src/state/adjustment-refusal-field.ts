import type { AdjustKind } from "./adjust-target.js";

export type RefusalField = "reason" | "note" | "value" | "quantity";

/** The field a refusal is about, or null. */
export function refusalField(
  code: string,
  kind: AdjustKind,
  partial: boolean,
): RefusalField | null {
  switch (code) {
    case "adjustment.note_required":
      return "note";
    case "adjustment.exceeds_amount":
    case "adjustment.no_reduction":
    case "adjustment.free_not_allowed":
      return kind === "discount" ? "value" : null;
    case "adjustment.action_not_allowed":
    case "adjustment_reason.not_found":
      return "reason";
    case "adjustment.quantity_invalid":
    case "adjustment.weighed_partial":
      return partial ? "quantity" : null;
    case "advance.exceeds_bill":
      return kind === "cancel" && partial ? "quantity" : null;
    default:
      return null;
  }
}
