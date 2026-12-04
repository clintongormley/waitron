import type { CalendarColour } from "../calendar-colours.js";
import type { PricingUnit } from "./pricing-unit.js";
import type { ProductAllergens } from "./allergens.js";
import type { DietOverride, DietProfile } from "./dietary.js";
import type { DietaryLabel } from "./dietary-declarations.js";
import type { ProductOrdering } from "./product-ordering.js";

/**
 * The product wire shapes — the JSON the menu read/write paths hand across the HTTP boundary, so
 * the dashboard (and any browser client) can import ONE authoritative copy instead of re-declaring
 * them by hand. This is a LEAF: type definitions only, no running code, and every type it imports is
 * itself browser-safe (nothing here reaches `@waitron/db`, drizzle or a `node:` builtin). The guard is
 * `scripts/dashboard-browser-purity.test.ts`.
 */

/**
 * One entry in a product's ordered attachment list: an extras list or an options list, never both.
 * The `id` is the LIST's id, not the attachment row's — the row's own key is a surrogate nothing
 * outside menu's `product-modifiers.ts` names.
 *
 * It lives HERE rather than beside the read/write code because the dashboard's product editor sends
 * and receives it, and this file is the one the browser may import: menu's `product-modifiers.ts` imports
 * drizzle and `@waitron/db`.
 */
export interface ProductModifierRef {
  kind: "extras" | "options";
  id: string;
}

/** A unit a product is priced and sold in (`Each`, or a stored `units` row). */
export interface Unit {
  id: string;
  staffName: string;
  staffAbbreviation: string;
  name: Record<string, string>;
  precision: number;
  abbreviation: Record<string, string>;
  /** Present only on a unit that measures an amount (ml, g…), whose dishes take no extras. */
  measure?: true;
}

/** A {@link Unit} plus the scale integration the till reads: `hardwareUnit` names the mass unit a
 * connected scale weighs in (`kg`/`g`/`mg`), or null for a counted (each) unit. The sell-side reads
 * ({@link ./menu-types.js#AvailableProduct}, {@link ./menu-types.js#MenuOffer}) carry it so the till
 * decides whether to weigh from the unit itself. */
export interface SellableUnit extends Unit {
  hardwareUnit: "kg" | "g" | "mg" | null;
}

/**
 * One product variant as the editor sends and receives it — a `products` row with a `parent_id`.
 * The three names fall back INDEPENDENTLY: `name` is the plain staff-facing text, `customerName` the
 * translated text a guest reads, and `kitchenName` what a kitchen ticket prints; a blank customer or
 * kitchen name falls back to `name`, never to the parent's names. `product-presentation.ts` owns that
 * fallback. `unitPrice` and `image` are the variant's OWN values, null where it takes its parent's.
 */
export interface ProductVariant {
  id: string;
  name: string;
  customerName: Record<string, string> | null;
  kitchenName: string | null;
  image: string | null;
  unitPrice: string | null;
  available: boolean;
  /** False once the variant has been removed; it is kept, never deleted. */
  active: boolean;
}

/** A variant on the way IN: a new one omits `id`, an edited one carries it. `active` is written as
 * sent; a current variant left out of a save is made Inactive. */
export type ProductVariantInput = Omit<ProductVariant, "id"> & { id?: string };

/**
 * One variant as the product list nests it under its parent: the variant as the editor reads it
 * (`unitPrice` and `courseId` its OWN, null where it takes its parent's) and, in `effective`, what
 * it actually carries: its allergens and price once its blanks read as its parent's, its
 * takeaway VAT rate today (its own, else its parent's: `readTakeawayVatSchedules`,
 * `packages/menu/src/takeaway-vat-rates.ts`), its parent's main category, and the course it is fired
 * in (`variant-fallback.ts`).
 */
export interface ListedVariant extends ProductVariant {
  allergensInherited: boolean;
  /** Whether the variant has takeaway VAT rows of its own, even where they match its parent's. */
  ownTakeawayVatRate: boolean;
  courseId: string | null;
  effective: {
    allergens: ProductAllergens | null;
    unitPrice: string;
    takeawayVatRate: string;
    primaryCategoryId: string | null;
    courseId: string | null;
  };
}

/**
 * `unitPrice` is a GROSS (VAT-inclusive)
 * two-place decimal STRING, never a number; `image` holds the photo's original hash filename as a
 * stable reference, or null. Media resolves the current picture separately.
 */
export interface Product {
  id: string;
  /** The ordered extras and options lists attached to this product. */
  modifiers: ProductModifierRef[];
  /** The main reporting category, or null for Uncategorised. `primaryCategoryId` is the same value. */
  categoryId: string | null;
  primaryCategoryId: string | null;
  /** The plain staff-facing name — what the dashboard, the till buttons and the sales reports show.
   * NOT NULL, so nothing downstream needs a fallback for it. */
  name: string;
  /** The translated name a guest reads (locale → text), or null when the product has none. A blank
   * customer name falls back to `name`; `product-presentation.ts` owns that fallback. */
  customerName: Record<string, string> | null;
  /** Who may order the product on its own (`product-ordering.ts`). */
  ordering: ProductOrdering;
  unitId: string;
  unit: Unit;
  description: Record<string, string> | null;
  kitchenName: string | null;
  dietaryDeclarations: DietaryLabel[];
  pricingUnit: PricingUnit;
  /** GROSS (VAT-inclusive): per selected unit. */
  unitPrice: string;
  /** The takeaway VAT rate in force on the venue's date today ("10.00"): a variant's own, else its
   * parent's. */
  takeawayVatRate: string;
  /** Whether the product exists for the venue; deleting it makes it Inactive. */
  active: boolean;
  /** Whether it can be sold right now: false is "sold out for now", and hides nothing in the
   * dashboard. The till sells a product only when it is both Active and Available — except that a
   * held order's line kept at or below its quantity is still billed although its dish or an extra
   * has since become Inactive or Unavailable; a raise is checked in `updateHeldOrder`. */
  available: boolean;

