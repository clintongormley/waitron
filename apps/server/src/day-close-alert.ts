import { and, eq, isNull, sql } from "drizzle-orm";
import { recordIncidentOnce } from "@waitron/core";
import { incidents, orderEvents, readVenueClock, type Transaction } from "@waitron/db";
import { validatedRangeWindow } from "@waitron/reporting";
import { addDay, addDecimal, AppError, businessDayAt, decimal } from "@waitron/shared";
import { BY_DAY_CLOSE } from "./by-day-close.js";
import { BILL_CLOSED, type TakenOffDish } from "./closed-by-box.js";
import { isAlertRefused } from "./dish-not-sent-alert.js";
import type { SaleOriginConfig } from "./trading-context.js";
import type { TillSaleDeps } from "./working-order-context.js";

declare module "@waitron/shared" {
  interface ErrorParams {
    /** `businessDay` is the day that ended; `count`, the bills the box closed at its end. */
    "bill.closed_at_day_end": { businessDay: string; count: number };
  }
}

const ZERO = decimal("0.00");
const CODE = "bill.closed_at_day_end";

/** Writes in the bill's history that the day close closed it, with the dishes it took off, and
 * brings the night's alert up to date. */
export async function recordClosedByBox(
  tx: Transaction,
  { clock, log }: Pick<TillSaleDeps, "clock" | "log">,
  { origin }: SaleOriginConfig,
  billId: string,
  takenOff: readonly TakenOffDish[],
): Promise<void> {
  const detectedAt = clock.now().instant;
  await tx.insert(orderEvents).values({
    kind: BILL_CLOSED,
    at: detectedAt.toISOString(),
    fromOrderId: billId,
    detail: { ...BY_DAY_CLOSE, takenOff: foldAlike(takenOff) },
  });
  const venueClock = await readVenueClock(tx);
  const today = businessDayAt(venueClock, detectedAt);
  const businessDay = addDay(today, -1);
  const night = { fromBusinessDay: today, toBusinessDay: today, ...venueClock };
  const { count, first } = tx.get<{ count: number; first: string }>(sql`
    select count(distinct from_order_id) as count, from_order_id as first, min(rowid)
    from order_events where kind = 'bill.closed'
      and ${validatedRangeWindow(night)(sql`at`)}`)!;
  const error = new AppError(CODE, { businessDay, count });
  try {
    const open = await tx
      .update(incidents)
      .set({ params: error.params })
      .where(
        and(
          eq(incidents.code, CODE),
          isNull(incidents.acknowledgedAt),
          sql`${incidents.params} ->> 'businessDay' = ${businessDay}`,
        ),
      )
      .returning({ id: incidents.id });
    if (open.length === 0)
      await recordIncidentOnce(tx, {
        ...{ origin, workingOrderId: first, error, detectedAt },
        severity: "warning",
      });
  } catch (refused) {
    if (!isAlertRefused(refused)) throw refused;
    log?.("error", CODE, { workingOrderId: billId, error: String(refused) });
  }
}

function foldAlike(dishes: readonly TakenOffDish[]): TakenOffDish[] {
  const alike = new Map<string, TakenOffDish>();
  for (const { quantity, total, ...shown } of dishes) {
    const key = JSON.stringify([shown, total && [quantity, total]]);
    const same = alike.get(key);
    alike.set(key, {
      ...shown,
      quantity: addDecimal(same?.quantity ?? ZERO, quantity),
      total: total && addDecimal(same?.total ?? ZERO, total),
    });
  }
  return [...alike.values()];
}
