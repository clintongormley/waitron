import type { AllergenMap, OptionSnapshot, SaleLineClassification } from "@waitron/shared";
import { sql } from "drizzle-orm";
import { check, foreignKey, index, primaryKey, unique, uniqueIndex } from "drizzle-orm/sqlite-core";
import {
  count,
  day,
  enumCheck,
  enumType,
  flag,
  id,
  json,
  label,
  money,
  newId,
  nowIso,
  quantity,
  table,
  tsString,
} from "./columns.js";
import { menus, products } from "./menus.js";
import { devices } from "./devices.js";
import { diningTables } from "./dining-tables.js";
import { floorZones } from "./floor-zones.js";
import { hardwareUnit } from "./hardware-unit.js";
import { kitchenCourses } from "./kitchen-courses.js";
import { kitchenStations } from "./kitchen-stations.js";
import { menuItems } from "./menu/menu.js";
import { menuVersions } from "./menu/publication.js";
import { nodes } from "./nodes.js";
import { orderGroups } from "./order-groups.js";
import { originChecks, orderSourceColumn } from "./origin.js";
import { persons } from "./identity/persons.js";
import { parties } from "./parties.js";
import { dining } from "./sale-rule-types.js";
import { departments } from "./venue-service/service.js";

const setMenuRole = enumType(["set_menu", "dish"]);

export const workingOrderStatus = enumType([
  "open",
  // placed: finalized — composition FROZEN (what a line may still change once the order leaves
  // open: `OPEN_PARENT_REFUSAL`'s comment, packages/db/src/trigger-refusals.ts)
  // and the fiscal issuance basis fixed. Not terminal: it still ends settled or abandoned. It may
  // go back to open by a status-only update (`working_orders_enforce_transition`) in three cases: a
  // Counter order in a pay-after-sending zone with no sale, for Pay for items' move; an order
  // with no sale holding a held discount, to write it at the invoice or to work its set menus out
  // again when a dish's held discount is removed or replaced; and, as from settled, a bill with an
  // open `bill_reopenings` row.
  "placed",
  "settled",
  "abandoned",
]);

/** `deviceId`: the device that saved a printed choice, which only that device's issuing uses. */
export type StagedInvoiceDelivery =
  | { medium: "receipt"; printerId?: string; deviceId?: string }
  | { medium: "a4"; pagePrinterId: string; personId: string; deviceId?: string }
  | { medium: "email"; recipient: string; personId: string };

/**
 * A working order is MUTABLE — the deliberate opposite of `sales`. Lines are
 * added, amended and removed all evening, and the order may end in nothing at
 * all. Two tables, one transition between them: conflating them means chaining
 * drafts and rectifying records that were never sales.
 *
 * The transition trigger allows party, bill number, bill name and editor changes
 * on a settled bill. Its allergy answer can travel with a change of party. Other exceptions
 * record the first handover stamp or update the derived kitchen-ticket flag.
 * A placed order can change its answer while it stays at the Counter.
 * Check new columns against every exception in working_orders_enforce_transition.
 *
 * `dining` is fixed earlier still, while the order is open: once a line has been
 * sent or has a kitchen ticket item, a payment attempt has started, a payment is
 * pending or received, or a sale exists (`working_orders_dining_fixed`;
 * `orderDiningLocked` asks the same question).
 */
