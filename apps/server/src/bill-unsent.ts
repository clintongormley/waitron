import { and, eq, inArray } from "drizzle-orm";
import { orderDraftLines, orderDrafts, workingOrders } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { persons } from "@waitron/identity";
import { AppError, thousandthsToDecimal } from "@waitron/shared";
import "./errors.js";
import { sentUnpaidCounterOrder } from "./sent-order-open.js";
import { unsentDishLines } from "./working-order-kitchen-fire.js";

export async function readBillUnsent(tx: Transaction, billId: string) {
  const drafts = await tx
    .select({ id: orderDrafts.id, ownerId: orderDrafts.ownerId, name: persons.displayName })
    .from(orderDrafts)
    .leftJoin(persons, eq(persons.id, orderDrafts.ownerId))
    .where(and(eq(orderDrafts.billId, billId), eq(orderDrafts.state, "open")))
    .orderBy(orderDrafts.ownerId);
  if (drafts.length === 0) return [];
  const ids = drafts.map((draft) => draft.id);
  const fresh = await tx
    .select({ draftId: orderDraftLines.draftId, quantity: orderDraftLines.quantity })
    .from(orderDraftLines)
    .where(inArray(orderDraftLines.draftId, ids));
  const quantities = new Map<string, number>();
  for (const line of fresh)
    quantities.set(line.draftId, (quantities.get(line.draftId) ?? 0) + line.quantity);
  const owners = [];
  for (const draft of drafts) {
    const quantity = quantities.get(draft.id) ?? 0;
    if (quantity > 0)
      owners.push({
        personId: draft.ownerId,
        name: draft.name ?? "",
        quantity: thousandthsToDecimal(quantity),
      });
  }
  return owners.sort(
    (a, b) => a.name.localeCompare(b.name) || a.personId.localeCompare(b.personId),
  );
}

export async function billHasUnsent(
  tx: Transaction,
  billId: string,
  // Only reuse a row read for this bill in this transaction, before any intervening edits.
  current?: { status: string; partyId: string | null },
): Promise<boolean> {
  if ((await readBillUnsent(tx, billId)).length > 0) return true;
  const order =
    current ??
    (
      await tx
        .select({ status: workingOrders.status, partyId: workingOrders.partyId })
        .from(workingOrders)
        .where(eq(workingOrders.id, billId))
    )[0];
  return (
    order !== undefined &&
    (await sentUnpaidCounterOrder(tx, billId, order)) &&
    (await unsentDishLines(tx, billId)).length > 0
  );
}

export async function assertBillHasNoUnsent(tx: Transaction, billId: string): Promise<void> {
  if (await billHasUnsent(tx, billId)) throw new AppError("bill.unsent_dishes", { billId });
}
