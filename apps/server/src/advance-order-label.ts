import { inArray, or } from "drizzle-orm";
import { billAdvances, saleReissues, sales, type Transaction } from "@waitron/db";

/**
 * The heading the advance behind `sale` was issued under (`bill_advances.order_label`): for the
 * advance's receipt, a correction of it, its credit and its full invoice (`sale_reissues`), and a
 * correction of that full invoice; undefined for any other sale. Its bill's own heading may move
 * until the bill's invoice.
 */
export async function readAdvanceOrderLabel(
  tx: Transaction,
  sale: Pick<typeof sales.$inferSelect, "id" | "correctsSaleId" | "creditsSaleId">,
): Promise<{ orderLabel: string | null } | undefined> {
  const ids = [sale.id, sale.correctsSaleId, sale.creditsSaleId].filter((id) => id !== null);
  const [advance] = await tx
    .select({ orderLabel: billAdvances.orderLabel })
    .from(billAdvances)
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
  return advance;
}