export const workingOrders = table(
  "working_orders",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    source: orderSourceColumn("source").notNull(),
    deviceId: id("device_id").references(() => devices.id, { onDelete: "restrict" }),
    // Nullable although `createOpenOrder` always sets it: a NULL node_id skips the FK check below,
    // leaving room for a future writer with no node to omit it.
    nodeId: id("node_id"),
    advanceBookingId: id("advance_booking_id"),
    advanceBookingDate: day("advance_booking_date"),
    advancePartySize: count("advance_party_size"),
    advanceTableId: id("advance_table_id"),
    // Unique within this copy of the venue; allocated above the highest stored bill.
    orderNumber: count("order_number").notNull(),
    // Optional operator label before issuance; filing freezes the table grouping here for receipts.
    // Walk-up orders without a label or table keep NULL.
    label: label("label"),
    status: workingOrderStatus("status").notNull().default("open"),
    unplaced: flag("unplaced").notNull().default(false),
    parkedAt: tsString("parked_at"),
    parkedBy: id("parked_by"),
    openedAt: tsString("opened_at").notNull().$defaultFn(nowIso),
    // `opened_at` when the box's time was confirmed at opening; null while it waited, until the
    // close-of-day job stamps its reading at the release. The close counts the bill from here.
    trustedOpenedAt: tsString("trusted_opened_at"),
    // Set by a restore or an emergency switch on every bill its copy held open or placed: that copy
    // may be behind the box that served the bill.
    beforeRestore: flag("before_restore").notNull().default(false),
    // The fingerprint of what the bill held when an emergency switch first marked it
    // `before_restore` (`apps/server/src/bills-left-for-staff.ts`); a restore's mark stores none,
    // and the database refuses to change or clear it once set. The bill closes by itself as sold on
    // the old box only while it holds one and still holds the same.
    copiedFingerprint: label("copied_fingerprint"),
    settledAt: tsString("settled_at"),
    // Set ⇒ this counter order is delivered to that table; a party's bill names its party instead.
    deliveryTableId: id("delivery_table_id").references(() => diningTables.id),
    // The delivery table's name, kept once the order lets go of a removed table.
    deliveryTableLabel: label("delivery_table_label"),
    collectedAt: tsString("collected_at"),
    revision: count("revision").notNull().default(0),
    // The invoice-type insert/update triggers enforce this union.
    invoiceType: label("invoice_type").$type<"F1" | "F2">().notNull().default("F2"),
    recipientTaxId: label("recipient_tax_id"),
    recipientLegalName: label("recipient_legal_name"),
    recipientAddress: label("recipient_address"),
    recipientCountryCode: label("recipient_country_code"),
    // Both null for a domestic tax number; otherwise the document kind and issuer.
    recipientIdentifierType: label("recipient_identifier_type"),
    recipientIdentifierCountryCode: label("recipient_identifier_country_code"),
    // Null means no explicit delivery choice has been staged.
    invoiceDelivery: json<StagedInvoiceDelivery>("invoice_delivery"),
    // Null means the venue's receipt language.
    receiptLocale: label("receipt_locale"),
    // The seated party this bill belongs to; a counter order has none.
    partyId: id("party_id"),
    mergedIntoBillId: id("merged_into_bill_id"),
    allergyAnswer: enumType(["none", "allergies"])("allergy_answer"),
    allergyAnsweredByCustomer: flag("allergy_answered_by_customer").notNull().default(false),
    allergyAnsweredBy: id("allergy_answered_by"),
    allergyAnsweredAt: tsString("allergy_answered_at"),
    billNumber: count("bill_number"),
    billName: label("bill_name"),
    editorId: id("editor_id").references(() => persons.id),
    editorVersion: count("editor_version").notNull().default(0),
    // Eaten here or taken away. No default: whoever opens an order decides it.
    dining: dining("dining").notNull(),
    // fiscal-verifactu's handover-return.ts clears all three if the box receiving a pending card refund lacks the bill's zone or department.
    zoneId: id("zone_id"),
    departmentId: id("department_id"),
    serviceMode: label("service_mode").$type<"table_tab" | "prepay" | "ticket_then_pay">(),
    // On a bill made by Pay for items: the bill its items came from.
    itemsPaidFrom: id("items_paid_from"),
    // Whether the bill's saved set menus were proven the cheapest; false when the calculation
    // stopped at its search limit.
    setMenusExact: flag("set_menus_exact").notNull().default(true),
    // On the bill Reopen bill opened: the printed bill it reopened. An update sets it once
    // (core.sql's working_orders_reopened_from_* triggers); a received payment may move only along it.
    reopenedFrom: id("reopened_from"),
    kitchenTicketed: flag("kitchen_ticketed").notNull().default(false),
  },
  (t) => [
    uniqueIndex("working_orders_party_bill_number_key")
      .on(t.partyId, t.billNumber)
      .where(sql`${t.billNumber} is not null`),
    check(
      "working_orders_bill_number_ck",
      sql`${t.billNumber} is null or (${t.partyId} is not null and typeof(${t.billNumber}) = 'integer' and ${t.billNumber} >= 1)`,
    ),
    check(
      "working_orders_bill_name_ck",
      sql`${t.billName} is null or (length(${t.billName}) between 1 and 40 and ${t.billName} = trim(${t.billName}))`,
    ),
    check(
      "working_orders_delivery_table_label_ck",
      sql`${t.deliveryTableLabel} is null or trim(${t.deliveryTableLabel}) <> ''`,
    ),
    check("working_orders_editor_version_ck", sql`${t.editorVersion} >= 0`),
    uniqueIndex("working_orders_order_number_key").on(t.orderNumber),
    index("working_orders_uncollected_idx")
      .on(t.id)
      .where(
        sql`${t.collectedAt} is null and ${t.status} <> 'abandoned' and ${t.kitchenTicketed} = 1`,
      ),
    index("working_orders_advance_booking_idx")
      .on(t.advanceBookingId)
      .where(sql`${t.advanceBookingId} is not null`),
    index("working_orders_status_idx").on(t.status),
    index("working_orders_opened_at_idx").on(t.openedAt),
    index("working_orders_trusted_opened_at_idx").on(t.trustedOpenedAt),
    foreignKey({
      columns: [t.nodeId],
      foreignColumns: [nodes.id],
      name: "working_orders_node_fk",
    }),
    foreignKey({
      columns: [t.partyId],
      foreignColumns: [parties.id],
      name: "working_orders_party_fk",
    }),
    index("working_orders_party_idx").on(t.partyId),
    foreignKey({
      columns: [t.mergedIntoBillId],
      foreignColumns: [t.id],
      name: "working_orders_merged_into_bill_fk",
    }),
    index("working_orders_merged_into_bill_idx")
      .on(t.mergedIntoBillId)
      .where(sql`${t.mergedIntoBillId} is not null`),
    foreignKey({
      columns: [t.itemsPaidFrom],
      foreignColumns: [t.id],
      name: "working_orders_items_paid_from_fk",
    }).onDelete("restrict"),
    index("working_orders_items_paid_from_idx").on(t.itemsPaidFrom),
    foreignKey({
      columns: [t.reopenedFrom],
      foreignColumns: [t.id],
      name: "working_orders_reopened_from_fk",
    }).onDelete("restrict"),
    // One bill is reopened from a printed one.
    uniqueIndex("working_orders_reopened_from_key")
      .on(t.reopenedFrom)
      .where(sql`${t.reopenedFrom} is not null`),
    foreignKey({
      columns: [t.parkedBy],
      foreignColumns: [persons.id],
      name: "working_orders_parked_by_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.allergyAnsweredBy],
      foreignColumns: [persons.id],
      name: "working_orders_allergy_answered_by_fk",
    }).onDelete("restrict"),
    check("working_orders_allergy_answer_ck", enumCheck(t.allergyAnswer)),
    check(
      "working_orders_allergy_answered_ck",
      sql`(${t.allergyAnswer} is null and ${t.allergyAnsweredBy} is null and ${t.allergyAnsweredAt} is null and ${t.allergyAnsweredByCustomer} = 0)
          or (${t.allergyAnswer} is not null and ${t.allergyAnsweredAt} is not null
              and ${t.allergyAnsweredByCustomer} = (${t.allergyAnsweredBy} is null))`,
    ),
    check("working_orders_status_ck", enumCheck(t.status)),
    check("working_orders_dining_ck", enumCheck(t.dining)),
    foreignKey({
      columns: [t.zoneId],
      foreignColumns: [floorZones.id],
      name: "working_orders_zone_fk",
    }),
    foreignKey({
      columns: [t.departmentId],
      foreignColumns: [departments.id],
      name: "working_orders_department_fk",
    }),
    check(
      "working_orders_service_mode_ck",
      sql`${t.serviceMode} is null or ${t.serviceMode} in ('table_tab','prepay','ticket_then_pay')`,
    ),
    check(
      "working_orders_service_context_ck",
      sql`(${t.zoneId} is null and ${t.departmentId} is null and ${t.serviceMode} is null)
        or (${t.zoneId} is not null and ${t.departmentId} is not null and ${t.serviceMode} is not null)`,
    ),
    ...originChecks("working_orders", t.source, t.deviceId),
    // Biconditional, not two one-way checks: a settled order always carries a
    // timestamp and a non-settled one never does.
    check(
      "working_orders_settled_at_ck",
      sql`(${t.status} = 'settled') = (${t.settledAt} is not null)`,
    ),
  ],
);

