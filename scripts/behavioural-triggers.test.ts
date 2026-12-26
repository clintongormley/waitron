import {
  PAYMENT_CHANGE_REFUSAL,
  PAYMENT_DELETE_REFUSAL,
} from "../packages/payments/src/trigger-refusals.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, describe, expect, it } from "vitest";
import { ALL_MODULES } from "../packages/composition/src/index.js";
import { applyMigrations } from "../packages/migrations/src/apply.js";
import { migrationOptionsFor } from "../packages/migrations/src/manifest.js";
import { orderedMigrationSets } from "../packages/module/src/module.js";
import {
  IDENTITY_CHANGE_REFUSAL,
  IDENTITY_DELETE_REFUSAL,
  SENDING_STATE_DELETE_REFUSAL,
  SUBMISSION_CHANGE_REFUSAL,
  SUBMISSION_DELETE_REFUSAL,
} from "../packages/fiscal-verifactu/src/trigger-refusals.js";
// The exact words each refusing trigger raises, imported from the one place that declares them:
// `packages/core` matches one of them (`settle-sale.ts`), and a local copy would test the
// triggers against this file instead of against what the product reads.
import {
  BILL_NUMBER_DECREASE_REFUSAL,
  CORRECTS_A_RESTATEMENT_REFUSAL,
  CORRECTS_A_CORRECTION_REFUSAL,
  REPEATS_NO_CORRECTION_REFUSAL,
  RESTATEMENT_AFTER_DIFFERENCES_REFUSAL,
  RESTATEMENT_TARGET_REFUSAL,
  BILL_PAYMENT_CHANGE_REFUSAL,
  BILL_PAYMENT_DELETE_REFUSAL,
  REFUND_CHANGE_REFUSAL,
  REFUND_DELETE_REFUSAL,
  COVERAGE_REFUSAL,
  DAY_START_HISTORY_REFUSAL,
  DINING_FIXED_REFUSAL,
  DEVICE_PRINTER_KIND_REFUSAL,
  FORM_FACTOR_REFUSAL,
  INVOICE_SERIES_CHANGE_REFUSAL,
  LOCALES_REFUSAL,
  OPEN_PARENT_REFUSAL,
  DISH_IDENTITY_FIXED_REFUSAL,
  PARTY_ALLERGY_GUEST_ANSWER_REFUSAL,
  POST_SETTLEMENT_REFUSAL,
  PRODUCT_ID_FIXED_REFUSAL,
  REOPENED_BILL_CLOSE_REFUSAL,
  REOPENED_BILL_DOCUMENT_REFUSAL,
  REOPENED_BILL_PAYMENT_REFUSAL,
  REOPENED_BILL_RETURN_REFUSAL,
  REOPENED_FROM_REFUSAL,
  REOPENING_CHANGE_REFUSAL,
  REOPENING_DELETE_REFUSAL,
  REOPENING_INSERT_REFUSAL,
  TRANSITION_REFUSAL,
  VARIANT_LOCALES_REFUSAL,
  VARIANT_ONE_LEVEL_REFUSAL,
  VARIANT_PARENT_FIXED_REFUSAL,
} from "../packages/db/src/trigger-refusals.js";

/**
 * The BEHAVIOURAL triggers of core's set (`packages/db/triggers/core.sql`) still refuse
 * against a database the PRODUCT migrated: a settlement's tender coverage, a tender
 * after settlement, a working order's status transitions, lines written against an order that is
 * not open, a line's description maps matching the venue's invoice locales, and a device profile's
 * form factor while an active device uses it. A trigger cannot be declared in the TypeScript schema,
 * so a regenerated migration set does not carry it.
 *
 * It also holds three triggers on `products` — a variant is one level deep, keeps the parent it
 * was created with, and no product's id changes — and the state guards on `bill_payments` and `refunds`, with a
 * trigger on each refusing every delete, as on `payments` — those three refuse by design whatever the row, so they
 * have no accepting control here.
 *
 * **It migrates through `applyMigrations`**: a guard that installs the thing under test cannot see
 * the product failing to install it.
 *
 * **Reading `sqlite_master` is not enough, and most of this file is the other half.** A trigger
 * SQLite RECORDS is not a trigger SQLite ENFORCES: a `WHEN` clause that is never true, a body
 * whose condition is inverted, or a set comparison that only works in one direction all leave the
 * name in the menu. So every refusing trigger with cases here has a real offending write with its
 * message asserted, and each has an ACCEPTING control in the other direction — without the
 * control, a trigger that refused EVERY write would pass the refusal cases.
 * `bill_payments_invoice_choice_insert`'s cases are in `packages/db/src/schema/bill-payments.test.ts`.
 *
 * WHAT IT DOES NOT COVER. `INSERT … ON CONFLICT DO UPDATE` is not tried against any of these
 * triggers, though a `BEFORE INSERT` trigger fires on it and a `BEFORE UPDATE` one on its conflict
 * path. `INSERT OR REPLACE` is tried only against `products_variant_one_level_insert`, and
 * `UPDATE OR REPLACE` only against
 * `products_id_fixed_update`; no other trigger here, media's triggers on `products` included, is
 * tried with either. Nor is any concurrency claim: one connection, one process.
 */

/**
 * The other triggers a fully migrated venue carries: they stand in for the two foreign keys
 * `products.image` and `sections.image`, for `menu_version_images.filename`, keeping a photo a live
 * menu version or a queued edition names, and for the photo an include's folder names in
 * `section_members.folder_image`.
 * The payments guard holds fixed and set-once facts on the payment row.
 * Named here only because the assertion below is an EQUALITY over every non-append-only trigger.
 */
const IMAGE_REFERENCE_TRIGGERS = [
  "menu_version_images_media_image_fk_insert",
  "menu_version_images_media_image_fk_parent_delete",
  "menu_version_images_media_image_fk_parent_rename",
  "products_media_image_fk_insert",
  "products_media_image_fk_parent_delete",
  "products_media_image_fk_parent_rename",
  "products_media_image_fk_update",
  "section_members_media_image_fk_insert",
  "section_members_media_image_fk_parent_delete",
  "section_members_media_image_fk_parent_rename",
  "section_members_media_image_fk_update",
  "sections_media_image_fk_insert",
  "sections_media_image_fk_parent_delete",
  "sections_media_image_fk_parent_rename",
  "sections_media_image_fk_update",
];

/**
 * Every behavioural trigger the migrations create, pinned by name. SQLite has no
 * `BEFORE INSERT OR UPDATE`, so a rule covering more than one event is split and the suffix names
 * the event. A later migration that RECREATES a table drops its triggers silently, and
 * this list is what notices.
 */
const EXPECTED_TRIGGERS = [
  "collection_schedule_cancelled_delete",
  "collection_schedule_cancelled_update",
  "invoice_deliveries_customer_insert",
  "invoice_deliveries_customer_update",
  "parties_last_bill_number_no_decrease",
  "payments_guard_update",
  "payments_no_delete",
  "activity_log_refuse_update",
  "media_blobs_no_update",
  "party_allergy_guests_need_answer_insert",
  "party_allergy_guests_need_answer_update",
  "party_tables_join_number",
  "day_cutover_changes_no_update",
  "bill_payments_guard_update",
  "bill_payments_invoice_choice_insert",
  "bill_payments_no_delete",
  "waiter_floats_guard_update",
  "waiter_floats_no_delete",
  "device_profile_form_factor_locked",
  "devices_receipt_printer_kind_insert",
  "devices_receipt_printer_kind_update",
  "products_id_fixed_update",
  "products_variant_one_level_insert",
  "products_variant_parent_fixed_update",
  "sale_reissues_check_pair",
  "sale_settlements_check_coverage",
  "tenders_reject_post_settlement",
  "ticket_items_index_bill_delete",
  "ticket_items_index_bill_insert",
  "settings_venue_invoice_locales_insert",
  "settings_venue_invoice_locales_update",
  "working_order_lines_check_locales_insert",
  "working_order_lines_check_locales_update",
  "working_order_lines_check_variant_locales_insert",
  "working_order_lines_check_variant_locales_update",
  "working_order_lines_require_open_parent_delete",
  "working_order_lines_require_open_parent_insert",
  "working_order_lines_require_open_parent_update",
  "working_order_lines_cohort_fixed",
  "working_order_lines_index_bill_delete",
  "working_order_lines_index_bill_move",
  "working_orders_abandoned_clears_bill_discounts",
  "working_orders_dining_fixed",
  "working_orders_enforce_transition",
  "working_orders_invoice_type_insert",
  "working_orders_invoice_type_update",
  "working_orders_recipient_identity_insert",
  "working_orders_recipient_identity_update",
  "working_orders_reopened_from_insert",
  "working_orders_reopened_from_update",
  "working_orders_reopened_bill_held",
  "tenders_reject_reopened_bill",
  "sale_settlements_reject_reopened_bill",
  "bill_reopenings_check_insert",
  "bill_reopenings_guard_update",
  "bill_reopenings_no_delete",
  "sales_customer_correction_insert",
  "sales_recipient_identity_insert",
  "sales_restatement_names_latest",
  "sales_corrects_an_invoice",
  "sales_repeats_a_correction",
  "sales_returned_issue",
  "invoice_series_guard_update",
  "refunds_guard_update",
  "adjustment_refunds_require_sale_refund",
  "invoice_correction_refunds_require_sale_refund",
  "refunds_no_delete",
  "invoice_corrections_guard_update",
  "invoice_corrections_no_delete",
  "verifactu_identities_guard_update",
  "verifactu_identities_no_delete",
  "verifactu_sending_state_no_delete",
  "verifactu_submissions_guard_update",
  "verifactu_submissions_no_delete",
];

const scratch = [];
afterAll(() => {
  for (const dir of scratch) rmSync(dir, { recursive: true, force: true });
});

/** What the driver said, or `undefined` if the statement was accepted. */
function refusalFor(connection, statement) {
  try {
    connection.exec(statement);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** The driver's numeric class for a statement, or `undefined` if it was accepted. */
function errcodeFor(connection, statement) {
  try {
    connection.exec(statement);
    return undefined;
  } catch (error) {
    return error.errcode;
  }
}

const STAMP = "2026-09-22T10:00:00.000Z";

/**
 * Unique-index fodder: `working_order_lines` is unique on (`working_order_id`, `line_no`) and
 * `sales` on (`series_id`, `invoice_number`), and a case that collided on one would report a unique
 * violation where it meant to report a trigger. A REFUSED insert burns a number, which is harmless.
 */
let nextLineNo = 0;
let nextInvoiceNumber = 0;

/** A bill payment on `wo-open`, taken by card for 10.00. */
function billPayment(id, state) {
  const receivedAt = state === "received" ? `'${STAMP}'` : "null";
  return (
    `insert into bill_payments (id, working_order_id, submission_id, fingerprint, kind, method, ` +
    ` applied, tip, state, requested_by, source, device_id, created_at, received_at) ` +
    `values ('${id}', 'wo-open', '${id}', 'fp', 'contribution', 'card', 1000, 0, '${state}', ` +
    ` 'person', 'device', 'dev-active', '${STAMP}', ${receivedAt})`
  );
}

/** A pending card refund of 5.00 from bill payment `paymentId`, not yet sent. */
function billRefund(id, paymentId) {
  return (
    `insert into refunds (id, bill_payment_id, submission_id, fingerprint, ` +
    ` applied_amount, tip_amount, reason, authorized_by, requested_by, source, device_id, ` +
    ` node_id, method, provider, provider_payment_ref, state, send_count, created_at) ` +
    `values ('${id}', '${paymentId}', '${id}', 'fp', 500, 0, 'wrong item', 'person', 'person', ` +
    ` 'device', 'dev-active', 'node', 'card', 'stripe', '${id}', 'pending', 0, '${STAMP}')`
  );
}

/** A working order row, opened on `dev-active`. Callers name only what a case turns on. */
function workingOrder(id, status, extra = {}) {
  const settledAt = status === "settled" ? `'${STAMP}'` : "null";
  const collectedAt = extra.collectedAt ? `'${extra.collectedAt}'` : "null";
  const partyId = extra.partyId ? `'${extra.partyId}'` : "null";
  return (
    `insert into working_orders (id, source, device_id, order_number, status, opened_at, settled_at, collected_at, dining, party_id) ` +
    `values ('${id}', 'device', 'dev-active', (select coalesce(max(order_number), 0) + 1 from working_orders), '${status}', '${STAMP}', ${settledAt}, ${collectedAt}, 'eat_in', ${partyId})`
  );
}

/** A device enrolled at `STAMP`. */
function device(id, profileId, label, active) {
  return (
    `insert into devices (id, device_profile_id, label, token_hash, active, enrolled_at) ` +
    `values ('${id}', '${profileId}', '${label}', 'hash', ${active ? 1 : 0}, '${STAMP}')`
  );
}

/** A working-order line. `descriptions` and `variant_descriptions` arrive as JSON text. */
function line(id, orderId, descriptions, variantDescriptions = null) {
  const variant = variantDescriptions === null ? "null" : `'${variantDescriptions}'`;
  nextLineNo += 1;
  return (
    `insert into working_order_lines ` +
    `(id, working_order_id, line_no, name, descriptions, variant_descriptions, ` +
    ` quantity, unit_price_gross, line_total) ` +
    `values ('${id}', '${orderId}', ${nextLineNo}, 'Item', '${descriptions}', ${variant}, ` +
    ` 1000, 121, 121)`
  );
}

/** A sale, with `total` in whole cents. */
function sale(id, total, correctsSaleId = null) {
  const corrects = correctsSaleId === null ? "null" : `'${correctsSaleId}'`;
  nextInvoiceNumber += 1;
  return (
    `insert into sales (id, source, device_id, series_id, node_id, invoice_number, ` +
    ` issued_at, issued_offset_minutes, total, vat_breakdown, locale, invoice_locales, ` +
    ` fiscal_backend, fiscal_state, corrects_sale_id) ` +
    `values ('${id}', 'device', 'dev-active', 'series', 'node', ${nextInvoiceNumber}, '${STAMP}', 0, ${total}, '[]', 'es', ` +
    ` '["es"]', 'verifactu', 'recorded', ${corrects})`
  );
}

/** A corrective of `correctsSaleId` that replaces it in full. */
function replacement(id, total, correctsSaleId) {
  return sale(id, total, correctsSaleId)
    .replace("corrects_sale_id)", "corrects_sale_id, replaces_original)")
    .replace(/\)$/, ", 1)");
}

/** A restatement of `correctsSaleId` naming `restatesSaleId`, restated to 9.00. */
function restatement(id, correctsSaleId, restatesSaleId) {
  return sale(id, -100, correctsSaleId)
    .replace(
      "corrects_sale_id)",
      "corrects_sale_id, restates_sale_id, restated_total, restated_vat_breakdown)",
    )
    .replace(/\)$/, `, '${restatesSaleId}', 900, '[]')`);
}

/** A corrective of `correctsSaleId` issuing the correction `repeatsSaleId` again. */
function repeatOf(id, correctsSaleId, repeatsSaleId, total = 0) {
  return sale(id, total, correctsSaleId)
    .replace("corrects_sale_id)", "corrects_sale_id, correction_reason, repeats_sale_id)")
    .replace(/\)$/, `, 'article_80', '${repeatsSaleId}')`);
}

/** A corrective of `correctsSaleId`, written with a restatement's columns so it can share one. */
function correctiveBesideRestatements(id, total, correctsSaleId) {
  return sale(id, total, correctsSaleId)
    .replace(
      "corrects_sale_id)",
      "corrects_sale_id, restates_sale_id, restated_total, restated_vat_breakdown)",
    )
    .replace(/\)$/, ", null, null, null)");
}

/** A corrective of `correctsSaleId`, written with a replacement's columns so it can share one. */
function correctiveBesideReplacements(id, total, correctsSaleId, replacesOriginal) {
  return sale(id, total, correctsSaleId)
    .replace("corrects_sale_id)", "corrects_sale_id, replaces_original)")
    .replace(/\)$/, `, ${replacesOriginal})`);
}

/** One INSERT of every row of `statements`, which name the same columns. */
function oneInsert(...statements) {
  const [first, ...rest] = statements;
  return [
    first,
    ...rest.map((statement) => statement.slice(statement.indexOf(" values (") + 8)),
  ].join(", ");
}

/** A sale of `workingOrderId`, as issuing one files it. */
function saleOf(id, workingOrderId) {
  return sale(id, 0)
    .replace("corrects_sale_id)", "corrects_sale_id, working_order_id)")
    .replace(/\)$/, `, '${workingOrderId}')`);
}

/** An open party. Check constraints are off here, so `closed_at` need not follow `state`. */
function party(id) {
  return (
    `insert into parties (id, state, opened_at, opened_by, revision) ` +
    `values ('${id}', 'open', '${STAMP}', 'person', 0)`
  );
}

function table(id, label) {
  return (
    `insert into dining_tables (id, zone_id, label, created_at) ` +
    `values ('${id}', 'zone', '${label}', '${STAMP}')`
  );
}

function tender(id, saleId, amount, tip = 0) {
  return (
    `insert into tenders (id, sale_id, method, amount, tip_amount, settled_at) ` +
    `values ('${id}', '${saleId}', 'card', ${amount}, ${tip}, '${STAMP}')`
  );
}

/** The recorded maps before the venue drops its second receipt language. */
const OLD_TEXT = '{"es":"Plato","ca":"Plat"}';
const OLD_VARIANT = '{"es":"Grande","ca":"Gran"}';

/**
 * The fixture rows the cases below need, written straight into a migrated venue file.
 *
 * Foreign keys and check constraints are both OFF, as `append-only-triggers.test.ts` runs its own
 * seeding: one row can then stand for a parent this file does not care about, and a refusal cannot
 * be a CHECK constraint or a foreign key wearing a trigger's clothes. On this engine an
 * `ON DELETE RESTRICT` refusal arrives with the SAME numeric class as `RAISE(ABORT, …)`, so every
 * message is asserted in full rather than by class. Neither pragma touches triggers; the accepting
 * controls below run under the same two.
 */
