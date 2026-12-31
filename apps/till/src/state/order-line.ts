import {
  MONEY_SCALE,
  type Decimal,
  type Dining,
  type ExtraSelection,
  addDecimal,
  decimal,
  grossOf,
  multiplyDecimal,
  sumDecimals,
  toScale,
} from "@waitron/shared";
import { sellingValuesOf, type TillProduct } from "../api/menu-api.js";
import type { SaleLine } from "../api/order-types.js";
import type { OrderLine, SelectedExtra, WorkingOrderStore } from "./working-order.js";
import { productDishUnit, quantityText, trimQuantity } from "../widgets/dish-format.js";
import { productUnit, soldByTheUnit } from "../widgets/product-name.js";

export function canIncreaseLine(store: WorkingOrderStore, line: OrderLine): boolean {
  return (
    line.blocked !== "unavailable" &&
    (line.custom === undefined
      ? store.canSelectProduct?.(line.product) !== false
      : store.canAddCustomItem?.() !== false)
  );
}

/** Splitting would leave a custom item without the saved row that authorises its price. */
export function splitsIntoPortions(line: OrderLine): boolean {
  return (
    line.custom === undefined &&
    takesExtras(line.product) &&
    Number.isInteger(Number(line.quantity)) &&
    Number(line.quantity) > 1
  );
}

export function customProduct(
  id: string,
  { name, unitPriceGross }: { name: string; unitPriceGross: string },
): TillProduct {
  return {
    id,
    name,
    pricingUnit: "each",
    unitPrice: unitPriceGross,
    category: null,
    allergens: null,
  };
}

type PricedPick = Pick<SelectedExtra, "price" | "quantity">;

/**
 * The dish plus every extras pick. Each component is rounded and then summed, as the server's
 * `grossBasketWithOptions` prices the dish and each pick as separate rows; never one rounding of a
 * summed unit price. A not-offered pick counts, because the stored order still bills it. An options
 * answer has no price.
 */
export function lineGross(line: OrderLine): Decimal {
  const dish = dishGross(line);
  const extras = [...(line.extras ?? []), ...(line.notOfferedExtras ?? [])];
  if (extras.length === 0) {
    return dish;
  }
  const extrasGross = sumDecimals(extras.map((extra) => extraGross(line, extra)));
  return toScale(addDecimal(dish, extrasGross), MONEY_SCALE);
}

/** A pick is taken per dish AND by its own count: "extra bacon ×2" on three burgers bills six. */
function combinedPickQuantity(line: OrderLine, extra: PricedPick): Decimal {
  return multiplyDecimal(decimal(line.quantity), decimal(String(extra.quantity)));
}

/** The dish alone, WITHOUT any extras pick. */
export function dishGross(line: OrderLine): Decimal {
  return grossOf(line.product.unitPrice, line.quantity);
}

export function extraGross(line: OrderLine, extra: PricedPick): Decimal {
  return grossOf(extra.price, combinedPickQuantity(line, extra));
}

/**
 * Whether adding this product must ask something first: an offered list, or a variant, since a
 * product with variants is never sold as itself.
 */
export function needsModifierPicker(
  product: Pick<TillProduct, "variants" | "offeredModifiers" | "unit" | "pricingUnit">,
): boolean {
  if ((product.variants ?? []).length > 0) return true;
  return offeredListsOf(product).length > 0;
}

/** Whether the dish takes extras: only when sold in whole portions — not weighed, not in decimals,
 * not a measure — because the server refuses any other (`extras.unsupported_product`). */
export function takesExtras(product: Pick<TillProduct, "unit" | "pricingUnit">): boolean {
  return soldByTheUnit(product);
}

export function offeredListsOf(
  product: Pick<TillProduct, "offeredModifiers" | "unit" | "pricingUnit">,
): NonNullable<TillProduct["offeredModifiers"]> {
  const offered = product.offeredModifiers ?? [];
  return takesExtras(product) ? offered : offered.filter((entry) => entry.kind !== "extras");
}

