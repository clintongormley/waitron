import { decimal, multiplyDecimal, perDishOptionQuantity } from "@waitron/shared";
import type { TabLine } from "../api/kitchen-api.js";
import type { TillProduct } from "../api/menu-api.js";
import { deriveExtraSelections } from "./held-extras.js";
import { deriveOptionSelections } from "./held-options.js";
import { offeredListsOf } from "./order-line.js";
import type { LineSelection, SelectedExtra } from "./working-order.js";

/** What a Sent window's fields start from: the product and selection, and its dishes' stored facts. */
export type SentChangeSeed<Pending> = {
  pending: Pending;
  /** Each member's count, note, answers and extras rows as stored, never through the live menu. */
  stored: string;
  product: TillProduct;
  selection: LineSelection;
};

/** What the seed reads from the screen: each dish's extras rows, the dish's live product and how a
 * line is named. */
export interface SentChangeSeedReads {
  children: Map<number, TabLine[]>;
  live: TillProduct;
  nameOf: (line: TabLine) => string;
}

/** The dish as its fields open on it: the live product's lists at the line's own name and price,
 * with the line's picks. A pick no list offers any more stays, as a stale pick, when the dish
 * offers extras, so the fields name it rather than drop it. */
export function sentChangeSeedOf<Pending>(
  pending: Pending,
  lines: readonly TabLine[],
  { children, live, nameOf }: SentChangeSeedReads,
): SentChangeSeed<Pending> {
  const line = lines[0]!;
  const offered = offeredListsOf(live);
  const sendsExtras = offered.some((entry) => entry.kind === "extras");
  const extras: SelectedExtra[] = [];
  for (const child of children.get(line.lineNo) ?? []) {
    const held = {
      productId: child.productId,
      listId: child.listId,
      name: nameOf(child),
      price: child.unitPriceGross,
      quantity: perDishOptionQuantity(
        child.quantity,
        multiplyDecimal(decimal(line.quantity), decimal(child.priceQuantity ?? "1")),
      ),
    };
    const [kept] = deriveExtraSelections(offered, [held]).extras;
    if (kept !== undefined) extras.push(kept);
    else if (sendsExtras)
      extras.push({ ...held, listId: held.listId ?? "", productId: held.productId ?? "" });
  }
  return {
    pending,
    stored: storedSentFacts(lines, children),
    product: {
      ...live,
      name: nameOf(line),
      unitPrice: line.unitPriceGross,
      variants: [],
    },
    selection: {
      extras,
      options: deriveOptionSelections(offered, line.optionSnapshots).options,
      note: line.note ?? "",
    },
  };
}

export function storedSentFacts(
  lines: readonly TabLine[],
  children: Map<number, TabLine[]>,
): string {
  return JSON.stringify(
    lines.map((each) => [
      each.quantity,
      each.note ?? "",
      (each.optionSnapshots ?? []).map((answer) => JSON.stringify(answer)).sort(),
      (children.get(each.lineNo) ?? [])
        .map((row) => JSON.stringify([row.listId, row.productId, row.quantity]))
        .sort(),
    ]),
  );
}
