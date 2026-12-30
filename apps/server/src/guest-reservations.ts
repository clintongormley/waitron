import { centsToDecimal, decimal, decimalToCents } from "@waitron/shared";
import { bodyId, object } from "./menu-request-fields.js";
import { bumpPartyRevision, survivingParty } from "./party-revision.js";
import {
  workingOrders,
  workingOrderLines,
  orderDrafts,
  billPayments,
  refunds,
  guestTableOrders,
  type Transaction,
} from "@waitron/db";
import {
  desc,
  gt,
  exists,
  not,
  ne,
  isNull,
  notExists,
  sql,
  inArray,
  and,
  eq,
  or,
  isNotNull,
} from "drizzle-orm";

// Staff keep the order link for the phone’s payment result, without holding the bill for checkout.
export const guestControlsPayment = sql`${guestTableOrders.reason} is not 'staff'`;

export function awaitingReview() {
  const { pending } = guestTableOrders;
  return and(isNotNull(pending), sql`${pending} ->> '$.approved' is null`);
}

function bookingPaid(tx: Transaction) {
  return exists(
    tx
      .select({ id: billPayments.id })
      .from(billPayments)
      .where(
        and(
          eq(billPayments.workingOrderId, workingOrders.id),
          eq(billPayments.method, "booking_advance"),
          eq(billPayments.state, "received"),
        ),
      ),
  );
}

export async function releaseGuestReservations(
  tx: Transaction,
  cause:
    | "restore"
    | "emergency_switch"
    | { cancelledBill: string; staffBillEmpty: () => Promise<boolean> },
) {
  const cancelledBill = typeof cause === "string" ? undefined : cause.cancelledBill;
  const { pending, acceptedBillId } = guestTableOrders;
  const due = await tx
    .select()
    .from(guestTableOrders)
    .where(
      and(
        sql`${pending} ->> '$.approved' = 1`,
        cancelledBill ? eq(acceptedBillId, cancelledBill) : undefined,
      ),
    );
  for (const row of due) {
    const staff = row.reason === "staff";
    if (staff && (typeof cause === "string" || !(await cause.staffBillEmpty()))) continue;
    if (row.acceptedBillId) {
      const bill = workingOrders;
      if (cancelledBill && !staff) {
        const seat = await tx
          .select({ partyId: bill.partyId })
          .from(bill)
          .where(
            and(
              eq(bill.id, cancelledBill),
              eq(bill.status, "open"),
              eq(bill.beforeRestore, false),
              bookingPaid(tx),
            ),
          )
          .get();
        if (seat) {
          const { portions } = row.pending as typeof row.pending & { portions: string[][] };
          // Restore also releases reservations, but its standalone tools ship without the email theme.
          const { deleteDishes } = await import("./working-order-removal.js");
          const { regroupBills } = await import("./set-menu-regroup.js");
          await deleteDishes(
            tx,
            cancelledBill,
            portions.flat().map((id) => ({ id, started: false })),
            undefined,
          );
          await regroupBills(tx, [cancelledBill]);
          if (seat.partyId) await bumpPartyRevision(tx, seat.partyId);
          await tx
            .update(guestTableOrders)
            .set({ acceptedBillId: null })
            .where(eq(guestTableOrders.submissionId, row.submissionId));
          continue;
        }
      }
      const ended = await tx
        .update(bill)
        .set({ status: "abandoned" })
        .where(
          and(
            eq(bill.id, row.acceptedBillId),
            eq(bill.status, "open"),
            or(
              eq(bill.beforeRestore, false),
              cancelledBill ? isNotNull(bill.copiedFingerprint) : undefined,
            ),
            notExists(
              tx
                .select()
                .from(billPayments)
                .where(
                  and(
                    eq(billPayments.workingOrderId, bill.id),
                    or(
                      isNull(billPayments.phoneId),
                      cause === "restore"
                        ? eq(billPayments.state, "received")
                        : inArray(billPayments.state, ["received", "pending"]),
                    ),
                  ),
                ),
            ),
          ),
        )
        .returning({ partyId: bill.partyId, copied: bill.beforeRestore })
        .get();
      if (!ended) continue;
      if (ended.partyId) await bumpPartyRevision(tx, ended.partyId);
      await tx
        .update(guestTableOrders)
        .set({ acceptedBillId: null })
        .where(eq(guestTableOrders.submissionId, row.submissionId));
      if (cancelledBill && !ended.copied && !staff) continue;
    }
    await tx
      .update(guestTableOrders)
      .set({ pending: null, reason: "withdrawn" })
      .where(eq(guestTableOrders.submissionId, row.submissionId));
    await abandonUnusedSeat(tx, row.pending);
  }
}

export async function abandonUnusedSeat(
  tx: Transaction,
  pending: typeof guestTableOrders.$inferSelect.pending,
) {
  if (!pending?.partyId || pending.visit.partyId) return;
  const partyId = await survivingParty(tx, pending.partyId);
  const bill = workingOrders;
  const abandoned = await tx
    .update(bill)
    .set({ status: "abandoned" })
    .where(and(eq(bill.source, "customer"), unusedSeat(tx, partyId, pending)))
    .returning({ id: bill.id })
    .get();
  if (abandoned) await bumpPartyRevision(tx, partyId);
}

