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
import { assertQuantityPrecision, MAX_UNIT_PRECISION } from "@waitron/menu";
import { AppError, compareDecimal, decimal } from "@waitron/shared";
import { namedPicks } from "./modifier-selection.js";
import { extraQuantityFor } from "./order-line-quantities.js";
import { guardParty, partyFamily, requireOpenParty, type PartyCommand } from "./parties.js";
import type { TradingContext } from "./trading-context.js";
import { receivedOnEarlierDay } from "./trading-day.js";
import type { EditableParent } from "./working-order-edit-state.js";
import type { LineEditPlan } from "./working-order-line-edit-plan.js";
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

/** Whether the bill is reopened and its own receipt is from before the current trading day; one the
 * day close issued is taken as from the day the bill was opened, whichever day the reports use. */
async function isReopenedFromEarlierDay(tx: Transaction, billId: string): Promise<boolean> {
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
  if (bill === undefined) return false;
  const receiptAt = bill.source === "business_day_close" ? bill.openedAt : null;
  return receivedOnEarlierDay(tx, receiptAt ?? bill.issuedAt, new Date());
}

/** Refuses, as `bill.reopened_away`, sending or adding a dish on a bill {@link isReopenedFromEarlierDay}
 * finds, or one not reopened whose opening, by its trusted time, or an online order's wanted time, was
 * on an earlier day; the second only once the box's time is confirmed, so orders reach the kitchen. */
export async function refuseEarlierDaysDish(tx: Transaction, cfg: TradingContext, billId: string) {
  const bill = tx.get<{ day: string | null }>(sql`
    select coalesce(wanted_at, trusted_opened_at) as day from working_orders
      left join collection_schedule on order_id = working_orders.id
      where working_orders.id = ${billId} and not ${reopenedColumn}`);
  const day = cfg.clockUnconfirmed?.() === true ? null : bill?.day;
  const earlier = day
    ? receivedOnEarlierDay(tx, day, new Date())
    : isReopenedFromEarlierDay(tx, billId);
  if (await earlier) throw new AppError("bill.reopened_away", { workingOrderId: billId });
}

/** Refuses, as `bill.reopened_away`, an edit that adds a dish, or more of a dish or of its extras, on
 * a bill {@link isReopenedFromEarlierDay} finds. Nothing of the edit is checked on any other bill. */
export async function refuseAddedFood(
  tx: Transaction,
  billId: string,
  plan: Pick<LineEditPlan, "edits" | "fresh" | "removed" | "swaps">,
): Promise<void> {
  if ((await isReopenedFromEarlierDay(tx, billId)) && addsFood(plan))
    throw new AppError("bill.reopened_away", { workingOrderId: billId });
}

function addsFood({ edits, fresh, removed, swaps }: Parameters<typeof refuseAddedFood>[2]) {
  return (
    edits.some(({ parent, intent }) => asksMore(parent, intent.quantity, intent.extras?.set)) ||
    fresh.some((line, index) => {
      const swap = swaps?.find(({ freshIndex }) => freshIndex === index);
      const replaced = removed.find(({ id }) => id === swap?.fromId);
      return (
        replaced === undefined ||
        asksMore(replaced, line.quantity, "extras" in line ? line.extras : undefined)
      );
    })
  );
}

/** Whether `quantity` of the dish, each with `extras`, is more of the dish or of any extra than is
 * stored. */
function asksMore(dish: EditableParent, quantity: string, extras: unknown): boolean {
  const asked = decimal(assertQuantityPrecision(quantity, MAX_UNIT_PRECISION, { positive: true }));
  return (
    compareDecimal(asked, dish.quantity) > 0 ||
    namedPicks(extras).some((pick) => {
      const held = dish.children.find(
        (child) => child.extraListId === pick.listId && child.productId === pick.productId,
      );
      return (
        held === undefined ||
        compareDecimal(extraQuantityFor(pick.quantity, asked, held.priceQuantity), held.quantity) >
          0
      );
    })
  );
}
