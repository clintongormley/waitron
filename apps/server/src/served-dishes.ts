import { and, eq, sql } from "drizzle-orm";
import {
  lineServiceCancellations,
  unpaidDepartures,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { staffPresentationName } from "@waitron/menu";
import { thousandthsToDecimal } from "@waitron/shared";

/** A row of a bill served, or taken off service with its charge kept. */
export interface ServedBillDish {
  lineId: string;
  dishName: string;
  quantity: string;
}

/** The bill's first departure. Leaving may have stamped collected_at then: compared with a later one,
 * every dish would count as served. */
const FIRST_DEPARTURE = sql`${unpaidDepartures}.reopenings = (select min(earliest.reopenings)
  from unpaid_departures earliest
  where earliest.working_order_id = ${unpaidDepartures}.working_order_id)`;

/** The dishes a departure stops carry its own time and person (`stopDepartureKitchen`). Only an equal
 * time counts: a clock can step back, and a charge kept after a reopening must not read as stopped. */
const STOPPED_BY_LEAVING = sql<number>`exists (select 1 from unpaid_departures ud
  where ud.working_order_id = ${workingOrderLines.workingOrderId}
    and ud.recorded_by = ${lineServiceCancellations.actorId}
    and ud.recorded_at = ${lineServiceCancellations.cancelledAt})`;

/**
 * Whether the bill was handed over. Leaving a bill unpaid (`leaveUnpaid`) also stamps
 * `collected_at`, at or after its `recorded_at`, to stop kitchen work: that stamp is no handover.
 */
export async function handedOver(tx: Transaction, billId: string): Promise<boolean> {
  const [bill] = await tx
    .select({ collectedAt: workingOrders.collectedAt, departedAt: unpaidDepartures.recordedAt })
    .from(workingOrders)
    .leftJoin(
      unpaidDepartures,
      and(eq(unpaidDepartures.workingOrderId, workingOrders.id), FIRST_DEPARTURE),
    )
    .where(eq(workingOrders.id, billId));
  if (bill === undefined || bill.collectedAt === null) return false;
  return bill.departedAt === null || bill.collectedAt < bill.departedAt;
}

/**
 * Every row of the bill served, and every dish (not its extras) taken off service with its charge
 * kept; every row of a bill {@link handedOver}. `leaveUnpaid` writes service cancellations for
 * the dishes it stops; those were never served nor charged here, so they do not count. A set menu's
 * price row is written served, so it never counts: its dishes do.
 */
export async function servedOrCharged(tx: Transaction, billId: string): Promise<ServedBillDish[]> {
  const whole = await handedOver(tx, billId);
  const rows = await tx
    .select({
      line: workingOrderLines,
      kept: lineServiceCancellations.quantity,
      stoppedByLeaving: STOPPED_BY_LEAVING,
    })
    .from(workingOrderLines)
    .leftJoin(lineServiceCancellations, eq(lineServiceCancellations.lineId, workingOrderLines.id))
    .where(eq(workingOrderLines.workingOrderId, billId))
    .orderBy(workingOrderLines.lineNo);
  return rows.flatMap(({ line, kept, stoppedByLeaving }) => {
    if (line.setMenuRole === "set_menu") return [];
    const quantity = whole
      ? line.quantity
      : line.servedQuantity + (kept === null || stoppedByLeaving ? 0 : kept);
    return quantity === 0
      ? []
      : [
          {
            lineId: line.id,
            dishName: staffPresentationName(line),
            quantity: thousandthsToDecimal(quantity),
          },
        ];
  });
}
