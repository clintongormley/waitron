import { releaseTableOrders } from "./guest-approval.js";
import {
  type Transaction,
  diningTables,
  parties,
  workingOrders,
  workingOrderLines,
  ticketItems,
  nowIso,
  partyTables,
  unpaidDepartures,
} from "@waitron/db";
import { AppError, addDecimal, compareDecimal } from "@waitron/shared";
import { inArray, eq, and, isNull, sql } from "drizzle-orm";
import type { AttendanceRecorder } from "./attendance-capture.js";
import { readPartyBillIds, requireBillEditors } from "./bill-editing.js";
import { refuseBillHoldingMoney, readHeld, fundsOf, readBillFigures } from "./bill-payment-rows.js";
import { closedBillMoney } from "./closed-bill-money.js";
import { assertBillHasNoUnsent } from "./bill-unsent.js";
import { VENUE_SERVICE } from "./modules.js";
import { type BillEditExpected, discardPartyDrafts } from "./order-drafts.js";
import { readPartyTables } from "./orders-list.js";
import {
  leaveTables,
  checkAndBumpParty,
  partyFamily,
  memberTables,
  type PartyBill,
} from "./parties.js";
import { refuseReopenedBills } from "./reopened-party-guard.js";
import { earliestTime, latestTime } from "./time-order.js";
import "./errors.js";

export async function carryGuestCall(
  tx: Transaction,
  held: string[],
  staying: string[],
): Promise<void> {
  const calls = await tx
    .select({ id: diningTables.id, call: diningTables.callingAt, reply: diningTables.onMyWayAt })
    .from(diningTables)
    .where(inArray(diningTables.id, [...held, ...staying]));
  const callingAt = earliestTime(calls.flatMap(({ call }) => call ?? [])) ?? null;
  const onMyWayAt =
    callingAt === null ? (latestTime(calls.flatMap(({ reply }) => reply ?? [])) ?? null) : null;
  if (callingAt === null && onMyWayAt === null) return;
  const kept = calls.filter(({ id }) => staying.includes(id));
  if (kept.some(({ call, reply }) => call === callingAt && reply === onMyWayAt)) return;
  const target =
    kept.find(({ call }) => call !== null) ?? kept.find(({ reply }) => reply !== null) ?? kept[0]!;
  await tx.update(diningTables).set({ callingAt, onMyWayAt }).where(eq(diningTables.id, target.id));
}

/**
 * The tables' parties have left them: their memberships end, and each table whose department has
 * Needs clearing on needs clearing from `at` until {@link markTableCleared}.
 */
export async function leaveForClearing(
  tx: Transaction,
  tableIds: readonly string[],
  at: string,
  keepCallsAfter?: string,
): Promise<void> {
  if (tableIds.length === 0) return;
  await releaseTableOrders(tx, tableIds);
  await leaveTables(tx, tableIds, at);
  await tx
    .update(diningTables)
    .set({ callingAt: null, onMyWayAt: null })
    .where(
      and(
        inArray(diningTables.id, [...tableIds]),
        keepCallsAfter
          ? sql`coalesce(${diningTables.callingAt}, ${diningTables.onMyWayAt}, '') <= ${keepCallsAfter}`
          : undefined,
      ),
    );
  const clearing = await VENUE_SERVICE.readTablesNeedingClearing(tx, tableIds);
  if (clearing.size === 0) return;
  await tx
    .update(diningTables)
    .set({ needsClearingSince: at })
    .where(inArray(diningTables.id, [...clearing]));
}

export async function finishTable(
  tx: Transaction,
  args: {
    partyId: string;
    expectedPartyRevision: number;
    operatorId: string | null;
    expectedEdits: BillEditExpected[];
    keepCallsAfter?: string;
  },
  attendance?: { recorder: AttendanceRecorder },
): Promise<{ state: "closed" }> {
  const { partyId } = args;
  await checkAndBumpParty(tx, partyId, args.expectedPartyRevision, "open");

  const bills = await readFamilyBills(tx, await partyFamily(tx, partyId));
  if (await familyOwesBeforeSettlement(tx, bills)) {
    throw new AppError("party.bill_outstanding", { partyId });
  }
  const empty = bills.filter((bill) => bill.status === "open").map((bill) => bill.id);
  const closed = await closeParty(
    tx,
    partyId,
    empty,
    args.operatorId,
    attendance,
    args.expectedEdits,
    { keepCallsAfter: args.keepCallsAfter },
  );
  await handOverFinishedBills(tx, partyId);
  return closed;
}

