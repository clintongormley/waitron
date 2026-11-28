import { inArray } from "drizzle-orm";
import { workingOrders, type Transaction } from "@waitron/db";

/** Marks every open and placed bill `before_restore`, which the close of day passes over: the copy
 * these bills came from may be behind the box that served them, so staff close each one. */
export async function leaveOpenBillsForStaffTx(tx: Transaction): Promise<void> {
  await tx
    .update(workingOrders)
    .set({ beforeRestore: true })
    .where(inArray(workingOrders.status, ["open", "placed"]));
}
