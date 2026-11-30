import "@waitron/shared";
import type { Approval } from "./policy.js";

declare module "@waitron/shared" {
  interface ErrorParams {
    "adjustment_reason.not_found": { reasonId: string };
    "adjustment_reason.name_taken": { name: string };
    /** `field` names the input the policy refuses, or `ids` for a reorder list. */
    "adjustment_reason.invalid": { field: string; maxLength?: number };
    /** The change would leave the venue no Void reason, or, with `withNote`, none that asks for a
     * note. */
    "adjustment_reason.void_required": { withNote: boolean };
    // The refusals `evaluateComp` and `evaluateCancel` return as a verdict's `code`.
    "adjustment.action_not_allowed": Record<string, never>;
    "adjustment.note_required": Record<string, never>;
    /** A percentage or an amount that leaves its subject at €0.00, under a reason not offering Free. */
    "adjustment.free_not_allowed": Record<string, never>;
    /** A discount larger than the line or bill it is taken off, or an edit of a changed dish's
     * amount off to more than that discount holds; amounts are decimal strings. */
    "adjustment.exceeds_amount": { requested: string; available: string };
    /** The request needs a PIN from someone `approval` names, and none was given. When it would
     * take held whole-bill discounts past their limits, `discounts` names each reason it takes past
     * the reason's own once, by its id and one of those discounts' ids: what that reason's
     * discounts would take then and by how much they would pass its amount (null when only a
     * dish's floor is passed); `billLimit` is the bill's limit, when it would pass that. Amounts
     * are decimal strings. */
    "adjustment.approval_required": {
      approval: Approval["by"];
      discounts?: { discountId: string; reasonId: string; takes: string; over: string | null }[];
      billLimit?: string;
    };
    /** A give-away or a discount that would take nothing off: a give-away or a percentage discount
     * of a line, or of a whole bill, that is already free, or a discount that rounds to nothing at
     * the prices it can set. A cancel is never refused this way. */
    "adjustment.no_reduction": { workingOrderId: string };
    /** An ending that would give nothing back: no row on the bill holds anything the comp or
     * discount took off, because it already came off them or none of them is on that bill. */
    "adjustment.not_standing": { adjustmentId: string; workingOrderId: string };
    /** Part of a line sold in a unit with decimal places, which a give-away or a discount takes
     * only whole; a cancel can take part of it. */
    "adjustment.weighed_partial": { workingOrderId: string; lineNo: number };
    /** Not a positive quantity in the line's unit, no larger than the line, or part of an extras
     * row, whose quantity follows its dish; or, for a give-away or a discount, part of a dish with
     * an extra that is not a whole count for each dish, of which no part can be taken, only the
     * whole. `lineNo` is the line asked about. */
    "adjustment.quantity_invalid": { workingOrderId: string; lineNo: number; quantity: string };
    /** Held discounts the bill's invoice would write other than as given: `set_menu_gone`, its
     * set menu broke up, so it takes nothing; `cut_down`, an amount that would take less than was
     * given: more than what it is on, or one that takes less than it both off the whole-cent
     * prices it was spread over and off the invoice.
     * `on` names the dish, extra or set menu it was given on, or the bill; amounts are decimal
     * strings. */
    "adjustment.no_longer_applies": {
      workingOrderId: string;
      discounts: {
        discountId: string;
        why: "set_menu_gone" | "cut_down";
        on: { kind: "dish" | "extra" | "set_menu" | "bill"; targetName: string | null };
        action: "comp" | "discount_percent" | "discount_amount";
        percentBp: number | null;
        amount: string | null;
      }[];
    };
    /** Held amounts off dishes whose price a save changes, which the save must say to keep, edit
     * or remove: each the whole discount as the save leaves it, under the id of the first of the
     * rows it keeps, with those rows' amounts together; the names are the dish's before and
     * after. Amounts are decimal strings. */
    "adjustment.amount_on_changed_dish": {
      workingOrderId: string;
      discounts: {
        discountId: string;
        amount: string;
        from: { name: string; variantName: string | null };
        to: { name: string; variantName: string | null };
      }[];
    };
    /** A configuration bundle row the venue could not hold; `field` is `table.column`, or the
     * table alone when no row keeps a Void reason asking for a note. */
    "setup.request_invalid": { field: string };
  }
}
