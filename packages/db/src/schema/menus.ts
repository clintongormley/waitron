import { sql } from "drizzle-orm";
import { check, foreignKey, index, unique } from "drizzle-orm/sqlite-core";
import {
  count,
  flag,
  id,
  json,
  jsonShapeCheck,
  label,
  money,
  newId,
  now,
  table,
  ts,
  enumType,
  enumCheck,
} from "./columns.js";
import {
  CALENDAR_COLOURS,
  PRODUCT_ORDERINGS,
  CUSTOMER_MENU_PHOTO_SIZES,
  DEFAULT_CUSTOMER_MENU_PRINT,
  type CustomerMenuPrintPreferences,
  DEFAULT_HOME_ORDER,
  HOME_ORDERS,
  type AllergenMap,
} from "@waitron/shared";
import { customerMenuStyles } from "./menu/customer-styles.js";
import { units } from "./menu/units.js";
import { kitchenCourses } from "./kitchen-courses.js";
import { uniqueIndex } from "drizzle-orm/sqlite-core";

const calendarColour = enumType(CALENDAR_COLOURS);
const menuKind = enumType(["menu", "set_menu"]);
const homeOrder = enumType(HOME_ORDERS);
const onlinePhotos = enumType(CUSTOMER_MENU_PHOTO_SIZES);

export const menus = table(
  "menus",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    name: label("name").notNull(),
    active: flag("active").notNull().default(true),
    isDefault: flag("is_default").notNull().default(false),
    createdAt: ts("created_at").notNull().$defaultFn(now),
    updatedAt: ts("updated_at").notNull().$defaultFn(now),
    homeOrder: homeOrder("home_order").notNull().default(DEFAULT_HOME_ORDER),
    onlineEnabled: flag("online_enabled").notNull().default(false),
    onlineAddress: label("online_address"),
    onlinePhotos: onlinePhotos("online_photos").notNull().default("large"),
    customerMenuStyleId: id("customer_menu_style_id").references(() => customerMenuStyles.id, {
      onDelete: "restrict",
    }),
    customerPrintPreferences: json<CustomerMenuPrintPreferences>("customer_print_preferences")
      .notNull()
      .default(DEFAULT_CUSTOMER_MENU_PRINT),
    kind: menuKind("kind").notNull().default("menu"),
    setPrice: money("set_price"),
  },
  (t) => [
    check("menus_home_order_ck", enumCheck(t.homeOrder)),
    check("menus_online_photos_ck", enumCheck(t.onlinePhotos)),
    check(
      "menus_customer_print_preferences_ck",
      jsonShapeCheck(t.customerPrintPreferences, "object"),
    ),
    check(
      "menus_set_offline_ck",
      sql`${t.kind} = 'menu' or (${t.onlineEnabled} = 0 and ${t.onlineAddress} is null)`,
    ),
    uniqueIndex("menus_online_address_uq")
      .on(t.onlineAddress)
      .where(sql`${t.active} = 1 and ${t.kind} = 'menu' and ${t.onlineAddress} is not null`),
    check("menus_kind_ck", enumCheck(t.kind)),
    check(
      "menus_set_terms_ck",
      sql`(${t.kind} = 'set_menu' and ${t.setPrice} is not null)
        or (${t.kind} = 'menu' and ${t.setPrice} is null)`,
    ),
    check("menus_set_price_ck", sql`${t.setPrice} is null or ${t.setPrice} >= 0`),
    check("menus_set_not_default_ck", sql`${t.kind} = 'menu' or ${t.isDefault} = 0`),
    uniqueIndex("menus_one_default_uq")
      .on(t.isDefault)
      .where(sql`${t.isDefault} = 1`),
  ],
);

/** The analytics taxonomy ("Food", "Drinks"). Orthogonal to menu; snapshotted onto
 * the sale line as a label so a roll-up sums one canonical bucket across menus. */