function seed(connection) {
  const statements = [
    // Venue: one venue with TWO invoice locales, so "exactly the venue locales" has a set to be
    // wrong about in both directions.
    `insert into settings (module,version,revision,doc,updated_at) values ('venue',1,1,'{"invoiceLocales":["es","ca"]}','${STAMP}')`,

    // Working orders, one per case that changes an order's state.
    workingOrder("wo-open", "open"),
    workingOrder("wo-placed", "placed"),
    workingOrder("wo-settled", "settled"),
    workingOrder("wo-settled-extra", "settled"),
    workingOrder("wo-settled-revision", "settled"),
    workingOrder("wo-settled-party", "settled"),
    workingOrder("wo-settled-reopen", "settled"),
    workingOrder("wo-flip", "open"),
    workingOrder("wo-lines-update", "open"),
    workingOrder("wo-lines-delete", "open"),
    workingOrder("wo-orphaned-parent", "open"),

    // Lines written while their parent is still open, for the update and delete cases.
    line("line-open", "wo-open", '{"es":"Plato","ca":"Plat"}'),
    line("line-update", "wo-lines-update", '{"es":"Plato","ca":"Plat"}'),
    line("line-delete", "wo-lines-delete", '{"es":"Plato","ca":"Plat"}'),
    line("line-orphaned", "wo-orphaned-parent", '{"es":"Plato","ca":"Plat"}'),

    party("party-frozen"),
    table("dt-bystander", "6"),

    // Sales and their tenders. Every tender is written BEFORE any settlement, because
    // tenders_reject_post_settlement is one of the triggers under test.
    sale("sale-bare", 1000),
    sale("sale-covered", 1000),
    sale("sale-settled", 500),
    sale("sale-unsettled", 1000),
    sale("sale-tipped", 1000),
    sale("sale-tip-swallowed", 1000),
    sale("sale-corrected", 1000),
    sale("sale-rectifies", -300, "sale-corrected"),
    sale("sale-replaced", 1000),
    replacement("sale-replacement", 1000, "sale-replaced"),
    sale("sale-replacement-refund", -300, "sale-replacement"),
    tender("tender-covered", "sale-covered", 1000),
    tender("tender-settled", "sale-settled", 500),
    // Amount covers the sale AND the tip: 1000 + 100.
    tender("tender-tipped", "sale-tipped", 1100, 100),
    // Amount covers the sale but NOT the tip, which is the case a formula that dropped `tip_amount`
    // would accept.
    tender("tender-tip-swallowed", "sale-tip-swallowed", 1000, 100),
    // 1000 sale less a 300 rectificativa: a formula that ignored corrections would want 1000.
    tender("tender-corrected", "sale-corrected", 700),
    // A replacement repeats the 1000 and is left out; the 300 refunding it is netted in. Adding
    // every corrective would want 1700, leaving out the refund too would want 1000.
    tender("tender-replaced", "sale-replaced", 700),
    `insert into sale_settlements (id, sale_id, settled_at) values ('ss-seed', 'sale-settled', '${STAMP}')`,

    // Bill payments: one each to move, to decline, and to hold a tender, which blocks a decline.
    billPayment("bp-pending", "pending"),
    billPayment("bp-received", "received"),
    billPayment("bp-tendered", "received"),
    sale("sale-bill", 1000),
    `insert into tenders (id, sale_id, method, amount, tip_amount, settled_at, bill_payment_id) ` +
      `values ('tender-bill', 'sale-bill', 'card', 1000, 0, '${STAMP}', 'bp-tendered')`,
    billRefund("bpr-pending", "bp-received"),

    // Device profiles and one active device.
    `insert into device_profiles (id, name, form_factor, created_at, updated_at) ` +
      `values ('dp-used', 'Counter', 'till', '${STAMP}', '${STAMP}')`,
    `insert into device_profiles (id, name, form_factor, created_at, updated_at) ` +
      `values ('dp-free', 'Spare', 'till', '${STAMP}', '${STAMP}')`,
    device("dev-active", "dp-used", "Counter 1", true),
    `insert into device_profiles (id, name, form_factor, created_at, updated_at) ` +
      `values ('dp-drift', 'Caja que deriva', 'till', '${STAMP}', '${STAMP}')`,
    device("dev-off", "dp-drift", "Caja 4", false),

    workingOrder("wo-served-placed", "open"),
    workingOrder("wo-served-settled", "open"),
    workingOrder("wo-served-orphan", "open"),
    workingOrder("wo-served-open", "open"),
    workingOrder("wo-served-relocale", "open"),
    line("line-served-placed", "wo-served-placed", '{"es":"Plato","ca":"Plat"}'),
    line("line-served-settled", "wo-served-settled", '{"es":"Plato","ca":"Plat"}'),
    line("line-served-frozen", "wo-served-settled", '{"es":"Plato","ca":"Plat"}'),
    line("line-served-unchanged", "wo-served-settled", '{"es":"Plato","ca":"Plat"}'),
    line("line-served-reparent", "wo-served-settled", '{"es":"Plato","ca":"Plat"}'),
    line("line-served-orphan", "wo-served-orphan", '{"es":"Plato","ca":"Plat"}'),
    line("line-served-open", "wo-served-open", '{"es":"Plato","ca":"Plat"}'),
    line("line-open-moves", "wo-served-open", '{"es":"Plato","ca":"Plat"}'),
    line("line-served-relocale", "wo-served-relocale", '{"es":"Plato","ca":"Plat"}'),
    `update working_orders set status = 'placed' where id = 'wo-served-placed'`,

    // Presented bills that move whole (P14): each allowed case writes a row of its own, so no case's
    // write changes what another case reads. The refusals share rows, since a refused write
    // changes nothing.
    workingOrder("wo-moves-party", "open"),
    workingOrder("wo-moves-delivery", "open"),
    workingOrder("wo-moves-revision", "open"),
    workingOrder("wo-moves-frozen", "open"),
    workingOrder("wo-moves-lines", "open"),
    line("line-moves-into-group", "wo-moves-lines", '{"es":"Plato","ca":"Plat"}'),
    line("line-moves-out-of-group", "wo-moves-lines", '{"es":"Plato","ca":"Plat"}'),
    line("line-moves-frozen", "wo-moves-lines", '{"es":"Plato","ca":"Plat"}'),
    line("line-moves-deleted", "wo-moves-lines", '{"es":"Plato","ca":"Plat"}'),
    `update working_order_lines set group_id = 'group' where id = 'line-moves-out-of-group'`,
    `update working_orders set status = 'placed' ` +
      `where id in ('wo-moves-party', 'wo-moves-delivery', 'wo-moves-revision', ` +
      `'wo-moves-frozen', 'wo-moves-lines')`,
    `update working_orders set status = 'settled', settled_at = '${STAMP}' ` +
      `where id in ('wo-served-settled', 'wo-served-orphan', 'wo-served-relocale')`,

    // Lines for the sent-stamp exception: a line sent to the kitchen after its bill was presented or
    // paid.
    // `line-sent-stamped` was sent while its order was open.
    workingOrder("wo-sent-placed", "open"),
    workingOrder("wo-sent-settled", "open"),
    workingOrder("wo-sent-abandoned", "open"),
    line("line-sent-placed", "wo-sent-placed", '{"es":"Plato","ca":"Plat"}'),
    line("line-sent-placed-frozen", "wo-sent-placed", '{"es":"Plato","ca":"Plat"}'),
    line("line-sent-settled", "wo-sent-settled", '{"es":"Plato","ca":"Plat"}'),
    line("line-sent-frozen", "wo-sent-settled", '{"es":"Plato","ca":"Plat"}'),
    line("line-sent-stamped", "wo-sent-settled", '{"es":"Plato","ca":"Plat"}'),
    line("line-late-period-settled", "wo-sent-settled", '{"es":"Plato","ca":"Plat"}'),
    `update working_order_lines set menu_item_id = 'offer' where id = 'line-late-period-settled'`,
    line("line-late-id-settled", "wo-sent-settled", '{"es":"Plato","ca":"Plat"}'),
    `update working_order_lines set menu_item_id = 'offer', late_period_id = 'lunch-period'
     where id = 'line-late-id-settled'`,
    line("line-late-settled", "wo-sent-settled", '{"es":"Plato","ca":"Plat"}'),
    `update working_order_lines set menu_item_id = 'offer' where id = 'line-late-settled'`,
    line("line-sent-abandoned", "wo-sent-abandoned", '{"es":"Plato","ca":"Plat"}'),
    `update working_order_lines set sent_at = '${STAMP}', menu_item_id = 'offer' where id = 'line-sent-stamped'`,
    `update working_orders set status = 'placed' where id = 'wo-sent-placed'`,
    `update working_orders set status = 'settled', settled_at = '${STAMP}' ` +
      `where id = 'wo-sent-settled'`,
    `update working_orders set status = 'abandoned' where id = 'wo-sent-abandoned'`,

    // An order's way of selling: one still free to change, one whose line the kitchen has.
    workingOrder("wo-dining-free", "open"),
    workingOrder("wo-dining-sent", "open"),
    line("line-dining-sent", "wo-dining-sent", '{"es":"Plato","ca":"Plat"}'),
    `update working_order_lines set sent_at = '${STAMP}' where id = 'line-dining-sent'`,

    // A venue whose invoice locales change once every line below is written, as a receipt-language
    // change leaves them. Lines carrying a variant map reach both locale triggers; the `plain` ones
    // reach only the descriptions trigger, so its refusal is the one that comes back.
    workingOrder("wo-text-a", "open"),
    workingOrder("wo-text-b", "open"),
    workingOrder("wo-text-paid", "open"),
    workingOrder("wo-text-placed", "open"),
    line("line-text-paid-served", "wo-text-paid", OLD_TEXT, OLD_VARIANT),
    line("line-text-paid-sent", "wo-text-paid", OLD_TEXT, OLD_VARIANT),
    line("line-text-placed", "wo-text-placed", OLD_TEXT, OLD_VARIANT),
    line("line-text-open", "wo-text-a", OLD_TEXT, OLD_VARIANT),
    line("line-text-plain", "wo-text-a", OLD_TEXT),
    line("line-text-variant", "wo-text-a", OLD_TEXT, OLD_VARIANT),
    line("line-text-plain-move", "wo-text-a", OLD_TEXT),
    line("line-text-variant-move", "wo-text-a", OLD_TEXT, OLD_VARIANT),
    `update working_orders set status = 'settled', settled_at = '${STAMP}' where id = 'wo-text-paid'`,
    `update working_orders set status = 'placed' where id = 'wo-text-placed'`,
  ];
  for (const statement of statements) connection.exec(statement);
}

/** A venue directory the product migrated, reopened raw and seeded. */
async function migratedDatabase() {
  const directory = mkdtempSync(join(tmpdir(), "wt-behavioural-guard-"));
  scratch.push(directory);
  await applyMigrations(directory, migrationOptionsFor(orderedMigrationSets(ALL_MODULES), null));
  const connection = new DatabaseSync(join(directory, "venue.db"));
  connection.exec("pragma recursive_triggers = on");
  connection.exec("pragma foreign_keys = off");
  connection.exec("pragma ignore_check_constraints = on");
  seed(connection);
  return connection;
}

const connection = await migratedDatabase();
const relocaled = await migratedDatabase();
relocaled.exec(
  `update settings set doc = json_set(doc, '$.invoiceLocales', json('["es"]')) where module = 'venue'`,
);
afterAll(() => {
  connection.close();
  relocaled.close();
});

describe("the behavioural triggers a migrated venue file carries", () => {
  it("creates exactly the triggers this file pins, and no others", () => {
    const created = connection
      .prepare(`select name from sqlite_master where type = 'trigger' order by name`)
      .all()
      .map((row) => String(row.name))
      .filter(
        (name) => !name.endsWith("_append_only_update") && !name.endsWith("_append_only_delete"),
      );
    expect(created).toEqual([...EXPECTED_TRIGGERS, ...IMAGE_REFERENCE_TRIGGERS].sort());
  });
});

describe("invoice_series_guard_update", () => {
  it("fixes the series identity and only lets its retirement be set once", () => {
    connection.exec(`insert into invoice_series (id, node_id, code)
      values ('series-guard', 'node', 'GUARD')`);
    for (const set of [
      "id = 'different-series'",
      "node_id = 'different-node'",
      "code = 'DIFFERENT'",
      "purpose = 'corrective'",
    ]) {
      expect(
        refusalFor(connection, `update invoice_series set ${set} where id = 'series-guard'`),
      ).toBe(INVOICE_SERIES_CHANGE_REFUSAL);
    }
    expect(
      refusalFor(
        connection,
        `update invoice_series set retired_at = '${STAMP}' where id = 'series-guard'`,
      ),
    ).toBeUndefined();
    expect(
      connection
        .prepare("select retired_at as at from invoice_series where id = ?")
        .get("series-guard").at,
    ).toBe(STAMP);
    for (const retiredAt of ["null", "'2026-09-23T10:00:00.000Z'"]) {
      expect(
        refusalFor(
          connection,
          `update invoice_series set retired_at = ${retiredAt} where id = 'series-guard'`,
        ),
      ).toBe(INVOICE_SERIES_CHANGE_REFUSAL);
    }
  });

  it("allows deleting an unused series and keeps one a sale references", () => {
    connection.exec(
      "insert into invoice_series (id, node_id, code) values ('unused-series', 'node', 'UNUSED'), ('series', 'node', 'USED')",
    );
    connection.exec("pragma foreign_keys = on");
    try {
      expect(
        refusalFor(connection, "delete from invoice_series where id = 'unused-series'"),
      ).toBeUndefined();
      expect(refusalFor(connection, "delete from invoice_series where id = 'series'")).toBe(
        "FOREIGN KEY constraint failed",
      );
    } finally {
      connection.exec("pragma foreign_keys = off");
    }
  });
});

describe("VeriFactu identity guards", () => {
  const identity = "where id = 'identity-guard'";
  const change = (set) =>
    refusalFor(connection, `update verifactu_identities set ${set} ${identity}`);

  it("holds the identity and its approval fixed, and permits one revocation followed by activation", () => {
    connection.exec(`insert into verifactu_identities
      (id, node_id, nif, id_sistema_informatico, numero_instalacion, registrado_en,
       environment, event_key, allocation_key, allocation, approval, bases, result)
      values ('identity-guard', 'identity-node', '50000000R', 'WT', 'first', '${STAMP}',
              'preproduction', 'event', 'allocation', '{}', '{}', '[]', '{}')`);
    for (const set of [
      "id = 'other'",
      "node_id = 'other'",
      "nif = '60000000J'",
      "id_sistema_informatico = 'WX'",
      "numero_instalacion = 'other'",
      "registrado_en = '2026-09-22T09:00:00.000Z'",
      "environment = 'production'",
      "event_key = 'other'",
      "allocation_key = 'other'",
      "allocation = '{\"changed\":true}'",
      "approval = '{\"changed\":true}'",
      "bases = '[{}]'",
      "result = '{\"changed\":true}'",
    ]) {
      expect(change(set), set).toBe(IDENTITY_CHANGE_REFUSAL);
    }
    expect(change(`revocado_en = '${STAMP}'`)).toBeUndefined();
    expect(change("revocado_en = '2026-09-22T11:00:00.000Z'")).toBe(IDENTITY_CHANGE_REFUSAL);
    expect(change("revocado_en = null")).toBe(IDENTITY_CHANGE_REFUSAL);
    connection.exec(`insert into verifactu_identities
      (id, node_id, nif, id_sistema_informatico, numero_instalacion, registrado_en,
       environment, event_key, allocation_key, allocation, approval, bases, result)
      values ('identity-replacement', 'identity-node', '50000000R', 'WT', 'second', '${STAMP}',
              'preproduction', 'replacement-event', 'replacement-allocation', '{}', '{}', '[]', '{}')`);
    expect(
      connection
        .prepare(
          `select id, revocado_en from verifactu_identities
        where node_id = 'identity-node' order by id`,
        )
        .all(),
    ).toEqual([
      { id: "identity-guard", revocado_en: STAMP },
      { id: "identity-replacement", revocado_en: null },
    ]);
  });

  it("keeps an unused installation name and refuses to add an approval later", () => {
    connection.exec(`insert into verifactu_identities
      (id, node_id, nif, id_sistema_informatico, numero_instalacion, registrado_en)
      values ('identity-unallocated', 'unallocated-node', '50000000R', 'WT', 'unused', '${STAMP}')`);
    const row = "where id = 'identity-unallocated'";
    expect(
      refusalFor(
        connection,
        `update verifactu_identities set environment = 'preproduction',
      event_key = 'later-event', allocation_key = 'later-allocation', allocation = '{}',
      approval = '{}', bases = '[]', result = '{}' ${row}`,
      ),
    ).toBe(IDENTITY_CHANGE_REFUSAL);
    expect(refusalFor(connection, `delete from verifactu_identities ${row}`)).toBe(
      IDENTITY_DELETE_REFUSAL,
    );
    expect(connection.prepare(`select event_key from verifactu_identities ${row}`).get()).toEqual({
      event_key: null,
    });
  });
});

describe("VeriFactu submission guards", () => {
  it("retains the submission, its case and its resolution while delivery state can move", () => {
    const row = "where registro_id = 'submission-guard'";
    const change = (set) =>
      refusalFor(connection, `update verifactu_submissions set ${set} ${row}`);
    const refusal = SUBMISSION_CHANGE_REFUSAL;
    connection.exec(`insert into verifactu_submissions (registro_id, proximo_intento_en)
      values ('submission-guard', '${STAMP}')`);
    expect(change("registro_id = 'other'")).toBe(refusal);
    expect(
      change(
        `case_cause = 'fiscal.registro_rechazado', case_evidence = '{}', case_opened_at = '${STAMP}', case_open_seq = 1`,
      ),
    ).toBeUndefined();
    for (const column of ["case_cause", "case_evidence", "case_opened_at"]) {
      expect(change(`${column} = null`), column).toBe(refusal);
    }
    expect(change("case_open_seq = 2")).toBe(refusal);
    expect(
      change(`case_resolved_at = '${STAMP}', case_resolved_by = 'person',
      case_resolution_action = 'corrected', case_resolution_key = 'action',
      case_remedy_registro_id = 'remedy'`),
    ).toBeUndefined();
    for (const column of [
      "case_resolved_at",
      "case_resolved_by",
      "case_resolution_action",
      "case_resolution_key",
      "case_remedy_registro_id",
    ]) {
      expect(change(`${column} = null`), column).toBe(refusal);
    }
    expect(
      change(`estado = 'aceptado', intentos = 1, proximo_intento_en = '2026-09-22T11:00:00.000Z',
      csv = 'csv', codigo_error = '1112', mensaje_error = 'date', enviado_en = '${STAMP}',
      confirmado_en = '${STAMP}', incidencia = 1, technical_incidence = 1,
      reconciled_resubmit_at = '${STAMP}'`),
    ).toBeUndefined();
    expect(refusalFor(connection, `delete from verifactu_submissions ${row}`)).toBe(
      SUBMISSION_DELETE_REFUSAL,
    );
    expect(
      connection
        .prepare(`select estado, case_resolution_action from verifactu_submissions ${row}`)
        .get(),
    ).toEqual({
      estado: "aceptado",
      case_resolution_action: "corrected",
    });
  });
});

