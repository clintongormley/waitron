import { sql } from "drizzle-orm";
import { recordIncidentOnce } from "@waitron/core";
import type { Transaction } from "@waitron/db";
import { AppError, centsToDecimal, saleId } from "@waitron/shared";
import { dishesWithAmounts } from "./day-close-held.js";
import { isAlertRefused } from "./dish-not-sent-alert.js";
import { unservedDishes } from "./meal-end.js";
import type { SaleOriginConfig } from "./trading-context.js";
import type { TillSaleDeps } from "./working-order-context.js";

declare module "@waitron/shared" {
  interface ErrorParams {
    /** Each flag chooses the sentence its part is worded in. */
    "bill.closed_at_day_end": {
      orderId: string;
      orderNumber: number;
      takenOff?: string;
      dishesTakenOff?: true;
      notServed?: string;
      dishesNotServed?: true;
      owed?: string;
      leftUnpaid?: true;
    };
  }
}

/**
 * Records one alert on the bill `billId` the day close closed, when it took the dishes `takenOff`
 * off it or left `owed` cents unpaid; a table's alert then also names its dishes not marked served.
 * Keyed by the bill's newest receipt or correction, else by the bill. One the database refuses is logged.
 */
export async function raiseClosedAtDayEnd(
  tx: Transaction,
  { clock, log }: Pick<TillSaleDeps, "clock" | "log">,
  { origin }: SaleOriginConfig,
  billId: string,
  takenOff: readonly string[],
  owed?: number,
): Promise<void> {
  if (takenOff.length === 0 && owed === undefined) return;
  const bill = tx.get<{ orderNumber: number; partyId: string | null; sale: string | null }>(sql`
    select order_number as orderNumber, party_id as partyId, (select id from sales
      where working_order_id = ${billId} or corrects_sale_id in
        (select id from sales where working_order_id = ${billId})
      order by +rowid desc limit 1) as sale from working_orders where id = ${billId}`)!;
  const unserved = bill.partyId === null ? [] : await unservedDishes(tx, billId);
  const off = takenOff.join(", ");
  const notServed = dishesWithAmounts(unserved).join(", ");
  const error = new AppError("bill.closed_at_day_end", {
    orderId: billId,
    orderNumber: bill.orderNumber,
    ...(off !== "" ? { takenOff: off, dishesTakenOff: true } : {}),
    ...(notServed !== "" ? { notServed, dishesNotServed: true } : {}),
    ...(owed !== undefined ? { owed: centsToDecimal(owed), leftUnpaid: true } : {}),
  });
  const about = bill.sale === null ? { workingOrderId: billId } : { saleId: saleId(bill.sale) };
  const detectedAt = clock.now().instant;
  try {
    await recordIncidentOnce(tx, { origin, ...about, error, severity: "warning", detectedAt });
  } catch (refused) {
    if (!isAlertRefused(refused)) throw refused;
    log?.("error", error.code, { workingOrderId: billId, error: String(refused) });
  }
}
