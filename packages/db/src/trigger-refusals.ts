/**
 * The exact words each of this package's behavioural triggers raises when it refuses a write.
 *
 * ONE declaration, because a SQLite trigger's refusal has no other identity. `RAISE(ABORT, 'text')`
 * reports that text and nothing else — no table, no column, no constraint name — under a result
 * code it shares with every `ON DELETE RESTRICT` refusal (`./sql-state.ts`'s `TRIGGER_ABORT`). So a
 * caller translating one of these into a domain error matches the WORDS.
 *
 * The migrations are SQL and spell each string out. What binds the two is
 * `scripts/behavioural-triggers.test.ts`, which asserts the constants below against the refusals a
 * database the PRODUCT migrated actually raises.
 */

/** `sale_settlements_check_coverage`: the tenders do not add up to the sale plus corrections plus tips. */
export const COVERAGE_REFUSAL = "tenders do not cover the sale";

/** `tenders_reject_post_settlement`: a tender arrived after the sale was settled. */
export const POST_SETTLEMENT_REFUSAL = "tender rejected: the sale is already settled";

/** `working_orders_enforce_transition`: the order's status may not move that way. */
export const TRANSITION_REFUSAL = "working order cannot make that transition";

/**
 * `working_orders_dining_fixed`: an order's `dining` changed after the kitchen had it or money was
 * taken on it. On an order that is no longer open, `working_orders_enforce_transition` answers
 * first, with {@link TRANSITION_REFUSAL}.
 */
export const DINING_FIXED_REFUSAL =
  "an order's way of selling is fixed once the kitchen has it or money is taken";

export const DISH_IDENTITY_FIXED_REFUSAL = "a dish's cohort is fixed once set";

/**
 * `working_order_lines_require_open_parent_*`: the order is not open, or does not exist; an update
 * also refuses a line moved off an order that is not open. On an order that exists but is not open,
 * an update changing what was served and nothing else is let through; on a placed order, an
 * update changing its `group_id` and nothing else; and, on a placed or settled order, an update
 * giving a line that had no `sent_at` its first one and changing nothing else.
 */
export const OPEN_PARENT_REFUSAL = "lines may only be written while the order is open";

/**
 * `working_order_lines_check_locales_*`: `descriptions` is not exactly the venue's invoice locales,
 * checked on insert and on an update that changes the map or moves the line.
 */
export const LOCALES_REFUSAL = "descriptions must carry exactly the venue locales";

/** `working_order_lines_check_variant_locales_*`: the same, for the optional variant map. */
export const VARIANT_LOCALES_REFUSAL = "variant_descriptions must carry exactly the venue locales";

export const DEVICE_PRINTER_KIND_REFUSAL =
  "a receipt, slip or drawer printer must be a receipt printer";

/** `device_profile_form_factor_locked`: an active device still depends on the profile's form factor. */
export const FORM_FACTOR_REFUSAL =
  "cannot change form factor of a profile in use by an active device";

/**
 * `products_variant_one_level_insert`: the named parent is itself a variant, or is the row itself,
 * or the row already has a variant of its own.
 */
export const VARIANT_ONE_LEVEL_REFUSAL =
  "a variant's parent must be a product with no parent, and a variant cannot have variants of its own";

/**
 * `products_variant_parent_fixed_update`: `parent_id` changed — set, moved or cleared — after
 * insert. Also `products_variant_one_level_insert`, for any insert naming a taken id with a
 * different parent, whatever its conflict clause, when the one-level check has not already refused
 * it: that trigger refuses it before the conflict is resolved.
 */
export const VARIANT_PARENT_FIXED_REFUSAL = "a variant's parent is fixed when it is created";

/** `products_id_fixed_update`: a product's `id` changed after insert. */
export const PRODUCT_ID_FIXED_REFUSAL = "a product's id never changes";

/** `bill_payments_guard_update`: a fixed column changed, or the state moved another way. */
export const BILL_PAYMENT_CHANGE_REFUSAL = "bill payment cannot make that change";

/**
 * `working_orders_reopened_from_insert` and `working_orders_reopened_from_update`: `reopened_from`
 * was set at insert, set on a bill that is not open before and after the update, set to a bill that
 * is not placed at that moment, or changed or cleared once set.
 */
export const REOPENED_FROM_REFUSAL =
  "a bill is linked once, while open, to the placed bill it reopens";

/** `bill_payments_no_delete`. */
export const BILL_PAYMENT_DELETE_REFUSAL = "a bill payment is never deleted";

/**
 * `bill_payments_invoice_choice_insert`: the payer's customer is not all four of tax number, legal
 * name, address and country, or its tax number is blank, or its identifier type and country are
 * not both set, from the list and two capital letters, or both empty.
 */
export const BILL_PAYMENT_INVOICE_CUSTOMER_REFUSAL = "a payer's invoice customer is incomplete";

/**
 * `bill_payments_invoice_choice_insert`: a customer, a delivery or an invoice type on a payment
 * without its own receipt.
 */
export const BILL_PAYMENT_INVOICE_OWN_RECEIPT_REFUSAL =
  "a payer's invoice choice needs their own receipt";

/**
 * `bill_payments_invoice_choice_insert`: a delivery with no customer whose medium is not `receipt`,
 * or which names a `printerId`.
 */