it("keeps the sending gate while the drainer can update its wait and clear an incident", () => {
  connection.exec(`insert into verifactu_sending_state
    (id, proximo_envio_en, tiempo_espera_seg, technical_incident_token)
    values (1, '${STAMP}', 60, 'incident')`);
  const next = "2026-09-22T11:00:00.000Z";
  connection.exec(`insert into verifactu_sending_state (id, proximo_envio_en, tiempo_espera_seg)
    values (1, '${next}', 90)
    on conflict (id) do update set
      proximo_envio_en = excluded.proximo_envio_en, tiempo_espera_seg = excluded.tiempo_espera_seg`);
  connection.exec(`update verifactu_sending_state set technical_incident_token = null
    where id = 1 and technical_incident_token = 'incident'`);
  expect(refusalFor(connection, "delete from verifactu_sending_state where id = 1")).toBe(
    SENDING_STATE_DELETE_REFUSAL,
  );
  expect(connection.prepare("select * from verifactu_sending_state").all()).toEqual([
    {
      id: 1,
      proximo_envio_en: next,
      tiempo_espera_seg: 90,
      technical_incident_token: null,
      certificate_refused_fingerprint: null,
      certificate_refused_at: null,
    },
  ]);
});

describe("media_blobs_no_update", () => {
  it("refuses changes while allowing an unreferenced blob to be inserted and deleted", () => {
    const hash = "a".repeat(64);
    connection.exec(
      `insert into media_blobs (hash, format, bytes) values ('${hash}', 'png', x'01')`,
    );
    expect(refusalFor(connection, `update media_blobs set bytes=x'02' where hash='${hash}'`)).toBe(
      "media_blobs rows are never changed",
    );
    expect(
      connection.prepare(`select bytes from media_blobs where hash=?`).get(hash).bytes,
    ).toEqual(new Uint8Array([1]));
    expect(refusalFor(connection, `delete from media_blobs where hash='${hash}'`)).toBeUndefined();
    expect(
      connection.prepare(`select hash from media_blobs where hash=?`).get(hash),
    ).toBeUndefined();
  });
});

describe("recipient identity guards", () => {
  it("refuses a sale document with no identifier and accepts a complete independent identity", () => {
    const invalid = sale("identity-invalid-sale", 100)
      .replace(
        "corrects_sale_id)",
        "corrects_sale_id, counterparty_identifier_type, counterparty_identifier_country_code)",
      )
      .replace(/null\)$/, "null, 'passport', 'FR')");
    expect(refusalFor(connection, invalid)).toBe("recipient identity is incomplete");
    const valid = sale("identity-valid-sale", 100)
      .replace(
        "corrects_sale_id)",
        "corrects_sale_id, counterparty_tax_id, counterparty_identifier_type, counterparty_identifier_country_code)",
      )
      .replace(/null\)$/, "null, ' Ab-09 /xy ', 'passport', 'FR')");
    expect(refusalFor(connection, valid)).toBeUndefined();
    expect(
      connection
        .prepare(
          `select counterparty_tax_id as value, counterparty_identifier_type as kind,
      counterparty_identifier_country_code as issuer from sales where id = 'identity-valid-sale'`,
        )
        .get(),
    ).toEqual({ value: " Ab-09 /xy ", kind: "passport", issuer: "FR" });
  });

  it("refuses an incomplete order document at insert and update", () => {
    const invalid = workingOrder("identity-invalid-order", "open")
      .replace("party_id)", "party_id, recipient_identifier_type)")
      .replace(/null\)$/, "null, 'passport')");
    expect(refusalFor(connection, invalid)).toBe("recipient identity is incomplete");
    connection.exec(workingOrder("identity-updated-order", "open"));
    expect(
      refusalFor(
        connection,
        `update working_orders set recipient_identifier_type = 'passport'
      where id = 'identity-updated-order'`,
      ),
    ).toBe("recipient identity is incomplete");
    expect(
      refusalFor(
        connection,
        `update working_orders set invoice_type = 'F1', recipient_tax_id = ' Ab-09 /xy ',
      recipient_identifier_type = 'passport', recipient_identifier_country_code = 'FR'
      where id = 'identity-updated-order'`,
      ),
    ).toBeUndefined();
  });
});

describe("sales_restatement_names_latest", () => {
  it("refuses a restatement naming a sale of another invoice", () => {
    connection.exec(sale("restate-target-a", 1000));
    connection.exec(sale("restate-target-b", 1000));
    expect(
      refusalFor(connection, restatement("restate-wrong", "restate-target-a", "restate-target-b")),
    ).toBe(RESTATEMENT_TARGET_REFUSAL);
  });

  it("refuses a restatement of an invoice corrected by differences", () => {
    connection.exec(sale("restate-differenced", 1000));
    connection.exec(sale("restate-difference", -100, "restate-differenced"));
    expect(
      refusalFor(
        connection,
        restatement("restate-late", "restate-differenced", "restate-differenced"),
      ),
    ).toBe(RESTATEMENT_AFTER_DIFFERENCES_REFUSAL);
  });

  it("accepts an invoice, its restatement, and a restatement of that", () => {
    connection.exec(sale("restate-chain", 1000));
    expect(
      refusalFor(connection, restatement("restate-r1", "restate-chain", "restate-chain")),
    ).toBeUndefined();
    expect(
      refusalFor(connection, restatement("restate-r2", "restate-chain", "restate-r1")),
    ).toBeUndefined();
  });

  it("refuses two restatements in one INSERT naming each other", () => {
    connection.exec(sale("restate-cycled", 1000));
    expect(
      refusalFor(
        connection,
        oneInsert(
          restatement("restate-cycle-a", "restate-cycled", "restate-cycle-b"),
          restatement("restate-cycle-b", "restate-cycled", "restate-cycle-a"),
        ),
      ),
    ).toBe(RESTATEMENT_TARGET_REFUSAL);
  });

  it("accepts a restatement and a restatement of it in one INSERT, in that order", () => {
    connection.exec(sale("restate-together", 1000));
    expect(
      refusalFor(
        connection,
        oneInsert(
          restatement("restate-together-r1", "restate-together", "restate-together"),
          restatement("restate-together-r2", "restate-together", "restate-together-r1"),
        ),
      ),
    ).toBeUndefined();
  });
});

describe("sales_corrects_an_invoice", () => {
  it("refuses a corrective of a restatement", () => {
    connection.exec(sale("corrects-original", 1000));
    connection.exec(restatement("corrects-restated", "corrects-original", "corrects-original"));
    expect(refusalFor(connection, sale("corrects-second", -50, "corrects-restated"))).toBe(
      CORRECTS_A_RESTATEMENT_REFUSAL,
    );
  });

  it("refuses a restatement of a correction by differences", () => {
    connection.exec(sale("restates-differenced", 1000));
    connection.exec(sale("restates-difference", -100, "restates-differenced"));
    expect(
      refusalFor(
        connection,
        restatement("restates-the-difference", "restates-difference", "restates-difference"),
      ),
    ).toBe(CORRECTS_A_CORRECTION_REFUSAL);
  });

  it("refuses a corrective in one INSERT before the restatement it corrects", () => {
    connection.exec(sale("corrects-ahead-original", 1000));
    expect(
      refusalFor(
        connection,
        oneInsert(
          correctiveBesideRestatements("corrects-ahead", -50, "corrects-ahead-restated"),
          restatement(
            "corrects-ahead-restated",
            "corrects-ahead-original",
            "corrects-ahead-original",
          ),
        ),
      ),
    ).toBe(CORRECTS_A_RESTATEMENT_REFUSAL);
  });

  it("refuses a corrective of a correction by differences", () => {
    connection.exec(sale("corrects-differenced", 1000));
    connection.exec(sale("corrects-difference", -100, "corrects-differenced"));
    expect(refusalFor(connection, sale("corrects-difference-fix", 50, "corrects-difference"))).toBe(
      CORRECTS_A_CORRECTION_REFUSAL,
    );
    expect(
      refusalFor(connection, replacement("corrects-difference-swap", 900, "corrects-difference")),
    ).toBe(CORRECTS_A_CORRECTION_REFUSAL);
  });

  it("refuses a corrective in one INSERT before the correction by differences it corrects", () => {
    connection.exec(sale("corrects-before-original", 1000));
    expect(
      refusalFor(
        connection,
        oneInsert(
          correctiveBesideReplacements("corrects-before", 50, "corrects-before-difference", 0),
          correctiveBesideReplacements(
            "corrects-before-difference",
            -100,
            "corrects-before-original",
            0,
          ),
        ),
      ),
    ).toBe(CORRECTS_A_CORRECTION_REFUSAL);
  });

  it("accepts a corrective in one INSERT before the replacement it corrects", () => {
    connection.exec(sale("corrects-before-replaced", 1000));
    expect(
      refusalFor(
        connection,
        oneInsert(
          correctiveBesideReplacements("corrects-before-fix", -100, "corrects-before-swap", 0),
          correctiveBesideReplacements("corrects-before-swap", 1000, "corrects-before-replaced", 1),
        ),
      ),
    ).toBeUndefined();
  });

  it("accepts a corrective of an ordinary sale and of a replacement", () => {
    connection.exec(sale("corrects-plain", 1000));
    expect(
      refusalFor(connection, sale("corrects-plain-fix", -100, "corrects-plain")),
    ).toBeUndefined();
    connection.exec(replacement("corrects-replacing", 1000, "corrects-plain"));
    expect(
      refusalFor(connection, sale("corrects-replacing-fix", -100, "corrects-replacing")),
    ).toBeUndefined();
  });
});

describe("a correction issued again", () => {
  it("accepts one naming a correction, and one naming that repeat", () => {
    connection.exec(sale("repeats-billed", 1000));
    connection.exec(sale("repeats-refused", -100, "repeats-billed"));
    expect(
      refusalFor(connection, repeatOf("repeats-first", "repeats-billed", "repeats-refused")),
    ).toBeUndefined();
    expect(
      refusalFor(connection, repeatOf("repeats-again", "repeats-billed", "repeats-first")),
    ).toBeUndefined();
  });

  it("refuses one naming an invoice", () => {
    connection.exec(sale("repeats-invoice", 1000));
    expect(
      refusalFor(connection, repeatOf("repeats-an-invoice", "repeats-invoice", "repeats-invoice")),
    ).toBe(REPEATS_NO_CORRECTION_REFUSAL);
  });

  it("refuses one naming a replacement", () => {
    connection.exec(sale("repeats-replaced", 1000));
    connection.exec(replacement("repeats-replacement", 1000, "repeats-replaced"));
    expect(
      refusalFor(
        connection,
        repeatOf("repeats-a-replacement", "repeats-replaced", "repeats-replacement"),
      ),
    ).toBe(REPEATS_NO_CORRECTION_REFUSAL);
  });

  it("refuses one naming itself", () => {
    connection.exec(sale("repeats-self-billed", 1000));
    expect(
      refusalFor(connection, repeatOf("repeats-self", "repeats-self-billed", "repeats-self")),
    ).toBe(REPEATS_NO_CORRECTION_REFUSAL);
  });

  it("refuses a second one naming the same correction", () => {
    connection.exec(sale("repeats-twice-billed", 1000));
    connection.exec(sale("repeats-twice-refused", -100, "repeats-twice-billed"));
    connection.exec(repeatOf("repeats-once", "repeats-twice-billed", "repeats-twice-refused"));
    expect(
      refusalFor(
        connection,
        repeatOf("repeats-twice", "repeats-twice-billed", "repeats-twice-refused"),
      ),
    ).toBe("UNIQUE constraint failed: sales.repeats_sale_id, sales.node_id");
  });

  it("refuses one carrying money", () => {
    connection.exec(sale("repeats-money-billed", 1000));
    connection.exec(sale("repeats-money-refused", -100, "repeats-money-billed"));
    connection.exec("pragma ignore_check_constraints = off");
    try {
      expect(
        refusalFor(
          connection,
          repeatOf("repeats-money", "repeats-money-billed", "repeats-money-refused", -100),
        ),
      ).toBe("CHECK constraint failed: sales_repeats_ck");
      expect(
        refusalFor(
          connection,
          repeatOf("repeats-no-money", "repeats-money-billed", "repeats-money-refused"),
        ),
      ).toBeUndefined();
    } finally {
      connection.exec("pragma ignore_check_constraints = on");
    }
  });
});

describe("sale_settlements_check_coverage", () => {
  it("refuses a settlement whose tenders do not cover the sale", () => {
    expect(
      refusalFor(
        connection,
        `insert into sale_settlements (id, sale_id, settled_at) values ('ss-bare', 'sale-bare', '${STAMP}')`,
      ),
    ).toBe(COVERAGE_REFUSAL);
  });

  it("raises through the trigger class, not through a foreign key", () => {
    expect(
      errcodeFor(
        connection,
        `insert into sale_settlements (id, sale_id, settled_at) values ('ss-bare2', 'sale-bare', '${STAMP}')`,
      ),
    ).toBe(1811);
  });

  it("accepts a settlement whose tenders cover the sale", () => {
    expect(
      refusalFor(
        connection,
        `insert into sale_settlements (id, sale_id, settled_at) values ('ss-cov', 'sale-covered', '${STAMP}')`,
      ),
    ).toBeUndefined();
  });

  it("counts the tip on top of the sale, so a tip a tender swallowed is refused", () => {
    expect(
      refusalFor(
        connection,
        `insert into sale_settlements (id, sale_id, settled_at) values ('ss-tip-ok', 'sale-tipped', '${STAMP}')`,
      ),
    ).toBeUndefined();
    expect(
      refusalFor(
        connection,
        `insert into sale_settlements (id, sale_id, settled_at) values ('ss-tip-bad', 'sale-tip-swallowed', '${STAMP}')`,
      ),
    ).toBe(COVERAGE_REFUSAL);
  });

  it("nets in a rectificativa that corrects the sale", () => {
    expect(
      refusalFor(
        connection,
        `insert into sale_settlements (id, sale_id, settled_at) values ('ss-corr', 'sale-corrected', '${STAMP}')`,
      ),
    ).toBeUndefined();
  });

  it("leaves out a replacement and nets in the refunds of it", () => {
    expect(
      refusalFor(
        connection,
        `insert into sale_settlements (id, sale_id, settled_at) values ('ss-replaced', 'sale-replaced', '${STAMP}')`,
      ),
    ).toBeUndefined();
  });

  // The rule says nothing when the sale row is gone. Pinned because it is the branch a rewrite
  // would most easily turn into a refusal.
  it("says nothing about a settlement whose sale row does not exist", () => {
    expect(
      refusalFor(
        connection,
        `insert into sale_settlements (id, sale_id, settled_at) values ('ss-ghost', 'ghost-sale', '${STAMP}')`,
      ),
    ).toBeUndefined();
  });
});

describe("tenders_reject_post_settlement", () => {
  it("refuses a tender once the sale is settled", () => {
    expect(refusalFor(connection, tender("tender-late", "sale-settled", 100))).toBe(
      POST_SETTLEMENT_REFUSAL,
    );
  });

  it("accepts a tender while the sale is unsettled", () => {
    expect(refusalFor(connection, tender("tender-early", "sale-unsettled", 100))).toBeUndefined();
  });
});

describe("working_orders_enforce_transition", () => {
  it("refuses a placed order going back to open", () => {
    expect(
      refusalFor(connection, `update working_orders set status = 'open' where id = 'wo-placed'`),
    ).toBe(TRANSITION_REFUSAL);
  });

  it("refuses a settled order going back to open", () => {
    expect(
      refusalFor(
        connection,
        `update working_orders set status = 'open' where id = 'wo-settled-reopen'`,
      ),
    ).toBe(TRANSITION_REFUSAL);
  });

  it("accepts an open order moving to placed", () => {
    expect(
      refusalFor(connection, `update working_orders set status = 'placed' where id = 'wo-flip'`),
    ).toBeUndefined();
  });

  it("accepts the kitchen-handover stamp on a settled order", () => {
    expect(
      refusalFor(
        connection,
        `update working_orders set collected_at = '${STAMP}' where id = 'wo-settled'`,
      ),
    ).toBeUndefined();
  });

  it("refuses the handover stamp when anything else changes with it", () => {
    expect(
      refusalFor(
        connection,
        `update working_orders set collected_at = '${STAMP}', label = 'renamed' ` +
          `where id = 'wo-settled-extra'`,
      ),
    ).toBe(TRANSITION_REFUSAL);
  });

  it("refuses the handover stamp when the order's revision changes with it", () => {
    expect(
      refusalFor(
        connection,
        `update working_orders set collected_at = '${STAMP}', revision = revision + 1 ` +
          `where id = 'wo-settled-revision'`,
      ),
    ).toBe(TRANSITION_REFUSAL);
  });

  it("refuses the handover stamp when the order's party changes with it", () => {
    expect(
      refusalFor(
        connection,
        `update working_orders set collected_at = '${STAMP}', party_id = 'party-frozen' ` +
          `where id = 'wo-settled-party'`,
      ),
    ).toBe(TRANSITION_REFUSAL);
  });
});

