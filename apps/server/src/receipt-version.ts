import { and, eq, inArray, sql } from "drizzle-orm";
import {
  correctionTargetFor,
  correctionTargetsFor,
  earlierCorrectionTotalsOf,
  latestVersionOf,
} from "@waitron/core";
import {
  billReopenings,
  correctivesOf,
  invoiceDeliveries,
  sales,
  type Transaction,
} from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import { saleId as brandSaleId, type SaleId } from "@waitron/shared";
import { replayPrepayMadeHere } from "./made-here.js";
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

/** The ticket settled bill `workingOrderId` is answered with: its own sale's, or once the bill has
 * been reopened, that of the version {@link receiptVersionOf} names. */
export async function readBillTicket(
  backend: FiscalBackend,
  tx: Transaction,
  cfg: TradingContext,
  workingOrderId: string,
): Promise<TillSaleResult> {
  if (!(await wasReopened(tx, workingOrderId)))
    return readSettledTicket(backend, tx, cfg, workingOrderId);
  await replayPrepayMadeHere(tx, cfg, workingOrderId);
  const [own] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.workingOrderId, workingOrderId));
  const target = await correctionTargetFor(tx, brandSaleId(own!.id));
  return readTransactionReceipt(backend, tx, cfg, await latestVersionOf(tx, target));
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
  const target = await correctionTargetFor(tx, brandSaleId(saleId));
  const version = await latestVersionOf(tx, target);
  return [version, ...(await correctionsByDifferencesAfter(tx, target, version))];
}

/**
 * For each of `saleIds`, the invoice its corrections are filed against and the newest document filed
 * for it: the last of that invoice's latest version and each correction filed after that version,
 * in the order this box filed them, as {@link receiptDocumentsOf} lists them. Every version is
 * itself a correction of that invoice, so the last is the one of the invoice and its corrections
 * this box wrote last (`rowid`), never chosen by `issued_at`, which a clock stepped back reorders.
 * Three statements whatever the number of sales.
 */
export async function newestDocumentsOf(
  tx: Transaction,
  saleIds: readonly SaleId[],
): Promise<Map<SaleId, { target: SaleId; newest: SaleId }>> {
  const targets = await correctionTargetsFor(tx, saleIds);
  if (targets.size === 0) return new Map();
  const rows = await newestOfTargetsQuery(tx, [...new Set(targets.values())]);
  const newestOf = new Map(rows.map((row) => [row.target, brandSaleId(row.newest)]));
  return new Map(
    [...targets].map(([saleId, target]) => [saleId, { target, newest: newestOf.get(target)! }]),
  );
}

/** The statement {@link newestDocumentsOf} reads: each of `targetIds` and the id of the one of it and
 * its corrections this box wrote last. */
export function newestOfTargetsQuery(tx: Transaction, targetIds: readonly string[]) {
  // A replacement's corrections are read through the invoice it replaced, as core reads them.
  const read = sql`case when t.replaces_original = 1 and t.corrects_sale_id is not null
    then t.corrects_sale_id else t.id end`;
  return tx
    .select({
      target: sql<string>`t.id`,
      newest: sql<string>`(select s.id from ${sales} s where s.rowid = max(t.rowid,
        coalesce((select max(c.rowid) from ${sales} c where ${correctivesOf(sql`c`, read)}), 0)))`,
    })
    .from(sql`${sales} t`)
    .where(inArray(sql`t.id`, [...targetIds]));
}

/** The first of the sale `saleId`, the invoice its corrections are filed against and each of
 * those corrections to have a delivery under `requestKey`. */
export async function firstDeliveredUnder(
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
