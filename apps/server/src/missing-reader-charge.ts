import { inArray } from "drizzle-orm";
import { workingOrders, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { isServiceCommandRecorded, runServiceCommand } from "./parties.js";
import { lastReopenedBill } from "./reopened-bills.js";

const key = (id: string) => `reader-missing:${id}`;

// Check and Charge must decide under the same write lock, before a dish moves or a reader starts.
export async function closeMissingCharge(tx: Transaction, workingOrderId: string, id: string) {
  const latest = await lastReopenedBill(tx, workingOrderId);
  const bills = await tx
    .select({ beforeRestore: workingOrders.beforeRestore })
    .from(workingOrders)
    .where(inArray(workingOrders.id, [workingOrderId, latest]));
  if (
    bills.length !== (latest === workingOrderId ? 1 : 2) ||
    bills.some((bill) => bill.beforeRestore)
  )
    return "unknown";
  return runServiceCommand(
    tx,
    { kind: "bill", workingOrderId },
    key(id),
    "reader.missing",
    { workingOrderId },
    async () => "not_received",
  );
}

export async function refuseClosedCharge(
  tx: Transaction,
  workingOrderId: string,
  submissionId: string,
) {
  if (await isServiceCommandRecorded(tx, { kind: "bill", workingOrderId }, key(submissionId)))
    throw new AppError("submission.id_reused", { submissionId });
}
