import { and, eq, inArray, notExists, sql } from "drizzle-orm";
import { correctionTargetFor, earlierCorrectionTotalsOf, latestVersionOf } from "@waitron/core";
import { printJobs, sales, type Transaction } from "@waitron/db";
import { saleId as brandSaleId, type SaleId } from "@waitron/shared";
import { optionalDocument } from "./optional-document.js";
import { listableDocument, noCompletedPrint, noDeliveryUnderway } from "./owed-receipts.js";
import { recordReceiptUndelivered } from "./receipt-undelivered.js";
import { firstDeliveredUnder, wasReopened } from "./receipt-version.js";

/**
 * The documents of bill `billId`, whose own sale is `ownSaleId`, filed before its latest version
 * that are still owed to the guest, in the order this box filed them: each one Alerts would list
 * ({@link listableDocument}), none printed, none being printed and none with a delivery that may
 * have arrived. None when the bill was never reopened,
 * or when a delivery under `requestKey` already exists, so a request sent again replays its first
 * attempt. Read it before the request delivers its own documents.
 */
export async function owedEarlierDocumentsOf(
  tx: Transaction,
  billId: string,
  ownSaleId: string,
  requestKey?: string,
): Promise<SaleId[]> {
  if (!(await wasReopened(tx, billId))) return [];
  if (requestKey !== undefined && (await firstDeliveredUnder(tx, ownSaleId, requestKey))) return [];
  const target = await correctionTargetFor(tx, brandSaleId(ownSaleId));
  const version = await latestVersionOf(tx, target);
  const documents = [target, ...(await earlierCorrectionTotalsOf(tx, target)).map(({ id }) => id)];
  const owed = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(
      and(
        inArray(sales.id, documents),
        sql`${sales}.rowid < (select v.rowid from ${sales} v where v.id = ${version})`,
        listableDocument(tx, sales.id),
        noCompletedPrint(tx),
        noDeliveryUnderway(tx, sales.id),
        notExists(
          tx
            .select({ one: sql`1` })
            .from(printJobs)
            .where(
              and(
                eq(printJobs.saleId, sales.id),
                inArray(printJobs.kind, ["document", "a4"]),
                inArray(printJobs.status, ["queued", "printing"]),
              ),
            ),
        ),
      ),
    )
    .orderBy(sql`${sales}.rowid`);
  return owed.map(({ id }) => brandSaleId(id));
}

/**
 * Delivers each of `saleIds` by `deliver` after the request's own documents. A refusal undoes only
 * that document's delivery and lists it as not delivered: the request the person made still stands.
 */
export async function deliverOwedEarlier(
  tx: Transaction,
  saleIds: readonly SaleId[],
  personId: string | null,
  deliver: (saleId: SaleId) => Promise<unknown>,
): Promise<void> {
  for (const saleId of saleIds) {
    const delivered = await optionalDocument(tx, "deliverOwedEarlier", saleId, async () => {
      await deliver(saleId);
      return true;
    });
    if (delivered !== true) await recordReceiptUndelivered(tx, saleId, personId);
  }
}
