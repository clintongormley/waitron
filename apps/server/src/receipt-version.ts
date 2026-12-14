import { and, eq, inArray, sql } from "drizzle-orm";
import { correctionTargetFor, earlierCorrectionTotalsOf, latestVersionOf } from "@waitron/core";
import { billReopenings, invoiceDeliveries, sales, type Transaction } from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import { saleId as brandSaleId, type SaleId } from "@waitron/shared";
import { readSettledTicket, type TillSaleResult } from "./till-sale.js";
import type { TradingContext } from "./trading-context.js";
import { readTransactionReceipt } from "./transaction-receipt.js";

/**
 * The sale a copy or email of `saleId`, bill `workingOrderId`'s own sale, shows: once the bill has
 * been reopened, the latest version ({@link latestVersionOf}) of the invoice its corrections are
 * filed against; otherwise `saleId`.
 */
export async function receiptVersionOf(
  tx: Transaction,
  workingOrderId: string,
  saleId: string,
): Promise<SaleId> {
  if (!(await wasReopened(tx, workingOrderId))) return brandSaleId(saleId);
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
 * otherwise `saleId` alone. With `requestKey`, a reopened bill's document that already has a
 * delivery under that key answers alone, the first such, so a request sent again replays its
 * first attempt rather than delivering what has been filed since.
 */
export async function receiptDocumentsOf(
  tx: Transaction,
  workingOrderId: string,
  saleId: string,
  requestKey?: string,
): Promise<SaleId[]> {
  if (!(await wasReopened(tx, workingOrderId))) return [brandSaleId(saleId)];
  const delivered =
    requestKey === undefined ? undefined : await firstDeliveredUnder(tx, saleId, requestKey);
  if (delivered !== undefined) return [delivered];
  return (await versionDocumentsOf(tx, saleId)).documents;
}

/**
 * The invoice the corrections of sale `saleId` are filed against, and the newest document filed
 * for it: the last of its latest version and each correction filed after that version, in the
 * order this box filed them. Not by `issued_at`: a correction filed on a clock behind an earlier
 * document's is still the newer.
 */
export async function newestDocumentOf(
  tx: Transaction,
  saleId: string,
): Promise<{ target: SaleId; newest: SaleId }> {
  const { target, documents } = await versionDocumentsOf(tx, saleId);
  return { target, newest: documents.at(-1)! };
}

async function versionDocumentsOf(
  tx: Transaction,
  saleId: string,
): Promise<{ target: SaleId; documents: SaleId[] }> {
  const target = await correctionTargetFor(tx, brandSaleId(saleId));
  const version = await latestVersionOf(tx, target);
  return {
    target,
    documents: [version, ...(await correctionsByDifferencesAfter(tx, target, version))],
  };
}

/** The first of the sale `saleId`, the invoice its corrections are filed against and each of
 * those corrections to have a delivery under `requestKey`. */
async function firstDeliveredUnder(
  tx: Transaction,
  saleId: string,
  requestKey: string,
): Promise<SaleId | undefined> {
  const target = await correctionTargetFor(tx, brandSaleId(saleId));
  const corrections = await earlierCorrectionTotalsOf(tx, target);
  const [first] = await tx
    .select({ saleId: invoiceDeliveries.saleId })
    .from(invoiceDeliveries)
    .where(
      and(
        inArray(invoiceDeliveries.saleId, [saleId, target, ...corrections.map(({ id }) => id)]),
        eq(invoiceDeliveries.requestKey, requestKey),
      ),
    )
    .orderBy(sql`${invoiceDeliveries}.rowid`)
    .limit(1);
  return first === undefined ? undefined : brandSaleId(first.saleId);
}

async function correctionsByDifferencesAfter(
  tx: Transaction,
  target: SaleId,
  version: SaleId,
): Promise<SaleId[]> {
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
 * each document {@link receiptDocumentsOf} names under `requestKey`, its ticket as filed once the
 * bill was reopened. */
export async function receiptCopiesOf(
  backend: FiscalBackend,
  tx: Transaction,
  cfg: TradingContext,
  workingOrderId: string,
  ownSaleId: string,
  requestKey?: string,
): Promise<ReceiptCopy[]> {
  if (!(await wasReopened(tx, workingOrderId)))
    return [
      {
        saleId: brandSaleId(ownSaleId),
        readTicket: () => readSettledTicket(backend, tx, cfg, workingOrderId),
      },
    ];
  // A reopened bill's dishes are no longer those its receipts filed: print what was filed.
  return (await receiptDocumentsOf(tx, workingOrderId, ownSaleId, requestKey)).map((saleId) => ({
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