  allergens: ProductAllergens | null;

  diet: DietProfile;

  dietOverride: DietOverride | null;

  image: string | null;
  /** Its own tile colour, or null when it takes its category's. */
  color: CalendarColour | null;
  /** Every variant, Inactive ones included, in variant order. */
  variants: ListedVariant[];
  courseId: string | null;
}

/**
 * The complete product-editor values. The kitchen
 * routing (`courseId`) is NOT here — it rides in {@link ProductRouting} and the two combine
 * as {@link ProductEditorBody}. Saves use {@link ProductEditorSaveBody}.
 *
 * On a VARIANT every inherited field may be blank — `null` — and a blank reads as the parent's value.
 * On a product with no parent, `unitPrice`, `takeawayVatRate` and `dietaryDeclarations` are
 * required.
 */
export interface ProductEditorInput {
  /** A product's parent never changes: absent, or the stored parent, is accepted. */
  parentId?: string | null;
  name: string;
  customerName: Record<string, string> | null;
  /** Who may order the product on its own. Required in the editor body — the
   * parser refuses a body that omits it rather than defaulting. */
  ordering: ProductOrdering;
  description: Record<string, string> | null;
  kitchenName: string | null;
  image: string | null;
  /** Always null on a variant, whose unit is its parent's: a variant's save refuses any other value
   * and clears a unit the variant still stores. */
  unitId: string | null;
  unitPrice: string | null;
  /** Writes `products.active`; Delete sends false. Required. */
  active: boolean;
  /** Writes `products.available`: "sold out for now". */
  available: boolean;
  /** One of the area's pickable rates ("10.00"), required in the body. Null only on a variant, which
   * then takes its parent's. Read back, it is the rate in force on the venue's date today. An update
   * that changes it writes it from today, leaving earlier and later dated rates alone. */
  takeawayVatRate: string | null;
  /** Empty on a variant, which has no variants of its own. */
  variants: ProductVariantInput[];
  /** The main reporting category: any category, or null for Uncategorised. Always null on a variant,
   * whose category is its parent's: a variant's save refuses any other value and clears a category
   * the variant still stores. */
  primaryCategoryId: string | null;
  /** Its own tile colour; null takes its category's, and is the only value a variant's body may
   * hold. */
  color: CalendarColour | null;
  /** The ordered extras and options lists to attach, replacing whatever the product carries today.
   * Empty on a variant, which offers its parent's. */
  modifiers: ProductModifierRef[];
  allergens: ProductAllergens | null;
  dietaryDeclarations: DietaryLabel[] | null;
}

/** A product editor body's optional kitchen routing: absent leaves it alone, `null` clears it. */
export interface ProductRouting {
  courseId?: string | null;
}

/** The complete product-editor write body: the product fields plus the kitchen course, saved on one
 * transaction. */
export type ProductEditorBody = ProductEditorInput & ProductRouting;

/** Omitted availability preserves an existing row; new rows default to available. */
export type ProductEditorSaveBody = Omit<ProductEditorBody, "available" | "variants"> & {
  available?: boolean;
  /** On an update, the `takeawayVatRate` the editor read. A changed rate is refused as
   * `product.takeaway_vat_changed` when this is missing or is no longer the rate in force today. */
  takeawayVatRateWas?: string | null;
  variants: (Omit<ProductVariantInput, "available"> & { available?: boolean })[];
};

export interface InheritedValues {
  /** The parent's staff name, for the variant editor heading. */
  name: string;
  description: Record<string, string> | null;
  image: string | null;
  unitPrice: string;
  /** The parent's takeaway rate today, which a variant without one of its own takes. */
  takeawayVatRate: string;
  /** The parent's unit, which is always the variant's. */
  unitId: string | null;
  /** The parent's category, which is always the variant's. */
  primaryCategoryId: string | null;
  courseId: string | null;
  allergens: ProductAllergens | null;
  dietaryDeclarations: DietaryLabel[];
}

export interface TakeawayVatChange {
  from: string;
  rate: string;
}

/** The product-editor READ shape (`GET /management-api/products/:id/editor`): the input fields as
 * stored — a variant's blanks blank — the product id, the persisted variants (each with an id), the
 * stored kitchen routing and, on a variant, its parent's values in `inherited`. */
export type ProductEditorValue = Omit<ProductEditorInput, "variants" | "parentId"> & {
  id: string;
  parentId: string | null;
  inherited: InheritedValues | null;
  variants: ProductVariant[];
  courseId: string | null;
  /** `takeawayVatRate` as read, for the save body to send back. */
  takeawayVatRateWas: string | null;
  /** The product's own takeaway rate changes that start after today, oldest first; empty for a
   * variant following its product. */
  takeawayVatChanges: TakeawayVatChange[];
};

/** The editor's takeaway rate fields, which the takeaway VAT schedule and remove routes answer. */
export type ProductTakeawayVatRates = Pick<
  ProductEditorValue,
  "takeawayVatRate" | "takeawayVatRateWas" | "takeawayVatChanges"
> & {
  /** Present when the schedule recorded a wrong rate on a past day. */
  recordingId?: string;
};
