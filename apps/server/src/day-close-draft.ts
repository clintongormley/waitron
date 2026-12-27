import { and, asc, eq, sql } from "drizzle-orm";
import {
  orderDraftLines,
  orderDrafts,
  orderEvents,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { thousandthsToDecimal } from "@waitron/shared";
import { nameDraftDishes } from "./close-without-paying.js";
import type { TakenOffDish } from "./closed-by-box.js";
import { discardDrafts } from "./order-drafts.js";

/** Drops the bill's unsent basket, naming nobody, and answers its dishes, without a price. */
export async function discardDayCloseDraft(
  tx: Transaction,
  billId: string,
): Promise<TakenOffDish[]> {
  const [draft] = await tx
    .select({ id: orderDrafts.id, owner: orderDrafts.ownerId })
    .from(orderDrafts)
    .where(and(eq(orderDrafts.billId, billId), eq(orderDrafts.state, "open")));
  if (!draft) return [];
  const lines = await tx
    .select()
    .from(orderDraftLines)
    .where(eq(orderDraftLines.draftId, draft.id))
    .orderBy(asc(orderDraftLines.position));
  await discardDrafts(tx, [draft.id]);
  await tx
    .update(workingOrders)
    .set({ editorId: null, editorVersion: sql`${workingOrders.editorVersion} + 1` })
    .where(eq(workingOrders.id, billId));
  await tx.insert(orderEvents).values({
    kind: "draft.discarded",
    draftId: draft.id,
    fromPerson: draft.owner,
    toPerson: draft.owner,
    detail: { source: "business_day_close" },
  });
  const typed = lines.map((line) => ({ ...line, quantity: thousandthsToDecimal(line.quantity) }));
  return (await nameDraftDishes(tx, typed)).map((dish) => ({ ...dish, total: null }));
}
