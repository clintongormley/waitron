import { releaseGuestReservations } from "./guest-reservations.js";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { serviceCommands, workingOrders, type Transaction } from "@waitron/db";
import { billFingerprints } from "./copied-bill-fingerprint.js";
import { GUEST_SPLIT } from "./guest-split-kinds.js";

/**
 * Marks every open and placed bill `before_restore`: the copy these bills came from may be behind
 * the box that served them. An emergency switch also stores, on each bill it marks that holds no
 * fingerprint yet, the fingerprint of what it holds now; a restore stores none, so a bill only
 * restores have marked never closes by itself; one an emergency switch marked earlier keeps that
 * switch's fingerprint. A bill it marks loses the split its guests started.
 */
export async function leaveOpenBillsForStaffTx(
  tx: Transaction,
  marking: "restore" | "emergency_switch",
): Promise<void> {
  await releaseGuestReservations(tx, marking);
  const unmarked = and(
    inArray(workingOrders.status, ["open", "placed"]),
    eq(workingOrders.beforeRestore, false),
  );
  // Deleted, not hidden: once staff answer that service goes on, the mark is gone.
  await tx
    .delete(serviceCommands)
    .where(
      and(
        eq(serviceCommands.scopeKind, "bill"),
        eq(serviceCommands.kind, GUEST_SPLIT),
        inArray(
          serviceCommands.scopeId,
          tx.select({ id: workingOrders.id }).from(workingOrders).where(unmarked),
        ),
      ),
    );
  if (marking === "restore") {
    await tx.update(workingOrders).set({ beforeRestore: true }).where(unmarked);
    return;
  }
  const bills = await tx
    .select({ id: workingOrders.id })
    .from(workingOrders)
    .where(and(unmarked, isNull(workingOrders.copiedFingerprint)));
  const fingerprints = JSON.stringify(
    Object.fromEntries(
      await billFingerprints(
        tx,
        bills.map(({ id }) => id),
      ),
    ),
  );
  // `working_orders.id` is spelled out: json_each has an `id` column of its own.
  await tx
    .update(workingOrders)
    .set({
      beforeRestore: true,
      copiedFingerprint: sql`coalesce(copied_fingerprint,
        (select fingerprint.value from json_each(${fingerprints}) fingerprint
         where fingerprint.key = working_orders.id))`,
    })
    .where(unmarked);
}
