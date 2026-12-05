import { perDishExtraPicks, type ExtraSelection } from "@waitron/shared";
import type { OfferedModifier } from "../api/client.js";
import type { RecallAsk } from "../api/drafts-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import { deriveOptionSelections } from "./held-options.js";

/**
 * The dish a recall names, read from the stored sent dish and its stored extras rows, so it matches
 * what the box compares it with. Extras come from the stored rows, never the live menu: an extra
 * whose list the menu has dropped goes back to New order under its stored list.
 */
export function recallLineOf(
  dish: TabLine,
  extras: readonly TabLine[],
  offered: readonly OfferedModifier[],
): RecallAsk["line"] {
  const lists = new Map<string, ExtraSelection>();
  for (const child of extras) {
    const listId = child.listId ?? "";
    const list = lists.get(listId) ?? { listId, picks: [] };
    lists.set(listId, list);
    list.picks.push({
      productId: child.productId ?? "",
      quantity: perDishExtraPicks(child.quantity, dish.quantity, child.priceQuantity ?? "1"),
    });
  }
  return {
    menuItemId: dish.menuItemId ?? "",
    variantId: dish.parentProductId === null ? null : dish.productId,
    options: deriveOptionSelections(offered, dish.optionSnapshots).options,
    extras: [...lists.values()],
    note: dish.note,
  };
}

/** The staff names of the dish's stored answers that `line` leaves out because the live menu no
 * longer offers their list or label. */
export function goneChoicesOf(dish: TabLine, line: RecallAsk["line"]): string[] {
  const kept = new Set<string | undefined>(line.options.map((option) => option.listId));
  return (dish.optionSnapshots ?? [])
    .filter((answer) => !kept.has(answer.listId))
    .map((answer) => Object.values(answer.labelName)[0] ?? "")
    .filter((name) => name !== "");
}