describe("working_orders_dining_fixed", () => {
  it("refuses an open order's way of selling changing once a line is sent", () => {
    expect(
      refusalFor(
        connection,
        `update working_orders set dining = 'takeaway' where id = 'wo-dining-sent'`,
      ),
    ).toBe(DINING_FIXED_REFUSAL);
  });

  it("accepts it on an open order nothing has fixed", () => {
    expect(
      refusalFor(
        connection,
        `update working_orders set dining = 'takeaway' where id = 'wo-dining-free'`,
      ),
    ).toBeUndefined();
  });
});

describe("working_orders_reopened_from_*", () => {
  it("refuses an insert naming the bill it reopens", () => {
    expect(
      refusalFor(
        connection,
        `insert into working_orders (id, source, device_id, order_number, status, opened_at, dining, reopened_from) ` +
          `values ('wo-reopen-insert', 'device', 'dev-active', (select max(order_number) + 1 from working_orders), 'open', '${STAMP}', 'eat_in', 'wo-placed')`,
      ),
    ).toBe(REOPENED_FROM_REFUSAL);
  });

  it("refuses linking an open bill to a bill that is not placed", () => {
    connection.exec(workingOrder("wo-reopen-unplaced", "open"));
    expect(
      refusalFor(
        connection,
        `update working_orders set reopened_from = 'wo-settled' where id = 'wo-reopen-unplaced'`,
      ),
    ).toBe(REOPENED_FROM_REFUSAL);
  });

  it("links an open bill to a placed one once, and refuses changing or clearing it", () => {
    connection.exec(workingOrder("wo-reopen-linked", "open"));
    connection.exec(workingOrder("wo-reopen-printed", "placed"));
    expect(
      refusalFor(
        connection,
        `update working_orders set reopened_from = 'wo-reopen-printed' where id = 'wo-reopen-linked'`,
      ),
    ).toBeUndefined();
    for (const value of ["'wo-placed'", "null"])
      expect(
        refusalFor(
          connection,
          `update working_orders set reopened_from = ${value} where id = 'wo-reopen-linked'`,
        ),
      ).toBe(REOPENED_FROM_REFUSAL);
  });
});

/**
 * The columns of `working_orders` the placed → placed exception's list does not name: `status`,
 * which it requires to stay `placed`, and the columns a move may change.
 */
const MOVABLE_ORDER_COLUMNS = new Set([
  "status",
  "party_id",
  "delivery_table_id",
  "revision",
  "bill_number",
  "bill_name",
  "editor_id",
  "editor_version",
  "zone_id",
  "department_id",
  "service_mode",
]);
/** Every column of `working_orders` a presented bill's move must leave as it is. */
const FROZEN_PLACED_ORDER_COLUMNS = connection
  .prepare(`select name from pragma_table_info('working_orders') order by cid`)
  .all()
  .map((row) => String(row.name))
  .filter((name) => !MOVABLE_ORDER_COLUMNS.has(name));

describe("working_orders_enforce_transition's exception for a presented bill", () => {
  it("reads the table's columns, so the per-column cases below are not vacuous", () => {
    expect(FROZEN_PLACED_ORDER_COLUMNS).toEqual(
      expect.arrayContaining(["id", "label", "settled_at"]),
    );
  });

  it("accepts a presented bill changing its party alone", () => {
    expect(
      refusalFor(
        connection,
        `update working_orders set party_id = 'party-frozen' where id = 'wo-moves-party'`,
      ),
    ).toBeUndefined();
  });

  it("accepts a presented bill losing its delivery table alone", () => {
    connection.exec(
      `update working_orders set delivery_table_id = 'dt-bystander' where id = 'wo-moves-delivery'`,
    );
    expect(
      refusalFor(
        connection,
        `update working_orders set delivery_table_id = null where id = 'wo-moves-delivery'`,
      ),
    ).toBeUndefined();
  });

  it("accepts a presented bill's revision moving on alone", () => {
    expect(
      refusalFor(
        connection,
        `update working_orders set revision = revision + 1 where id = 'wo-moves-revision'`,
      ),
    ).toBeUndefined();
  });

  it("refuses a presented bill's label changed alone", () => {
    expect(
      refusalFor(
        connection,
        `update working_orders set label = 'Mesa 9' where id = 'wo-moves-frozen'`,
      ),
    ).toBe(TRANSITION_REFUSAL);
  });

  it.each(FROZEN_PLACED_ORDER_COLUMNS)(
    "refuses a presented bill changing its party and also %s",
    (column) => {
      expect(
        refusalFor(
          connection,
          `update working_orders set party_id = 'party-frozen', ${column} = 'changed' ` +
            `where id = 'wo-moves-frozen'`,
        ),
      ).toBe(TRANSITION_REFUSAL);
    },
  );

  it("still refuses a presented bill going back to open, alone or with a party change", () => {
    for (const also of ["", ", party_id = 'party-frozen'"]) {
      expect(
        refusalFor(
          connection,
          `update working_orders set status = 'open'${also} where id = 'wo-moves-frozen'`,
        ),
      ).toBe(TRANSITION_REFUSAL);
    }
  });
});

/** Every column of `working_orders` a placed order's handover stamp must leave as it is. */
const FROZEN_HANDOVER_COLUMNS = connection
  .prepare(`select name from pragma_table_info('working_orders') order by cid`)
  .all()
  .map((row) => String(row.name))
  .filter((name) => name !== "collected_at");

/** A counter order already sent (`placed`), written for one case alone. */
function placedCounterOrder(id, collectedAt) {
  connection.exec(workingOrder(id, "placed", collectedAt ? { collectedAt } : {}));
}

describe("working_orders_enforce_transition's handover exception for a placed order", () => {
  it("reads the table's columns, so the per-column cases below are not vacuous", () => {
    expect(FROZEN_HANDOVER_COLUMNS).toEqual(
      expect.arrayContaining(["id", "status", "label", "party_id", "revision", "settled_at"]),
    );
  });

  it("accepts a placed order's handover stamp alone", () => {
    placedCounterOrder("wo-handover-alone");
    expect(
      refusalFor(
        connection,
        `update working_orders set collected_at = '${STAMP}' where id = 'wo-handover-alone'`,
      ),
    ).toBeUndefined();
  });

  it("refuses the stamp on a placed order when its label changes with it", () => {
    placedCounterOrder("wo-handover-label");
    expect(
      refusalFor(
        connection,
        `update working_orders set collected_at = '${STAMP}', label = 'renamed' ` +
          `where id = 'wo-handover-label'`,
      ),
    ).toBe(TRANSITION_REFUSAL);
  });

  it.each(FROZEN_HANDOVER_COLUMNS)(
    "refuses the stamp on a placed order when %s changes with it",
    (column) => {
      const id = `wo-handover-with-${column}`;
      placedCounterOrder(id);
      expect(
        refusalFor(
          connection,
          `update working_orders set collected_at = '${STAMP}', ${column} = 'changed' ` +
            `where id = '${id}'`,
        ),
      ).toBe(TRANSITION_REFUSAL);
    },
  );

  it("refuses moving a placed order's handover stamp from one time to another", () => {
    placedCounterOrder("wo-handover-restamp", STAMP);
    expect(
      refusalFor(
        connection,
        `update working_orders set collected_at = '2026-09-22T11:00:00.000Z' ` +
          `where id = 'wo-handover-restamp'`,
      ),
    ).toBe(TRANSITION_REFUSAL);
  });

  it("refuses clearing a placed order's handover stamp", () => {
    placedCounterOrder("wo-handover-cleared", STAMP);
    expect(
      refusalFor(
        connection,
        `update working_orders set collected_at = null where id = 'wo-handover-cleared'`,
      ),
    ).toBe(TRANSITION_REFUSAL);
  });

  it("accepts settling a handed-over placed order with its stamp kept", () => {
    placedCounterOrder("wo-handover-settles", STAMP);
    expect(
      refusalFor(
        connection,
        `update working_orders set status = 'settled', settled_at = '${STAMP}' ` +
          `where id = 'wo-handover-settles'`,
      ),
    ).toBeUndefined();
  });
});

/** Every column of `working_orders` giving a placed order its trusted opening time must leave as
 * it is. */
const FROZEN_TRUST_COLUMNS = connection
  .prepare(`select name from pragma_table_info('working_orders') order by cid`)
  .all()
  .map((row) => String(row.name))
  .filter((name) => name !== "trusted_opened_at");

describe("working_orders_enforce_transition's exception for a placed order's trusted opening time", () => {
  it("reads the table's columns, so the per-column cases below are not vacuous", () => {
    expect(FROZEN_TRUST_COLUMNS).toEqual(
      expect.arrayContaining(["id", "status", "opened_at", "party_id", "collected_at"]),
    );
  });

  it("accepts giving a placed order with none its trusted opening time alone", () => {
    placedCounterOrder("wo-trust-alone");
    expect(
      refusalFor(
        connection,
        `update working_orders set trusted_opened_at = '${STAMP}' where id = 'wo-trust-alone'`,
      ),
    ).toBeUndefined();
  });

  it.each(FROZEN_TRUST_COLUMNS)(
    "refuses a placed order's trusted opening time when %s changes with it",
    (column) => {
      const id = `wo-trust-with-${column}`;
      placedCounterOrder(id);
      expect(
        refusalFor(
          connection,
          `update working_orders set trusted_opened_at = '${STAMP}', ${column} = 'changed' ` +
            `where id = '${id}'`,
        ),
      ).toBe(TRANSITION_REFUSAL);
    },
  );

  it.each(["settled", "abandoned"])(
    "refuses a placed order becoming %s with its trusted opening time changed, and accepts it kept",
    (status) => {
      const id = `wo-trust-finish-${status}`;
      placedCounterOrder(id);
      connection.exec(
        `update working_orders set trusted_opened_at = '${STAMP}' where id = '${id}'`,
      );
      const settledAt = status === "settled" ? `, settled_at = '${STAMP}'` : "";
      expect(
        refusalFor(
          connection,
          `update working_orders set status = '${status}'${settledAt}, ` +
            `trusted_opened_at = '2026-09-22T11:00:00.000Z' where id = '${id}'`,
        ),
      ).toBe(TRANSITION_REFUSAL);
      expect(
        refusalFor(
          connection,
          `update working_orders set status = '${status}'${settledAt} where id = '${id}'`,
        ),
      ).toBeUndefined();
    },
  );

  it("refuses moving or clearing a placed order's trusted opening time once it has one", () => {
    placedCounterOrder("wo-trust-kept");
    connection.exec(
      `update working_orders set trusted_opened_at = '${STAMP}' where id = 'wo-trust-kept'`,
    );
    for (const value of ["'2026-09-22T11:00:00.000Z'", "null"]) {
      expect(
        refusalFor(
          connection,
          `update working_orders set trusted_opened_at = ${value} where id = 'wo-trust-kept'`,
        ),
      ).toBe(TRANSITION_REFUSAL);
    }
  });
});

/** The column the `before_restore` mark may set, once, from none (only an emergency switch's mark sets it). */
const RESTORE_MARK_SETS = new Set(["copied_fingerprint"]);
/**
 * Every column of `working_orders` except `before_restore`: what clearing an answered mark must
 * leave as it is, and, apart from `RESTORE_MARK_SETS`, what a restore's mark must leave as it is.
 */
const FROZEN_RESTORE_MARK_COLUMNS = connection
  .prepare(`select name from pragma_table_info('working_orders') order by cid`)
  .all()
  .map((row) => String(row.name))
  .filter((name) => name !== "before_restore");

describe("working_orders_enforce_transition's exception for a restore's mark on a placed order", () => {
  it("reads the table's columns, so the per-column cases below are not vacuous", () => {
    expect(FROZEN_RESTORE_MARK_COLUMNS).toEqual(
      expect.arrayContaining(["id", "status", "trusted_opened_at", "party_id", "collected_at"]),
    );
  });

  it("accepts marking a placed order alone", () => {
    placedCounterOrder("wo-restore-alone");
    expect(
      refusalFor(
        connection,
        `update working_orders set before_restore = 1 where id = 'wo-restore-alone'`,
      ),
    ).toBeUndefined();
  });

  it("accepts a placed order's restore mark setting a fingerprint it does not hold", () => {
    placedCounterOrder("wo-restore-fingerprint");
    expect(
      refusalFor(
        connection,
        `update working_orders set before_restore = 1, copied_fingerprint = 'first' ` +
          `where id = 'wo-restore-fingerprint'`,
      ),
    ).toBeUndefined();
  });

  it("refuses a placed order's restore mark changing a fingerprint it holds", () => {
    const id = "wo-restore-fingerprint-held";
    placedCounterOrder(id);
    connection.exec(
      `update working_orders set before_restore = 1, copied_fingerprint = 'first' where id = '${id}'`,
    );
    connection.exec(
      `insert into copied_bill_answers (id, working_order_id, bill_revision, answer, person_id, ` +
        `answered_at) values ('answer-${id}', '${id}', ` +
        `(select revision from working_orders where id = '${id}'), 'normal', 'person', '${STAMP}')`,
    );
    connection.exec(`update working_orders set before_restore = 0 where id = '${id}'`);
    expect(
      refusalFor(
        connection,
        `update working_orders set before_restore = 1, copied_fingerprint = 'second' ` +
          `where id = '${id}'`,
      ),
    ).toBe(TRANSITION_REFUSAL);
    expect(
      refusalFor(connection, `update working_orders set before_restore = 1 where id = '${id}'`),
    ).toBeUndefined();
  });

  it("lets an open bill's fingerprint be set once, from none, and never replaced or cleared", () => {
    const id = "wo-open-fingerprint";
    connection.exec(workingOrder(id, "open"));
    expect(
      refusalFor(
        connection,
        `update working_orders set before_restore = 1, copied_fingerprint = 'first' ` +
          `where id = '${id}'`,
      ),
    ).toBeUndefined();
    for (const value of ["'second'", "null"])
      expect(
        refusalFor(
          connection,
          `update working_orders set copied_fingerprint = ${value} where id = '${id}'`,
        ),
      ).toBe(TRANSITION_REFUSAL);
    expect(
      connection.prepare(`select copied_fingerprint from working_orders where id = '${id}'`).get(),
    ).toEqual({ copied_fingerprint: "first" });
  });

  it.each(FROZEN_RESTORE_MARK_COLUMNS.filter((column) => !RESTORE_MARK_SETS.has(column)))(
    "refuses a placed order's restore mark when %s changes with it",
    (column) => {
      const id = `wo-restore-with-${column}`;
      placedCounterOrder(id);
      expect(
        refusalFor(
          connection,
          `update working_orders set before_restore = 1, ${column} = 'changed' ` +
            `where id = '${id}'`,
        ),
      ).toBe(TRANSITION_REFUSAL);
    },
  );

  it("refuses clearing a placed order's restore mark when no normal answer is recorded, and settling it with the mark cleared", () => {
    placedCounterOrder("wo-restore-kept");
    connection.exec(`update working_orders set before_restore = 1 where id = 'wo-restore-kept'`);
    expect(
      refusalFor(
        connection,
        `update working_orders set before_restore = 0 where id = 'wo-restore-kept'`,
      ),
    ).toBe(TRANSITION_REFUSAL);
    expect(
      refusalFor(
        connection,
        `update working_orders set status = 'settled', settled_at = '${STAMP}', ` +
          `before_restore = 0 where id = 'wo-restore-kept'`,
      ),
    ).toBe(TRANSITION_REFUSAL);
    expect(
      refusalFor(
        connection,
        `update working_orders set status = 'settled', settled_at = '${STAMP}' ` +
          `where id = 'wo-restore-kept'`,
      ),
    ).toBeUndefined();
  });
});

/** A placed order marked by a restore, with a `normal` answer recorded at its current revision. */
function answeredMarkedOrder(id) {
  placedCounterOrder(id);
  connection.exec(`update working_orders set before_restore = 1 where id = '${id}'`);
  connection.exec(
    `insert into copied_bill_answers (id, working_order_id, bill_revision, answer, person_id, ` +
      `answered_at) values ('answer-${id}', '${id}', ` +
      `(select revision from working_orders where id = '${id}'), 'normal', 'person', '${STAMP}')`,
  );
}

describe("working_orders_enforce_transition's exception for clearing an answered placed order's restore mark", () => {
  it("accepts clearing the mark alone", () => {
    answeredMarkedOrder("wo-restore-clear-alone");
    expect(
      refusalFor(
        connection,
        `update working_orders set before_restore = 0 where id = 'wo-restore-clear-alone'`,
      ),
    ).toBeUndefined();
  });

  it.each(FROZEN_RESTORE_MARK_COLUMNS)(
    "refuses clearing the mark when %s changes with it",
    (column) => {
      const id = `wo-restore-clear-with-${column}`;
      answeredMarkedOrder(id);
      expect(
        refusalFor(
          connection,
          `update working_orders set before_restore = 0, ${column} = 'changed' ` +
            `where id = '${id}'`,
        ),
      ).toBe(TRANSITION_REFUSAL);
    },
  );
});

/** The two columns a finished delivery order's table release changes. */
const RELEASE_COLUMNS = new Set(["delivery_table_id", "delivery_table_label"]);
/** Every column of `working_orders` a delivery table's release must leave as it is. */
const FROZEN_RELEASE_COLUMNS = connection
  .prepare(`select name from pragma_table_info('working_orders') order by cid`)
  .all()
  .map((row) => String(row.name))
  .filter((name) => !RELEASE_COLUMNS.has(name));

/** A settled order delivered to a table, written for one case alone. */
function finishedDeliveryOrder(id) {
  connection.exec(workingOrder(id, "open"));
  connection.exec(
    `update working_orders set status = 'settled', settled_at = '${STAMP}', ` +
      `delivery_table_id = 'dt-bystander' where id = '${id}'`,
  );
}

const RELEASE = `delivery_table_id = null, delivery_table_label = 'Terrace 5'`;

