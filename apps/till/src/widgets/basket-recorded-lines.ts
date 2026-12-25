import type { TabLine } from "../api/kitchen-api.js";
import type { PickedExtra } from "./draft-row.js";
import { storedExtraLabel } from "./dish-format.js";

export function indexRecordedBasketLines(lines: readonly TabLine[]) {
  const byId = new Map(lines.map((line) => [line.id, line]));
  const byPick = new Map(
    lines
      .filter((line) => line.parentLineNo != null)
      .map((line) => [JSON.stringify([line.parentLineNo, line.listId, line.productId]), line]),
  );
  const extra = (dish: TabLine, pick: PickedExtra) =>
    byPick.get(JSON.stringify([dish.lineNo, pick.listId, pick.productId]));

  return {
    byId,
    extra,
    extraLabel(dish: TabLine | undefined, pick: PickedExtra): string | undefined {
      if (dish === undefined) return undefined;
      const child = extra(dish, pick);
      return child === undefined
        ? undefined
        : storedExtraLabel({ ...child, name: pick.name }, dish.quantity);
    },
  };
}