export const billDepartures = table(
  "bill_departures",
  {
    kind: enumType(["move", "last_move", "settlement"])("kind").notNull().default("move"),
    number: count("number").primaryKey(),
    billId: id("bill_id")
      .notNull()
      .references(() => workingOrders.id),
    partyId: id("party_id")
      .notNull()
      .references(() => parties.id),
  },
  (t) => [
    index("bill_departures_party_idx").on(t.partyId, t.number),
    check("bill_departures_kind_ck", enumCheck(t.kind)),
  ],
);

export const billOrderedPeriods = table(
  "bill_ordered_periods",
  {
    billId: id("bill_id").notNull(),
    occurrenceKey: label("occurrence_key").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.billId, t.occurrenceKey], name: "bill_ordered_periods_pk" }),
    foreignKey({
      columns: [t.billId],
      foreignColumns: [workingOrders.id],
      name: "bill_ordered_periods_bill_fk",
    }).onDelete("cascade"),
  ],
);

/**
 * Gross prices, descriptions and the reporting classification are snapshotted here
 * when a line is added, never read live from the menu, so a later menu edit to any of them
 * is a freshness problem, never a correctness one. The filed `sale_lines` carry the line's gross total,
 * descriptions and classification, naming a product only as a value, never a key.
 *
 * The line-add snapshot IS the filed gross: a retrieved order is FILED from the locked gross unit
 * price without a re-price (grossLockedLines, @waitron/menu).
 *
 * `descriptions` is a locale→string map holding exactly the venue's invoice locales as they
 * were when the line was written or last moved, checked by trigger against
 * settings.venue.invoiceLocales; every key holds the text of the venue's default content language at the
 * time the line was written, or another stored language's where the default had none.
 */
