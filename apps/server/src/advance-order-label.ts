import { eq, inArray, or } from "drizzle-orm";
import {
  billAdvances,
  billPayments,
  saleReissues,
  sales,
  workingOrders,
  type Transaction,
} from "@waitron/db";

/**
 * The heading the advance behind `sale` was issued under (`bill_advances.order_label`), with the
 * order number and takeaway mark of the bill its payment is on, which is the bill the screen's
 * view names: for the advance's receipt, a correction of it, its credit and its full invoice
 * (`sale_reissues`), and a correction of that full invoice; undefined for any other sale. Its
 * bill's own heading may move until the bill's invoice.
 */
export async function readAdvanceOrderLabel(
  tx: Transaction,
  sale: Pick<typeof sales.$inferSelect, "id" | "correctsSaleId" | "creditsSaleId">,
): Promise<{ orderLabel: string | null; orderNumber: number; takeAway?: true } | undefined> {
  const ids = [sale.id, sale.correctsSaleId, sale.creditsSaleId].filter((id) => id !== null);
  const [advance] = await tx
    .select({
      orderLabel: billAdvances.orderLabel,
      orderNumber: workingOrders.orderNumber,
      dining: workingOrders.dining,
    })
    .from(billAdvances)
    .innerJoin(billPayments, eq(billPayments.id, billAdvances.billPaymentId))
    .innerJoin(workingOrders, eq(workingOrders.id, billPayments.workingOrderId))
    .where(
      or(
        inArray(billAdvances.advanceSaleId, ids),
        inArray(
          billAdvances.advanceSaleId,
          tx
            .select({ id: saleReissues.originalSaleId })
            .from(saleReissues)
            .where(inArray(saleReissues.invoiceSaleId, ids)),
        ),
      ),
    );
  if (advance === undefined) return undefined;
  return {
    orderLabel: advance.orderLabel,
    orderNumber: advance.orderNumber,
    ...(advance.dining === "takeaway" ? { takeAway: true as const } : {}),
  };
}
