import { refuseCancelledBill } from "./cancelled-bill.js";
import { storedOrderDining } from "./order-dining.js";
import { AppError, draftLineMergeKey } from "@waitron/shared";
import { eq, inArray } from "drizzle-orm";
import { orderGroups, orderDraftLines, newId, orderDrafts, type Transaction } from "@waitron/db";
import { invalid } from "./bill-allocation.js";
import { acquireBillEditor, requireBillEditors } from "./bill-editing.js";
import type { OtherPartyRead } from "./move-bill.js";
import type { PartyCommandArgs } from "./order-group-records.js";
import type { BillDraftSnapshot, BillEditExpected, DraftLine } from "./order-drafts.js";
import { requireBillOfParty } from "./parties.js";
import { readSplitOrderLabel } from "./receipt-order.js";
import type { OriginConfig } from "./trading-context.js";
import { refusePaymentInFlight } from "./working-order-edit-state.js";
import { createOpenOrder } from "./working-order-open.js";

export interface SplitDraftResult {
  billId: string;
  revision: number;
  source: BillDraftSnapshot;
  destination: BillDraftSnapshot;
}

export type SplitDraftInput = PartyCommandArgs & {
  expectedEdit: BillEditExpected;
  destinationEdit?: BillEditExpected;
  table?: OtherPartyRead & {
    tableId: string;
    expectedEdits: BillEditExpected[];
  };
  lineIds: unknown;
};
export type CompleteSplit = (
  billId: string,
  newBillId: string,
) => Promise<{ destinationPartyId: string }>;

export async function splitTarget(
  tx: Transaction,
  cfg: OriginConfig,
  partyId: string,
  billId: string,
  { operatorId, destinationEdit: destination }: SplitDraftInput,
  selected: readonly DraftLine[],
) {
  const newBillId = destination?.billId ?? newId();
  if (destination) {
    if (newBillId === billId) throw invalid("destinationEdit.billId");
    await requireBillOfParty(tx, partyId, newBillId);
    await refuseCancelledBill(tx, newBillId);
    await refusePaymentInFlight(tx, [newBillId]);
    await requireBillEditors(tx, [newBillId], operatorId, [destination]);
    if (
      selected.some((line) => line.custom) &&
      (await storedOrderDining(tx, billId)) !== (await storedOrderDining(tx, newBillId))
    )
      throw new AppError("order.dining_differs", { fromOrderId: billId, toOrderId: newBillId });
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

// Group transfer has already redirected links to courses that travelled with the bill.
// A join left behind needs a new held slot, since an unlinked slot zero sends immediately.
export async function keepDraftPlaces(tx: Transaction, draftId: string, partyId: string) {
  const lines = await tx
    .select({
      id: orderDraftLines.id,
      slot: orderDraftLines.slot,
      join: orderDraftLines.joinGroupId,
      before: orderDraftLines.beforeGroupId,
      after: orderDraftLines.afterGroupId,
    })
    .from(orderDraftLines)
    .where(eq(orderDraftLines.draftId, draftId))
    .orderBy(orderDraftLines.position);
  const link = (line: (typeof lines)[number]) => line.join ?? line.before ?? line.after;
  const ids = lines.flatMap((line) => link(line) ?? []);
  if (!ids.length) return;
  const groups = await tx
    .select({ id: orderGroups.id, partyId: orderGroups.partyId, position: orderGroups.position })
    .from(orderGroups)
    .where(inArray(orderGroups.id, ids));
  const byId = new Map(groups.map((group) => [group.id, group]));
  // Match heldOrder on the till: before, joined, after, then unanchored slots.
  const rank = (line: (typeof lines)[number]) => {
    const group = byId.get(link(line) ?? "");
    return group ? group.position * 3 + (line.before ? -1 : line.after ? 1 : 0) : Infinity;
  };
  if (!ids.some((id) => byId.get(id)?.partyId !== partyId)) return;
  const slots = new Map<string | number, number>();
  let last = 0;
  for (const line of lines) {
    const id = link(line);
    if (id && byId.get(id)?.partyId === partyId) last = Math.max(last, line.slot);
  }
  for (const line of lines.sort((a, b) => rank(a) - rank(b) || a.slot - b.slot)) {
    const id = link(line);
    if (id && byId.get(id)?.partyId === partyId) continue;
    if (!id && line.slot === 0) continue;
    const key = line.join ?? line.slot;
    if (!slots.has(key)) slots.set(key, ++last);
    const slot = slots.get(key)!;
    if (!id && slot === line.slot) continue;
    await tx
      .update(orderDraftLines)
      .set({
        joinGroupId: null,
        beforeGroupId: null,
        afterGroupId: null,
        slot,
      })
      .where(eq(orderDraftLines.id, line.id));
  }
}
