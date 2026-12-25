import { alias } from "drizzle-orm/sqlite-core";
import { and, eq, exists, isNull, or, sql } from "drizzle-orm";
import {
  billReopenings,
  saleLineDishes,
  sales,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { AppError } from "@waitron/shared";
import { guardParty, partyFamily, requireOpenParty, type PartyCommand } from "./parties.js";
import { receivedOnEarlierDay } from "./trading-day.js";
import "./errors.js";

/** Whether the read bill holds an open reopening, for a read of `working_orders`. */
export const reopenedColumn = sql<boolean>`exists (
    select 1 from bill_reopenings r where r.working_order_id = working_orders.id and r.closed_at is null
  )`.mapWith(Boolean);

/**
 * {@link guardParty}, which also admits a party that is not open for its bill `billId` that
 * {@link isAdmittedInClosedParty} names: reopening a bill leaves its closed party closed, and a
 * dish moved off it lands on a new open bill there. The revision is checked either way.
 */
export async function guardReopenedBillParty(
  tx: Transaction,
  partyId: string,
  command: Omit<PartyCommand, "operatorId">,
  { billId, bump }: { billId: string; bump?: boolean },
): Promise<void> {
  const requiredState = (await isAdmittedInClosedParty(tx, partyId, billId)) ? "any" : "open";
  await guardParty(tx, partyId, command, { bump, requiredState });
}

/** {@link requireOpenParty}, admitting what {@link guardReopenedBillParty} admits. */
export async function requireReopenedBillParty(
  tx: Transaction,
  partyId: string,
  billId: string,
): Promise<void> {
  if (!(await isAdmittedInClosedParty(tx, partyId, billId))) await requireOpenParty(tx, partyId);
}

const reopened = alias(workingOrders, "reopened");

/** Whether the party's bill `billId` may be changed while its party is closed: it is reopened, or it
 * is open and either a bill of the party is reopened or it holds a dish a filed sale row stands for,
 * the bill a dish moved to off a reopened bill. */
export async function isAdmittedInClosedParty(
  tx: Transaction,
  partyId: string,
  billId: string,
): Promise<boolean> {
  if (await isReopenedIn(tx, partyId, billId)) return true;
  const [bill] = await tx
    .select({ id: workingOrders.id })
    .from(workingOrders)
    .where(
      and(
        eq(workingOrders.id, billId),
        eq(workingOrders.partyId, partyId),
        eq(workingOrders.status, "open"),
        or(
          exists(
            tx
              .select({ id: billReopenings.id })
              .from(billReopenings)
              .innerJoin(reopened, eq(reopened.id, billReopenings.workingOrderId))
              .where(and(eq(reopened.partyId, partyId), isNull(billReopenings.closedAt))),
          ),
          exists(
            tx
              .select({ id: saleLineDishes.dishLineId })
              .from(saleLineDishes)
              .innerJoin(workingOrderLines, eq(workingOrderLines.id, saleLineDishes.dishLineId))
              .where(eq(workingOrderLines.workingOrderId, billId)),
          ),
        ),
      ),
    );
  return bill !== undefined;
}

/** Whether the party's bill `billId`, or with a null party the bill alone, was reopened and has not
 * closed again. */
export async function isReopenedIn(
  tx: Transaction,
  partyId: string | null,
  billId: string,
): Promise<boolean> {
  const [reopening] = await tx
    .select({ id: billReopenings.id })
    .from(billReopenings)
    .innerJoin(workingOrders, eq(workingOrders.id, billReopenings.workingOrderId))
    .where(
      and(
        eq(billReopenings.workingOrderId, billId),
        isNull(billReopenings.closedAt),
        partyId === null ? undefined : eq(workingOrders.partyId, partyId),
      ),
    );
  return reopening !== undefined;
}

/** Refuses, as `bill.other_party`, a bill that is neither the party's nor of a party merged into
 * it, whatever its status; an id naming no bill passes, for the status check after it to refuse. */
export async function refuseOtherPartysBill(
  tx: Transaction,
  partyId: string,
  billId: string,
): Promise<void> {
  const [bill] = await tx
    .select({ partyId: workingOrders.partyId })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  if (
    bill !== undefined &&
    bill.partyId !== partyId &&
    (bill.partyId === null || !(await partyFamily(tx, partyId)).includes(bill.partyId))
  )
    throw new AppError("bill.other_party", { workingOrderId: billId });
}

/** Refuses `bill.reopened` for the first of the bills that is reopened and not closed again. */
export async function refuseReopenedBills(
  tx: Transaction,
  billIds: readonly string[],
): Promise<void> {
  for (const billId of billIds)
    if (await isReopenedIn(tx, null, billId))
      throw new AppError("bill.reopened", { workingOrderId: billId });
}

/** Refuses, as `bill.reopened_away`, a new dish, or more of one, on a reopened bill whose own receipt
 * is from before the current trading day; one the day close issued counts on the day the bill was
 * opened. */
export async function refuseDishOnEarlierReceipt(tx: Transaction, billId: string): Promise<void> {
  const [bill] = await tx
    .select({
      source: sales.source,
      issuedAt: sales.issuedAt,
      openedAt: workingOrders.trustedOpenedAt,
    })
    .from(billReopenings)
    .innerJoin(workingOrders, eq(workingOrders.id, billReopenings.workingOrderId))
    .innerJoin(sales, eq(sales.workingOrderId, workingOrders.id))
    .where(and(eq(workingOrders.id, billId), isNull(billReopenings.closedAt)));
  if (bill === undefined) return;
  const receiptAt = bill.source === "business_day_close" ? bill.openedAt : null;
  if (await receivedOnEarlierDay(tx, receiptAt ?? bill.issuedAt, new Date()))
    throw new AppError("bill.reopened_away", { workingOrderId: billId });
}