export const BILL_PAYMENT_INVOICE_DELIVERY_REFUSAL =
  "a payer's delivery with no customer is only their plain receipt";

/**
 * `bill_payments_invoice_choice_insert`: a payment with its own receipt whose invoice type is not
 * `F1` with a customer or `F2` without one.
 */
export const BILL_PAYMENT_INVOICE_TYPE_REFUSAL =
  "a payer's own receipt needs the invoice type its customer gives";

/** `refunds_guard_update`: a fixed column changed, or a pending-only write came late. */
export const REFUND_CHANGE_REFUSAL = "refund cannot make that change";

/** `refunds_no_delete`. */
export const REFUND_DELETE_REFUSAL = "a refund is never deleted";

export const DAY_START_HISTORY_REFUSAL = "day start history cannot change";

/** A guest requires an answer on its party before insertion or reassignment. */
export const PARTY_ALLERGY_GUEST_ANSWER_REFUSAL =
  "an allergic guest needs the party's answer first";

export const BILL_NUMBER_DECREASE_REFUSAL = "a party's last bill number never goes down";

/**
 * Reprints need the original series code. An update cannot reopen a retired series.
 * Foreign keys from sales and fiscal series conflicts protect referenced series from deletion.
 */
export const INVOICE_SERIES_CHANGE_REFUSAL = "invoice_series: only retired_at may be set, once";

/**
 * `sales_restatement_names_latest`: a restatement names neither its invoice nor a restatement of
 * that invoice, already stored.
 */
export const RESTATEMENT_TARGET_REFUSAL = "a restatement names its invoice or a restatement of it";

/** `sales_restatement_names_latest`: the invoice was already corrected by differences, by this box,
 * or by any box when this one was never taken over. */
export const RESTATEMENT_AFTER_DIFFERENCES_REFUSAL =
  "an invoice corrected by differences is not restated";

/** `sales_restatement_names_latest`: another box already restated that version, and the box filing
 * this one was never taken over. */
export const RESTATED_TWICE_REFUSAL = "a version of an invoice is restated once";

/**
 * `sales_corrects_an_invoice`: the corrected sale is a restatement, or a sale earlier in the same
 * statement corrects the restatement being inserted.
 */
export const CORRECTS_A_RESTATEMENT_REFUSAL = "a corrective corrects an invoice, not a restatement";

/**
 * `sales_corrects_an_invoice`: the corrected sale is itself a corrective other than a replacement,
 * or a sale earlier in the same statement corrects the non-replacement corrective being inserted.
 */
export const CORRECTS_A_CORRECTION_REFUSAL =
  "a corrective corrects an invoice or its replacement, not a correction";

/** `sales_repeats_a_correction`: the sale issued again is not a stored corrective, or is a replacement. */
export const REPEATS_NO_CORRECTION_REFUSAL = "only a correction is issued again";

/**
 * `bill_reopenings_check_insert`: a reopening written already closed, or whose `status_before` or `settled_at_before` is not
 * what its bill holds, or whose `reopened_version_id` is not the document that stands for the bill.
 */
export const REOPENING_INSERT_REFUSAL =
  "a bill reopening records the closed bill and the invoice that stands for it";

/**
 * `bill_reopenings_guard_update`: a column other than the close's changed, a close set twice, or a
 * close naming a sale that does not correct the reopened version's invoice, by differences or by
 * restating that version.
 */
export const REOPENING_CHANGE_REFUSAL = "a bill reopening cannot make that change";

/** `bill_reopenings_no_delete`. */
export const REOPENING_DELETE_REFUSAL = "a bill reopening is never deleted";

/**
 * `reopening_take_offs_guard_update`: anything but marking it put back, once.
 */
export const TAKE_OFF_CHANGE_REFUSAL = "a take-off is only marked put back, once";

/** `reopening_take_offs_no_delete`. */
export const TAKE_OFF_DELETE_REFUSAL = "a take-off is never deleted";

/**
 * `working_orders_reopened_bill_held`: a bill with an open reopening left `open` before that
 * reopening was closed.
 */
export const REOPENED_BILL_CLOSE_REFUSAL =
  "a reopened bill closes only once its reopening is closed";

/**
 * `working_orders_reopened_bill_held`: a bill whose reopening is closed left `open` for anything but
 * the status and settled time its latest reopening recorded.
 */
export const REOPENED_BILL_RETURN_REFUSAL =
  "a reopened bill goes back to the status and settled time it had";

/**
 * `working_orders_reopened_bill_held`: a reopened bill, still `open`, changed its invoice type, a
 * `recipient_*` column, its party or its bill number; the last two may change once the table it was
 * reopened from has finished.
 */
export const REOPENED_BILL_DOCUMENT_REFUSAL =
  "a reopened bill keeps its invoice type, customer, party and bill number";

/**
 * `tenders_reject_reopened_bill` and `sale_settlements_reject_reopened_bill`: a tender or a
 * settlement for the sale of a bill with an open reopening.
 */
export const REOPENED_BILL_PAYMENT_REFUSAL = "a reopened bill's sale takes no tender or settlement";

export const RETURNED_ISSUE_REFUSAL = "only a taken-over box can return another issue";
export const RETURNED_REISSUE_REFUSAL = "only a taken-over box can return another reissue";
