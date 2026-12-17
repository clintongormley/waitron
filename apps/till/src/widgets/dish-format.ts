import {
  compareDecimal,
  conjunctionList,
  decimal,
  divideDecimal,
  formatNameWithQuantity,
  formatQuantityName,
  perDishOptionQuantity,
  QUANTITY_SCALE,
  resolveEnabledContentText,
  resolveSnapshotText,
  thousandthsToDecimal,
} from "@waitron/shared";
import { currentContentLanguages, formatDecimalInput } from "@waitron/ui";
import type { OrderLine } from "../state/working-order.js";
import { soldByTheUnit, unitName } from "./product-name.js";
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

export function quantityText(quantity: string, unitName?: Record<string, string> | null): string {
  return withUnit(quantity, unitText(unitName));
}

export function stationWorkLabel(thousandths: number): string {
  return thousandths === 1000
    ? t("station.to_make_one")
    : fill(t("station.to_make"), { n: quantityText(thousandthsToDecimal(thousandths)) });
}

const unitText = (unitName?: Record<string, string> | null): string =>
  unitName == null ? "" : snapshotDescriptionFor(unitName, "");

const withUnit = (quantity: string, unit: string) =>
  `${formatDecimalInput(trimQuantity(quantity), currentLocale())}${unit === "" ? "" : ` ${unit}`}`;

interface SentUnit {
  countsWholePortions?: boolean;
  unitName?: Record<string, string>;
}

/** The unit a sent dish's quantity shows: a measured one's, "ml"; "" for a counted one. */
export const sentUnitText = (dish: SentUnit): string =>
  dish.countsWholePortions === false && dish.unitName !== undefined
    ? snapshotDescriptionFor(dish.unitName, "")
    : "";

/** A sent dish's quantity: a measured one's with its unit, "250 ml"; a counted one's bare, "2". */
export const sentQuantityText = (dish: SentUnit, quantity: string): string =>
  withUnit(quantity, sentUnitText(dish));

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
  unitName?: Record<string, string> | null,
): string {
  return formatNameWithQuantity(quantityText(quantity), name, unitText(unitName));
}

export function draftDishText(name: string, line: Pick<OrderLine, "product" | "quantity">): string {
  return formatNameWithQuantity(
    quantityText(line.quantity),
    name,
    soldByTheUnit(line.product) ? "" : unitName(line.product),
  );
}

export function unservedDishText(dish: { dishName: string; quantity: string }): string {
  return dishSummaryLabel(dish.dishName, dish.quantity);
}

export function reopenUnservedText(
  dishes: readonly { dishName: string; quantity: string }[],
): string {
  if (dishes.length === 0) return t("split.unserved");
  const single =
    dishes.length === 1 && compareDecimal(decimal(dishes[0]!.quantity), decimal("1")) === 0;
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
  line: {
    quantity: string;
    unitName?: Record<string, string> | null;
    soldInEach?: boolean;
  },
  name: string,
) {
  const unit = line.soldInEach ? "" : unitText(line.unitName);
  return {
    quantity: formatQuantityName(quantityText(line.quantity), "", unit).trimEnd(),
    name,
    unit: unit !== "",
  };
}

export function dishLine(line: Parameters<typeof dishLineParts>[0], name: string): string {
  return `${dishLineParts(line, name).quantity} ${name}`;
}

export function dishSummaryLabel(
  name: string,
  quantity: string,
  unitName?: Record<string, string>,
): string {
  return quantityText(quantity, unitName) === "1" ? name : dishLine({ quantity, unitName }, name);
}

export function kitchenExtraLabel(extra: {
  name: string;
  perDish?: number;
  amount?: string;
  unitName?: Record<string, string>;
}): string {
  if (extra.amount !== undefined && extra.unitName !== undefined)
    return dishLine({ quantity: extra.amount, unitName: extra.unitName }, extra.name);
  return extra.perDish !== undefined && extra.perDish > 1
    ? formatQuantityName(String(extra.perDish), extra.name)
    : extra.name;
}

export function sentDishText(dish: SentUnit & { name: string }, quantity: string): string {
  return dishQuantityText(
    dish.name,
    quantity,
    dish.countsWholePortions === false ? dish.unitName : undefined,
  );
}

export function sentExtraText(extra: Parameters<typeof kitchenExtraLabel>[0]): string {
  if (extra.amount !== undefined && extra.unitName !== undefined)
    return dishQuantityText(extra.name, extra.amount, extra.unitName);
  return extra.perDish !== undefined && extra.perDish > 1
    ? dishQuantityText(extra.name, String(extra.perDish))
    : extra.name;
}

export function extraLine(extra: {
  name: string;
  amountPerDish?: string;
  unitName: Record<string, string> | null;
  soldInEach: boolean;
  perDish: number;
}): string {
  if (extra.unitName === null || extra.soldInEach)
    return kitchenExtraLabel({ name: extra.name, perDish: extra.perDish });
  return extra.amountPerDish === undefined
    ? extra.name
    : kitchenExtraLabel({
        name: extra.name,
        amount: extra.amountPerDish,
        unitName: extra.unitName,
      });
}

export function storedExtraLabel(
  extra: { name: string; quantity: string; unitName?: Record<string, string> | null | undefined },
  dishQuantity: string,
  label = formatQuantityName,
): string {
  const unitName = extra.unitName ?? undefined;
  const amount =
    unitName === undefined
      ? String(perDishOptionQuantity(extra.quantity, dishQuantity))
      : divideDecimal(decimal(extra.quantity), decimal(dishQuantity), QUANTITY_SCALE);
  if (unitName === undefined && amount === "1") return extra.name;
  return label(quantityText(amount), extra.name, unitText(unitName));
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
