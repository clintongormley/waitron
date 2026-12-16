import { refuseCancelledBill } from "./cancelled-bill.js";
import { draftLineMergeKey } from "@waitron/shared";
import { newId, orderDrafts, type Transaction } from "@waitron/db";
import { invalid } from "./bill-allocation.js";
import { acquireBillEditor, requireBillEditors } from "./bill-editing.js";
import type { BillEditExpected, DraftLine } from "./order-drafts.js";
import { requireBillOfParty } from "./parties.js";
import { readSplitOrderLabel } from "./receipt-order.js";
import type { OriginConfig } from "./trading-context.js";
import { refusePaymentInFlight } from "./working-order-edit-state.js";
import { createOpenOrder } from "./working-order-open.js";

export async function splitTarget(
  tx: Transaction,
  cfg: OriginConfig,
  partyId: string,
  billId: string,
  operatorId: string,
  destination?: BillEditExpected,
) {
  const newBillId = destination?.billId ?? newId();
  if (destination) {
    if (newBillId === billId) throw invalid("destinationEdit.billId");
    await requireBillOfParty(tx, partyId, newBillId);
    await refuseCancelledBill(tx, newBillId);
    await refusePaymentInFlight(tx, [newBillId]);
    await requireBillEditors(tx, [newBillId], operatorId, [destination]);
  } else {
    await createOpenOrder(tx, cfg, newBillId, [], await readSplitOrderLabel(tx, billId), {
      partyId,
      existingService: true,
      copyServiceContextFrom: billId,
    });
  }
  const edit = await acquireBillEditor(
    tx,
    newBillId,
    operatorId,
    destination ?? {
      billId: newBillId,
      editorVersion: 0,
      draftId: null,
      draftRevision: null,
    },
  );
  const id = edit.draftId ?? newId();
  if (edit.draftId === null)
    await tx.insert(orderDrafts).values({ id, partyId, billId: newBillId, ownerId: operatorId });
  return { billId: newBillId, id, revision: edit.draftRevision };
}

export function absorbLines(
  stored: readonly { draftId: string; line: DraftLine }[],
  into: string,
  chosen?: string[],
): DraftLine[] {
  const receiving = stored.filter((row) => row.draftId === into).map((row) => row.line);
  const offset = receiving.reduce((maximum, line) => Math.max(maximum, line.slot), 0);
  const keys = new Set(receiving.map(draftLineMergeKey));
  const selected = chosen && new Set(chosen);
  for (const { draftId, line } of stored) {
    if (draftId === into || (selected && !selected.has(line.id))) continue;
    const moved = line.slot > 0 ? { ...line, slot: line.slot + offset } : line;
    const key = draftLineMergeKey(moved);
    // A later save must keep a chosen portion's own id and time.
    receiving.push(selected && key !== null && keys.has(key) ? { ...moved, noMerge: true } : moved);
  }
  return receiving;
}
