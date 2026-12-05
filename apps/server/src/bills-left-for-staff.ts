import { and, eq, inArray } from "drizzle-orm";
import { workingOrders, type Transaction } from "@waitron/db";
import { billFingerprints } from "./copied-bill-fingerprint.js";

/** Marks every open and placed bill `before_restore`: the copy these bills came from may be behind
 * the box that served them. A bill marked for the first time keeps the fingerprint of what it holds
 * now. */
export async function leaveOpenBillsForStaffTx(tx: Transaction): Promise<void> {
  const bills = await tx
    .select({ id: workingOrders.id, fingerprint: workingOrders.copiedFingerprint })
    .from(workingOrders)
    .where(
      and(
        inArray(workingOrders.status, ["open", "placed"]),
        eq(workingOrders.beforeRestore, false),
      ),
    );
  const fingerprints = await billFingerprints(
    tx,
    bills.filter(({ fingerprint }) => fingerprint === null).map(({ id }) => id),
  );
  for (const { id, fingerprint } of bills)
    await tx
      .update(workingOrders)
      .set({ beforeRestore: true, copiedFingerprint: fingerprint ?? fingerprints.get(id)! })
      .where(eq(workingOrders.id, id));
}