describe("working_orders_enforce_transition's exception for a released delivery table", () => {
  it("reads the table's columns, so the per-column cases below are not vacuous", () => {
    expect(FROZEN_RELEASE_COLUMNS).toEqual(
      expect.arrayContaining(["id", "status", "label", "party_id", "revision", "collected_at"]),
    );
  });

  it("accepts a finished order letting go of its table and keeping its name", () => {
    finishedDeliveryOrder("wo-release-alone");
    expect(
      refusalFor(connection, `update working_orders set ${RELEASE} where id = 'wo-release-alone'`),
    ).toBeUndefined();
  });

  it.each(FROZEN_RELEASE_COLUMNS)(
    "refuses the release on a finished order when %s changes with it",
    (column) => {
      const id = `wo-release-with-${column}`;
      finishedDeliveryOrder(id);
      expect(
        refusalFor(
          connection,
          `update working_orders set ${RELEASE}, ${column} = 'changed' where id = '${id}'`,
        ),
      ).toBe(TRANSITION_REFUSAL);
    },
  );
});

/** Every column of `working_orders` a placed order going back to open must leave as it is. */
const FROZEN_REOPEN_COLUMNS = connection
  .prepare(`select name from pragma_table_info('working_orders') order by cid`)
  .all()
  .map((row) => String(row.name))
  .filter((name) => name !== "status");

/** A placed order no sale names, recorded in a zone with `serviceMode` (or none) and in `partyId`
 * (or none), written for one case alone. */
function sentOrder(id, serviceMode = "ticket_then_pay", partyId = null) {
  connection.exec(workingOrder(id, "placed", partyId ? { partyId } : {}));
  if (serviceMode !== null) {
    connection.exec(
      `update working_orders set zone_id = 'zone-sent', department_id = 'department-sent', ` +
        `service_mode = '${serviceMode}' where id = '${id}'`,
    );
  }
}

describe("working_orders_enforce_transition's exception for a sent Counter order with no sale going back to open", () => {
  it("reads the table's columns, so the per-column cases below are not vacuous", () => {
    expect(FROZEN_REOPEN_COLUMNS).toEqual(
      expect.arrayContaining(["id", "label", "party_id", "service_mode", "revision"]),
    );
  });

  it("accepts a sent Counter order with no sale going back to open alone", () => {
    sentOrder("wo-reopen-alone");
    expect(
      refusalFor(
        connection,
        `update working_orders set status = 'open' where id = 'wo-reopen-alone'`,
      ),
    ).toBeUndefined();
  });

  it.each(FROZEN_REOPEN_COLUMNS)(
    "refuses a placed order going back to open when %s changes with it",
    (column) => {
      const id = `wo-reopen-with-${column}`;
      sentOrder(id);
      expect(
        refusalFor(
          connection,
          `update working_orders set status = 'open', ${column} = 'changed' where id = '${id}'`,
        ),
      ).toBe(TRANSITION_REFUSAL);
    },
  );

  it("refuses a sent Counter order going back to open once a sale names it", () => {
    sentOrder("wo-reopen-sold");
    connection.exec(saleOf("sale-of-wo-reopen-sold", "wo-reopen-sold"));
    expect(
      refusalFor(
        connection,
        `update working_orders set status = 'open' where id = 'wo-reopen-sold'`,
      ),
    ).toBe(TRANSITION_REFUSAL);
  });

  it("refuses a placed order going back to open while it belongs to a party", () => {
    sentOrder("wo-reopen-party", "ticket_then_pay", "party-frozen");
    expect(
      refusalFor(
        connection,
        `update working_orders set status = 'open' where id = 'wo-reopen-party'`,
      ),
    ).toBe(TRANSITION_REFUSAL);
  });

  it.each(["prepay", "table_tab", null])(
    "refuses a placed order going back to open when its recorded mode is %s",
    (serviceMode) => {
      const id = `wo-reopen-mode-${serviceMode}`;
      sentOrder(id, serviceMode);
      expect(
        refusalFor(connection, `update working_orders set status = 'open' where id = '${id}'`),
      ).toBe(TRANSITION_REFUSAL);
    },
  );
});

/** A held whole-bill discount on order `orderId`, or, with `lineId`, a held discount on that line. */
function heldDiscount(id, { orderId = null, lineId = null }) {
  const order = orderId === null ? "null" : `'${orderId}'`;
  const onLine = lineId === null ? "null" : `'${lineId}'`;
  return (
    `insert into bill_discounts (id, working_order_id, line_id, action, percent_bp, origin, ` +
    ` given_together, position, reason_id, reason_name, policy_snapshot, requested_by, given_at) ` +
    `values ('${id}', ${order}, ${onLine}, 'discount_percent', 1000, 'given', '${id}', 0, ` +
    ` 'reason', 'Regular', '{}', 'person', '${STAMP}')`
  );
}

describe("working_orders_enforce_transition's exception for a placed order with no sale holding a held discount going back to open", () => {
  it.each([
    ["with a party", "ticket_then_pay", "party-frozen"],
    ["recorded prepay", "prepay", null],
    ["recorded table_tab", "table_tab", null],
    ["with no recorded mode", null, null],
    ["recorded prepay with a party", "prepay", "party-frozen"],
  ])(
    "accepts a placed order %s holding a whole-bill discount going back to open alone",
    (_, serviceMode, partyId) => {
      const id = `wo-held-${serviceMode}-${partyId}`;
      sentOrder(id, serviceMode, partyId);
      connection.exec(heldDiscount(`held-${id}`, { orderId: id }));
      expect(
        refusalFor(connection, `update working_orders set status = 'open' where id = '${id}'`),
      ).toBeUndefined();
    },
  );

  it("accepts a placed order with a party going back to open when the held discount is on one of its lines", () => {
    connection.exec(workingOrder("wo-held-line", "open", { partyId: "party-frozen" }));
    connection.exec(line("wo-held-line-dish", "wo-held-line", '{"es":"Plato","ca":"Plat"}'));
    connection.exec(
      `update working_orders set status = 'placed', zone_id = 'zone-sent', ` +
        `department_id = 'department-sent', service_mode = 'prepay' where id = 'wo-held-line'`,
    );
    connection.exec(heldDiscount("held-wo-held-line", { lineId: "wo-held-line-dish" }));
    expect(
      refusalFor(connection, `update working_orders set status = 'open' where id = 'wo-held-line'`),
    ).toBeUndefined();
  });

  it("refuses a placed order holding a held discount going back to open once a sale names it", () => {
    sentOrder("wo-held-sold", "prepay", "party-frozen");
    connection.exec(heldDiscount("held-wo-held-sold", { orderId: "wo-held-sold" }));
    connection.exec(saleOf("sale-of-wo-held-sold", "wo-held-sold"));
    expect(
      refusalFor(connection, `update working_orders set status = 'open' where id = 'wo-held-sold'`),
    ).toBe(TRANSITION_REFUSAL);
  });

  it.each(FROZEN_REOPEN_COLUMNS)(
    "refuses a placed order holding a held discount going back to open when %s changes with it",
    (column) => {
      const id = `wo-held-with-${column}`;
      sentOrder(id, "prepay", "party-frozen");
      connection.exec(heldDiscount(`held-${id}`, { orderId: id }));
      expect(
        refusalFor(
          connection,
          `update working_orders set status = 'open', ${column} = 'changed' where id = '${id}'`,
        ),
      ).toBe(TRANSITION_REFUSAL);
    },
  );

  it("refuses a placed order with a party going back to open when the held discount is another order's", () => {
    sentOrder("wo-held-elsewhere", "prepay", "party-frozen");
    sentOrder("wo-held-other", "prepay");
    connection.exec(heldDiscount("held-wo-held-other", { orderId: "wo-held-other" }));
    expect(
      refusalFor(
        connection,
        `update working_orders set status = 'open' where id = 'wo-held-elsewhere'`,
      ),
    ).toBe(TRANSITION_REFUSAL);
  });
});

/** A `status` bill with a sale of its own, written for one case alone. */
function soldBill(id, status) {
  connection.exec(workingOrder(id, status));
  connection.exec(saleOf(`sale-of-${id}`, id));
}

/** A reopening of `orderId` from `statusBefore`, still open, naming its receipt. */
function reopening(id, orderId, statusBefore, other = {}) {
  const {
    settledAtBefore = statusBefore === "settled" ? STAMP : null,
    versionId = `sale-of-${orderId}`,
    closed = false,
  } = other;
  return (
    `insert into bill_reopenings (id, working_order_id, reopened_at, reopened_by, status_before, ` +
    ` settled_at_before, reopened_version_id, closed_at, closed_how) ` +
    `values ('${id}', '${orderId}', '${STAMP}', 'person', '${statusBefore}', ` +
    ` ${settledAtBefore === null ? "null" : `'${settledAtBefore}'`}, ` +
    ` '${versionId}', ${closed ? `'${STAMP}', 'unchanged'` : "null, null"})`
  );
}

/** A bill with a sale, reopened and back to `open`. */
function reopenedBill(id) {
  soldBill(id, "placed");
  connection.exec(reopening(`reopening-${id}`, id, "placed"));
  connection.exec(`update working_orders set status = 'open' where id = '${id}'`);
}

/** Closes the reopening `reopening-${id}`, changing nothing on its bill. */
function closeReopening(id) {
  connection.exec(
    `update bill_reopenings set closed_at = '${STAMP}', closed_how = 'printed' ` +
      `where id = 'reopening-${id}'`,
  );
}

describe("working_orders_enforce_transition's exception for a bill with an open reopening going back to open", () => {
  it("accepts a placed bill with a sale going back to open while its reopening is open", () => {
    soldBill("wo-reopening-placed", "placed");
    connection.exec(reopening("reopening-placed", "wo-reopening-placed", "placed"));
    expect(
      refusalFor(
        connection,
        `update working_orders set status = 'open' where id = 'wo-reopening-placed'`,
      ),
    ).toBeUndefined();
  });

  it("accepts a settled bill with a sale going back to open, clearing its settled time", () => {
    soldBill("wo-reopening-settled", "settled");
    connection.exec(reopening("reopening-settled", "wo-reopening-settled", "settled"));
    expect(
      refusalFor(
        connection,
        `update working_orders set status = 'open', settled_at = null ` +
          `where id = 'wo-reopening-settled'`,
      ),
    ).toBeUndefined();
  });

  it.each([
    ["no reopening", null],
    ["a closed reopening", true],
  ])("refuses a placed bill with a sale and %s going back to open", (_name, closed) => {
    const id = `wo-reopening-none-${closed}`;
    soldBill(id, "placed");
    if (closed) {
      connection.exec(reopening(`reopening-${id}`, id, "placed"));
      closeReopening(id);
    }
    expect(
      refusalFor(connection, `update working_orders set status = 'open' where id = '${id}'`),
    ).toBe(TRANSITION_REFUSAL);
  });

  it("refuses a settled bill going back to open keeping its settled time", () => {
    soldBill("wo-reopening-kept", "settled");
    connection.exec(reopening("reopening-kept", "wo-reopening-kept", "settled"));
    expect(
      refusalFor(
        connection,
        `update working_orders set status = 'open' where id = 'wo-reopening-kept'`,
      ),
    ).toBe(TRANSITION_REFUSAL);
  });

  it.each(FROZEN_REOPEN_COLUMNS)(
    "refuses a reopened placed bill going back to open when %s changes with it",
    (column) => {
      const id = `wo-reopening-with-${column}`;
      soldBill(id, "placed");
      connection.exec(reopening(`reopening-with-${column}`, id, "placed"));
      expect(
        refusalFor(
          connection,
          `update working_orders set status = 'open', ${column} = 'changed' where id = '${id}'`,
        ),
      ).toBe(TRANSITION_REFUSAL);
    },
  );
});

describe("working_orders_reopened_bill_held", () => {
  it.each(["placed", "settled", "abandoned"])(
    "refuses a bill with an open reopening going to %s",
    (status) => {
      const id = `wo-held-close-${status}`;
      reopenedBill(id);
      const settled = status === "settled" ? `, settled_at = '${STAMP}'` : "";
      expect(
        refusalFor(
          connection,
          `update working_orders set status = '${status}'${settled} where id = '${id}'`,
        ),
      ).toBe(REOPENED_BILL_CLOSE_REFUSAL);
    },
  );

  it.each([
    ["placed", undefined],
    ["settled", REOPENED_BILL_RETURN_REFUSAL],
    ["abandoned", REOPENED_BILL_RETURN_REFUSAL],
  ])(
    "answers a bill reopened from placed going to %s once its reopening is closed",
    (status, refusal) => {
      const id = `wo-held-closed-${status}`;
      reopenedBill(id);
      closeReopening(id);
      const settled = status === "settled" ? `, settled_at = '${STAMP}'` : "";
      expect(
        refusalFor(
          connection,
          `update working_orders set status = '${status}'${settled} where id = '${id}'`,
        ),
      ).toBe(refusal);
    },
  );

  it("gives a bill reopened from settled back its settled time, and no other", () => {
    const id = "wo-held-settled-time";
    soldBill(id, "settled");
    connection.exec(reopening(`reopening-${id}`, id, "settled"));
    connection.exec(
      `update working_orders set status = 'open', settled_at = null where id = '${id}'`,
    );
    closeReopening(id);
    const settle = (at) =>
      refusalFor(
        connection,
        `update working_orders set status = 'settled', settled_at = '${at}' where id = '${id}'`,
      );
    expect(settle("2026-09-22T11:00:00.000Z")).toBe(REOPENED_BILL_RETURN_REFUSAL);
    expect(settle(STAMP)).toBeUndefined();
  });

  it.each(
    [
      "invoice_type",
      "recipient_tax_id",
      "recipient_legal_name",
      "recipient_address",
      "recipient_country_code",
      "recipient_identifier_type",
      "recipient_identifier_country_code",
      "party_id",
      "bill_number",
    ].flatMap((column) => [
      [column, "an open", false],
      [column, "a closed", true],
    ]),
  )("refuses changing %s on a bill still open with %s reopening", (column, _name, closed) => {
    const id = `wo-held-${column}-${closed}`;
    reopenedBill(id);
    if (closed) closeReopening(id);
    expect(
      refusalFor(connection, `update working_orders set ${column} = 'F1' where id = '${id}'`),
    ).toBe(REOPENED_BILL_DOCUMENT_REFUSAL);
  });

  it("accepts a bill with an open reopening changing its label", () => {
    reopenedBill("wo-held-label");
    expect(
      refusalFor(
        connection,
        `update working_orders set label = 'Window' where id = 'wo-held-label'`,
      ),
    ).toBeUndefined();
  });

  it("accepts an open bill never reopened changing its party and invoice type", () => {
    connection.exec(workingOrder("wo-held-never", "open"));
    expect(
      refusalFor(
        connection,
        `update working_orders set party_id = 'party-frozen', invoice_type = 'F2' ` +
          `where id = 'wo-held-never'`,
      ),
    ).toBeUndefined();
  });
});

describe("tenders_reject_reopened_bill and sale_settlements_reject_reopened_bill", () => {
  it("refuses a tender and a settlement for a reopened bill's sale", () => {
    reopenedBill("wo-paid-reopened");
    expect(refusalFor(connection, tender("tender-reopened", "sale-of-wo-paid-reopened", 0))).toBe(
      REOPENED_BILL_PAYMENT_REFUSAL,
    );
    expect(
      refusalFor(
        connection,
        `insert into sale_settlements (id, sale_id, settled_at) ` +
          `values ('ss-reopened', 'sale-of-wo-paid-reopened', '${STAMP}')`,
      ),
    ).toBe(REOPENED_BILL_PAYMENT_REFUSAL);
  });

  it("accepts a tender and a settlement once the reopening is closed", () => {
    reopenedBill("wo-paid-closed");
    closeReopening("wo-paid-closed");
    expect(refusalFor(connection, tender("tender-closed", "sale-of-wo-paid-closed", 0))).toBe(
      undefined,
    );
    expect(
      refusalFor(
        connection,
        `insert into sale_settlements (id, sale_id, settled_at) ` +
          `values ('ss-closed', 'sale-of-wo-paid-closed', '${STAMP}')`,
      ),
    ).toBeUndefined();
  });
});

describe("bill_reopenings_check_insert", () => {
  /** Documents of bill `id` beyond its receipt, each named for `id`. */
  const DOCUMENTS = {
    "a correction by differences": (id) =>
      connection.exec(sale(`corrective-of-${id}`, 0, `sale-of-${id}`)),
    "a correction by substitution": (id) =>
      connection.exec(restatement(`version-of-${id}`, `sale-of-${id}`, `sale-of-${id}`)),
    "a full invoice": (id) => {
      connection.exec(
        sale(`credit-of-${id}`, -100)
          .replace("corrects_sale_id)", "credits_sale_id)")
          .replace(/null\)$/, `'sale-of-${id}')`),
      );
      connection.exec(
        sale(`invoice-of-${id}`, 100)
          .replace("corrects_sale_id)", "counterparty_tax_id)")
          .replace(/null\)$/, "'B12345674')"),
      );
      connection.exec(
        `insert into sale_reissues (id, original_sale_id, credit_sale_id, invoice_sale_id, created_at) ` +
          `values ('link-of-${id}', 'sale-of-${id}', 'credit-of-${id}', 'invoice-of-${id}', '${STAMP}')`,
      );
    },
  };

  it.each([
    ["a correction by differences", "sale-of", ["corrective-of"]],
    ["a correction by substitution", "version-of", ["sale-of"]],
    ["a full invoice", "invoice-of", ["sale-of", "credit-of"]],
  ])("accepts, of a receipt and %s, only the bill's %s", (document, stands, others) => {
    const id = `wo-insert-${stands}`;
    soldBill(id, "placed");
    DOCUMENTS[document](id);
    const naming = (version) =>
      refusalFor(
        connection,
        reopening(`reopening-${id}`, id, "placed", { versionId: `${version}-${id}` }),
      );
    expect(others.map(naming)).toEqual(others.map(() => REOPENING_INSERT_REFUSAL));
    expect(naming(stands)).toBeUndefined();
  });

  it.each([
    ["status", "placed", "settled", { settledAtBefore: null }],
    ["settled-time", "settled", "settled", { settledAtBefore: "2026-09-22T11:00:00.000Z" }],
    ["receipt", "placed", "placed", { versionId: "sale-bare" }],
  ])("refuses a reopening whose %s is not its bill's", (name, status, statusBefore, other) => {
    const id = `wo-insert-wrong-${name}`;
    soldBill(id, status);
    expect(refusalFor(connection, reopening(`reopening-${id}`, id, statusBefore, other))).toBe(
      REOPENING_INSERT_REFUSAL,
    );
  });

  it("refuses a reopening written already closed", () => {
    soldBill("wo-insert-closed", "placed");
    expect(
      refusalFor(
        connection,
        reopening("reopening-insert-closed", "wo-insert-closed", "placed", { closed: true }),
      ),
    ).toBe(REOPENING_INSERT_REFUSAL);
  });

  it("refuses a reopening of a bill that does not exist", () => {
    soldBill("wo-insert-own", "placed");
    expect(
      refusalFor(
        connection,
        reopening("reopening-no-bill", "wo-none", "placed", {
          versionId: "sale-of-wo-insert-own",
        }),
      ),
    ).toBe(REOPENING_INSERT_REFUSAL);
  });
});

