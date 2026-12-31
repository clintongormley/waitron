import { and, eq, isNull } from "drizzle-orm";
import { sales, standingDeparture, unpaidDepartures, type Transaction } from "@waitron/db";
import { thisInstallation } from "./owed-receipts.js";
import { servedOrCharged } from "./served-dishes.js";

/** Whether the day close, not a person, left the bill unpaid with no dish served or charged, on a
 * receipt this box issued: another box may have cancelled its own unknown to this one. */
export async function leftUnservedByDayClose(tx: Transaction, billId: string, nodeId: string) {
  const [left] = await tx
    .select({ id: sales.id })
    .from(unpaidDepartures)
    .innerJoin(sales, eq(sales.id, unpaidDepartures.saleId))
    .where(
      and(
        eq(unpaidDepartures.workingOrderId, billId),
        standingDeparture(unpaidDepartures),
        isNull(unpaidDepartures.recordedBy),
        thisInstallation(nodeId),
      ),
    );
  return left !== undefined && (await servedOrCharged(tx, billId)).length === 0;
}
