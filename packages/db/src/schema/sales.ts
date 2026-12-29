import type { OptionSnapshot, SaleLineClassification } from "@waitron/shared";
import { sql } from "drizzle-orm";
import { check, foreignKey, index, unique, uniqueIndex } from "drizzle-orm/sqlite-core";
import {
  count,
  day,
  enumCheck,
  flag,
  enumType,
  id,
  json,
  label,
  labelList,
  money,
  newId,
  nowIso,
  quantity,
  rate,
  table,
  tsString,
} from "./columns.js";
import { billPayments } from "./bill-payments.js";
import { devices } from "./devices.js";
import { hardwareUnit } from "./hardware-unit.js";
import { persons } from "./identity/persons.js";
import { nodes } from "./nodes.js";
import { originChecks, customerSaleSourceColumn } from "./origin.js";
import { workingOrders } from "./orders.js";
import { invoiceSeries } from "./series.js";
import { departments } from "./venue-service/service.js";

/**
 * The classification of a sale AT ISSUANCE, written once and never updated.
 *
 * NOT submission state: that mutates long after the sale commits, so it lives in
 * the fiscal module's own tables and the till reads it through
 * FiscalBackend.pendingCount, never by joining to a module table.
 *
 * `not_applicable` is not a placeholder: a deployment in a regime with no
 * record-keeping obligation issues sales that are complete and correct with
 * nothing to record.
 *
 * `fiscal_backend` beside it is free text, not an enum: packages/db must not
 * enumerate the regimes it may one day serve, and the module owns that
 * vocabulary.
 */
export const fiscalState = enumType(["recorded", "not_applicable"]);
export const correctionReason = enumType(["article_80", "other"]);

export const saleLineAdvanceRole = enumType(["payment_on_account", "deduction"]);

const saleLineSetMenuRole = enumType(["set_menu", "dish"]);

export const tenderMethod = enumType(["cash", "card", "voucher", "deferred", "other"]);

/**
 * The immutable commercial record of a completed sale — written once, at
 * issuance, and never edited. The deliberate opposite of working_orders.
 *
 * total — taxable base plus VAT. Tips live on `tenders.tip_amount` and the
 * amount charged is derived, never stored: the sale carries no payment fact
 * that would be unknown at issuance, which is what lets an invoice be issued
 * before payment settles.
 *
 * locale and invoice_locales retain the language choices at issuance; a corrective invoice
 * inherits that list. Optional receipt trim is rendered from the current layout.
 *
 * fiscal_backend and fiscal_state are strictly redundant with the module's own
 * tables and justified anyway: they keep the foreign key pointing
 * module→core, and let a Z-report answer "what was sold, and is it on the
 * legal record?" with no cross-boundary join per row.
 *
 * EVERY column here is written once, fiscal_state included. There is no
 * exemption from immutability anywhere in this table.
 */