export async function handOverFinishedBills(
  tx: Transaction,
  partyId: string,
  kitchenBillIds?: readonly string[],
  handOverAt?: string,
): Promise<void> {
  const [party] = await tx
    .select({ closedAt: parties.closedAt })
    .from(parties)
    .where(eq(parties.id, partyId));
  const ids =
    kitchenBillIds ??
    (
      await tx
        .selectDistinct({ id: workingOrders.id })
        .from(workingOrders)
        .innerJoin(workingOrderLines, eq(workingOrderLines.workingOrderId, workingOrders.id))
        .innerJoin(ticketItems, eq(ticketItems.workingOrderLineId, workingOrderLines.id))
        .where(
          and(
            inArray(workingOrders.partyId, await partyFamily(tx, partyId)),
            eq(workingOrders.status, "settled"),
            isNull(workingOrders.collectedAt),
          ),
        )
    ).map((bill) => bill.id);
  await tx
    .update(workingOrders)
    .set({ collectedAt: handOverAt ?? party!.closedAt })
    .where(and(inArray(workingOrders.id, [...ids]), isNull(workingOrders.collectedAt)));
}

export async function requirePartyClosingEdits(
  tx: Transaction,
  partyId: string,
  operatorId: string | null,
  expectedEdits: BillEditExpected[],
): Promise<void> {
  const bills = await readPartyBillIds(tx, await partyFamily(tx, partyId));
  await requireBillEditors(tx, bills, operatorId, expectedEdits);
  for (const billId of bills) await assertBillHasNoUnsent(tx, billId);
}

export async function closeParty(
  tx: Transaction,
  partyId: string,
  emptyBillIds: readonly string[],
  operatorId: string | null,
  attendance: { recorder: AttendanceRecorder } | undefined,
  expectedEdits: BillEditExpected[],
  options: { keepCallsAfter?: string | undefined; dayCloseAt?: string } = {},
): Promise<{ state: "closed" }> {
  await refuseReopenedBills(tx, emptyBillIds);
  await requirePartyClosingEdits(tx, partyId, operatorId, expectedEdits);
  // An emptied bill can still hold a tip its refunded payment kept (design §2.3, §4.5).
  await refuseBillHoldingMoney(tx, emptyBillIds);
  if (emptyBillIds.length > 0) {
    await tx
      .update(workingOrders)
      .set({ status: "abandoned" })
      .where(inArray(workingOrders.id, [...emptyBillIds]));
  }

  const family = await partyFamily(tx, partyId);
  const bills = await tx
    .select({ id: workingOrders.id })
    .from(workingOrders)
    .where(inArray(workingOrders.partyId, family));
  await VENUE_SERVICE.withdrawPendingDepartmentTransfers(
    tx,
    bills.map((bill) => bill.id),
  );
  // With no operator, requirePartyClosingEdits refuses every bill that still has an editor.
  if (operatorId !== null) await discardPartyDrafts(tx, partyId, operatorId, attendance);

  // A bill split from a reopened bill can outlive the table's original close.
  if (options.dayCloseAt !== undefined) {
    const [party] = await tx
      .select({ state: parties.state })
      .from(parties)
      .where(eq(parties.id, partyId));
    if (party?.state === "closed") return { state: "closed" };
  }

  const at = options.dayCloseAt ?? nowIso();
  const tables = await memberTables(tx, partyId);
  await tx
    .update(parties)
    .set({
      state: "closed",
      closedAt: at,
      closedBy: operatorId,
      closedAtDayClose: options.dayCloseAt !== undefined,
    })
    .where(eq(parties.id, partyId));
  await leaveForClearing(tx, tables, at, options.keepCallsAfter);
  await closePartyTables(tx, partyId);
  return { state: "closed" };
}
/**
 * A closing party keeps the names of every table it ever held, in the order it joined them, and lets
 * go of its `party_tables` rows, so a table it held can later be removed.
 */
