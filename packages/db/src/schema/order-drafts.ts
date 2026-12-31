import type { ExtraSelection, OptionSelection } from "@waitron/shared";
import { sql } from "drizzle-orm";
import { check, foreignKey, index, uniqueIndex } from "drizzle-orm/sqlite-core";
import {
  count,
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
import { persons } from "./identity/persons.js";
import { kitchenCourses } from "./kitchen-courses.js";
import { kitchenStations } from "./kitchen-stations.js";
import { menuItems } from "./menu/menu.js";
import { menus, products } from "./menus.js";
import { orderGroups } from "./order-groups.js";
import { workingOrders } from "./orders.js";
import { parties } from "./parties.js";

export const orderDraftState = enumType(["open", "submitted", "discarded"]);
const draftRelease = enumType(["fire", "hold"]);

export const orderDrafts = table(
  "order_drafts",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    partyId: id("party_id").notNull(),
    billId: id("bill_id"),
    ownerId: id("owner_id").notNull(),
    revision: count("revision").notNull().default(0),
    state: orderDraftState("state").notNull().default("open"),
    createdAt: tsString("created_at").notNull().$defaultFn(nowIso),
    updatedAt: tsString("updated_at").notNull().$defaultFn(nowIso),
  },
  (t) => [
    foreignKey({
      columns: [t.partyId],
      foreignColumns: [parties.id],
      name: "order_drafts_party_fk",
    }),
    foreignKey({
      columns: [t.billId],
      foreignColumns: [workingOrders.id],
      name: "order_drafts_bill_fk",
    }),
    foreignKey({
      columns: [t.ownerId],
      foreignColumns: [persons.id],
      name: "order_drafts_owner_fk",
    }).onDelete("restrict"),
    index("order_drafts_party_idx").on(t.partyId),
    uniqueIndex("order_drafts_open_owner_uq")
      .on(t.billId)
      .where(sql`${t.state} = 'open'`),
    check("order_drafts_state_ck", enumCheck(t.state)),
  ],
);

export const orderDraftLines = table(
  "order_draft_lines",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    draftId: id("draft_id").notNull(),
    addedAt: tsString("added_at").notNull().$defaultFn(nowIso),
    position: count("position").notNull(),
    menuItemId: id("menu_item_id"),
    customProductId: id("custom_product_id").references(() => products.id),
    customName: label("custom_name"),
    customPrice: money("custom_price"),
    variantId: id("variant_id"),
    menuVersionId: id("menu_version_id"),
    options: json<OptionSelection[]>("options").notNull(),
    extras: json<ExtraSelection[]>("extras").notNull(),
    note: label("note"),
    quantity: quantity("quantity").notNull(),
    courseId: id("course_id"),
    makeAtStationId: id("make_at_station_id"),
    // Automatic sends-now and joins use slot 0. A numbered course keeps its slot when its timing changes.
    slot: count("slot").notNull().default(0),
    joinGroupId: id("join_group_id"),
    afterGroupId: id("after_group_id"),
    beforeGroupId: id("before_group_id"),
    releaseOverride: draftRelease("release_override"),
    // `normaliseDraftLines` never adds this row to another, nor another to it.
    noMerge: flag("no_merge").notNull().default(false),
    setMenuId: id("set_menu_id"),
  },
  (t) => [
    foreignKey({
      columns: [t.draftId],
      foreignColumns: [orderDrafts.id],
      name: "order_draft_lines_draft_fk",
    }),
    foreignKey({
      columns: [t.menuItemId],
      foreignColumns: [menuItems.id],
      name: "order_draft_lines_menu_item_fk",
    }),
    foreignKey({
      columns: [t.courseId],
      foreignColumns: [kitchenCourses.id],
      name: "order_draft_lines_course_fk",
    }),
    foreignKey({
      columns: [t.makeAtStationId],
      foreignColumns: [kitchenStations.id],
      name: "order_draft_lines_make_at_station_fk",
    }),
    foreignKey({
      columns: [t.joinGroupId],
      foreignColumns: [orderGroups.id],
      name: "order_draft_lines_join_group_fk",
    }),
    foreignKey({
      columns: [t.afterGroupId],
      foreignColumns: [orderGroups.id],
      name: "order_draft_lines_after_group_fk",
    }),
    foreignKey({
      columns: [t.beforeGroupId],
      foreignColumns: [orderGroups.id],
      name: "order_draft_lines_before_group_fk",
    }),
    foreignKey({
      columns: [t.setMenuId],
      foreignColumns: [menus.id],
      name: "order_draft_lines_set_menu_fk",
    }),
    index("order_draft_lines_draft_idx").on(t.draftId),
    index("order_draft_lines_course_idx").on(t.courseId),
    check(
      "order_draft_lines_custom_ck",
      sql`
      (${t.menuItemId} is not null and ${t.customProductId} is null and ${t.customName} is null and ${t.customPrice} is null)
      or (${t.menuItemId} is null and ${t.customProductId} is not null and ${t.customName} is not null and ${t.customPrice} is not null and ${t.customPrice} > 0)`,
    ),
    check("order_draft_lines_quantity_ck", sql`${t.quantity} > 0`),
    check("order_draft_lines_slot_ck", sql`${t.slot} >= 0`),
    check("order_draft_lines_place_ck", sql`${t.joinGroupId} is null or ${t.slot} = 0`),
    check("order_draft_lines_after_ck", sql`${t.afterGroupId} is null or ${t.slot} >= 1`),
    check(
      "order_draft_lines_before_ck",
      sql`${t.beforeGroupId} is null or (${t.slot} >= 1 and ${t.afterGroupId} is null)`,
    ),
    check("order_draft_lines_release_ck", enumCheck(t.releaseOverride)),
    check("order_draft_lines_release_slot_ck", sql`${t.releaseOverride} is null or ${t.slot} >= 1`),
  ],
);
