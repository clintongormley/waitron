import { eq } from "drizzle-orm";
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

/**
 * Whether the bill was handed over. Leaving a bill unpaid (`leaveUnpaid`) also stamps
 * `collected_at`, at or after its `recorded_at`, to stop kitchen work: that stamp is no handover.
 */
export async function handedOver(tx: Transaction, billId: string): Promise<boolean> {
  const [bill] = await tx
    .select({ collectedAt: workingOrders.collectedAt, departedAt: unpaidDepartures.recordedAt })
    .from(workingOrders)
    .leftJoin(unpaidDepartures, eq(unpaidDepartures.workingOrderId, workingOrders.id))
    .where(eq(workingOrders.id, billId));
  if (bill === undefined || bill.collectedAt === null) return false;
  return bill.departedAt === null || bill.collectedAt < bill.departedAt;
}

/**
 * The latest time a row of the bill was served in full, or undefined when none was. A set menu's
 * price row is written served when it is grouped, so it never counts: its dishes do.
 */
export async function lastServedAt(tx: Transaction, billId: string): Promise<string | undefined> {
  const rows = await tx
    .select({ servedAt: workingOrderLines.servedAt, role: workingOrderLines.setMenuRole })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, billId));
  return rows
    .flatMap(({ servedAt, role }) => (servedAt === null || role === "set_menu" ? [] : [servedAt]))
    .reduce<string | undefined>(
      (latest, at) => (latest === undefined || Date.parse(at) > Date.parse(latest) ? at : latest),
      undefined,
    );
}

/**
 * Every row of the bill served, and every dish (not its extras) taken off service with its charge
 * kept; every row of a bill {@link handedOver}. `leaveUnpaid` writes service cancellations for
 * the dishes it stops, at or after its `recorded_at`; those were never served nor charged here, so
 * they do not count. A set menu's price row is written served, so it never counts: its dishes do.
 */
export async function servedOrCharged(tx: Transaction, billId: string): Promise<ServedBillDish[]> {
  const whole = await handedOver(tx, billId);
  const rows = await tx
    .select({
      line: workingOrderLines,
      kept: lineServiceCancellations.quantity,
      keptAt: lineServiceCancellations.cancelledAt,
      departedAt: unpaidDepartures.recordedAt,
    })
    .from(workingOrderLines)
    .leftJoin(lineServiceCancellations, eq(lineServiceCancellations.lineId, workingOrderLines.id))
    .leftJoin(
      unpaidDepartures,
      eq(unpaidDepartures.workingOrderId, workingOrderLines.workingOrderId),
    )
    .where(eq(workingOrderLines.workingOrderId, billId))
    .orderBy(workingOrderLines.lineNo);
  return rows.flatMap(({ line, kept, keptAt, departedAt }) => {
    if (line.setMenuRole === "set_menu") return [];
    const departure = departedAt !== null && keptAt !== null && keptAt >= departedAt;
    const quantity = whole
      ? line.quantity
      : line.servedQuantity + (kept === null || departure ? 0 : kept);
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