export const sales = table(
  "sales",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    source: customerSaleSourceColumn("source").notNull(),
    deviceId: id("device_id").references(() => devices.id, { onDelete: "restrict" }),
    seriesId: id("series_id")
      .notNull()
      .references(() => invoiceSeries.id, { onDelete: "restrict" }),
    // Which node processed and chained this sale.
    nodeId: id("node_id").notNull(),
    invoiceNumber: count("invoice_number").notNull(),
    // tsString rather than ts — a JS Date takes on the host timezone as soon as
    // something formats it in local time. The offset travels in its own column.
    issuedAt: tsString("issued_at").notNull(),
    issuedOffsetMinutes: count("issued_offset_minutes").notNull(),
    total: money("total").notNull(),
    // The per-rate VAT split matching `total`; on a restatement both hold the change, and
    // `restated_vat_breakdown` holds the filed split. Stored queryably so reporting never re-derives
    // a breakdown that could disagree with what was filed.
    vatBreakdown: json<{ rate: string; base: string; tax: string }[]>("vat_breakdown").notNull(),
    locale: label("locale").notNull(),
    invoiceLocales: labelList("invoice_locales").notNull(),
    fiscalBackend: label("fiscal_backend").notNull(),
    fiscalState: fiscalState("fiscal_state").notNull(),
    // Set on a corrective invoice, NULL on an ordinary sale. Kept here so a Z-report, receipt or
    // till can answer "is this a correction, and of what?" with no cross-boundary join.
    correctsSaleId: id("corrects_sale_id"),
    // Q37's replacement: it carries the invoice's full amounts in place of the one it corrects and
    // moves no money. Not every corrective by substitution: a restatement leaves this 0.
    replacesOriginal: flag("replaces_original").notNull().default(false),
    correctionReason: correctionReason("correction_reason"),
    // A restatement: a corrective by substitution that is not Q37's replacement. `total` and
    // `vat_breakdown` hold the change, as on a correction by differences; these hold the figures
    // filed. It names the invoice it corrects or that invoice's latest restatement.
    restatesSaleId: id("restates_sale_id"),
    restatedTotal: money("restated_total"),
    restatedVatBreakdown:
      json<{ rate: string; base: string; tax: string }[]>("restated_vat_breakdown"),
    // Set on a document issued again for a correction the tax authority refused, naming that
    // correction. It changes no money of its own (`total` 0): the refused one still carries the change.
    repeatsSaleId: id("repeats_sale_id"),
    // Set on a credit: a negative sale that cancels a receipt so a full invoice can replace it.
    creditsSaleId: id("credits_sale_id"),
    // The day the sale really happened, when earlier than the invoice's issue day. A corrective
    // carries the day of the sale it corrects.
    supplyDay: day("supply_day"),
    // The recipient of a full invoice, NULL when the sale names none. Kept here as well as in the
    // fiscal record because it is a reprint/Z-report fact. Mirrors `Counterparty`
    // (packages/fiscal/src/backend.ts).
    counterpartyTaxId: label("counterparty_tax_id"),
    counterpartyLegalName: label("counterparty_legal_name"),
    counterpartyCountryCode: label("counterparty_country_code"),
    // Both null for a domestic tax number; otherwise the document kind and issuer.
    counterpartyIdentifierType: label("counterparty_identifier_type"),
    counterpartyIdentifierCountryCode: label("counterparty_identifier_country_code"),
    counterpartyAddress: label("counterparty_address"),
    taxpayerDomicile: label("taxpayer_domicile"),
    // The person who AUTHORISED this row's creation, recorded on privileged writes and NULL on an
    // ordinary sale.
    authorizedBy: id("authorized_by"),
    operatorId: id("operator_id"),
    receiptGuestCount: count("receipt_guest_count"),
    receiptDepartmentId: id("receipt_department_id"),
    receiptTradingName: label("receipt_trading_name"),
    receiptPrintsTradingName: flag("receipt_prints_trading_name"),
    // The parked working order this sale was FILED from, or NULL for a walk-up sale rung with no
    // draft. This is the SALE-IDEMPOTENCY KEY: `sales_working_order_id_key` below makes it unique,
    // so a retrieved order submitted twice (double-tap, two registers racing) files exactly one
    // sale rather than minting a second invoice number for the same order.
    workingOrderId: id("working_order_id"),
  },
  (t) => [
    unique("sales_series_invoice_number_key").on(t.seriesId, t.invoiceNumber),
    index("sales_issued_idx").on(t.issuedAt),
    index("sales_fiscal_state_idx").on(t.fiscalState),
    index("sales_supply_day_idx")
      .on(t.supplyDay)
      .where(sql`${t.supplyDay} is not null`),
    // NOT unique: a sale may be corrected more than once by successive corrective invoices.
    foreignKey({
      columns: [t.correctsSaleId],
      foreignColumns: [t.id],
      name: "sales_corrects_fk",
    }).onDelete("restrict"),
    index("sales_corrects_idx").on(t.correctsSaleId),
    uniqueIndex("sales_one_replacement_uq")
      .on(t.correctsSaleId, t.nodeId)
      .where(sql`${t.replacesOriginal} = 1`),
    check(
      "sales_replaces_original_ck",
      sql`${t.replacesOriginal} = 0 or ${t.correctsSaleId} is not null`,
    ),
    // Triggers and readers split correctives on `= 0` and `= 1`; any other value would be neither.
    check("sales_replaces_original_flag_ck", sql`${t.replacesOriginal} in (0, 1)`),
    check("sales_corrects_other_ck", sql`${t.correctsSaleId} <> ${t.id}`),
    check(
      "sales_correction_reason_ck",
      sql`(${t.correctionReason} is null) = (${t.correctsSaleId} is null)`,
    ),
    check("sales_correction_reason_value_ck", enumCheck(t.correctionReason)),
    foreignKey({
      columns: [t.creditsSaleId],
      foreignColumns: [t.id],
      name: "sales_credits_fk",
    }).onDelete("restrict"),
    uniqueIndex("sales_one_credit_uq").on(t.creditsSaleId, t.nodeId),
    check(
      "sales_credit_ck",
      sql`${t.creditsSaleId} is null or (${t.correctsSaleId} is null and ${t.replacesOriginal} = 0
        and ${t.counterpartyTaxId} is null and ${t.total} < 0)`,
    ),
    foreignKey({
      columns: [t.restatesSaleId],
      foreignColumns: [t.id],
      name: "sales_restates_fk",
    }).onDelete("restrict"),
    // One box restates a version once; `sales_restatement_names_latest` refuses another box's unless
    // that box was taken over.
    uniqueIndex("sales_one_restatement_uq")
      .on(t.restatesSaleId, t.nodeId)
      .where(sql`${t.restatesSaleId} is not null`),
    foreignKey({
      columns: [t.repeatsSaleId],
      foreignColumns: [t.id],
      name: "sales_repeats_fk",
    }).onDelete("restrict"),
    uniqueIndex("sales_one_repeat_uq")
      .on(t.repeatsSaleId, t.nodeId)
      .where(sql`${t.repeatsSaleId} is not null`),
    check(
      "sales_repeats_ck",
      sql`${t.repeatsSaleId} is null or (${t.correctsSaleId} is not null and ${t.replacesOriginal} = 0
        and ${t.total} = 0 and ${t.repeatsSaleId} <> ${t.id})`,
    ),
    check("sales_restates_other_ck", sql`${t.restatesSaleId} <> ${t.id}`),
    check(
      "sales_restatement_ck",
      sql`(${t.restatesSaleId} is null and ${t.restatedTotal} is null
          and ${t.restatedVatBreakdown} is null)
        or (${t.restatesSaleId} is not null and ${t.correctsSaleId} is not null
          and ${t.replacesOriginal} = 0 and ${t.restatedTotal} is not null
          and ${t.restatedTotal} > 0
          and ${t.restatedVatBreakdown} is not null)`,
    ),
    foreignKey({
      columns: [t.nodeId],
      foreignColumns: [nodes.id],
      name: "sales_node_fk",
    }).onDelete("restrict"),
    // onDelete "restrict": the settled draft is not deleted out from under its sale.
    foreignKey({
      columns: [t.workingOrderId],
      foreignColumns: [workingOrders.id],
      name: "sales_working_order_fk",
    }).onDelete("restrict"),
    // At most one sale per working order. NULLs are distinct in a UNIQUE, so walk-up sales coexist.
    unique("sales_working_order_id_key").on(t.workingOrderId),
    // A corrective invoice by differences, a restatement (whose total is the change) and a credit
    // carry a NEGATIVE total; an ordinary sale (both links NULL) may not be negative.
    check(
      "sales_total_ck",
      sql`${t.total} >= 0 or ${t.correctsSaleId} is not null or ${t.creditsSaleId} is not null`,
    ),
    check("sales_invoice_number_ck", sql`${t.invoiceNumber} >= 1`),
    check("sales_invoice_locales_ck", sql`json_array_length(${t.invoiceLocales}) between 1 and 2`),
    // Membership in that same list. A CHECK may not hold a `json_each` subquery, so the member is
    // matched on its QUOTED token — exact while a locale tag carries no `"` and needs no JSON escape.
    check("sales_locale_member_ck", sql`instr(${t.invoiceLocales}, '"' || ${t.locale} || '"') > 0`),
    check("sales_issued_offset_ck", sql`${t.issuedOffsetMinutes} between -840 and 840`),
    check("sales_fiscal_state_ck", enumCheck(t.fiscalState)),
    foreignKey({
      columns: [t.authorizedBy],
      foreignColumns: [persons.id],
      name: "sales_authorized_by_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.operatorId],
      foreignColumns: [persons.id],
      name: "sales_operator_id_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.receiptDepartmentId],
      foreignColumns: [departments.id],
      name: "sales_receipt_department_fk",
    }),
    check(
      "sales_receipt_guest_count_ck",
      sql`${t.receiptGuestCount} is null or (typeof(${t.receiptGuestCount}) = 'integer' and ${t.receiptGuestCount} between 1 and 999)`,
    ),
    check(
      "sales_receipt_header_ck",
      sql`(${t.receiptTradingName} is null) = (${t.receiptPrintsTradingName} is null)
        and (${t.receiptDepartmentId} is null or ${t.receiptTradingName} is not null)`,
    ),
    check(
      "sales_receipt_guest_count_recorded_ck",
      sql`${t.receiptGuestCount} is null or ${t.receiptTradingName} is not null`,
    ),
    check(
      "sales_customer_original_ck",
      sql`${t.source} <> 'customer' or (${t.creditsSaleId} is null and
        (${t.correctsSaleId} is null or (${t.total} < 0 and ${t.replacesOriginal} = 0
          and ${t.restatesSaleId} is null and ${t.counterpartyTaxId} is null)))`,
    ),
    check("sales_customer_operator_ck", sql`${t.source} <> 'customer' or ${t.operatorId} is null`),
    ...originChecks("sales", t.source, t.deviceId),
  ],
);

