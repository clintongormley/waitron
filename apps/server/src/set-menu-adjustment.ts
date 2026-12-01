import { and, eq, inArray, sql } from "drizzle-orm";
import {
  adjustments,
  coveredBySetMenu,
  endAdjustment,
  endingRestores,
  type AdjustmentAction,
  type Ending,
} from "@waitron/adjustments";
import { workingOrderLines, type Transaction } from "@waitron/db";
import { centsToDecimal } from "@waitron/shared";
import type { Row } from "./adjustment-rows.js";
import type { AdjustmentAsk } from "./adjustments-apply.js";
import { money } from "./bill-allocation.js";
import { ownSetMenuDiscountIds } from "./set-menu-discount-ending.js";

/** {@link coveredBySetMenu}, for a set-menu row. */
export function setMenuDishes(target: Row, rows: readonly Row[]): Row[] {
  if (target.setMenuRole !== "set_menu") return [];
  return coveredBySetMenu(target.id, rows);
}

/** A set menu's comp or discount that a new one on it replaces (D52), as a preview answers it. */
export interface Replaced {
  action: Exclude<AdjustmentAction, "cancel">;
  percentBp: number | null;
  amount: string;
}

/** Line `lineId` of `orderId` when it is a set-menu row: its set menu and its name. */
export async function setMenuRowOf(
  tx: Transaction,
  orderId: string,
  lineId: string,
): Promise<{ setMenuId: string | null; name: string } | undefined> {
  const [setMenu] = await tx
    .select({ setMenuId: workingOrderLines.setMenuId, name: workingOrderLines.name })
    .from(workingOrderLines)
    .where(
      and(
        eq(workingOrderLines.id, lineId),
        eq(workingOrderLines.workingOrderId, orderId),
        eq(workingOrderLines.setMenuRole, "set_menu"),
      ),
    );
  return setMenu;
}

interface Held {
  id: string;
  setMenuName: string;
  replaced: Replaced;
}

/** The written comps or discounts on the set-menu row `ask` names that still take something off
 * it or its dishes, found as {@link ownSetMenuDiscountIds} finds them. */
async function heldBySetMenu(tx: Transaction, ask: AdjustmentAsk): Promise<Held[]> {
  if (ask.action === "cancel" || ask.lineId === null) return [];
  const setMenu = await setMenuRowOf(tx, ask.orderId, ask.lineId);
  if (setMenu === undefined) return [];
  const ids = await ownSetMenuDiscountIds(tx, [ask.lineId]);
  if (ids.length === 0) return [];
  const held = await tx
    .select({
      id: adjustments.id,
      action: adjustments.action,
      percentBp: adjustments.percentBp,
      reduction: adjustments.reduction,
    })
    .from(adjustments)
    .where(inArray(adjustments.id, sql`(select value from json_each(${JSON.stringify(ids)}))`));
  return ids.map((id) => {
    const { action, percentBp, reduction } = held.find((row) => row.id === id)!;
    return {
      id,
      setMenuName: setMenu.name,
      replaced: {
        action: action as Replaced["action"],
        percentBp,
        amount: money(centsToDecimal(reduction)),
      },
    };
  });
}

/**
 * What a preview of `ask` works out as ended, writing nothing (D59): the written comp or discount its
 * set-menu row holds, which the new one replaces (D52). Null when it holds none.
 */
export async function setMenuReplacement(
  tx: Transaction,
  ask: AdjustmentAsk,
): Promise<{ ending: Ending; replaces: Replaced } | null> {
  const held = await heldBySetMenu(tx, ask);
  if (held.length === 0) return null;
  const adjustmentIds = held.map(({ id }) => id);
  return {
    ending: {
      adjustmentIds,
      restores: await endingRestores(tx, { workingOrderId: ask.orderId, adjustmentIds }),
    },
    replaces: held.at(-1)!.replaced,
  };
}

/** Ends, `replaced`, the written comp or discount the set-menu row `ask` names holds (D52). */
export async function endReplacedOnSetMenu(tx: Transaction, ask: AdjustmentAsk): Promise<void> {
  for (const { id, setMenuName } of await heldBySetMenu(tx, ask)) {
    await endAdjustment(tx, {
      adjustmentId: id,
      workingOrderId: ask.orderId,
      why: "replaced",
      dishName: setMenuName,
    });
  }
}
