import { and, eq, inArray, sql } from "drizzle-orm";
import { correctionTargetFor, earlierCorrectionTotalsOf, latestVersionOf } from "@waitron/core";
import { billReopenings, sales, type Transaction } from "@waitron/db";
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
  if (!(await wasReopened(tx, workingOrderId))) return undefined;
  return latestVersionOf(tx, await correctionTargetFor(tx, brandSaleId(saleId)));
}

/** Whether bill `workingOrderId` has ever been reopened, after which its lines no longer describe
 * the sale it was issued. */
export async function wasReopened(tx: Transaction, workingOrderId: string): Promise<boolean> {
  const [reopened] = await tx
    .select({ id: billReopenings.id })
    .from(billReopenings)
    .where(eq(billReopenings.workingOrderId, workingOrderId))
    .limit(1);
  return reopened !== undefined;
}

/**
 * The documents a copy or email of `saleId`, bill `workingOrderId`'s own sale, gives the guest:
 * once the bill has been reopened, its latest version ({@link receiptVersionOf}) followed by each
 * correction by differences filed after that version, in the order this box filed them;
 * otherwise `saleId` alone.
 */
export async function receiptDocumentsOf(
  tx: Transaction,
  workingOrderId: string,
  saleId: string,
): Promise<SaleId[]> {
  const version = await reopenedVersionOf(tx, workingOrderId, saleId);
  if (version === undefined) return [brandSaleId(saleId)];
  return [version, ...(await correctionsByDifferencesAfter(tx, saleId, version))];
}

async function correctionsByDifferencesAfter(
  tx: Transaction,
  saleId: string,
  version: SaleId,
): Promise<SaleId[]> {
  const target = await correctionTargetFor(tx, brandSaleId(saleId));
  const corrections = await earlierCorrectionTotalsOf(tx, target);
  if (corrections.length === 0) return [];
  const later = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(
      and(
        inArray(
          sales.id,
          corrections.map(({ id }) => id),
        ),
        sql`${sales}.rowid > (select v.rowid from ${sales} v where v.id = ${version})`,
      ),
    )
    .orderBy(sql`${sales}.rowid`);
  return later.map(({ id }) => brandSaleId(id));
}

/** A document a copy of a bill prints, and how its ticket is read. */
export type ReceiptCopy = { saleId: SaleId; readTicket: () => Promise<TillSaleResult> };

/** The receipts a copy of bill `workingOrderId`, whose own sale is `ownSaleId`, prints, in order:
 * each document {@link receiptDocumentsOf} names, its ticket as filed once the bill was reopened. */
export async function receiptCopiesOf(
  backend: FiscalBackend,
  tx: Transaction,
  cfg: TradingContext,
  workingOrderId: string,
  ownSaleId: string,
): Promise<ReceiptCopy[]> {
  if (!(await wasReopened(tx, workingOrderId)))
    return [
      {
        saleId: brandSaleId(ownSaleId),
        readTicket: () => readSettledTicket(backend, tx, cfg, workingOrderId),
      },
    ];
  // A reopened bill's dishes are no longer those its receipts filed: print what was filed.
  return (await receiptDocumentsOf(tx, workingOrderId, ownSaleId)).map((saleId) => ({
    saleId,
    readTicket: () => readTransactionReceipt(backend, tx, cfg, saleId),
  }));
}

/** Each copy {@link receiptCopiesOf} names, with its ticket. */
export async function readReceiptCopies(
  backend: FiscalBackend,
  tx: Transaction,
  cfg: TradingContext,
  workingOrderId: string,
  ownSaleId: string,
): Promise<{ saleId: SaleId; ticket: TillSaleResult }[]> {
  const copies = [];
  for (const { saleId, readTicket } of await receiptCopiesOf(
    backend,
    tx,
    cfg,
    workingOrderId,
    ownSaleId,
  ))
    copies.push({ saleId, ticket: await readTicket() });
  return copies;
}
