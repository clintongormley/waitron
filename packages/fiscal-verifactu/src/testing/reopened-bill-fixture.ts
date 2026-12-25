import { eq } from "drizzle-orm";
import { billReopenings, workingOrders, type Database } from "@waitron/db";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import type { SeededNode } from "./seed.js";

/** A placed bill of the node, for a sale to name as its own. */
export async function placedBill(db: Database, node: SeededNode): Promise<string> {
  const bill = await seedWorkingOrder(db, {
    deviceId: null,
    nodeId: node.nodeId,
    status: "placed",
    openedAt: "2026-02-28T12:00:00.000Z",
  });
  return bill.id;
}

/** Reopens the bill as Reopen writes it, or with no `staffId` as the day close does: an open
 * reopening from `versionId`, the bill open. */
export async function reopenBill(
  db: Database,
  args: { billId: string; versionId: string; staffId: string | null },
): Promise<void> {
  await db.insert(billReopenings).values({
    workingOrderId: args.billId,
    reopenedAt: "2026-03-01T12:00:00.000Z",
    reopenedBy: args.staffId,
    reopenedByClose: args.staffId === null,
    statusBefore: "placed",
    reopenedVersionId: args.versionId,
  });
  await db.update(workingOrders).set({ status: "open" }).where(eq(workingOrders.id, args.billId));
}
