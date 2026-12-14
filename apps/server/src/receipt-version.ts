import { eq } from "drizzle-orm";
import { correctionTargetFor, latestVersionOf } from "@waitron/core";
import { billReopenings, type Transaction } from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import { saleId as brandSaleId, type SaleId } from "@waitron/shared";
import { readSettledTicket, type TillSaleResult } from "./till-sale.js";
import type { TradingContext } from "./trading-context.js";
import { readTransactionReceipt } from "./transaction-receipt.js";

/**
 * The sale a copy or email of `saleId`, bill `workingOrderId`'s own sale, shows: once the bill has
 * been reopened, the latest version of the invoice its corrections are filed against, as the
 * reopening read it; otherwise `saleId`.
 */
export async function receiptVersionOf(
  tx: Transaction,
  workingOrderId: string,
  saleId: string,
): Promise<SaleId> {
  const [reopened] = await tx
    .select({ id: billReopenings.id })
    .from(billReopenings)
    .where(eq(billReopenings.workingOrderId, workingOrderId))
    .limit(1);
  if (reopened === undefined) return brandSaleId(saleId);
  return latestVersionOf(tx, await correctionTargetFor(tx, brandSaleId(saleId)));
}

/** The receipt a copy of bill `workingOrderId`, whose own sale is `ownSaleId`, prints: the sale
 * {@link receiptVersionOf} names, and that version's ticket. */
export async function readReceiptVersion(
  backend: FiscalBackend,
  tx: Transaction,
  cfg: TradingContext,
  workingOrderId: string,
  ownSaleId: string,
): Promise<{ saleId: SaleId; ticket: TillSaleResult }> {
  const saleId = await receiptVersionOf(tx, workingOrderId, ownSaleId);
  const ticket =
    saleId === ownSaleId
      ? await readSettledTicket(backend, tx, cfg, workingOrderId)
      : await readTransactionReceipt(backend, tx, cfg, saleId);
  return { saleId, ticket };
}