/** Snapshotted values, never menu keys (architecture §6). */
export const saleLines = table(
  "sale_lines",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    saleId: id("sale_id").notNull(),
    lineNo: count("line_no").notNull(),
    // Frozen staff-facing product name (products.name at sale time).
    name: label("name").notNull(),
    descriptions: json<Record<string, string>>("descriptions").notNull(),
    variantName: label("variant_name"),
    // Keyed like `descriptions`. A sale filed from an order copies both from `working_order_lines`,
    // where every key holds the text of the default content language when the line was written, or
    // another stored language's where the default had none.
    // Nothing in the database checks the locales here: the trigger is on `working_order_lines`, so
    // a caller that builds its own lines keeps the invoice locales right by itself.
    variantDescriptions: json<Record<string, string>>("variant_descriptions"),
    variantKitchenName: label("variant_kitchen_name"),
    kitchenName: label("kitchen_name"),
    // The diner's answers to this dish's OPTIONS lists, copied by value — no id points back at a
    // list or a label, so a later menu edit cannot rewrite a filed sale. EXTRAS are not in
    // here: an extras pick is filed as its own child line of the dish (`parent_line_id`).
    optionSnapshots: json<OptionSnapshot[]>("option_snapshots").notNull().default([]),
    // The printed unit label (the unit's abbreviation), frozen at add-time as one entry under the
    // default content language of that time — presentation only.
    unitName: json<Record<string, string>>("unit_name"),
    unitPrecision: count("unit_precision"),
    hardwareUnit: hardwareUnit("hardware_unit"),
    quantity: quantity("quantity").notNull(),
    priceQuantity: quantity("price_quantity").notNull().default(1000),
    unitPrice: money("unit_price").notNull(),
    vatRate: rate("vat_rate").notNull(),
    lineTotal: money("line_total").notNull(),
    // Snapshotted analytics label, NOT a category_id or a menu FK, so a later taxonomy edit
    // can never reach back into a completed record.
    category: label("category"),
    // The dish line this line belongs to — a filed EXTRAS pick is a line of its own and points at
    // the dish it was picked for; a top-level line leaves it NULL. Presentation/reporting metadata
    // only.
    parentLineId: id("parent_line_id"),
    // What was sold and from which menu: values, never keys, so a filed line keeps no link to a
    // menu row. A foreign key declared on `product_id` made drizzle-kit 0.31.10 generate a
    // rebuild of this append-only table (copy into `__new_sale_lines`, `DROP TABLE`, rename), not an
    // `ALTER`; the command and output are in the commit message that added this comment. Null where
    // the filing path records none, as on every line filed before they existed; a variant line
    // names the variant, `parent_product_id` its parent.
    productId: id("product_id"),
    parentProductId: id("parent_product_id"),
    menuId: id("menu_id"),
    menuVersionId: id("menu_version_id"),
    // The line's VAT-inclusive total, beside `line_total`'s net base.
    lineGross: money("line_gross"),
    listGross: money("list_gross"),
    // The unit price with VAT, per `price_quantity`, before any comp or discount. Presentation
    // only: no fiscal record reads it.
    listUnitPriceGross: money("list_unit_price_gross"),
    classification: json<SaleLineClassification>("classification"),
    // On a corrective invoice's line, the line it reverses or adjusts: the corrected invoice's, or
    // one an earlier correction added. Null on an ordinary sale's line, and on a partial
    // correction's line that names none. The key accepts any `sale_lines` row: `recordCorrection`
    // refuses any other line, and `saleLineRows` stores null for any other sale.
    correctsLineId: id("corrects_line_id"),
    // Marks a line about an advance; every `deduction` line, and no other, names that advance's sale
    // in `deducts_sale_id`.
    advanceRole: saleLineAdvanceRole("advance_role"),
    deductsSaleId: id("deducts_sale_id"),
    setMenuRole: saleLineSetMenuRole("set_menu_role"),
    // On a row of a takeaway set menu whose price was divided between its dishes: how much of
    // `line_gross` is the set menu's price (on the set menu's own row, minus what it was charged,
    // since its dishes file it). A corrective's row carries the part it takes off, or null when it
    // takes none. Null on every other row. A row's sold amount is `line_gross` less this.
    setMenuPart: money("set_menu_part"),
  },
  (t) => [
    foreignKey({
      columns: [t.saleId],
      foreignColumns: [sales.id],
      name: "sale_lines_sale_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.parentLineId],
      foreignColumns: [t.id],
      name: "sale_lines_parent_fk",
    }),
    foreignKey({
      columns: [t.correctsLineId],
      foreignColumns: [t.id],
      name: "sale_lines_corrects_fk",
    }),
    foreignKey({
      columns: [t.deductsSaleId],
      foreignColumns: [sales.id],
      name: "sale_lines_deducts_sale_fk",
    }).onDelete("restrict"),
    check("sale_lines_advance_role_ck", enumCheck(t.advanceRole)),
    check("sale_lines_set_menu_role_ck", enumCheck(t.setMenuRole)),
    check("sale_lines_hardware_unit_ck", enumCheck(t.hardwareUnit)),
    check(
      "sale_lines_advance_ck",
      sql`(${t.advanceRole} is 'deduction') = (${t.deductsSaleId} is not null)`,
    ),
    unique("sale_lines_line_no_key").on(t.saleId, t.lineNo),
    check(
      "sale_lines_unit_precision_ck",
      sql`${t.unitPrecision} is null or ${t.unitPrecision} between 0 and 3`,
    ),
    index("sale_lines_sale_idx").on(t.saleId),
    index("sale_lines_deducts_sale_idx").on(t.deductsSaleId),
    check("sale_lines_quantity_ck", sql`${t.quantity} <> 0`),
    check("sale_lines_price_quantity_ck", sql`${t.priceQuantity} > 0`),
    // 10000 basis points is 100%.
    check("sale_lines_vat_rate_ck", sql`${t.vatRate} >= 0 and ${t.vatRate} <= 10000`),
    check("sale_lines_line_no_ck", sql`${t.lineNo} >= 1`),
  ],
);