export const categories = table(
  "categories",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    name: label("name").notNull(),
    createdAt: ts("created_at").notNull().$defaultFn(now),
    updatedAt: ts("updated_at").notNull().$defaultFn(now),
    parentId: id("parent_id"),
    color: calendarColour("color"),
  },
  (t) => [
    foreignKey({
      columns: [t.parentId],
      foreignColumns: [t.id],
      name: "categories_parent_fk",
    }).onDelete("restrict"),
    index("categories_parent_idx").on(t.parentId),
    check("categories_color_ck", enumCheck(t.color)),
  ],
);

/** A priced item. Deactivate via `active`, never delete (may sit behind historical sale-line
 * snapshots). */
const productOrdering = enumType(PRODUCT_ORDERINGS);

export const products = table(
  "products",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    // Set only on a VARIANT: the product it is a variant of. One level only, fixed when the row is
    // created, and the row's `id` never changes either — all enforced by triggers, which cannot be
    // declared here (`triggers/core.sql`).
    parentId: id("parent_id"),
    // A variant's position among its parent's variants; unused with no parent.
    variantOrder: count("variant_order").notNull().default(0),
    // The main reporting category; null is Uncategorised (except where `custom_item_key` is set), and
    // on a variant means its parent's.
    categoryId: id("category_id").references(() => categories.id),
    courseId: id("course_id").references(() => kitchenCourses.id),
    // Staff-facing product name, shown on the dashboard, till buttons/basket and reports.
    name: label("name").notNull(),
    // Customer-facing translated name; null or a blank entry means "use `name`". Shown on receipts,
    // invoice lines, the customer display and customer menus.
    customerName: json<Record<string, string>>("customer_name"),
    description: json<Record<string, string>>("description"),
    kitchenName: label("kitchen_name"),
    dietaryDeclarations: json<string[]>("dietary_declarations").default([]),
    unitId: id("unit_id").references(() => units.id, { onDelete: "restrict" }),
    unitPrice: money("unit_price"),
    // `active` is whether the product exists for the venue — deleting makes it false and removes no
    // row — and `available` is "sold out for now". The till sells a product only when both are
    // true. `available` is never inherited by a variant.
    active: flag("active").notNull().default(true),
    available: flag("available").notNull().default(true),
    ordering: productOrdering("ordering").notNull().default("public"),
    // The photo's original hash filename is its stable reference; media resolves its current picture.
    image: label("image"),
    color: calendarColour("color"),
    // Allergen declaration (EU 1169/2011 Annex II). NULL = not yet reviewed (a compliance gap the
    // till surfaces distinctly); {} = reviewed, contains none.
    allergens: json<AllergenMap>("allergens"),
    dietOverride: json<{
      vegan?: "yes" | "no";
      vegetarian?: "yes" | "no";
      halal?: "yes" | "no";
      kosher?: "yes" | "no";
      addContains?: string[];
      removeContains?: string[];
    }>("diet_override"),
    // Set only on a hidden product: docs/superpowers/specs/2026-11-21-counter-custom-item-design.md.
    customItemKey: label("custom_item_key"),
    createdAt: ts("created_at").notNull().$defaultFn(now),
    updatedAt: ts("updated_at").notNull().$defaultFn(now),
  },
  (t) => [
    index("products_image_idx")
      .on(t.image)
      .where(sql`${t.image} is not null`),
    check("products_ordering_ck", enumCheck(t.ordering)),
    check("products_color_ck", enumCheck(t.color)),
    check("products_unit_price_ck", sql`${t.unitPrice} is null or ${t.unitPrice} >= 0`),
    check("products_name_ck", sql`trim(${t.name}) <> ''`),
    index("products_unit_idx").on(t.unitId),
    index("products_course_idx").on(t.courseId),
    // Target of menu's `menu_item_variant_overrides` key `(product_id, variant_id)`.
    unique("products_parent_id_key").on(t.parentId, t.id),
    uniqueIndex("products_custom_item_key").on(t.customItemKey),
    foreignKey({
      columns: [t.parentId],
      foreignColumns: [t.id],
    }).onDelete("restrict"),
    // A product with no parent owns every value a variant may inherit.
    check(
      "products_top_level_owns_ck",
      sql`${t.parentId} is not null or (${t.unitPrice} is not null and ${t.dietaryDeclarations} is not null)`,
    ),
  ],
);
