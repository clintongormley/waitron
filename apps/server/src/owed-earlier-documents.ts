import { and, inArray, not, sql } from "drizzle-orm";
import { sales, type Transaction } from "@waitron/db";
import { endMovedPrintJob } from "@waitron/printing";
import { saleId as brandSaleId, type SaleId } from "@waitron/shared";
import { optionalDocument } from "./optional-document.js";
import { endInvoicePrintDeliveries } from "./invoice-print.js";
import {
  listableDocument,
  movablePrintsOf,
  noCompletedPrint,
  noDeliveryDoneOrUnderway,
  originalsEmailMayEnd,
  printMayStillCome,
} from "./owed-receipts.js";
import { recordReceiptUndelivered } from "./receipt-undelivered.js";

/**
 * Of `documents`, those filed before `version` that are still owed to the guest, in the order this
 * box filed them: each one {@link listableDocument} keeps, none printed, none with a print that may
 * still come out ({@link printMayStillCome}) and none with a
 * delivery that may have arrived.
 */
export async function owedEarlierOf(
  tx: Transaction,
  documents: readonly SaleId[],
  version: SaleId,
): Promise<SaleId[]> {
  const owed = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(
      and(
        inArray(sales.id, [...documents]),
        sql`${sales}.rowid < (select v.rowid from ${sales} v where v.id = ${version})`,
        listableDocument(tx, sales.id),
        noCompletedPrint(tx),
        noDeliveryDoneOrUnderway(tx, sales.id),
        not(printMayStillCome(tx, sales.id)),
      ),
    )
    .orderBy(sql`${sales}.rowid`);
  return owed.map(({ id }) => brandSaleId(id));
}

/** Ends each of `jobIds` still waiting; whether any was. */
async function endWaitingPrints(tx: Transaction, jobIds: readonly string[]): Promise<boolean> {
  const ended = [];
  for (const jobId of jobIds) if (await endMovedPrintJob(tx, jobId)) ended.push(jobId);
  await endInvoicePrintDeliveries(tx, ended);
  return ended.length > 0;
}

/** Ends the prints {@link originalsEmailMayEnd} names, for an email that replaces them; whether
 * there was one. The caller's transaction must be undone if that email is refused. */
export async function endPrintsForEmail(tx: Transaction, saleId: string): Promise<boolean> {
  const waiting = await originalsEmailMayEnd(tx, [saleId]);
  return endWaitingPrints(
    tx,
    waiting.map(({ id }) => id),
  );
}

/**
 * Delivers each of `documents` by `deliver`, ending its prints waiting on a printer switched off
 * ({@link movablePrintsOf}). An error `deliver` throws that its savepoint undoes
 * (`withRecoverableWrite`) undoes only that document's delivery and lists it as not delivered; an
 * error that ends the whole transaction is not recovered.
 */
export async function deliverOwedEarlier<D extends SaleId | { saleId: SaleId }>(
  tx: Transaction,
  documents: readonly D[],
  personId: string | null,
  deliver: (document: D) => Promise<unknown>,
): Promise<void> {
  for (const document of documents) {
    const saleId = typeof document === "string" ? document : document.saleId;
    const delivered = await optionalDocument(tx, "deliverOwedEarlier", saleId, async () => {
      const stuck = await movablePrintsOf(tx, saleId);
      await deliver(document);
      await endWaitingPrints(tx, stuck);
      return true;
    });
    if (delivered !== true) await recordReceiptUndelivered(tx, saleId, personId);
  }
}