describe("bill_reopenings_guard_update", () => {
  it("accepts the close set once, from none", () => {
    reopenedBill("wo-guard-close");
    expect(
      refusalFor(
        connection,
        `update bill_reopenings set closed_at = '${STAMP}', closed_by = 'person', ` +
          `closed_how = 'printed' where id = 'reopening-wo-guard-close'`,
      ),
    ).toBeUndefined();
  });

  /** Writes a reopening of a bill whose receipt is restated first when `restated`, and answers the
   * refusal of a close naming the sale `corrective` writes and returns. */
  function closeNaming(id, restated, corrective) {
    soldBill(id, "placed");
    const receipt = `sale-of-${id}`;
    const versionId = restated ? `version-of-${id}` : receipt;
    if (restated) connection.exec(restatement(versionId, receipt, receipt));
    connection.exec(reopening(`reopening-${id}`, id, "placed", { versionId }));
    const correctiveId = corrective({ id: `corrective-of-${id}`, receipt, versionId });
    return refusalFor(
      connection,
      `update bill_reopenings set closed_at = '${STAMP}', closed_how = 'printed', ` +
        `corrective_sale_id = '${correctiveId}' where id = 'reopening-${id}'`,
    );
  }

  const writes = (statement) => (of) => {
    connection.exec(statement(of));
    return of.id;
  };
  const SUBSTITUTION = writes(({ id, receipt, versionId }) => restatement(id, receipt, versionId));
  const BY_DIFFERENCES = writes(({ id, receipt }) => sale(id, 0, receipt));

  it.each([
    ["a substitution of the receipt", false, SUBSTITUTION],
    ["a correction of the receipt by differences", false, BY_DIFFERENCES],
    ["a substitution of an earlier substitution", true, SUBSTITUTION],
    ["a correction by differences after a substitution", true, BY_DIFFERENCES],
  ])("accepts a close naming %s", (name, restated, corrective) => {
    expect(closeNaming(`wo-guard ${name}`, restated, corrective)).toBeUndefined();
  });

  it.each([
    ["another bill's receipt", false, () => "sale-bare"],
    ["another bill's corrective", false, writes(({ id }) => sale(id, 0, "sale-bare"))],
    ["the bill's own receipt", false, ({ receipt }) => receipt],
    ["the version reopened", true, ({ versionId }) => versionId],
    ["a replacement", false, writes(({ id, receipt }) => replacement(id, 0, receipt))],
  ])("refuses a close naming %s", (name, restated, corrective) => {
    const id = `wo-guard ${name.replaceAll("'", "")}`;
    expect(closeNaming(id, restated, corrective)).toBe(REOPENING_CHANGE_REFUSAL);
  });

  it.each([
    ["closed_how", "'emailed'"],
    ["closed_at", `'2026-09-22T11:00:00.000Z'`],
    ["corrective_sale_id", "null"],
    ["printed_lines", "'{}'"],
  ])("refuses %s changed once the reopening is closed", (column, value) => {
    const id = `wo-guard-reclose-${column}`;
    reopenedBill(id);
    connection.exec(sale(`corrective-of-${id}`, 0, `sale-of-${id}`));
    connection.exec(
      `update bill_reopenings set closed_at = '${STAMP}', closed_how = 'printed', ` +
        `corrective_sale_id = 'corrective-of-${id}' where id = 'reopening-${id}'`,
    );
    expect(
      refusalFor(
        connection,
        `update bill_reopenings set ${column} = ${value} where id = 'reopening-${id}'`,
      ),
    ).toBe(REOPENING_CHANGE_REFUSAL);
  });

  it.each([
    "id",
    "working_order_id",
    "reopened_at",
    "reopened_by",
    "authorized_by",
    "status_before",
    "settled_at_before",
    "reopened_version_id",
  ])("refuses %s changed on an open reopening", (column) => {
    const id = `wo-guard-${column}`;
    reopenedBill(id);
    expect(
      refusalFor(
        connection,
        `update bill_reopenings set ${column} = 'changed' where id = 'reopening-${id}'`,
      ),
    ).toBe(REOPENING_CHANGE_REFUSAL);
  });
});

describe("bill_reopenings_no_delete", () => {
  it("refuses deleting a reopening, open or closed", () => {
    reopenedBill("wo-delete-reopening");
    expect(
      refusalFor(
        connection,
        `delete from bill_reopenings where id = 'reopening-wo-delete-reopening'`,
      ),
    ).toBe(REOPENING_DELETE_REFUSAL);
    closeReopening("wo-delete-reopening");
    expect(
      refusalFor(
        connection,
        `delete from bill_reopenings where id = 'reopening-wo-delete-reopening'`,
      ),
    ).toBe(REOPENING_DELETE_REFUSAL);
  });
});

describe("working_order_lines_require_open_parent", () => {
  it("refuses a line inserted under a placed order", () => {
    expect(refusalFor(connection, line("line-placed", "wo-placed", '{"es":"a","ca":"b"}'))).toBe(
      OPEN_PARENT_REFUSAL,
      PARTY_ALLERGY_GUEST_ANSWER_REFUSAL,
    );
  });

  it("refuses a line inserted under an order that does not exist", () => {
    expect(refusalFor(connection, line("line-ghost", "ghost-order", '{"es":"a","ca":"b"}'))).toBe(
      OPEN_PARENT_REFUSAL,
      PARTY_ALLERGY_GUEST_ANSWER_REFUSAL,
    );
  });

  // The missing-parent branch on its own, with no other trigger able to reach it: a DELETE fires
  // only `require_open_parent_delete`. The line is orphaned by deleting its order out from under
  // it, which this connection can do because it runs with foreign keys off.
  it("refuses a line deleted after its order row disappeared", () => {
    connection.exec(`delete from working_orders where id = 'wo-orphaned-parent'`);
    expect(
      refusalFor(connection, `delete from working_order_lines where id = 'line-orphaned'`),
    ).toBe(OPEN_PARENT_REFUSAL);
  });

  it("accepts a line inserted under an open order", () => {
    expect(
      refusalFor(connection, line("line-accepted", "wo-open", '{"es":"Plato","ca":"Plat"}')),
    ).toBeUndefined();
  });

  it("refuses a line updated after its order left open", () => {
    connection.exec(`update working_orders set status = 'placed' where id = 'wo-lines-update'`);
    expect(
      refusalFor(connection, `update working_order_lines set note = 'x' where id = 'line-update'`),
    ).toBe(OPEN_PARENT_REFUSAL);
  });

  it("refuses a line deleted after its order left open", () => {
    connection.exec(`update working_orders set status = 'placed' where id = 'wo-lines-delete'`);
    expect(refusalFor(connection, `delete from working_order_lines where id = 'line-delete'`)).toBe(
      OPEN_PARENT_REFUSAL,
      PARTY_ALLERGY_GUEST_ANSWER_REFUSAL,
    );
  });
});

/**
 * Every column of the line except those a served mark moves, read from the migrated table rather
 * than listed here, so a column added later is tried the day it lands. Each value differs from the
 * seeded one; the two description maps keep the venue's exact locales so the locale triggers accept
 * them and only the open-parent rule is left to refuse.
 */
const SERVED_COLUMNS = new Set(["served_quantity", "served_at", "last_served_at"]);
const FROZEN_LINE_COLUMNS = connection
  .prepare(`select name from pragma_table_info('working_order_lines') order by cid`)
  .all()
  .map((row) => String(row.name))
  .filter((name) => !SERVED_COLUMNS.has(name));
const CHANGED_VALUE = {
  count_as_portions: "0",
  // Another order that is not open and resolves to the same venue, so the locale triggers accept it.
  working_order_id: `'wo-placed'`,
  descriptions: `'{"ca":"Plat nou","es":"Plato nuevo"}'`,
  variant_descriptions: `'{"ca":"Variant","es":"Variante"}'`,
};

describe("working_order_lines_require_open_parent_update's served exception", () => {
  it("reads the table's columns, so the per-column cases below are not vacuous", () => {
    expect(FROZEN_LINE_COLUMNS).toEqual(
      expect.arrayContaining(["id", "working_order_id", "group_id", "credited_to", "note"]),
    );
  });

  it("accepts a served mark, and its undo, on a line whose order is placed", () => {
    expect(
      refusalFor(
        connection,
        `update working_order_lines set served_quantity = 1000, served_at = '${STAMP}' ` +
          `where id = 'line-served-placed'`,
      ),
    ).toBeUndefined();
    expect(
      refusalFor(
        connection,
        `update working_order_lines set served_quantity = 0, served_at = null ` +
          `where id = 'line-served-placed'`,
      ),
    ).toBeUndefined();
  });

  it("accepts part of a line served on a settled order, with served_at left empty", () => {
    expect(
      refusalFor(
        connection,
        `update working_order_lines set served_quantity = 500, last_served_at = '${STAMP}' where id = 'line-served-settled'`,
      ),
    ).toBeUndefined();
    expect(
      connection
        .prepare(
          `select served_quantity, served_at, last_served_at from working_order_lines where id = 'line-served-settled'`,
        )
        .get(),
    ).toEqual({ served_quantity: 500, served_at: null, last_served_at: STAMP });
  });

  it("accepts served_at changed on its own on a settled order", () => {
    expect(
      refusalFor(
        connection,
        `update working_order_lines set served_at = '${STAMP}' where id = 'line-served-settled'`,
      ),
    ).toBeUndefined();
  });

  it.each(FROZEN_LINE_COLUMNS)(
    "refuses a served mark on a settled order that also changes %s",
    (column) => {
      const value = CHANGED_VALUE[column] ?? `'changed'`;
      expect(
        refusalFor(
          connection,
          `update working_order_lines set served_quantity = 1000, served_at = '${STAMP}', ` +
            `${column} = ${value} where id = 'line-served-frozen'`,
        ),
      ).toBe(OPEN_PARENT_REFUSAL);
    },
  );

  it("refuses an update of a settled order's line that changes no served column", () => {
    expect(
      refusalFor(
        connection,
        `update working_order_lines set served_quantity = served_quantity, served_at = served_at ` +
          `where id = 'line-served-unchanged'`,
      ),
    ).toBe(OPEN_PARENT_REFUSAL);
    expect(
      refusalFor(
        connection,
        `update working_order_lines set note = 'x' where id = 'line-served-unchanged'`,
      ),
    ).toBe(OPEN_PARENT_REFUSAL);
  });

  it("refuses a served mark on a line whose order row disappeared", () => {
    connection.exec(`delete from working_orders where id = 'wo-served-orphan'`);
    expect(
      refusalFor(
        connection,
        `update working_order_lines set served_quantity = 1000, served_at = '${STAMP}' ` +
          `where id = 'line-served-orphan'`,
      ),
    ).toBe(OPEN_PARENT_REFUSAL);
  });

  it("leaves a line on an open order writable in every column, served ones included", () => {
    expect(
      refusalFor(
        connection,
        `update working_order_lines set served_quantity = 1000, served_at = '${STAMP}', ` +
          `note = 'x', group_id = 'group', credited_to = 'person', unit_price_gross = 200 ` +
          `where id = 'line-served-open'`,
      ),
    ).toBeUndefined();
  });

  it("accepts a served mark on a settled line once its venue's invoice locales changed", () => {
    expect(
      refusalFor(
        relocaled,
        `update working_order_lines set served_quantity = 1000, served_at = '${STAMP}' ` +
          `where id = 'line-served-relocale'`,
      ),
    ).toBeUndefined();
  });
});

/** Every column of the line except its kitchen group, read from the migrated table. */
const FROZEN_GROUPED_LINE_COLUMNS = connection
  .prepare(`select name from pragma_table_info('working_order_lines') order by cid`)
  .all()
  .map((row) => String(row.name))
  .filter((name) => name !== "group_id");

describe("working_order_lines_require_open_parent_update's kitchen-group exception", () => {
  it("reads the table's columns, so the per-column cases below are not vacuous", () => {
    expect(FROZEN_GROUPED_LINE_COLUMNS).toEqual(
      expect.arrayContaining(["id", "quantity", "unit_price_gross", "served_quantity"]),
    );
  });

  it("accepts a presented bill's line joining a group, and leaving one", () => {
    expect(
      refusalFor(
        connection,
        `update working_order_lines set group_id = 'group' where id = 'line-moves-into-group'`,
      ),
    ).toBeUndefined();
    expect(
      refusalFor(
        connection,
        `update working_order_lines set group_id = null where id = 'line-moves-out-of-group'`,
      ),
    ).toBeUndefined();
  });

  it("refuses a presented bill's line changing its quantity or its price alone", () => {
    for (const change of ["quantity = 2000", "unit_price_gross = 1"]) {
      expect(
        refusalFor(
          connection,
          `update working_order_lines set ${change} where id = 'line-moves-frozen'`,
        ),
      ).toBe(OPEN_PARENT_REFUSAL);
    }
  });

  it.each(FROZEN_GROUPED_LINE_COLUMNS)(
    "refuses a presented bill's line changing its group and also %s",
    (column) => {
      const value = CHANGED_VALUE[column] ?? `'changed'`;
      expect(
        refusalFor(
          connection,
          `update working_order_lines set group_id = 'group', ${column} = ${value} ` +
            `where id = 'line-moves-frozen'`,
        ),
      ).toBe(OPEN_PARENT_REFUSAL);
    },
  );

  it("still refuses a line inserted under a presented bill, or deleted from one", () => {
    expect(
      refusalFor(connection, line("line-moves-added", "wo-moves-lines", '{"es":"a","ca":"b"}')),
    ).toBe(OPEN_PARENT_REFUSAL);
    expect(
      refusalFor(connection, `delete from working_order_lines where id = 'line-moves-deleted'`),
    ).toBe(OPEN_PARENT_REFUSAL);
  });

  it("accepts a paid bill's line changing only its group, and leaving it", () => {
    for (const group of ["'group'", "null"]) {
      expect(
        refusalFor(
          connection,
          `update working_order_lines set group_id = ${group} where id = 'line-served-unchanged'`,
        ),
      ).toBeUndefined();
      expect(
        connection
          .prepare(`select group_id from working_order_lines where id = 'line-served-unchanged'`)
          .get(),
      ).toEqual({ group_id: group === "null" ? null : "group" });
    }
  });

  it("refuses changing only the group of an abandoned line", () => {
    expect(
      refusalFor(
        connection,
        `update working_order_lines set group_id = 'group' where id = 'line-sent-abandoned'`,
      ),
    ).toBe(OPEN_PARENT_REFUSAL);
  });

  it.each(FROZEN_GROUPED_LINE_COLUMNS)(
    "refuses a paid bill's line changing its group and also %s",
    (column) => {
      const value = CHANGED_VALUE[column] ?? `'changed'`;
      expect(
        refusalFor(
          connection,
          `update working_order_lines set group_id = 'group', ${column} = ${value} ` +
            `where id = 'line-served-unchanged'`,
        ),
      ).toBe(OPEN_PARENT_REFUSAL);
    },
  );

  it.each(
    FROZEN_GROUPED_LINE_COLUMNS.filter(
      (column) =>
        column === "last_served_at" || (!SERVED_COLUMNS.has(column) && column !== "sent_at"),
    ),
  )("refuses a paid bill's line changing only frozen %s", (column) => {
    const value = CHANGED_VALUE[column] ?? `'changed'`;
    expect(
      refusalFor(
        connection,
        `update working_order_lines set ${column} = ${value} where id = 'line-served-unchanged'`,
      ),
    ).toBe(OPEN_PARENT_REFUSAL);
  });
});

/** Every column of the line except its sent stamp, read from the migrated table. */
const FROZEN_SENT_LINE_COLUMNS = connection
  .prepare(`select name from pragma_table_info('working_order_lines') order by cid`)
  .all()
  .map((row) => String(row.name))
  .filter((name) => name !== "sent_at");

const LATER = "2026-09-22T11:00:00.000Z";

