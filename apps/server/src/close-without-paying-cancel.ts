import { eq } from "drizzle-orm";
import { recordVoid } from "@waitron/core";
import { workingOrders, type Transaction } from "@waitron/db";
import type { Override } from "@waitron/identity";
import { clearBillRequestIfPaid } from "./bill-request.js";
import { creditWholeInvoice, readOrderInvoice } from "./cancel-credit.js";
import type { CloseDeps, PreparedClose } from "./close-without-paying.js";
import { ensureFamilyBill } from "./parties.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import { stopDepartureKitchen } from "./unpaid-departure.js";
import { recordPlacedOrderCancelled } from "./working-order-counter.js";

/**
 * Ends the bill, with nothing served and no money held, as cancelled, leaving its table a bill. Its
 * receipt, when it has one, is annulled under `sale.void` or credited whole under `sale.rectify`,
 * and its dishes stopped; with none, the dishes are already off the bill. The PIN in `authz` must
 * already have been checked under a wrong-PIN limit.
 */
export async function cancelBill(
  tx: Transaction,
  deps: CloseDeps,
  cfg: DeviceRequestConfig,
  { bill, partyId, rights }: Pick<PreparedClose, "bill" | "partyId" | "rights">,
  authz: { sessionId: string; override?: Override },
  operatorId: string,
  reason: string,
): Promise<void> {
  const billId = bill.workingOrderId;
  const invoice = await readOrderInvoice(tx, billId);
  if (invoice !== undefined) {
    if (rights[0] === "sale.void")
      await recordVoid(tx, deps.backend, invoice.id, reason, authz, cfg.nodeId);
    else
      await creditWholeInvoice(tx, deps, cfg, invoice, authz, {
        reason: "article_80",
        personId: operatorId,
      });
    await stopDepartureKitchen(tx, cfg, [billId], operatorId, true);
  }
  await recordPlacedOrderCancelled(tx, deps, cfg, billId, operatorId, reason);
  await tx.update(workingOrders).set({ status: "abandoned" }).where(eq(workingOrders.id, billId));
  await clearBillRequestIfPaid(tx, billId, deps.log);
  await ensureFamilyBill(tx, cfg, partyId);
}
