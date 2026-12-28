import { readBillEditState } from "./bill-editing.js";
import { readLineCancellations } from "./line-service-state.js";
import { memberTables, partyFamily, partyOfOrder } from "./parties.js";
import { finishTable, readFamilyOwing } from "./party-close.js";
import { survivingParty } from "./party-revision.js";
import {
  guestTableOrders,
  parties,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { clearBillRequestIfPaid } from "./bill-request.js";
import { VENUE_SERVICE } from "./modules.js";
import { recordTableSettlement } from "./till-sale.js";
import type { TillSaleDeps } from "./working-order-context.js";

export async function abandonBill(tx: Transaction, billId: string): Promise<void> {
  await tx.update(workingOrders).set({ status: "abandoned" }).where(eq(workingOrders.id, billId));
  await VENUE_SERVICE.withdrawPendingDepartmentTransfers(tx, [billId]);
}

export async function settleEmptyBill(
  tx: Transaction,
  workingOrderId: string,
  settledAt: string,
  paid: boolean,
  log: TillSaleDeps["log"],
): Promise<void> {
  await tx
    .update(workingOrders)
    .set({ status: "settled", unplaced: false, settledAt: settledAt })
    .where(eq(workingOrders.id, workingOrderId));
  await recordTableSettlement(tx, workingOrderId);
  await VENUE_SERVICE.withdrawPendingDepartmentTransfers(tx, [workingOrderId]);
  await clearBillRequestIfPaid(tx, workingOrderId, log, {
    at: settledAt,
    paid,
    paidInFull: true,
  });
}

export async function finishEmptyTable(
  tx: Transaction,
  billId: string,
  operatorId: string | undefined,
) {
  const original = await partyOfOrder(tx, billId);
  if (original === null) return;
  const partyId = await survivingParty(tx, original);
  const [party] = await tx
    .select({ revision: parties.revision })
    .from(parties)
    .where(and(eq(parties.id, partyId), eq(parties.state, "open")));
  if (!party) return;
  const { bills, owes, settledOverpaid } = await readFamilyOwing(
    tx,
    await partyFamily(tx, partyId),
    billId,
  );
  if (
    owes ||
    settledOverpaid ||
    bills.some((b) => b.status !== "settled" && b.status !== "abandoned")
  )
    return;
  // Cancelled portions can stay on the bill. A free or already served dish still counts.
  const lines = await tx
    .select({ id: workingOrderLines.id, quantity: workingOrderLines.quantity })
    .from(workingOrderLines)
    .where(
      and(
        inArray(
          workingOrderLines.workingOrderId,
          bills.filter((b) => b.status === "settled").map((b) => b.id),
        ),
        isNull(workingOrderLines.parentLineId),
      ),
    );
  const cancelled = await readLineCancellations(
    tx,
    lines.map((line) => line.id),
  );
  if (lines.some((line) => line.quantity > (cancelled.get(line.id) ?? 0))) return;
  // Finishing ends pending phone orders. Staff have not decided those by cancelling a dish.
  const [waiting] = await tx
    .select({ id: guestTableOrders.submissionId })
    .from(guestTableOrders)
    .where(
      and(
        inArray(guestTableOrders.tableId, await memberTables(tx, partyId)),
        isNotNull(guestTableOrders.pending),
        isNull(guestTableOrders.acceptedBillId),
      ),
    )
    .limit(1);
  if (waiting) return;
  const expectedEdits = [];
  for (const bill of bills) {
    const edit = await readBillEditState(tx, bill.id);
    if (edit.editorId !== null || edit.draftId !== null) return;
    expectedEdits.push(edit);
  }
  await finishTable(tx, {
    partyId,
    expectedPartyRevision: party.revision,
    operatorId: operatorId ?? null,
    expectedEdits,
  });
}