describe("working_order_lines_require_open_parent_update's sent-stamp exception", () => {
  it("reads the table's columns, so the per-column cases below are not vacuous", () => {
    expect(FROZEN_SENT_LINE_COLUMNS).toEqual(
      expect.arrayContaining([
        "id",
        "quantity",
        "unit_price_gross",
        "served_at",
        "group_id",
        "make_at_station_id",
      ]),
    );
  });

  it("accepts the first sent stamp on a line of a paid bill, and of a presented one", () => {
    for (const id of ["line-sent-settled", "line-sent-placed"]) {
      expect(
        refusalFor(
          connection,
          `update working_order_lines set sent_at = '${LATER}' where id = '${id}'`,
        ),
      ).toBeUndefined();
    }
    expect(
      connection
        .prepare(
          `select sent_at as sentAt from working_order_lines ` +
            `where id in ('line-sent-settled', 'line-sent-placed')`,
        )
        .all()
        .map((row) => row.sentAt),
    ).toEqual([LATER, LATER]);
  });

  it("refuses a paid bill's line changing or clearing a sent stamp it already has", () => {
    for (const value of [`'${LATER}'`, "null"]) {
      expect(
        refusalFor(
          connection,
          `update working_order_lines set sent_at = ${value} where id = 'line-sent-stamped'`,
        ),
      ).toBe(OPEN_PARENT_REFUSAL);
    }
  });

  it("allows the first declaration and late mark on paid lines, then keeps them fixed", () => {
    const update = (id: string, change: string) =>
      refusalFor(connection, `update working_order_lines set ${change} where id = '${id}'`);
    const declaration = (value: string) => update("line-sent-stamped", `sent_nutrition = ${value}`);
    expect(declaration(`'{"allergens":null,"dietaryDeclarations":[]}'`)).toBeUndefined();
    expect(declaration(`'{"allergens":{"milk":{}},"dietaryDeclarations":[]}'`)).toBe(
      OPEN_PARENT_REFUSAL,
    );
    expect(declaration("null")).toBe(OPEN_PARENT_REFUSAL);

    const mark = (change: string) => update("line-late-settled", change);
    expect(mark("late_period_name = 'Lunch'")).toBeUndefined();
    expect(mark("late_period_name = 'Dinner'")).toBe(OPEN_PARENT_REFUSAL);
    expect(mark("late_confirmed_by = 'another-person'")).toBe(OPEN_PARENT_REFUSAL);
  });

  it("records the agreed period on the first mark of a paid line and freezes it", () => {
    const mark = (change: string) =>
      refusalFor(
        connection,
        `update working_order_lines set ${change} where id = 'line-late-period-settled'`,
      );
    expect(mark("late_period_id = 'lunch-period'")).toBe(OPEN_PARENT_REFUSAL);
    expect(mark("late_period_name = 'Lunch', late_period_id = 'lunch-period'")).toBeUndefined();
    expect(mark("late_period_id = 'dinner-period'")).toBe(OPEN_PARENT_REFUSAL);
    expect(mark("late_period_id = null")).toBe(OPEN_PARENT_REFUSAL);
    expect(
      refusalFor(
        connection,
        `update working_order_lines set late_period_name = 'Dinner', late_period_id = 'dinner-period'
         where id = 'line-late-id-settled'`,
      ),
    ).toBe(OPEN_PARENT_REFUSAL);
  });

  // On a presented bill a line may change its group alone, so `group_id` matters most there.
  it.each(
    FROZEN_SENT_LINE_COLUMNS.flatMap((column) => [
      ["presented", column, "line-sent-placed-frozen"],
      ["paid", column, "line-sent-frozen"],
    ]),
  )("refuses a %s bill's line taking its sent stamp and also changing %s", (_bill, column, id) => {
    const value = CHANGED_VALUE[column] ?? `'changed'`;
    expect(
      refusalFor(
        connection,
        `update working_order_lines set sent_at = '${LATER}', ${column} = ${value} ` +
          `where id = '${id}'`,
      ),
    ).toBe(OPEN_PARENT_REFUSAL);
  });

  it("still refuses a paid bill's line changing its quantity or its price alone", () => {
    for (const change of ["quantity = 2000", "unit_price_gross = 1"]) {
      expect(
        refusalFor(
          connection,
          `update working_order_lines set ${change} where id = 'line-sent-frozen'`,
        ),
      ).toBe(OPEN_PARENT_REFUSAL);
    }
  });

  it("refuses a sent stamp on an abandoned bill's line", () => {
    expect(
      refusalFor(
        connection,
        `update working_order_lines set sent_at = '${LATER}' where id = 'line-sent-abandoned'`,
      ),
    ).toBe(OPEN_PARENT_REFUSAL);
  });
});

describe("working_order_lines_require_open_parent_update moving a line between orders", () => {
  it("refuses moving a settled order's line onto an open order, alone or with other changes", () => {
    for (const also of [
      "",
      ", name = 'changed', unit_price_gross = 1",
      ", served_quantity = 1000",
    ]) {
      expect(
        refusalFor(
          connection,
          `update working_order_lines set working_order_id = 'wo-open'${also} ` +
            `where id = 'line-served-reparent'`,
        ),
      ).toBe(OPEN_PARENT_REFUSAL);
    }
  });

  it("accepts moving a line from one open order to another", () => {
    expect(
      refusalFor(
        connection,
        `update working_order_lines set working_order_id = 'wo-open' where id = 'line-open-moves'`,
      ),
    ).toBeUndefined();
  });
});

it("a dish's cohort is fixed once set, including on an open order", () => {
  connection.exec(line("line-fixed-cohort", "wo-served-open", '{"es":"Dish","ca":"Dish"}'));
  const update = (set: string) =>
    refusalFor(connection, `update working_order_lines set ${set} where id = 'line-fixed-cohort'`);
  expect(update("cohort_id = 'first', cohort_ordinal = 1, whole_portion = 1")).toBeUndefined();
  for (const set of ["cohort_id = 'other'", "cohort_ordinal = 2", "whole_portion = 0"])
    expect(update(set)).toBe(DISH_IDENTITY_FIXED_REFUSAL);
  expect(update("working_order_id = 'wo-open'")).toBeUndefined();
});

describe("working_order_lines_check_locales", () => {
  it("takes the configured language set from the venue document", async () => {
    const separate = await migratedDatabase();
    try {
      separate.exec(`insert into settings (module,version,revision,doc,updated_at)
        values ('venue',1,1,'{"invoiceLocales":["es"]}','${STAMP}')
        on conflict (module) do update set doc=excluded.doc`);
      expect(
        refusalFor(separate, line("document-only", "wo-open", '{"es":"Dish"}')),
      ).toBeUndefined();
      expect(refusalFor(separate, line("old-venue", "wo-open", '{"es":"Dish","ca":"Dish"}'))).toBe(
        LOCALES_REFUSAL,
      );
    } finally {
      separate.close();
    }
  });

  it("refuses a description map missing one of the venue's locales", () => {
    expect(refusalFor(connection, line("line-short", "wo-open", '{"es":"Plato"}'))).toBe(
      LOCALES_REFUSAL,
    );
  });

  it("refuses a description map carrying a locale the venue does not invoice in", () => {
    expect(
      refusalFor(connection, line("line-extra", "wo-open", '{"es":"a","ca":"b","zz":"c"}')),
    ).toBe(LOCALES_REFUSAL);
  });

  // Written in the other order than the venue configures them: the comparison is between two SETS,
  // and nothing here may depend on the order either side arrives in.
  it("accepts the exact locales in the other order", () => {
    expect(
      refusalFor(connection, line("line-reordered", "wo-open", '{"ca":"Plat","es":"Plato"}')),
    ).toBeUndefined();
  });

  it("refuses a line on a box with no venue document, in the same words", async () => {
    const empty = await migratedDatabase();
    try {
      empty.exec("delete from settings where module = 'venue'");
      expect(refusalFor(empty, line("line-orphan", "wo-open", '{"es":"a","ca":"b"}'))).toBe(
        LOCALES_REFUSAL,
      );
    } finally {
      empty.close();
    }
  });

  it("refuses an update that breaks the locale set", () => {
    expect(
      refusalFor(
        connection,
        `update working_order_lines set descriptions = '{"es":"Plato"}' where id = 'line-open'`,
      ),
    ).toBe(LOCALES_REFUSAL);
  });
});

describe("working_order_lines_check_variant_locales", () => {
  it("refuses a variant map missing one of the venue's locales", () => {
    expect(
      refusalFor(
        connection,
        line("line-var-short", "wo-open", '{"es":"a","ca":"b"}', '{"es":"Grande"}'),
      ),
    ).toBe(VARIANT_LOCALES_REFUSAL);
  });

  it("accepts a variant map carrying exactly the venue's locales", () => {
    expect(
      refusalFor(
        connection,
        line("line-var-ok", "wo-open", '{"es":"a","ca":"b"}', '{"es":"Grande","ca":"Gran"}'),
      ),
    ).toBeUndefined();
  });

  // The nullable column's short-circuit: every accepted line above carries no variant map at all.
  it("says nothing about a line with no variant map", () => {
    expect(
      refusalFor(connection, line("line-var-null", "wo-open", '{"es":"a","ca":"b"}')),
    ).toBeUndefined();
  });

  it("refuses an update that breaks the variant locale set", () => {
    expect(
      refusalFor(
        connection,
        `update working_order_lines set variant_descriptions = '{"zz":"x"}' where id = 'line-var-ok'`,
      ),
    ).toBe(VARIANT_LOCALES_REFUSAL);
  });
});

describe("working_order_lines_check_locales_update and its variant twin once a venue's invoice locales changed", () => {
  const connection = relocaled;
  it("accepts a served mark, its undo and a first sent stamp on a paid line", () => {
    expect(
      refusalFor(
        connection,
        `update working_order_lines set served_quantity = 1000, served_at = '${STAMP}' ` +
          `where id = 'line-text-paid-served'`,
      ),
    ).toBeUndefined();
    expect(
      refusalFor(
        connection,
        `update working_order_lines set served_quantity = 0, served_at = null ` +
          `where id = 'line-text-paid-served'`,
      ),
    ).toBeUndefined();
    expect(
      refusalFor(
        connection,
        `update working_order_lines set sent_at = '${STAMP}' where id = 'line-text-paid-sent'`,
      ),
    ).toBeUndefined();
  });

  it("accepts a kitchen group change on a presented bill's line", () => {
    expect(
      refusalFor(
        connection,
        `update working_order_lines set group_id = 'group' where id = 'line-text-placed'`,
      ),
    ).toBeUndefined();
  });

  it("accepts an open line's quantity change, and both maps set to their own values", () => {
    expect(
      refusalFor(
        connection,
        `update working_order_lines set quantity = 2000, line_total = 242 where id = 'line-text-open'`,
      ),
    ).toBeUndefined();
    expect(
      refusalFor(
        connection,
        `update working_order_lines set descriptions = descriptions, ` +
          `variant_descriptions = variant_descriptions where id = 'line-text-open'`,
      ),
    ).toBeUndefined();
  });

  it("refuses new text written under the old locales, in either map", () => {
    expect(
      refusalFor(
        connection,
        `update working_order_lines set descriptions = '{"es":"Plato grande","ca":"Plat gran"}' ` +
          `where id = 'line-text-plain'`,
      ),
    ).toBe(LOCALES_REFUSAL);
    expect(
      refusalFor(
        connection,
        `update working_order_lines set variant_descriptions = '{"es":"Mediano","ca":"Mitja"}' ` +
          `where id = 'line-text-variant'`,
      ),
    ).toBe(VARIANT_LOCALES_REFUSAL);
  });

  it("refuses moving a line whose descriptions carry the old locales", () => {
    expect(
      refusalFor(
        connection,
        `update working_order_lines set working_order_id = 'wo-text-b' ` +
          `where id = 'line-text-plain-move'`,
      ),
    ).toBe(LOCALES_REFUSAL);
  });

  it("refuses moving a line whose variant map alone carries the old locales", () => {
    expect(
      refusalFor(
        connection,
        `update working_order_lines set descriptions = '{"es":"Plato"}' ` +
          `where id = 'line-text-variant-move'`,
      ),
    ).toBeUndefined();
    expect(
      refusalFor(
        connection,
        `update working_order_lines set working_order_id = 'wo-text-b' ` +
          `where id = 'line-text-variant-move'`,
      ),
    ).toBe(VARIANT_LOCALES_REFUSAL);
  });

  it("accepts a fresh line keyed to the new locales", () => {
    expect(
      refusalFor(connection, line("line-text-fresh", "wo-text-a", '{"es":"Plato"}')),
    ).toBeUndefined();
  });
});

describe("the main bill is gone", () => {
  it("leaves parties with no main_bill_id column", () => {
    const columns = connection
      .prepare(`select name from pragma_table_info('parties')`)
      .all()
      .map((row) => row.name);
    expect(columns).toContain("id");
    expect(columns).not.toContain("main_bill_id");
  });

  it("leaves no trigger whose SQL names main_bill", () => {
    const naming = connection
      .prepare(`select name from sqlite_master where type = 'trigger' and sql like '%main_bill%'`)
      .all()
      .map((row) => row.name);
    expect(naming).toEqual([]);
  });
});

describe("devices_receipt_printer_kind", () => {
  it("refuses an A4 printer as a receipt choice", () => {
    connection.exec(`insert into printers
      (id, name, kind, transport, host, port, paper_width, resolution, resource_path,
       document_format, supported_formats, media, resolution_dpi, picks_up_receipts, picks_up_payment_slips)
      values ('printer-a4', 'Office', 'a4', 'ipp', '10.0.0.9', 631, null, null, '/ipp/print',
        'application/pdf', '["application/pdf"]', 'iso_a4_210x297mm', 300, 0, 0)`);
    expect(
      refusalFor(
        connection,
        `insert into devices
        (id, device_profile_id, label, token_hash, receipt_printer_id, enrolled_at)
        values ('dev-a4', 'dp-used', 'Office till', 'hash', 'printer-a4', '2026-11-18')`,
      ),
    ).toBe(DEVICE_PRINTER_KIND_REFUSAL);
    expect(
      refusalFor(
        connection,
        `update devices set receipt_printer_id = 'printer-a4' where id = 'dev-active'`,
      ),
    ).toBe(DEVICE_PRINTER_KIND_REFUSAL);
  });
});

describe("device_profile_form_factor_locked", () => {
  it("refuses a form-factor change while an active device uses the profile", () => {
    expect(
      refusalFor(connection, `update device_profiles set form_factor = 'kds' where id = 'dp-used'`),
    ).toBe(FORM_FACTOR_REFUSAL);
  });

  it("accepts any other change to the same profile", () => {
    expect(
      refusalFor(connection, `update device_profiles set name = 'Renamed' where id = 'dp-used'`),
    ).toBeUndefined();
  });

  it("accepts a form-factor change on a profile no device uses", () => {
    expect(
      refusalFor(connection, `update device_profiles set form_factor = 'kds' where id = 'dp-free'`),
    ).toBeUndefined();
  });

  it("accepts a form-factor change once the device is deactivated", () => {
    connection.exec(`update devices set active = 0 where id = 'dev-active'`);
    expect(
      refusalFor(connection, `update device_profiles set form_factor = 'kds' where id = 'dp-used'`),
    ).toBeUndefined();
  });
});

/**
 * A product row. Foreign keys and checks are off in this file (see `seed`), so a variant needs no
 * menu row and may leave every inherited column null.
 */
function product(id, parentId = null) {
  const parent = parentId === null ? "null" : `'${parentId}'`;
  return (
    `insert into products (id, parent_id, name, created_at, updated_at) ` +
    `values ('${id}', ${parent}, '${id}', '${STAMP}', '${STAMP}')`
  );
}

/** The same row written with `INSERT OR REPLACE`. */
function replaceProduct(id, parentId = null) {
  return product(id, parentId).replace("insert into", "insert or replace into");
}

/** The stored `parent_id` of a product, or `undefined` when no row has that id. */
function parentOf(id) {
  return connection.prepare(`select parent_id from products where id = ?`).get(id)?.parent_id;
}

describe("products_variant_one_level_insert", () => {
  // Order matters: the rows these cases name are written by the first cases, and the blocks after
  // this one use them too, as the file's other blocks share one seeded connection.
  it("accepts a variant naming a parent that has no parent", () => {
    expect(refusalFor(connection, product("p-top"))).toBeUndefined();
    expect(refusalFor(connection, product("p-other-top"))).toBeUndefined();
    expect(refusalFor(connection, product("p-lonely"))).toBeUndefined();
    expect(refusalFor(connection, product("p-var", "p-top"))).toBeUndefined();
  });

  it("accepts a second variant under the same parent", () => {
    expect(refusalFor(connection, product("p-var-2", "p-top"))).toBeUndefined();
  });

  it("refuses a product whose parent is itself a variant", () => {
    expect(refusalFor(connection, product("p-grand", "p-var"))).toBe(VARIANT_ONE_LEVEL_REFUSAL);
  });

  it("raises through the trigger class, not through a foreign key", () => {
    expect(errcodeFor(connection, product("p-grand-2", "p-var"))).toBe(1811);
  });

  it("refuses a product naming itself as its parent", () => {
    expect(refusalFor(connection, product("p-self", "p-self"))).toBe(VARIANT_ONE_LEVEL_REFUSAL);
  });

  // With foreign keys off here — or deferred, as configuration transfer runs them — a variant can be
  // written before the parent it names. The parent then arrives with a child already in place.
  it("refuses a product naming a parent when it already has a variant of its own", () => {
    expect(refusalFor(connection, product("p-early-child", "p-late"))).toBeUndefined();
    expect(refusalFor(connection, product("p-late", "p-top"))).toBe(VARIANT_ONE_LEVEL_REFUSAL);
  });

  it("accepts a top-level product whose variant was written before it", () => {
    expect(refusalFor(connection, product("p-early-child-2", "p-late-top"))).toBeUndefined();
    expect(refusalFor(connection, product("p-late-top"))).toBeUndefined();
  });

  // `INSERT OR REPLACE` runs this insert trigger while the row it replaces is still in the table,
  // and never runs the update trigger, so the fixed parent is this trigger's to hold here.
  it("refuses an INSERT OR REPLACE moving a variant to another parent", () => {
    expect(refusalFor(connection, replaceProduct("p-var-2", "p-other-top"))).toBe(
      VARIANT_PARENT_FIXED_REFUSAL,
    );
  });

  it("refuses an INSERT OR REPLACE making a variant a top-level product", () => {
    expect(refusalFor(connection, replaceProduct("p-var-2"))).toBe(VARIANT_PARENT_FIXED_REFUSAL);
  });

  it("accepts an INSERT OR REPLACE of a variant under the parent it already has", () => {
    expect(refusalFor(connection, replaceProduct("p-var-2", "p-top"))).toBeUndefined();
    expect(parentOf("p-var-2")).toBe("p-top");
  });
});

describe("products_variant_parent_fixed_update", () => {
  it("refuses giving a top-level product a parent", () => {
    expect(
      refusalFor(connection, `update products set parent_id = 'p-top' where id = 'p-lonely'`),
    ).toBe(VARIANT_PARENT_FIXED_REFUSAL);
  });

  // A product that already HAS variants being made a variant of something else would be a second
  // level the insert trigger never saw.
  it("refuses giving a parent that has variants a parent of its own", () => {
    expect(
      refusalFor(connection, `update products set parent_id = 'p-other-top' where id = 'p-top'`),
    ).toBe(VARIANT_PARENT_FIXED_REFUSAL);
  });

  it("refuses moving a variant to another parent", () => {
    expect(
      refusalFor(connection, `update products set parent_id = 'p-other-top' where id = 'p-var'`),
    ).toBe(VARIANT_PARENT_FIXED_REFUSAL);
  });

  it("refuses clearing a variant's parent", () => {
    expect(refusalFor(connection, `update products set parent_id = null where id = 'p-var'`)).toBe(
      VARIANT_PARENT_FIXED_REFUSAL,
    );
  });

  it("accepts any other change to a variant", () => {
    expect(
      refusalFor(connection, `update products set name = 'Renamed', active = 0 where id = 'p-var'`),
    ).toBeUndefined();
  });
});