/**
 * One row per payment against one invoice. Split tender is several rows; the
 * sale is fully paid only once they sum to `total + sum(tip_amount)`, checked
 * when settlement is DECLARED — the INSERT into `sale_settlements`, not on this
 * table's own INSERT.
 *
 * `tip_amount` is the payer's affirmed gratuity, non-taxable and on no invoice.
 * It rides on the tender rather than the sale so it is attributed to the payer
 * who left it. `amount` is the whole instrument charge; the tip is a part of it,
 * never on top, because the terminal is sent one final figure.
 */
export const tenders = table(
  "tenders",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    saleId: id("sale_id").notNull(),
    method: tenderMethod("method").notNull(),
    amount: money("amount").notNull(),
    /** Cash handed over before change; amount remains the settled charge, including any tip. */
    cashTendered: money("cash_tendered"),
    tipAmount: money("tip_amount").notNull().default(0),
    settledAt: tsString("settled_at").notNull(),
    /** The bill payment this tender was made from (bill payments design §2.5); unique where set. */
    billPaymentId: id("bill_payment_id"),
  },
  (t) => [
    foreignKey({
      columns: [t.saleId],
      foreignColumns: [sales.id],
      name: "tenders_sale_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.billPaymentId],
      foreignColumns: [billPayments.id],
      name: "tenders_bill_payment_fk",
    }),
    uniqueIndex("tenders_bill_payment_key")
      .on(t.billPaymentId)
      .where(sql`${t.billPaymentId} is not null`),
    index("tenders_sale_idx").on(t.saleId),
    check("tenders_amount_ck", sql`${t.amount} > 0`),
    check(
      "tenders_cash_tendered_ck",
      sql`${t.cashTendered} is null or (${t.method} = 'cash' and ${t.cashTendered} >= ${t.amount})`,
    ),
    check("tenders_tip_amount_ck", sql`${t.tipAmount} >= 0 and ${t.tipAmount} <= ${t.amount}`),
    check("tenders_method_ck", enumCheck(t.method)),
  ],
);

