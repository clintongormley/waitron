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
  return (await reopenedVersionOf(tx, workingOrderId, saleId)) ?? brandSaleId(saleId);
}

async function reopenedVersionOf(
  tx: Transaction,
  workingOrderId: string,
  saleId: string,
): Promise<SaleId | undefined> {
  const [reopened] = await tx
    .select({ id: billReopenings.id })
    .from(billReopenings)
    .where(eq(billReopenings.workingOrderId, workingOrderId))
    .limit(1);
  if (reopened === undefined) return undefined;
  return latestVersionOf(tx, await correctionTargetFor(tx, brandSaleId(saleId)));
}

/** The receipt a copy of bill `workingOrderId`, whose own sale is `ownSaleId`, prints: the sale
 * {@link receiptVersionOf} names, and that version's ticket, as filed once the bill was reopened. */
export async function readReceiptVersion(
  backend: FiscalBackend,
  tx: Transaction,
  cfg: TradingContext,
  workingOrderId: string,
  ownSaleId: string,
): Promise<{ saleId: SaleId; ticket: TillSaleResult }> {
  const version = await reopenedVersionOf(tx, workingOrderId, ownSaleId);
  // A reopened bill's dishes are no longer those its receipt filed: print what was filed.
  if (version !== undefined)
    return { saleId: version, ticket: await readTransactionReceipt(backend, tx, cfg, version) };
  return {
    saleId: brandSaleId(ownSaleId),
    ticket: await readSettledTicket(backend, tx, cfg, workingOrderId),
  };
}