export async function closePartyTables(tx: Transaction, partyId: string): Promise<void> {
  const tableNames = (await readPartyTables(tx, [partyId])).get(partyId) ?? [];
  // A phone that scanned before seating still belongs to the first group after the scan.
  const tableJoins = await tx
    .select({
      tableId: partyTables.tableId,
      joinedAt: partyTables.joinedAt,
      joinNumber: partyTables.joinNumber,
    })
    .from(partyTables)
    .where(eq(partyTables.partyId, partyId));
  await tx.update(parties).set({ tableNames, tableJoins }).where(eq(parties.id, partyId));
  await tx.delete(partyTables).where(eq(partyTables.partyId, partyId));
}
/** Each bill of these parties with how many lines it holds. */
export async function readFamilyBills(
  tx: Transaction,
  family: readonly string[],
): Promise<{ id: string; status: PartyBill["status"]; lines: number; leftUnpaid: boolean }[]> {
  return tx
    .select({
      id: workingOrders.id,
      status: workingOrders.status,
      leftUnpaid: sql<boolean>`${unpaidDepartures.id} is not null`.mapWith(Boolean),
      lines: sql<number>`count(${workingOrderLines.id})`,
    })
    .from(workingOrders)
    .leftJoin(unpaidDepartures, eq(unpaidDepartures.workingOrderId, workingOrders.id))
    .leftJoin(workingOrderLines, eq(workingOrderLines.workingOrderId, workingOrders.id))
    .where(inArray(workingOrders.partyId, [...family]))
    .groupBy(workingOrders.id);
}
/** {@link readFamilyBills}; whether any of them still owes ({@link billOwes}), a settled bill not
 * left unpaid owing what a refund left it owing; and whether such a settled bill holds more than it
 * owes, which Finish table refuses as it refuses an open bill paid over. A settled bill's money is
 * read only when no other bill owes, and never for `paidInFull`, a bill just settled by its
 * payments. */
export async function readFamilyOwing(
  tx: Transaction,
  family: readonly string[],
  paidInFull?: string,
): Promise<{
  bills: Awaited<ReturnType<typeof readFamilyBills>>;
  owes: boolean;
  settledOverpaid: boolean;
}> {
  const bills = await readFamilyBills(tx, family);
  if (await familyOwesBeforeSettlement(tx, bills))
    return { bills, owes: true, settledOverpaid: false };
  const money = await closedBillMoney(
    tx,
    bills
      .filter((bill) => bill.status === "settled" && !bill.leftUnpaid && bill.id !== paidInFull)
      .map((bill) => bill.id),
  );
  const owed = [...money.values()].map((read) => read.owed);
  return {
    bills,
    owes: owed.some((cents) => cents > 0),
    settledOverpaid: owed.some((cents) => cents < 0),
  };
}

async function familyOwesBeforeSettlement(
  tx: Transaction,
  bills: Awaited<ReturnType<typeof readFamilyBills>>,
) {
  for (const bill of bills) {
    if (await owesBeforeSettlement(tx, bill.id, bill)) return true;
  }
  return false;
}

export async function owesBeforeSettlement(
  tx: Transaction,
  billId: string,
  bill: Omit<Parameters<typeof billOwes>[0], "settledOwing">,
) {
  if (!billOwes({ ...bill, settledOwing: false })) return false;
  if (bill.status !== "placed") return true;
  return !(await coveredWithCountedCards(tx, billId));
}

export async function coveredWithCountedCards(tx: Transaction, billId: string) {
  const { held, advances } = await readHeld(tx, [billId]);
  if (!held.some(({ row }) => row.state === "pending" && row.readerChoice === "count-paid"))
    return false;
  const { meal } = await readBillFigures(tx, billId, advances);
  const { received, reserved } = fundsOf(
    billId,
    meal,
    held.filter(({ row }) => row.state !== "pending" || row.readerChoice === "count-paid"),
  );
  return compareDecimal(addDecimal(received, reserved), meal) >= 0;
}

/** A bill that still blocks finishing service by what it owes; recorded debts are collected
 * separately, and a settled bill paid over is read by {@link readFamilyOwing}. `settledOwing` is
 * whether a settled bill still owes, as {@link readFamilyOwing} reads it. */
export function billOwes(bill: {
  status: PartyBill["status"];
  lines: number;
  leftUnpaid?: boolean;
  settledOwing: boolean;
}): boolean {
  return (
    !bill.leftUnpaid &&
    (bill.status === "placed" ||
      (bill.status === "open" && bill.lines > 0) ||
      (bill.status === "settled" && bill.settledOwing))
  );
}
/** The table is ready for the next party. Clearing a table that does not need it is not refused. */
export async function markTableCleared(tx: Transaction, tableId: string): Promise<void> {
  const cleared = await tx
    .update(diningTables)
    .set({ needsClearingSince: null })
    .where(eq(diningTables.id, tableId))
    .returning({ id: diningTables.id });
  if (cleared.length === 0) throw new AppError("table.not_found", { tableId });
}
