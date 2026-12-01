import type { PayChoice } from "../state/bill-payment.js";
import type { PayRefusal } from "./pay-refusal.js";

/** `manual` is a card keyed on a terminal the till does not drive; it is sent as a card. */
export type Method = "cash" | "card" | "manual";
export type Field = "lines" | "amount" | "people" | "tendered" | "cardTip" | "tipAmount";

/** The field a refusal is about, or null when it names none the dialog shows. A tip the venue does
 * not take can only come from a card contribution larger than is left, so it is the amount's. */
export function refusalField(
  refusal: PayRefusal,
  method: Method,
  way: PayChoice["kind"],
): Field | null {
  if (refusal.code === "bill.tip_not_allowed")
    return refusal.chargeable !== undefined && method !== "cash" && way === "contribution"
      ? "amount"
      : null;
  if (refusal.code !== "management.request_invalid") return null;
  switch (refusal.field) {
    case "amount":
      return way === "contribution" ? "amount" : null;
    case "shareOf":
      return "people";
    case "tendered":
      return method === "cash" ? "tendered" : null;
    // A refused cash tip comes back to the form, which does not show the tip it was left from.
    case "addedTip":
      return method !== "cash" ? "cardTip" : null;
    default:
      return null;
  }
}
