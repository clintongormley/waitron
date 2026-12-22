import { and, eq, sql } from "drizzle-orm";
import { orderDrafts, orderEvents, workingOrders, type Transaction } from "@waitron/db";
import { discardDrafts } from "./order-drafts.js";

export async function discardDayCloseDraft(tx: Transaction, billId: string) {
  const [draft] = await tx
    .select({ id: orderDrafts.id, owner: orderDrafts.ownerId })
    .from(orderDrafts)
    .where(and(eq(orderDrafts.billId, billId), eq(orderDrafts.state, "open")));
  if (!draft) return;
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
}
