import { readBillBalance } from "./bill-balance.js";
import { decimal, decimalToCents } from "@waitron/shared";
import { bodyId, object } from "./menu-request-fields.js";
import { bumpPartyRevision, survivingParty } from "./party-revision.js";
import {
  workingOrders,
  workingOrderLines,
  orderDrafts,
  billPayments,
  guestTableOrders,
  type Transaction,
} from "@waitron/db";
import { ne, isNull, notExists, sql, inArray, and, eq, or, isNotNull } from "drizzle-orm";

// Staff keep the order link for the phone’s payment result, without holding the bill for checkout.
export const guestControlsPayment = sql`${guestTableOrders.reason} is not 'staff'`;

export function awaitingReview() {
  const { pending } = guestTableOrders;
  return and(isNotNull(pending), sql`${pending} ->> '$.approved' is null`);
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
    firstRoundSeat(tx, partyId, pending),
    notExists(
      tx.select().from(billPayments).where(eq(billPayments.workingOrderId, workingOrders.id)),
    ),
  );
}

export function firstRoundSeat(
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

  const bill = workingOrders;
  return and(
    eq(bill.partyId, partyId),
    joinedBill ? eq(bill.id, joinedBill) : eq(bill.billNumber, 1),
    isNull(bill.billName),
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
    notExists(
      tx.select().from(workingOrderLines).where(eq(workingOrderLines.workingOrderId, bill.id)),
    ),
    notExists(
      tx
        .select()
        .from(orderDrafts)
        .where(and(eq(orderDrafts.billId, bill.id), eq(orderDrafts.state, "open"))),
    ),
    notExists(
      tx
        .select()
        .from(billPayments)
        .where(
          and(
            eq(billPayments.workingOrderId, bill.id),
            or(ne(billPayments.method, "booking_advance"), ne(billPayments.state, "received")),
          ),
        ),
    ),
  );
}

export async function prepaidRound(
  tx: Transaction,
  partyId: string | null | undefined,
  total: string,
  pending?: NonNullable<typeof guestTableOrders.$inferSelect.pending>,
) {
  if (!partyId) return;
  const seat = await tx
    .select({ id: workingOrders.id })
    .from(workingOrders)
    .innerJoin(billPayments, eq(billPayments.workingOrderId, workingOrders.id))
    .where(firstRoundSeat(tx, partyId, pending))
    .get();
  if (!seat) return;
  const { outstanding, received } = await readBillBalance(tx, seat.id, {
    total: decimal(total),
    now: null,
  });
  return {
    billId: seat.id,
    paid: received,
    owed: decimalToCents(outstanding) > 0 ? outstanding : "0.00",
  };
}