describe("products_id_fixed_update", () => {
  // A child naming an id nobody holds yet, then a variant renamed to that id: the child's parent
  // is now a variant, a second level no insert trigger saw.
  it("refuses renaming a variant onto the id a waiting child names", () => {
    expect(refusalFor(connection, product("p-waiting-child", "p-missing"))).toBeUndefined();
    expect(refusalFor(connection, `update products set id = 'p-missing' where id = 'p-var'`)).toBe(
      PRODUCT_ID_FIXED_REFUSAL,
    );
    expect(parentOf("p-var")).toBe("p-top");
  });

  it("refuses changing the id of a product that has variants", () => {
    expect(
      refusalFor(connection, `update products set id = 'p-top-renamed' where id = 'p-top'`),
    ).toBe(PRODUCT_ID_FIXED_REFUSAL);
  });

  it("refuses changing the id of a top-level product with no variants", () => {
    expect(
      refusalFor(connection, `update products set id = 'p-lonely-renamed' where id = 'p-lonely'`),
    ).toBe(PRODUCT_ID_FIXED_REFUSAL);
  });

  // The replace deletes the variant and leaves a top-level row under its id: its parent cleared by
  // a statement that never names `parent_id`.
  it("refuses an UPDATE OR REPLACE moving a top-level product onto a variant's id", () => {
    expect(
      refusalFor(connection, `update or replace products set id = 'p-var-2' where id = 'p-lonely'`),
    ).toBe(PRODUCT_ID_FIXED_REFUSAL);
    expect(parentOf("p-var-2")).toBe("p-top");
  });

  it("accepts an update that writes a product's id back unchanged", () => {
    expect(
      refusalFor(connection, `update products set id = id, name = 'Same id' where id = 'p-var'`),
    ).toBeUndefined();
  });
});

describe("bill_payments_guard_update", () => {
  it("allows actual amounts as a pending card becomes received, and otherwise only applied money moving to tip", () => {
    const statements = [
      ["bp-actual", "card", "pending", "received", 900, 0, undefined],
      ["bp-extra", "card", "pending", "received", 1000, 300, undefined],
      ["bp-no-transition", "card", "pending", "pending", 900, 0, BILL_PAYMENT_CHANGE_REFUSAL],
      ["bp-failed-amount", "card", "pending", "failed", 900, 0, BILL_PAYMENT_CHANGE_REFUSAL],
      ["bp-fixed-received", "card", "received", "received", 900, 0, BILL_PAYMENT_CHANGE_REFUSAL],
      ["bp-cash-amount", "cash", "pending", "received", 900, 0, BILL_PAYMENT_CHANGE_REFUSAL],
    ];
    for (const [id, method, from, to, applied, tip, refusal] of statements) {
      connection.exec(billPayment(id, from).replace("'card'", `'${method}'`));
      expect(
        refusalFor(
          connection,
          `update bill_payments set state = '${to}', applied = ${applied}, tip = ${tip}, received_at = '${STAMP}' where id = '${id}'`,
        ),
      ).toBe(refusal);
    }

    // 10.00 received with 5.00 of it being refunded: up to the other 5.00 may become a tip.
    connection.exec(billPayment("bp-to-tip", "received"));
    connection.exec(billRefund("bpr-to-tip", "bp-to-tip"));
    const toTip = (applied, tip) =>
      refusalFor(
        connection,
        `update bill_payments set applied = ${applied}, tip = ${tip} where id = 'bp-to-tip'`,
      );
    expect(toTip(400, 600)).toBe(BILL_PAYMENT_CHANGE_REFUSAL);
    expect(toTip(500, 500)).toBeUndefined();
  });

  it("sets a tip aside only on a cancelled bill", () => {
    const cancelled = "bp-tip-cancelled";
    connection.exec(workingOrder("wo-tip-cancelled", "open"));
    connection.exec(
      `insert into order_amendments (id, working_order_id, sequence_no, kind, actor_id, reason,
        captured_by_source, captured_by_node_id, event_at, event_offset_minutes, entry_hash,
        is_first_entry) values ('oa-tip', 'wo-tip-cancelled', 1, 'order_cancelled', 'person',
        'guest left', 'dashboard', 'node', '${STAMP}', 0, '${"A".repeat(64)}', 1)`,
    );
    connection.exec(billPayment(cancelled, "received").replace("wo-open", "wo-tip-cancelled"));
    connection.exec(billPayment("bp-tip-kept-on", "received"));
    connection.exec(`update bill_payments set applied = 700, tip = 300
      where id in ('${cancelled}', 'bp-tip-kept-on')`);
    const setAside = (id) =>
      refusalFor(connection, `update bill_payments set tip = 0, held = 300 where id = '${id}'`);
    expect(setAside("bp-tip-kept-on")).toBe(BILL_PAYMENT_CHANGE_REFUSAL);
    expect(setAside(cancelled)).toBeUndefined();
  });

  it("makes an advance's money a tip only beside the correction of its receipt", () => {
    connection.exec(billPayment("bp-advance", "received"));
    connection.exec(sale("sale-advance", 1000));
    connection.exec(`insert into tenders (id, sale_id, method, amount, tip_amount, settled_at,
      bill_payment_id) values ('tender-advance', 'sale-advance', 'card', 1000, 0, '${STAMP}',
      'bp-advance')`);
    connection.exec(`insert into bill_advances (id, working_order_id, advance_sale_id,
      bill_payment_id, created_at) values ('ba', 'wo-open', 'sale-advance', 'bp-advance',
      '${STAMP}')`);
    connection.exec(`insert into invoice_corrections (id, original_sale_id, submission_id,
      fingerprint, gross, reason, requested_by, authorized_by, via_override, source, node_id,
      state, created_at) values ('ic-advance', 'sale-advance', 'ic-advance', 'fp', 400, 'tip',
      'person', 'person', 0, 'dashboard', 'node', 'open', '${STAMP}')`);
    const toTip = () =>
      refusalFor(
        connection,
        `update bill_payments set applied = 600, tip = 400 where id = 'bp-advance'`,
      );
    expect(toTip()).toBe(BILL_PAYMENT_CHANGE_REFUSAL);
    connection.exec(`insert into bill_kept_tips (id, bill_payment_id, amount, kept_by, kept_at,
      invoice_correction_id) values ('kt', 'bp-advance', 400, 'person', '${STAMP}', 'ic-advance')`);
    expect(toTip()).toBeUndefined();
  });

  it("refuses a change to a bill payment's applied amount", () => {
    expect(
      refusalFor(connection, `update bill_payments set applied = 1 where id = 'bp-pending'`),
    ).toBe(BILL_PAYMENT_CHANGE_REFUSAL);
  });

  it("refuses declining a received payment once a tender names it", () => {
    expect(
      refusalFor(
        connection,
        `update bill_payments set state = 'declined' where id = 'bp-tendered'`,
      ),
    ).toBe(BILL_PAYMENT_CHANGE_REFUSAL);
  });

  it("refuses a change to the device a bill payment was taken on", () => {
    expect(
      refusalFor(
        connection,
        `update bill_payments set device_id = 'dev-off' where id = 'bp-pending'`,
      ),
    ).toBe(BILL_PAYMENT_CHANGE_REFUSAL);
  });

  it("refuses a change to a bill payment's source", () => {
    expect(
      refusalFor(
        connection,
        `update bill_payments set source = 'demo_seed', device_id = null where id = 'bp-pending'`,
      ),
    ).toBe(BILL_PAYMENT_CHANGE_REFUSAL);
  });

  it("accepts pending to received", () => {
    expect(
      refusalFor(
        connection,
        `update bill_payments set state = 'received', received_at = '${STAMP}' where id = 'bp-pending'`,
      ),
    ).toBeUndefined();
  });

  it("accepts declining a received payment no tender names", () => {
    expect(
      refusalFor(
        connection,
        `update bill_payments set state = 'declined' where id = 'bp-received'`,
      ),
    ).toBeUndefined();
  });
});

describe("bill_payments_no_delete", () => {
  it("refuses deleting a bill payment", () => {
    expect(refusalFor(connection, `delete from bill_payments where id = 'bp-pending'`)).toBe(
      BILL_PAYMENT_DELETE_REFUSAL,
    );
  });
});

describe("refunds_guard_update", () => {
  it("refuses counting two sends at once", () => {
    expect(
      refusalFor(
        connection,
        `update refunds set sent_at = '${STAMP}', send_count = 2 where id = 'bpr-pending'`,
      ),
    ).toBe(REFUND_CHANGE_REFUSAL);
  });

  it("refuses a change to the device a refund was asked for on", () => {
    expect(
      refusalFor(connection, `update refunds set device_id = 'dev-off' where id = 'bpr-pending'`),
    ).toBe(REFUND_CHANGE_REFUSAL);
  });

  it("refuses a change to a refund's source", () => {
    expect(
      refusalFor(
        connection,
        `update refunds set source = 'demo_seed', device_id = null where id = 'bpr-pending'`,
      ),
    ).toBe(REFUND_CHANGE_REFUSAL);
  });

  it("accepts stamping the first send", () => {
    expect(
      refusalFor(
        connection,
        `update refunds set sent_at = '${STAMP}', send_count = 1 where id = 'bpr-pending'`,
      ),
    ).toBeUndefined();
  });
});

describe("refunds_no_delete", () => {
  it("refuses deleting a bill payment refund", () => {
    expect(refusalFor(connection, `delete from refunds where id = 'bpr-pending'`)).toBe(
      REFUND_DELETE_REFUSAL,
    );
  });
});

describe("day-start history", () => {
  it.each([
    [
      "refuses updates",
      "update day_cutover_changes set day_cutover = '07:00:00' where effective_business_day = '2026-11-03'",
      DAY_START_HISTORY_REFUSAL,
    ],
    [
      "allows deleting a waiting row",
      "delete from day_cutover_changes where effective_business_day = '2026-11-03'",
      undefined,
    ],
  ])("%s", (_name, statement, expected) => {
    connection.exec("savepoint day_start_case");
    try {
      connection.exec("insert into day_cutover_changes values ('2026-11-03', '06:00:00')");
      expect(refusalFor(connection, statement!)).toBe(expected);
      expect(
        connection
          .prepare(
            "select day_cutover from day_cutover_changes where effective_business_day = '2026-11-03'",
          )
          .get(),
      ).toEqual(expected === undefined ? undefined : { day_cutover: "06:00:00" });
    } finally {
      connection.exec("rollback to day_start_case; release day_start_case");
    }
  });
});

describe("party bill counter", () => {
  it("a party's last bill number never goes down", () => {
    connection.exec(party("bill-counter"));
    connection.exec("update parties set last_bill_number = 1 where id = 'bill-counter'");
    connection.exec("update parties set last_bill_number = 2 where id = 'bill-counter'");
    expect(
      refusalFor(connection, "update parties set last_bill_number = 1 where id = 'bill-counter'"),
    ).toBe(BILL_NUMBER_DECREASE_REFUSAL);
    expect(
      connection.prepare("select last_bill_number from parties where id = 'bill-counter'").get(),
    ).toEqual({ last_bill_number: 2 });
  });
});

describe("Counter allergy answers", () => {
  const answer = `allergy_answer='allergies', allergy_answered_by='person', allergy_answered_at='${STAMP}'`;

  it("requires an answer before adding or moving a guest to an order", () => {
    connection.exec(workingOrder("allergy-open", "open"));
    connection.exec(workingOrder("allergy-placed", "placed"));
    const insert = `insert into party_allergy_guests (id,working_order_id,position,who,allergens)
      values ('order-guest','allergy-open',0,'Window seat','{"milk":{}}')`;
    const move =
      "update party_allergy_guests set working_order_id='allergy-placed' where id='order-guest'";
    for (const [statement, id] of [
      [insert, "allergy-open"],
      [move, "allergy-placed"],
    ]) {
      expect(refusalFor(connection, statement)).toBe(PARTY_ALLERGY_GUEST_ANSWER_REFUSAL);
      connection.exec(`update working_orders set ${answer} where id='${id}'`);
      connection.exec(statement);
    }
  });

  it("requires exactly one guest owner", () => {
    connection.exec(party("guest-party"));
    connection.exec(workingOrder("guest-order", "open"));
    for (const table of ["working_orders", "parties"])
      connection.exec(`update ${table} set ${answer} where id in ('guest-order','guest-party')`);
    connection.exec("pragma ignore_check_constraints = off");
    try {
      for (const owners of ["null,null", "'guest-party','guest-order'"]) {
        const insert = `insert into party_allergy_guests (id,party_id,working_order_id,position,who,allergens)
          values ('bad-owner',${owners},0,'Window seat','{"milk":{}}')`;
        expect(refusalFor(connection, insert)).toContain("party_allergy_guests_owner_ck");
      }
    } finally {
      connection.exec("pragma ignore_check_constraints = on");
    }
  });

  it("keeps a placed table bill's answer on its party", () => {
    connection.exec(party("placed-party"));
    connection.exec(workingOrder("placed-table", "placed", { partyId: "placed-party" }));
    const change = `update working_orders set ${answer} where id='placed-table'`;
    expect(refusalFor(connection, change)).toBe(TRANSITION_REFUSAL);
  });

  it("allows a paid bill to take an answer only with a change of party", () => {
    connection.exec(party("allergy-source"));
    connection.exec(workingOrder("allergy-paid", "settled", { partyId: "allergy-source" }));
    const update = (change) => `update working_orders set ${change} where id='allergy-paid'`;
    expect(refusalFor(connection, update(`bill_name='Lunch', ${answer}`))).toBe(TRANSITION_REFUSAL);
    connection.exec(update(`party_id=null, ${answer}`));
    expect(refusalFor(connection, update("bill_name='Lunch', allergy_answer='none'"))).toBe(
      TRANSITION_REFUSAL,
    );
  });
});

describe("party allergy guests need an answer", () => {
  it("refuses inserting a guest before the answer and accepts one after", () => {
    connection.exec(
      "insert into parties (id,opened_at,opened_by) values ('allergy-insert','2026-11-13T12:00:00.000Z','person')",
    );
    const insert =
      "insert into party_allergy_guests (id,party_id,position,who,allergens) values ('allergy-insert-guest','allergy-insert',0,'Window seat','{\"milk\":{}}')";
    expect(refusalFor(connection, insert)).toBe(PARTY_ALLERGY_GUEST_ANSWER_REFUSAL);
    connection.exec(
      "update parties set allergy_answer='allergies',allergy_answered_by='person',allergy_answered_at='2026-11-13T12:00:00.000Z' where id='allergy-insert'",
    );
    expect(refusalFor(connection, insert)).toBeUndefined();
  });

  it("refuses moving a guest to an unanswered party and accepts an answered one", () => {
    connection.exec(
      "insert into parties (id,opened_at,opened_by) values ('allergy-from','2026-11-13T12:00:00.000Z','person'),('allergy-to','2026-11-13T12:00:00.000Z','person')",
    );
    connection.exec(
      "update parties set allergy_answer='allergies',allergy_answered_by='person',allergy_answered_at='2026-11-13T12:00:00.000Z' where id='allergy-from'",
    );
    connection.exec(
      "insert into party_allergy_guests (id,party_id,position,who,allergens) values ('allergy-move-guest','allergy-from',0,'Window seat','{\"milk\":{}}')",
    );
    const move =
      "update party_allergy_guests set party_id='allergy-to' where id='allergy-move-guest'";
    expect(refusalFor(connection, move)).toBe(PARTY_ALLERGY_GUEST_ANSWER_REFUSAL);
    connection.exec(
      "update parties set allergy_answer='none',allergy_answered_by='person',allergy_answered_at='2026-11-13T12:00:00.000Z' where id='allergy-to'",
    );
    expect(refusalFor(connection, move)).toBeUndefined();
  });
});

describe("payments_no_delete", () => {
  it("refuses deleting a card payment", () => {
    connection.exec(`insert into payments (id,working_order_id,source,provider,payment_ref,amount,state,created_at,updated_at)
      values ('payment-no-delete','wo-open','operator_script','fake','no-delete',1000,'captured','${STAMP}','${STAMP}')`);
    expect(refusalFor(connection, "delete from payments where id = 'payment-no-delete'")).toBe(
      PAYMENT_DELETE_REFUSAL,
    );
    expect(
      connection.prepare("select id from payments where id = 'payment-no-delete'").get(),
    ).toEqual({ id: "payment-no-delete" });
  });
});

describe("payments_guard_update", () => {
  it("refuses a payment's provider changing", () => {
    connection.exec(`insert into payments (id,working_order_id,source,provider,payment_ref,amount,state,created_at,updated_at)
      values ('payment-fixed','wo-open','operator_script','fake','fixed',1000,'attempting','${STAMP}','${STAMP}')`);
    expect(
      refusalFor(connection, "update payments set provider = 'other' where id = 'payment-fixed'"),
    ).toBe(PAYMENT_CHANGE_REFUSAL);
  });
  it("still captures a payment with its confirmed amount", () => {
    connection.exec(`insert into payments (id,working_order_id,source,provider,payment_ref,amount,state,created_at,updated_at)
      values ('payment-capture','wo-open','operator_script','fake','capture',1000,'attempting','${STAMP}','${STAMP}')`);
    connection.exec(
      "update payments set state = 'captured', requested_amount = amount, amount = 1100 where id = 'payment-capture'",
    );
    expect(
      connection
        .prepare(
          "select state, amount, requested_amount from payments where id = 'payment-capture'",
        )
        .get(),
    ).toEqual({ state: "captured", amount: 1100, requested_amount: 1000 });
  });
});
