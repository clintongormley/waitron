import type { AllergyPatch } from "@waitron/module";
import type { BillSetMenuState, PendingDiscountView } from "@waitron/shared";
import type { SaleLine } from "../api/order-types.js";
import type { StoredLines } from "../widgets/basket.js";
import { portionGroups, tabLineHeldDiscountIds, tabLinePortionKey } from "./portion-groups.js";
import { sentMenuDishes } from "./set-menus.js";
import type { OrderLine } from "./working-order.js";

/**
 * A retrieved counter order's identical portions as one basket row each (A1208, plan D7): lines
 * whose listed dishes share a {@link tabLinePortionKey} become the first member's line at the
 * group's count, naming every member. The lines as given when the listing is unknown or the order
 * holds money. Sent dishes in different kinds of set menu, or in none, do not share a row.
 */
export function foldRetrievedPortions(
  lines: readonly OrderLine[],
  listed: StoredLines | null,
  holdsMoney: boolean,
  discounts: readonly PendingDiscountView[],
  setMenus?: BillSetMenuState,
  source?: readonly OrderLine[],
): OrderLine[] {
  if (listed === null || holdsMoney) return [...lines];
  const dishOf = (line: OrderLine) =>
    line.workingOrderLineId === undefined
      ? undefined
      : listed.lines.find(
          (dish) => dish.id === line.workingOrderLineId && (dish.parentLineNo ?? null) === null,
        );
  const menuDishes = sentMenuDishes(setMenus);
  // Collection preserves source order. Two source rows can match the same dish at different old prices.
  let row = 0;
  let remaining = 0;
  const groups = portionGroups(
    lines,
    (line) => {
      const dish = dishOf(line);
      if (source && remaining === 0) {
        remaining = dish?.portion ? Number(source[row]?.quantity ?? 1) : 1;
        row++;
      }
      if (source) remaining--;
      const sent = dish !== undefined && (dish.sentAt !== null || dish.firedAt !== null);
      // An unsent dish's station choice lives only on the basket line: the listing reads its
      // station from the kitchen record, which an unsent dish does not have yet.
      return dish === undefined || (line.setMenuId !== undefined && !sent)
        ? null
        : tabLinePortionKey(dish, listed.lines, [
            row,
            line.makeAt ?? null,
            tabLineHeldDiscountIds(dish, listed.lines, discounts),
            sent && menuDishes.get(dish.id),
            // The save names the first dish's menu version when the dish was chosen from a set menu.
            line.setMenuId !== undefined && line.product.menuVersionId,
          ]);
    },
    (line) => dishOf(line)?.lineNo ?? 0,
  );
  return groups.map(([first, ...rest]) =>
    rest.length === 0
      ? first!
      : {
          ...first!,
          quantity: String(rest.length + 1),
          portionLineIds: [first!, ...rest].map((member) => member.workingOrderLineId!),
        },
  );
}

/**
 * The wire lines a basket row is saved as (plan D8): one per member at "1", in line order. Raised
 * past its members, the last member carries the added dishes; lowered, the last members are left
 * out, which removes them.
 */
export function portionWireLines(line: OrderLine, wire: SaleLine): SaleLine[] {
  const members = line.portionLineIds;
  if (members === undefined) return [wire];
  const quantity = Number(wire.quantity);
  return members.slice(0, Math.min(members.length, quantity)).map((id, index) => ({
    ...wire,
    workingOrderLineId: id,
    quantity:
      quantity > members.length && index === members.length - 1
        ? String(quantity - members.length + 1)
        : "1",
  }));
}

export function portionAssignments(patch: AllergyPatch, groups: SaleLine[][]): AllergyPatch {
  return {
    ...patch,
    ticks: patch.ticks.flatMap((tick): AllergyPatch["ticks"] => {
      const { line } = tick;
      if (line.kind === "submitted") {
        const lineIndex = groups.slice(0, line.lineIndex).flat().length;
        return [{ ...tick, line: { ...line, lineIndex } }];
      }
      if (line.kind !== "working") return [tick];
      const members = groups.find((group) => group[0]?.workingOrderLineId === line.id);
      return (
        members?.map((member) => ({
          ...tick,
          line: { kind: "working" as const, id: member.workingOrderLineId! },
        })) ?? [tick]
      );
    }),
  };
}
