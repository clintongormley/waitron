import type { InvoiceFallback } from "../api/invoice-delivery-api.js";

/**
 * Sale refusals a retry can never clear: the same basket meets the same refusal. `settlingErrorOf`,
 * `TillCounterTender.onConfirmPayment` and `TillCounterTender.#collectCard` show `sale.refused`, because money may already have been
 * taken; `TillCounterPlacement.place` and `seatingError` take no tender and show `place.refused`.
 * `mealEndError` shows `meal_end.cannot_file`, except for `sale.number_reused`, a clash saving the sale here rather
 * than anything the tax agency refused, or `meal_end.unconfirmed` while the bill is uncertain.
 */
export const PERMANENT_SALE_REFUSALS = new Set([
  "fiscal.record_invalid",
  "fiscal.foreign_recipient_unsupported",
  "sale.number_reused",
]);

export function isPermanentSaleRefusal(error: unknown): boolean {
  const code = (error as { code?: string } | undefined)?.code;
  return code !== undefined && PERMANENT_SALE_REFUSALS.has(code);
}

/** Print the bill's refusals, and seating's, shown in their code's own words, beside the table
 * refusals (`tableWriteError`). */
export const MEAL_END_REFUSALS: ReadonlySet<string> = new Set([
  "meal_end.already_issued",
  "meal_end.no_printer",
  "meal_end.delivery_unavailable",
  "bill.unsent_dishes",
  "bill.nothing_outstanding",
  "bill.overpaid",
  "tab.not_open",
  "device.forbidden_action",
  "invoice.choice_changed",
  "service_zone.not_allowed",
  "handover.stepping_down",
  "draft.out_of_date",
  "product.unavailable",
  "invoice.recipient_invalid",
  "fiscal.taxpayer_domicile_missing",
  "printer.not_found",
  "session.required",
  "till.origin_refused",
  "submission.id_reused",
]);

/** The server can refuse these before it looks for an earlier send under the same submission id, so
 * they say nothing of what that send did: gates in front of the route, then the route's own checks
 * ahead of the command. `venue.time_zone_not_ready` and `storage.disk_full` can also come from inside
 * the command; uncertainty is the safe reading of them. */
export const MEAL_END_REFUSED_BEFORE_LOOKUP: ReadonlySet<string> = new Set([
  "handover.stepping_down",
  "till.origin_refused",
  "storage.disk_full",
  "venue.time_zone_not_ready",
  "session.required",
  "session.not_open",
  "session.person_not_signed_in",
  "device.unauthorized",
  "device.forbidden_action",
  "device_profile.not_admitted",
  "authorization.not_permitted",
  "service_zone.not_allowed",
]);

export function refusedBeforeLookup(error: unknown): boolean {
  const { code, action } = (error ?? {}) as { code?: unknown; action?: unknown };
  return (
    typeof code === "string" &&
    MEAL_END_REFUSED_BEFORE_LOOKUP.has(code) &&
    // Paper is checked inside the command, once it has found no earlier send and no ticket.
    !(code === "device.forbidden_action" && action === "receipt")
  );
}

/** The server's word that it issued `billId`'s ticket: an empty answer, or one about anything else,
 * is no such word. */
export function confirmsTicket(answer: unknown, billId: string): boolean {
  const { workingOrderId, invoiceNumber } = (answer ?? {}) as {
    workingOrderId?: unknown;
    invoiceNumber?: unknown;
  };
  return workingOrderId === billId && typeof invoiceNumber === "string" && invoiceNumber !== "";
}

/** Print the bill's word, in an answer `confirmsTicket` accepted, that the bill's chosen receipt
 * printer was gone and the invoice printed elsewhere, ready to spread into what the bill shows. */
export function fallbackOf(answer: unknown): { fallback?: InvoiceFallback } {
  const { fallback } = answer as { fallback?: InvoiceFallback };
  return fallback === undefined ? {} : { fallback };
}
