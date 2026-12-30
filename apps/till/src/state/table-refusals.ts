/** Table refusals shown in their code's own words. */
export const TABLE_REFUSALS: ReadonlySet<string> = new Set([
  "adjustment.no_longer_applies",
  "device.unauthorized",
  "tab.portions_too_many",
  "fiscal.taxpayer_domicile_missing",
  "advance.correction_open",
  "fiscal.fingerprint_mismatch",
  "fiscal.chain_handed_over",
  "service_zone.closed",
  "visit.ended",
  "order.not_waiting",
  "order.changed",
  "bill.closed",
  "bill.payment_in_progress",
  "bill.limit_reached",
  "table.not_open",
  "ordering.not_open",
  "table.seated",
  "table.guests_needed",
  "pass.invalid",
  "order.payment_in_flight",
  "sale.total_exceeds_simplified_limit",
  "table.not_shared",
  "table.not_joined",
  "table.already_in_party",
  "table.inactive",
  "service_zone.join_mismatch",
  "service_zone.mode_incompatible",
  "group.held_leaves_party",
  "booking.invalid_transition",
  "table.needs_clearing",
  "table.needs_moving",
  "table.not_found",
  "table.not_on_today_plan",
  "table.taken_off",
  "table.fixed",
  "table.merged",
  "table.delivery_pending",
  "table.open_delivery_order",
  "tab.already_open",
  "party.not_open",
  "party.bill_outstanding",
  "bill.presented",
  "bill.paid",
  "bill.other_party",
  "bill.received_exceeds_total",
  "bill.refund_in_progress",
  "bill.reopened_away",
  "bill.not_overpaid",
  "bill.overpaid_changed",
  "bill.refund_confirmed",
  "working_order.not_open",
  "storage.disk_full",
  "clock.unconfirmed",
  "menu_period.ended",
  "station.no_default",
  "department.operation_description_required",
  "sale.department_missing",
  "order.dining_fixed",
  "order.dining_locked",
  "order.dining_differs",
]);

/** A switch of the way an order sells refused because the stored order has moved on: it is read
 * again, so the screen shows the way it now has. */
export const STORED_WAY_CHANGED: ReadonlySet<string> = new Set([
  "order.dining_locked",
  "order.dining_fixed",
]);

export const BILL_LEFT_REFUSALS: ReadonlySet<string> = new Set([
  "tab.not_open",
  "bill.other_party",
]);

export const DESTINATION_REFUSALS: ReadonlySet<string> = new Set([
  "adjustment.no_longer_applies",
  "order.payment_in_flight",
  "bill.refund_in_progress",
  "bill.presented",
  "bill.paid",
]);

/** A split refused for the state of one of its bills, each named when it is not on screen. */
export const SPLIT_BILL_REFUSALS: ReadonlySet<string> = new Set([
  "bill.received_exceeds_total",
  "bill.refund_in_progress",
  "order.payment_in_flight",
  "working_order.not_open",
  "bill.presented",
  "bill.paid",
]);

/** Refusals of a move said in their code's own words, besides the table's own. */
export const RELOCATION_REFUSALS: ReadonlySet<string> = new Set([
  "draft.out_of_date",
  "draft.taken_over",
  "bill.reopened",
  "bill.overpaid",
  "allergy.unanswered",
  "service_zone.not_allowed",
]);