function unusedSeat(
  tx: Transaction,
  partyId: string,
  pending: NonNullable<typeof guestTableOrders.$inferSelect.pending>,
) {
  return and(
    roundSeatCriteria(tx, partyId, pending),
    notExists(
      tx.select().from(billPayments).where(eq(billPayments.workingOrderId, workingOrders.id)),
    ),
  );
}

function roundSeatCriteria(
  tx: Transaction,
  partyId: string,
  pending?: NonNullable<typeof guestTableOrders.$inferSelect.pending>,
) {
  // Joining renumbers the scanned party’s empty bill.
  const selected =
    pending &&
    partyId !== pending.partyId &&
    object(object(pending.body.table, "table").bill, "table.bill");
  const joinedBill =
    selected && "billId" in selected ? bodyId(selected.billId, "billId") : undefined;

  const fullyReturned = exists(
    tx
      .select({ id: refunds.billPaymentId })
      .from(refunds)
      .where(and(eq(refunds.billPaymentId, billPayments.id), eq(refunds.state, "completed")))
      .groupBy(refunds.billPaymentId)
      .having(
        sql`sum(${refunds.appliedAmount}) = ${billPayments.applied} and sum(${refunds.tipAmount}) = ${billPayments.tip}`,
      ),
  );
  const bill = workingOrders;
  return and(
    eq(bill.partyId, partyId),
    joinedBill ? eq(bill.id, joinedBill) : or(eq(bill.billNumber, 1), bookingPaid(tx)),
    or(isNull(bill.billName), bookingPaid(tx)),
    notExists(
      tx
        .select()
        .from(guestTableOrders)
        .where(
          and(
            awaitingReview(),
            sql`${guestTableOrders.pending} ->> '$.body.table.bill.billId' = ${bill.id}`,
          ),
        ),
    ),
    eq(bill.status, "open"),
    or(bookingPaid(tx), roundReady(tx)),
    notExists(
      tx
        .select()
        .from(billPayments)
        .where(
          and(
            eq(billPayments.workingOrderId, bill.id),
            or(ne(billPayments.method, "booking_advance"), ne(billPayments.state, "received")),
            or(
              not(
                or(
                  eq(billPayments.state, "failed"),
                  and(
                    eq(billPayments.state, "received"),
                    or(
                      and(
                        isNotNull(billPayments.phoneId),
                        gt(billPayments.applied, 0),
                        eq(billPayments.held, 0),
                      ),
                      and(isNull(billPayments.phoneId), fullyReturned),
                    ),
                  ),
                )!,
              ),
              not(bookingPaid(tx)),
            ),
          ),
        ),
    ),
  );
}

export async function roundSeat(
  tx: Transaction,
  partyId: string,
  pending?: NonNullable<typeof guestTableOrders.$inferSelect.pending>,
) {
  const seats = await tx
    .select({ id: workingOrders.id, prepaid: bookingPaid(tx), ready: roundReady(tx) })
    .from(workingOrders)
    .where(roundSeatCriteria(tx, partyId, pending))
    .orderBy(desc(bookingPaid(tx)), workingOrders.billNumber);
  for (const { id, prepaid, ready } of seats) {
    if (!prepaid) return { id, credit: 0 };
    const { readBillBalance } = await import("./bill-balance.js");
    const { outstanding, total } = await readBillBalance(tx, id, { now: null });
    const credit = -decimalToCents(outstanding);
    if (!ready) {
      if (credit > 0) {
        const { refuse } = await import("./collection-send.js");
        refuse(409, "bill.payment_in_progress", {});
      }
      continue;
    }
    if (credit > 0 || !decimalToCents(total)) return { id, credit };
  }
}

export async function prepaidRound(
  tx: Transaction,
  partyId: string | null | undefined,
  total: string,
  pending?: NonNullable<typeof guestTableOrders.$inferSelect.pending>,
) {
  if (!partyId) return;
  const seat = await roundSeat(tx, partyId, pending);
  if (!seat?.credit) return;
  return {
    billId: seat.id,
    paid: centsToDecimal(seat.credit),
    owed: centsToDecimal(Math.max(0, decimalToCents(decimal(total)) - seat.credit)),
  };
}

function roundReady(tx: Transaction) {
  const bill = workingOrders;
  return and(
    notExists(
      tx
        .select()
        .from(workingOrderLines)
        .where(
          and(
            eq(workingOrderLines.workingOrderId, bill.id),
            or(isNull(workingOrderLines.sentAt), not(bookingPaid(tx))),
          ),
        ),
    ),
    notExists(
      tx
        .select()
        .from(orderDrafts)
        .where(and(eq(orderDrafts.billId, bill.id), eq(orderDrafts.state, "open"))),
    ),
  )!;
}