/**
 * The product as sold as one of its variants: under the variant's price and selling values, with the
 * variant's three names carried ALONGSIDE the product's, never folded into them. Each surface resolves
 * the name it shows (`product-presentation.ts`), so the basket can render the staff name while a
 * receipt renders the customer one.
 */
export function productAsVariant(
  product: TillProduct,
  variant: NonNullable<TillProduct["variants"]>[number],
): TillProduct {
  return {
    ...(variant.sizeOffer ?? product),
    ...sellingValuesOf(variant),
    unitPrice: variant.unitPrice,
    variantId: variant.id,
    variantName: variant.name,
    variantCustomerName: variant.customerName ?? null,
    variantKitchenName: variant.kitchenName ?? null,
  };
}

/** A whole-count unit's three-place server quantity reads "2", not "2.000". */
export function displayQuantity(product: TillProduct, quantity: string): string {
  return productUnit(product).precision !== 0 ? quantity : trimQuantity(quantity);
}

export function quantityLabel(line: Pick<OrderLine, "product" | "quantity">): string {
  return quantityText(line.quantity, productDishUnit(line.product));
}

/** The decimal places a quantity uses, trailing zeros aside. */
export function quantityPlaces(quantity: string): number {
  return (quantity.split(".")[1] ?? "").replace(/0+$/, "").length;
}

export function toWireLineExtras(line: { note?: string }): { note?: string } {
  const extras: { note?: string } = {};
  if (line.note !== undefined) {
    extras.note = line.note;
  }
  return extras;
}

/** A custom line as the server takes it. A stored one sends `custom: true` and its id, since the
 * server refuses its name or price sent again; it has no shape without its id. Eaten here, a new one
 * sends no takeaway rate, whatever it remembers from a takeaway basket. */
export function toWireCustomLine(line: OrderLine, dining: Dining): SaleLine {
  const { custom, workingOrderLineId } = line;
  if (custom === undefined) throw new Error("toWireCustomLine: not a custom line");
  const rest = { quantity: line.quantity, makeAt: line.makeAt ?? null, ...toWireLineExtras(line) };
  if (workingOrderLineId !== undefined) return { workingOrderLineId, custom: true, ...rest };
  if (custom === true) throw new Error("toWireCustomLine: a stored custom line without its id");
  return {
    custom: { ...custom, ...(dining === "eat_in" ? { takeawayRateBp: null } : {}) },
    ...rest,
  };
}

/** Serialize the selected menu identity; the server refuses a line that names no menu item. */
export function toWireProductIdentity(product: {
  id: string;
  menuItemId?: string;
  variantId?: string;
  menuVersionId?: string;
}): Pick<SaleLine, "menuItemId" | "variantId" | "menuVersionId"> {
  if (product.menuItemId === undefined) {
    throw new Error(`product ${product.id} has no menu item to sell it by`);
  }
  return {
    menuItemId: product.menuItemId,
    ...(product.variantId === undefined ? {} : { variantId: product.variantId }),
    ...(product.menuVersionId === undefined ? {} : { menuVersionId: product.menuVersionId }),
  };
}

/** Neither key is sent when empty, never `[]`. No price, VAT rate or name travels. */
export function toWireModifiers(
  line: Pick<OrderLine, "extras" | "notOfferedExtras" | "options">,
): Pick<SaleLine, "extras" | "options"> {
  const wire: Pick<SaleLine, "extras" | "options"> = {};
  const byList = new Map<string, ExtraSelection>();
  const named = [
    ...(line.extras ?? []),
    ...(line.notOfferedExtras ?? []).flatMap(({ listId, productId, quantity }) =>
      listId === null || productId === null ? [] : [{ listId, productId, quantity }],
    ),
  ];
  for (const extra of named) {
    const selection = byList.get(extra.listId) ?? { listId: extra.listId, picks: [] };
    selection.picks.push({ productId: extra.productId, quantity: extra.quantity });
    byList.set(extra.listId, selection);
  }
  if (byList.size > 0) wire.extras = [...byList.values()];
  if (line.options?.length) wire.options = line.options;
  return wire;
}
