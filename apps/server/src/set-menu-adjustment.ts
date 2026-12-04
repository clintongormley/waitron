import { coveredBySetMenu, type AdjustmentAction } from "@waitron/adjustments";
import type { Row } from "./adjustment-rows.js";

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
