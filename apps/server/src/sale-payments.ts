import { eq } from "drizzle-orm";
import { saleReissues, saleSettlements, sales, type Transaction } from "@waitron/db";
import type { TillSaleResult } from "@waitron/orders-sales/receipt-sale-types.js";
import { saleId as brandSaleId } from "@waitron/shared";
import { readReceiptPayments } from "./receipt-payments.js";
import { readTenderBlock } from "./till-sale.js";

type PaidSale = Pick<
  typeof sales.$inferSelect,
  "id" | "workingOrderId" | "counterpartyTaxId" | "correctsSaleId"
>;

/**
 * The payments a sale's paper lists, and what it still owes. A full invoice a receipt was made into
 * (`sale_reissues`) moved no money: it lists the receipt's payments, settled as the receipt is.
 * The credit cancelling that receipt has none of its own and lists nothing.
 */
export async function readSalePayments(
  tx: Transaction,
  sale: PaidSale,
  settled: boolean,
): Promise<Pick<TillSaleResult, "tender" | "payments" | "owed">> {
  const [receipt] =
    sale.counterpartyTaxId === null || sale.correctsSaleId !== null
      ? []
      : await tx
          .select({
            id: sales.id,
            workingOrderId: sales.workingOrderId,
            settlementId: saleSettlements.id,
          })
          .from(saleReissues)
          .innerJoin(sales, eq(sales.id, saleReissues.originalSaleId))
          .leftJoin(saleSettlements, eq(saleSettlements.saleId, sales.id))
          .where(eq(saleReissues.invoiceSaleId, sale.id));
  const paid =
    receipt === undefined
      ? { id: sale.id, workingOrderId: sale.workingOrderId, settled }
      : { ...receipt, settled: receipt.settlementId !== null };
  const saleId = brandSaleId(paid.id);
  return {
    tender: await readTenderBlock(tx, saleId, paid.workingOrderId),
    ...(await readReceiptPayments(tx, saleId, paid.workingOrderId, paid.settled)),
  };
}
