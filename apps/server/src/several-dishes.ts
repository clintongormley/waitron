import { createHash } from "node:crypto";
import type { TillSaleResult } from "./till-sale.js";

/** One dish of a several-dish request: its line, or every portion line of one till row. */
export interface DishLines {
  lineId: string;
  /** Every portion line of one till row, `lineId` among them. */
  lineIds?: string[];
}

export interface SeveralDishesAnswer {
  revision: number;
  billRevision: number;
  invoice?: TillSaleResult;
}

/** The replay key of the command one dish of a request runs under. */
export const dishSubmissionId = (submissionId: string, lineId: string): string =>
  createHash("sha256")
    .update(JSON.stringify([submissionId, lineId]))
    .digest("hex");

/** The dishes as a request's fingerprint names them, `extra` adding what else each carries. A row
 * is the same row whichever of its portions the request goes by. */
export function fingerprintDishes<T extends DishLines>(
  dishes: readonly T[],
  extra: (dish: T) => object = () => ({}),
): object[] {
  return dishes
    .map((dish) => {
      const portions = dish.lineIds === undefined ? undefined : [...dish.lineIds].sort();
      return {
        lineId: portions?.[0] ?? dish.lineId,
        ...(portions === undefined ? {} : { lineIds: portions }),
        ...extra(dish),
      };
    })
    .sort((a, b) => (a.lineId < b.lineId ? -1 : 1));
}
