import { and, asc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { correctionTargetsFor, readWaitingCustomers } from "@waitron/core";
import {
  billReopenings,
  parties,
  sales,
  standingDeparture,
  unpaidDepartures,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { AppError, saleId as brandSaleId, type SaleId, type TableSignal } from "@waitron/shared";
import "./errors.js";

/**
 * Whether a Reopen bill request names a table or the counter for the reopened bill, which a bill
 * left unpaid needs once its party has closed and any other bill refuses. `"either"` asks only
 * whether the bill can be reopened at its own table or onto one of those.
 */
export type ReopenPlace = "named" | "unnamed" | "either";

/**
 * Why Reopen bill refuses the bill `workingOrderId`, of the party `partyId` and printed as
 * `invoiceId`, for the bill's own state and `place`; undefined when they admit it. Refusals staff
 * can clear and then reopen (a payment under way, a refund pending, dishes not served) are not read
 * here.
 */
export async function billReopenRefusal(
  tx: Transaction,
  workingOrderId: string,
  partyId: string | null,
  invoiceId: SaleId | undefined,
  place: ReopenPlace,
): Promise<AppError | undefined> {
  if (partyId === null) return new AppError("bill.not_at_table", { workingOrderId });
  const leftClosed =
    place !== "either" && (await leftUnpaidPartyClosed(tx, workingOrderId, partyId));
  if (place === "unnamed" && leftClosed)
    return new AppError("bill.left_unpaid", { workingOrderId });
  if (invoiceId === undefined) return new AppError("bill.not_issued", { workingOrderId });
  if (place === "named" && !leftClosed)
    return new AppError("management.request_invalid", { field: "to" });
  return undefined;
}

/** Whether the bill `workingOrderId` was left unpaid and its party `partyId` has since closed: the
 * one bill Reopen bill takes onto a table or the counter the request names. */
export async function leftUnpaidPartyClosed(
  tx: Transaction,
  workingOrderId: string,
  partyId: string,
): Promise<boolean> {
  const [departure] = await tx
    .select({ partyState: parties.state })
    .from(unpaidDepartures)
    .innerJoin(parties, eq(parties.id, partyId))
    .where(
      and(eq(unpaidDepartures.workingOrderId, workingOrderId), standingDeparture(unpaidDepartures)),
    );
  return departure !== undefined && departure.partyState !== "open";
}

/** Whether the bill is left unpaid ({@link standingDeparture}). */
export async function isLeftUnpaid(tx: Transaction, billId: string): Promise<boolean> {
  const [departure] = await tx
    .select({ id: unpaidDepartures.id })
    .from(unpaidDepartures)
    .where(and(eq(unpaidDepartures.workingOrderId, billId), standingDeparture(unpaidDepartures)));
  return departure !== undefined;
}

export async function refuseLeftUnpaid(tx: Transaction, billId: string): Promise<void> {
  if (await isLeftUnpaid(tx, billId))
    throw new AppError("bill.left_unpaid", { workingOrderId: billId });
}

/** Each of `billIds` still reopened, oldest reopening first, as its table's signal. The document is
 * the one a correction would be filed against, so a receipt made a full invoice is an invoice. */
export async function readBillsToCorrect(
  tx: Transaction,
  billIds: readonly string[],
): Promise<Extract<TableSignal, { kind: "to_correct" }>[]> {
  if (billIds.length === 0) return [];
  const rows = await tx
    .select({
      billId: billReopenings.workingOrderId,
      reopenedBy: billReopenings.reopenedBy,
      reopenedAt: billReopenings.reopenedAt,
      saleId: sales.id,
    })
    .from(billReopenings)
    .innerJoin(sales, eq(sales.workingOrderId, billReopenings.workingOrderId))
    .where(
      and(inArray(billReopenings.workingOrderId, [...billIds]), isNull(billReopenings.closedAt)),
    )
    .orderBy(asc(billReopenings.reopenedAt), asc(billReopenings.id));
  if (rows.length === 0) return [];
  const targets = await correctionTargetsFor(
    tx,
    rows.map((row) => brandSaleId(row.saleId)),
  );
  const named = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(and(inArray(sales.id, [...targets.values()]), isNotNull(sales.counterpartyTaxId)));
  const invoices = new Set(named.map((sale) => sale.id));
  const waiting = await readWaitingCustomers(
    tx,
    rows.map((row) => row.billId),
  );
  return rows.map(({ saleId, ...reopening }) => {
    const files = waiting.get(reopening.billId)?.files;
    return {
      kind: "to_correct",
      ...reopening,
      document: invoices.has(targets.get(brandSaleId(saleId))!) ? "invoice" : "receipt",
      ...(files && { files }),
    };
  });
}

/** The bill `id`'s party, once its revision is `expectedRevision`. */
export async function requireRevisionOf(
  tx: Transaction,
  id: string,
  expectedRevision: number,
): Promise<{ partyId: string | null }> {
  const [bill] = await tx
    .select({ revision: workingOrders.revision, partyId: workingOrders.partyId })
    .from(workingOrders)
    .where(eq(workingOrders.id, id));
  if (bill === undefined) throw new AppError("working_order.not_found", { workingOrderId: id });
  if (bill.revision !== expectedRevision)
    throw new AppError("working_order.out_of_date", {
      workingOrderId: id,
      revision: bill.revision,
    });
  return { partyId: bill.partyId };
}