export const workingOrderLines = table(
  "working_order_lines",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    workingOrderId: id("working_order_id").notNull(),
    lineNo: count("line_no").notNull(),
    // Frozen staff-facing product name (products.name at add time).
    name: label("name").notNull(),
    // The priced product this draft line was built from: on a top-level line the chosen variant
    // when one was chosen, else the product itself; on a CHILD EXTRA line (parent_line_id set) the
    // PICKED product.
    productId: id("product_id"),
    variantName: label("variant_name"),
    // Keyed and filled like `descriptions`, and checked by trigger the same way.
    variantDescriptions: json<Record<string, string>>("variant_descriptions"),
    variantKitchenName: label("variant_kitchen_name"),
    kitchenName: label("kitchen_name"),
    descriptions: json<Record<string, string>>("descriptions").notNull(),
    // Keep the list's original id and frozen wording so a replacement list cannot claim its answer.
    optionSnapshots: json<OptionSnapshot[]>("option_snapshots").notNull().default([]),
    // The printed unit label (the unit's abbreviation), frozen at add-time as one entry under the
    // default content language of that time — presentation only.
    unitName: json<Record<string, string>>("unit_name"),
    unitPrecision: count("unit_precision"),
    countAsPortions: flag("count_as_portions").notNull().default(true),
    quantity: quantity("quantity").notNull(),
    priceQuantity: quantity("price_quantity").notNull().default(1000),
    // The GROSS (VAT-inclusive) unit price LOCKED at add time — the authoritative input the FILED
    // sale_lines are rebuilt from. Stored rather than recovered as `line_total ÷ quantity`, which
    // DRIFTS for a weighed line (9.99/kg × 0.333 → 3.33 stored, 3.33 ÷ 0.333 = 10.00 ≠ 9.99).
    unitPriceGross: money("unit_price_gross").notNull(),
    // GROSS (VAT-inclusive) line total — the customer-facing number, so the held-orders list
    // `sum(line_total)` equals the basket total the operator saw. This DELIBERATELY DIVERGES from
    // the FILED `sale_lines.line_total`, which is the NET base.
    lineTotal: money("line_total").notNull(),
    // Snapshotted analytics label, NOT a category_id or a menu FK.
    category: label("category"),
    // Set only once the whole line is served; `served_quantity` counts a part served before that.
    servedAt: tsString("served_at"),
    // servedAt signals completion. A partial line needs the latest serving time when split.
    lastServedAt: tsString("last_served_at"),
    servedQuantity: quantity("served_quantity").notNull().default(0),
    // The kitchen course this line was rung under.
    courseId: id("course_id"),
    makeAtStationId: id("make_at_station_id"),
    // The dish line an extras pick belongs to; a top-level line leaves it NULL.
    parentLineId: id("parent_line_id"),
    // The line this one was split off, as a part of its quantity: a receipt row linking that line
    // also charged this part. No key: the line it names may be deleted while this part sits on a
    // bill no longer open, whose lines the database refuses to change, so a key's `set null` would
    // refuse the delete and a `no action` key would refuse it too. Readers climbing it stop at a
    // line that is gone.
    splitFrom: id("split_from"),
    note: label("note"),
    sentAt: tsString("sent_at"),
    // On a child extras line, the list the pick was taken from. No key: a list can be deleted while
    // an order that took from it is open, and `validateExtraSelections` is what established that
    // the list existed.
    extraListId: id("extra_list_id"),
    // The line's reporting snapshot, recorded when it was added; issuance copies it onto
    // `sale_lines.classification`.
    classification: json<SaleLineClassification>("classification"),
    // The party's group the line is released with; an extras child carries its dish's. Null on a
    // bill with no party.
    groupId: id("group_id"),
    // Whose sale the line counts as.
    creditedTo: id("credited_to"),
    phoneId: id("phone_id"),
    // Stamped by the first comp or discount on every line of the till row it acts on, taken or not:
    // the line's price then, or, on a dish it took out of its set menu, its a la carte price; null
    // on a line none has stamped. Filing reads `unit_price_gross`, never this.
    listUnitPriceGross: money("list_unit_price_gross"),
    // What the dish costs a la carte, written when it is added; null on an extras pick and on a
    // set menu's own row.
    aLaCarteUnitPrice: money("a_la_carte_unit_price"),
    // The course the dish counts as in a set menu, its product's when it was added; null on an
    // extras pick and a set menu's own row. No key: the line keeps a deleted course's id.
    countsAsCourseId: id("counts_as_course_id"),
    menuItemId: id("menu_item_id"),
    menuId: id("menu_id"),
    menuName: label("menu_name"),
    menuVersionId: id("menu_version_id"),
    // The offer's original department can differ from the bill's after a move.
    offerDepartmentId: id("offer_department_id"),
    departmentName: label("department_name"),
    unitId: id("unit_id"),
    soldInEach: flag("sold_in_each"),
    hardwareUnit: hardwareUnit("hardware_unit"),
    latePeriodName: label("late_period_name"),
    // A recorded agreement survives deleting its service period.
    latePeriodId: id("late_period_id"),
    lateStationId: id("late_station_id"),
    lateConfirmedBy: id("late_confirmed_by"),
    sentNutrition: json<{ allergens: AllergenMap | null; dietaryDeclarations: string[] }>(
      "sent_nutrition",
    ),
    offerUnitName: json<Record<string, string>>("offer_unit_name"),
    offerUnitPrecision: count("offer_unit_precision"),
    offerCategoryName: label("offer_category_name"),
    cohortId: id("cohort_id"),
    cohortOrdinal: count("cohort_ordinal"),
    wholePortion: flag("whole_portion"),
    setMenuRole: setMenuRole("set_menu_role"),
    setMenuId: id("set_menu_id"),
    setMenuVersionId: id("set_menu_version_id"),
    setMenuLineId: id("set_menu_line_id"),
    setMenuPlace: count("set_menu_place"),
  },
  (t) => [
    foreignKey({
      columns: [t.workingOrderId],
      foreignColumns: [workingOrders.id],
      name: "working_order_lines_order_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.groupId],
      foreignColumns: [orderGroups.id],
      name: "working_order_lines_group_fk",
    }),
    index("working_order_lines_group_idx").on(t.groupId),
    foreignKey({
      columns: [t.productId],
      foreignColumns: [products.id],
      name: "working_order_lines_product_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.courseId],
      foreignColumns: [kitchenCourses.id],
      name: "working_order_lines_course_fk",
    }),
    foreignKey({
      columns: [t.makeAtStationId],
      foreignColumns: [kitchenStations.id],
      name: "working_order_lines_make_at_station_fk",
    }),
    foreignKey({
      columns: [t.parentLineId],
      foreignColumns: [t.id],
      name: "working_order_lines_parent_fk",
    }),
    index("working_order_lines_parent_idx").on(t.parentLineId),
    unique("working_order_lines_line_no_key").on(t.workingOrderId, t.lineNo),
    check(
      "working_order_lines_unit_precision_ck",
      sql`${t.unitPrecision} is null or ${t.unitPrecision} between 0 and 3`,
    ),
    index("working_order_lines_order_idx").on(t.workingOrderId),
    index("working_order_lines_course_idx").on(t.courseId),
    check("working_order_lines_quantity_ck", sql`${t.quantity} <> 0`),
    check("working_order_lines_price_quantity_ck", sql`${t.priceQuantity} > 0`),
    check("working_order_lines_line_no_ck", sql`${t.lineNo} >= 1`),
    check(
      "working_order_lines_a_la_carte_price_ck",
      sql`${t.aLaCarteUnitPrice} is null or ${t.aLaCarteUnitPrice} >= 0`,
    ),
    foreignKey({
      columns: [t.menuItemId],
      foreignColumns: [menuItems.id],
      name: "working_order_lines_menu_item_fk",
    }),
    foreignKey({
      columns: [t.menuVersionId],
      foreignColumns: [menuVersions.id],
      name: "working_order_lines_menu_version_fk",
    }),
    foreignKey({
      columns: [t.lateStationId],
      foreignColumns: [kitchenStations.id],
      name: "working_order_lines_late_station_fk",
    }),
    foreignKey({
      columns: [t.lateConfirmedBy],
      foreignColumns: [persons.id],
      name: "working_order_lines_late_confirmed_by_fk",
    }),
    foreignKey({
      columns: [t.creditedTo],
      foreignColumns: [persons.id],
      name: "working_order_lines_credited_to_fk",
    }),
    foreignKey({
      columns: [t.setMenuId],
      foreignColumns: [menus.id],
      name: "working_order_lines_set_menu_fk",
    }),
    foreignKey({
      columns: [t.setMenuVersionId],
      foreignColumns: [menuVersions.id],
      name: "working_order_lines_set_menu_version_fk",
    }),
    foreignKey({
      columns: [t.setMenuLineId],
      foreignColumns: [t.id],
      name: "working_order_lines_set_menu_line_fk",
    }).onDelete("set null"),
    index("working_order_lines_set_menu_line_idx")
      .on(t.setMenuLineId)
      .where(sql`${t.setMenuLineId} is not null`),
    check("working_order_lines_set_menu_role_ck", enumCheck(t.setMenuRole)),
    check(
      "working_order_lines_set_menu_ck",
      sql`(${t.setMenuRole} is null
          and (${t.setMenuId} is null or (${t.parentLineId} is null and ${t.menuItemId} is not null))
          and ${t.setMenuVersionId} is null
          and ${t.setMenuLineId} is null and ${t.setMenuPlace} is null)
        or (${t.setMenuRole} is 'set_menu'
          and ${t.setMenuId} is not null and ${t.setMenuVersionId} is not null
          and ${t.productId} is null and ${t.menuItemId} is null and ${t.parentLineId} is null
          and ${t.courseId} is null and ${t.groupId} is null and ${t.cohortId} is null
          and ${t.setMenuLineId} is null and ${t.setMenuPlace} is null)
        or (${t.setMenuRole} is 'dish'
          and ${t.menuItemId} is not null
          and ${t.setMenuPlace} is not null and ${t.countsAsCourseId} is not null
          and ${t.parentLineId} is null and ${t.setMenuVersionId} is null)`,
    ),
    uniqueIndex("working_order_lines_cohort_ordinal_key").on(t.cohortId, t.cohortOrdinal),
    check(
      "working_order_lines_cohort_ck",
      sql`(${t.cohortId} is null and ${t.cohortOrdinal} is null and ${t.wholePortion} is null)
        or (${t.cohortId} is not null and ${t.cohortOrdinal} is not null
          and ${t.cohortOrdinal} >= 1 and ${t.wholePortion} is not null
          and ${t.parentLineId} is null)`,
    ),
    check("working_order_lines_hardware_unit_ck", enumCheck(t.hardwareUnit)),
    check(
      "working_order_lines_offer_unit_precision_ck",
      sql`${t.offerUnitPrecision} between 0 and 3`,
    ),
    check(
      "working_order_lines_context_ck",
      sql`(${t.menuId} is null) = (${t.menuItemId} is null)
        and (${t.menuName} is null) = (${t.menuItemId} is null)
        and (${t.offerDepartmentId} is null) = (${t.menuItemId} is null)
        and (${t.departmentName} is null) = (${t.menuItemId} is null)
        and (${t.unitId} is null) = (${t.menuItemId} is null)
        and (${t.soldInEach} is null) = (${t.menuItemId} is null)
        and (${t.offerUnitName} is null) = (${t.menuItemId} is null)
        and (${t.offerUnitPrecision} is null) = (${t.menuItemId} is null)
        and (${t.offerCategoryName} is null) = (${t.menuItemId} is null)`,
    ),
  ],
);

export const collectionSchedule = table(
  "collection_schedule",
  {
    orderId: id("order_id")
      .primaryKey()
      .references(() => workingOrders.id),
    wantedAt: tsString("wanted_at").notNull(),
    countedAt: tsString("counted_at").notNull(),
    prepareAt: tsString("prepare_at").notNull(),
    releasedAt: tsString("released_at"),
    cancelledAt: tsString("cancelled_at"),
    name: label("name").notNull(),
    email: label("email").notNull(),
    language: label("language").notNull(),
  },
  (t) => [index("collection_schedule_prepare_idx").on(t.prepareAt)],
);