/**
 * One row per fully-settled sale — appended when settlement is *declared*
 * complete. Its existence is the answer to "is this sale paid?"; under
 * invoice-first an unsettled sale is a legitimate steady state, not an anomaly.
 */
export const saleSettlements = table(
  "sale_settlements",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    saleId: id("sale_id").notNull(),
    settledAt: tsString("settled_at").notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.saleId],
      foreignColumns: [sales.id],
      name: "sale_settlements_sale_fk",
    }).onDelete("restrict"),
    unique("sale_settlements_sale_key").on(t.saleId),
  ],
);

/**
 * A receipt made a full invoice, or a full invoice reissued by Change customer
 * (`recordCustomerReissue`), one row each time: the bill's first sale, which keeps the payments; the
 * credit, which cancels that sale or the invoice of an earlier row; and the new full invoice.
 * `sale_reissues_check_pair` (`triggers/core.sql`) refuses any other three, and one box cancelling
 * a document twice.
 */
export const saleReissues = table(
  "sale_reissues",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    originalSaleId: id("original_sale_id").notNull(),
    creditSaleId: id("credit_sale_id").notNull(),
    invoiceSaleId: id("invoice_sale_id").notNull(),
    createdAt: tsString("created_at").notNull().$defaultFn(nowIso),
  },
  (t) => [
    foreignKey({
      columns: [t.originalSaleId],
      foreignColumns: [sales.id],
      name: "sale_reissues_original_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.creditSaleId],
      foreignColumns: [sales.id],
      name: "sale_reissues_credit_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.invoiceSaleId],
      foreignColumns: [sales.id],
      name: "sale_reissues_invoice_fk",
    }).onDelete("restrict"),
    index("sale_reissues_original_key").on(t.originalSaleId),
    uniqueIndex("sale_reissues_credit_key").on(t.creditSaleId),
    uniqueIndex("sale_reissues_invoice_key").on(t.invoiceSaleId),
  ],
);
