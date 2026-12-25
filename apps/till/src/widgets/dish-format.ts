import {
  conjunctionList,
  decimal,
  divideDecimal,
  formatNameWithQuantity,
  formatQuantityName,
  multiplyDecimal,
  perDishOptionQuantity,
  QUANTITY_SCALE,
  readableQuantity,
  resolveEnabledContentText,
  resolveSnapshotText,
  thousandthsToDecimal,
  type HardwareUnit,
} from "@waitron/shared";
import { EACH_UNIT_ID } from "@waitron/menu/src/unit-validation.js";
import { currentContentLanguages, formatDecimalInput } from "@waitron/ui";
import type { TillProduct } from "../api/menu-api.js";
import { dishThousandths } from "../state/kitchen-overview.js";
import type { NotOfferedExtra } from "../state/working-order-lines.js";
import type { OrderLine } from "../state/working-order.js";
import { productUnit, soldByTheUnit, unitName } from "./product-name.js";
import { currentLocale, fill, t } from "../i18n/t.js";

/** "2.000" → "2", "0.320" → "0.32"; a bare integer is untouched. */
export function trimQuantity(quantity: string): string {
  return quantity.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

/** `quantity` when it is a count of whole portions, such as "2"; null otherwise. */
export function wholePortions(quantity: string | null | undefined): string | null {
  return /^[1-9]\d*$/.test(quantity ?? "") ? quantity! : null;
}

export function dishUnitPrice(price: string, unit: string): string {
  return unit === "" ? fill(t("basket_refresh.each"), { price }) : `${price} / ${unit}`;
}

/** A dish line's unit. Only Waitron's own units have a code. */
export interface DishUnit {
  unitName?: Record<string, string> | null;
  hardwareUnit?: HardwareUnit | null;
}

/** Pass the whole line: its words alone also typecheck here, and then show no unit. */
export function quantityText(quantity: string, dish?: DishUnit): string {
  const read = readable(quantity, dish);
  return `${read.amount}${read.unit === "" ? "" : ` ${read.unit}`}`;
}

/** The unit of a product not yet sent; empty for one counted. */
export function draftUnit(product: Pick<TillProduct, "unit" | "pricingUnit">): DishUnit {
  return soldByTheUnit(product) ? {} : productDishUnit(product);
}

export function productDishUnit(product: Pick<TillProduct, "unit" | "pricingUnit">): DishUnit {
  return {
    unitName: { [currentLocale()]: unitName(product) },
    hardwareUnit: productUnit(product).hardwareUnit,
  };
}

export function stationWorkLabel(thousandths: number): string {
  return thousandths === 1000
    ? t("station.to_make_one")
    : fill(t("station.to_make"), { n: quantityText(thousandthsToDecimal(thousandths)) });
}

function readable(stored: string, dish?: DishUnit, locale = currentLocale()) {
  const { quantity, unit } = readableQuantity(stored, dish?.hardwareUnit);
  return {
    amount: formatDecimalInput(trimQuantity(quantity), locale),
    unit: unit ?? (dish?.unitName ? snapshotDescriptionFor(dish.unitName, "", locale) : ""),
  };
}

interface SentUnit extends DishUnit {
  countsWholePortions?: boolean;
}

const sentUnit = (dish: SentUnit): DishUnit | undefined =>
  dish.countsWholePortions === false ? dish : undefined;

/** The unit a sent dish's price is for: a measured one's, "kg"; "" for a counted one. */
export const sentUnitText = (dish: SentUnit): string =>
  dish.countsWholePortions === false && dish.unitName
    ? snapshotDescriptionFor(dish.unitName, "")
    : "";

/** A sent dish's quantity: a measured one's with its unit, "250 ml"; a counted one's bare, "2". */
export const sentQuantityText = (dish: SentUnit, quantity: string): string =>
  quantityText(quantity, sentUnit(dish));

/** "{served} of {quantity} served", each with a measured dish's unit. */
export function servedOfText(
  { served, quantity }: { served: string; quantity: string },
  dish: Parameters<typeof sentQuantityText>[0],
): string {
  return t("table.row_served_of")
    .replace("{served}", sentQuantityText(dish, served))
    .replace("{quantity}", sentQuantityText(dish, quantity));
}

/** `name` after the count `n`, "2 Croquettes", or bare with no count. */
export function countedNameText(n: string | null, name: string): string {
  return n === null ? name : `${quantityText(n)} ${name}`;
}

export function dishQuantityText(
  name: string,
  quantity: string,
  dish?: DishUnit,
  locale?: string,
): string {
  const { amount, unit } = readable(quantity, dish, locale);
  return formatNameWithQuantity(amount, name, unit);
}

export function draftDishText(name: string, line: Pick<OrderLine, "product" | "quantity">): string {
  return dishQuantityText(name, line.quantity, draftUnit(line.product));
}

type NamedDish = DishUnit & { dishName: string; quantity: string };

export function unservedDishText(dish: NamedDish): string {
  return dishQuantityText(dish.dishName, dish.quantity, dish);
}

/** How many dishes, in thousandths: a measured one counts as one. */
export const dishCountThousandths = (dishes: readonly Pick<NamedDish, "quantity" | "unitName">[]) =>
  dishes.reduce((sum, dish) => sum + dishThousandths(dish.quantity, dish.unitName, false), 0);

export function reopenUnservedText(dishes: readonly NamedDish[]): string {
  if (dishes.length === 0) return t("split.unserved");
  const single = dishCountThousandths(dishes) === 1000;
  return fill(t(single ? "split.payment_unserved_one" : "split.payment_unserved"), {
    dishes: conjunctionList(dishes.map(unservedDishText), currentLocale()),
  });
}

/** Mark served refuses a dish still held in its group (`group.line_held`), so only released
 * dishes are offered. */
export function servableDishes<T extends { released: boolean }>(
  dishes: readonly T[],
  canMarkServed: boolean,
): T[] {
  return canMarkServed ? dishes.filter((dish) => dish.released) : [];
}

/** Mark served for listed dishes: each one's whole listed quantity. */
export function serveListed(
  dishes: readonly { lineId: string; quantity: string }[],
): { lineId: string; quantity: string }[] {
  return dishes.map((dish) => ({ lineId: dish.lineId, quantity: trimQuantity(dish.quantity) }));
}

export function dishLineParts(
  line: DishUnit & {
    quantity: string;
    soldInEach?: boolean;
  },
  name: string,
) {
  const { amount, unit } = readable(line.quantity, line.soldInEach ? undefined : line);
  return {
    quantity: formatQuantityName(amount, "", unit).trimEnd(),
    name,
    unit: unit !== "",
    ownUnit: unit !== "" && line.hardwareUnit != null,
  };
}

export type DishLineParts = ReturnType<typeof dishLineParts>;

export function dishLine(line: Parameters<typeof dishLineParts>[0], name: string): string {
  return `${dishLineParts(line, name).quantity} ${name}`;
}

export function kitchenExtraLabel(
  extra: DishUnit & { name: string; perDish?: number; amount?: string },
): string {
  if (extra.amount !== undefined && extra.unitName !== undefined)
    return dishLine({ ...extra, quantity: extra.amount }, extra.name);
  return extra.perDish !== undefined && extra.perDish > 1
    ? formatQuantityName(String(extra.perDish), extra.name)
    : extra.name;
}

export function sentDishText(dish: SentUnit & { name: string }, quantity: string): string {
  return dishQuantityText(dish.name, quantity, sentUnit(dish));
}

export function sentExtraText(extra: Parameters<typeof kitchenExtraLabel>[0]): string {
  if (extra.amount !== undefined && extra.unitName !== undefined)
    return dishQuantityText(extra.name, extra.amount, extra);
  return extra.perDish !== undefined && extra.perDish > 1
    ? dishQuantityText(extra.name, String(extra.perDish))
    : extra.name;
}

export function extraLine(
  extra: DishUnit & {
    name: string;
    amountPerDish?: string;
    unitName: Record<string, string> | null;
    soldInEach: boolean;
    perDish: number;
  },
): string {
  if (extra.unitName === null || extra.soldInEach)
    return kitchenExtraLabel({ name: extra.name, perDish: extra.perDish });
  return extra.amountPerDish === undefined
    ? extra.name
    : kitchenExtraLabel({ ...extra, amount: extra.amountPerDish });
}

export function storedExtraLabel(
  extra: DishUnit & { name: string; quantity: string },
  dishQuantity: string,
): string {
  const amount =
    extra.unitName == null
      ? String(perDishOptionQuantity(extra.quantity, dishQuantity))
      : divideDecimal(decimal(extra.quantity), decimal(dishQuantity), QUANTITY_SCALE);
  return dishQuantityText(extra.name, amount, extra);
}

export type PickedExtra = Pick<NotOfferedExtra, "listId" | "productId" | "name" | "quantity">;

/** A pick not yet sent, as the sent row will read it: for one dish, whatever the dish's amount. */
export function unsentExtra(line: Pick<OrderLine, "product">, extra: PickedExtra) {
  const item = offeredExtraNutrition(line, extra);
  if (item === undefined || item.unit.id === EACH_UNIT_ID)
    return { name: extra.name, perDish: extra.quantity };
  const unit = { ...item.unit, measure: item.unit.measure || undefined };
  return {
    name: extra.name,
    amount: multiplyDecimal(decimal(item.portion), decimal(String(extra.quantity))),
    ...productDishUnit({ unit, pricingUnit: "each" }),
  };
}

export function orderExtraLabel(line: Pick<OrderLine, "product">, extra: PickedExtra): string {
  return sentExtraText(unsentExtra(line, extra));
}

export function offeredExtraNutrition(
  line: Pick<OrderLine, "product">,
  extra: Pick<PickedExtra, "listId" | "productId">,
) {
  const list = line.product.offeredModifiers?.find(
    (entry) => entry.kind === "extras" && entry.id === extra.listId,
  );
  return list?.kind === "extras"
    ? list.items.find((candidate) => candidate.productId === extra.productId)
    : undefined;
}

/** Resolve live menu text against enabled languages and the configured content default. */
export function descriptionFor(
  descriptions: Record<string, string>,
  fallback: string,
  locale: string = currentLocale(),
): string {
  return resolveEnabledContentText(descriptions, locale, currentContentLanguages()) || fallback;
}

/** Stored order names keep their receipt-language text when content settings change. */
export function snapshotDescriptionFor(
  descriptions: Record<string, string>,
  fallback: string,
  locale: string = currentLocale(),
): string {
  return (
    resolveSnapshotText(descriptions, locale, currentContentLanguages().defaultLanguage) || fallback
  );
}
