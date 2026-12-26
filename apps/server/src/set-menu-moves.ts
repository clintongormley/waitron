import { inArray, sql } from "drizzle-orm";
import { workingOrderLines, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { readGivenDiscountDishIds } from "./set-menu-freeze.js";
import "./errors.js";

export async function refuseMovingDiscountedDishes(
  tx: Transaction,
  lineIds: readonly string[],
): Promise<void> {
  const reduced = await readGivenDiscountDishIds(tx, lineIds);
  if (reduced.size === 0) return;
  const [dish] = await tx
    .select({ id: workingOrderLines.id, name: workingOrderLines.name })
    .from(workingOrderLines)
    .where(
      inArray(
        workingOrderLines.id,
        sql`(select value from json_each(${JSON.stringify([...reduced])}))`,
      ),
    )
    .orderBy(workingOrderLines.lineNo)
    .limit(1);
  if (dish !== undefined)
    throw new AppError("set_menu.moves_with_set_menu", { dishName: dish.name, lineId: dish.id });
}
