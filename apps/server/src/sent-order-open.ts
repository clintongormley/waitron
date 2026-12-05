/**
 * The database permits status-only reopen updates, then allows anything an open order allows.
 * Keep the wrapped work and the return to `placed` in the same transaction. Catch a refusal
 * outside that transaction or a savepoint wrapping the call, so the order cannot stay open.
 */
import { and, eq, exists, or } from "drizzle-orm";
import {
  billDiscounts,
  sales,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { VENUE_SERVICE } from "./modules.js";
import { paysAfterSending } from "./working-order-context.js";

/** A Counter order (no party) sent to the kitchen, in a zone that takes payment after sending. */
export async function sentUnpaidCounterOrder(
  tx: Transaction,
  id: string,
  order: { status: string; partyId: string | null },
): Promise<boolean> {
  if (order.status !== "placed" || order.partyId !== null) return false;
  const context = await VENUE_SERVICE.findOrderContext(tx, id);
  return paysAfterSending(context?.serviceMode);
}

/** {@link sentUnpaidCounterOrder} whose receipt is not issued. */
export async function sentCounterOrderWithoutReceipt(
  tx: Transaction,
  orderId: string,
  order: { status: string; partyId: string | null },
): Promise<boolean> {
  return (await sentUnpaidCounterOrder(tx, orderId, order)) && !(await hasInvoice(tx, orderId));
}

export async function hasInvoice(tx: Transaction, workingOrderId: string): Promise<boolean> {
  const [invoice] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.workingOrderId, workingOrderId))
    .limit(1);
  return invoice !== undefined;
}

/**
 * Runs `write` with a sent Counter order with no receipt ({@link sentCounterOrderWithoutReceipt})
 * back at `open`, and sets it `placed` again if `write` left it open; any other bill, `write` alone.
 * `sent` is that answer when the caller read it earlier in this transaction.
 */
export async function withSentOrderOpen<T>(
  tx: Transaction,
  orderId: string,
  write: () => Promise<T>,
  sent?: boolean,
): Promise<T> {
  if (!(sent ?? (await readSent(tx, orderId)))) return write();
  await tx.update(workingOrders).set({ status: "open" }).where(eq(workingOrders.id, orderId));
  const result = await write();
  await tx
    .update(workingOrders)
    .set({ status: "placed" })
    .where(and(eq(workingOrders.id, orderId), eq(workingOrders.status, "open")));
  return result;
}

/**
 * Runs `write` with a placed order no sale names that holds a discount, on the bill or on one of
 * its lines, back at `open`, and sets it `placed` again if `write` left it open; any other order
 * (an open one included), `write` alone. The held row must still exist when this is called: it is
 * what the database checks.
 */
export async function withPlacedOrderOpenForDiscounts<T>(
  tx: Transaction,
  orderId: string,
  write: () => Promise<T>,
): Promise<T> {
  if (!(await placedHoldingDiscounts(tx, orderId))) return write();
  await tx.update(workingOrders).set({ status: "open" }).where(eq(workingOrders.id, orderId));
  const result = await write();
  await tx
    .update(workingOrders)
    .set({ status: "placed" })
    .where(and(eq(workingOrders.id, orderId), eq(workingOrders.status, "open")));
  return result;
}

async function placedHoldingDiscounts(tx: Transaction, orderId: string): Promise<boolean> {
  const [order] = await tx
    .select({ id: workingOrders.id })
    .from(workingOrders)
    .where(
      and(
        eq(workingOrders.id, orderId),
        eq(workingOrders.status, "placed"),
        or(
          exists(
            tx
              .select({ id: billDiscounts.id })
              .from(billDiscounts)
              .where(eq(billDiscounts.workingOrderId, orderId)),
          ),
          exists(
            tx
              .select({ id: billDiscounts.id })
              .from(billDiscounts)
              .innerJoin(workingOrderLines, eq(workingOrderLines.id, billDiscounts.lineId))
              .where(eq(workingOrderLines.workingOrderId, orderId)),
          ),
        ),
      ),
    );
  return order !== undefined && !(await hasInvoice(tx, orderId));
}

async function readSent(tx: Transaction, orderId: string): Promise<boolean> {
  const [order] = await tx
    .select({ status: workingOrders.status, partyId: workingOrders.partyId })
    .from(workingOrders)
    .where(eq(workingOrders.id, orderId));
  return order !== undefined && (await sentCounterOrderWithoutReceipt(tx, orderId, order));
}
