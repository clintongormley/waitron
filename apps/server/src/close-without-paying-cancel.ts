import { recordVoid } from "@waitron/core";
import type { Transaction } from "@waitron/db";
import type { Override } from "@waitron/identity";
import type { SaleId } from "@waitron/shared";
import { billsHoldingMoney } from "./bill-payment-rows.js";
import { giveAmountSharesBack } from "./bill-discounts-moves.js";
import { creditToZero, creditWholeInvoice, readOrderInvoice } from "./cancel-credit.js";
import { endCancelledBill } from "./cancelled-bill.js";
import type { CloseDeps, PreparedClose } from "./close-without-paying.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import { stopDepartureKitchen } from "./unpaid-departure.js";
import { recordOrderCancelled } from "./working-order-counter.js";

/**
 * Cancels the bill, with nothing served. Its receipt, when it has one, is annulled under `sale.void`
 * or credited whole under `sale.rectify`. A placed bill's dishes stay on it and are stopped here; an
 * open bill's are already off. Its shares of an amount another bill holds go back into that amount
 * ({@link giveAmountSharesBack}). It ends now ({@link endCancelledBill}) unless it holds money: then
 * it waits, any receipt unsettled, and `issueIfFullyPaid` ends it once the last of the money has
 * been given back. The PIN in `authz` must already have been checked under a wrong-PIN
 * limit. Answers the id of the credit it filed, or null.
 */
export async function cancelBill(
  tx: Transaction,
  deps: CloseDeps,
  cfg: DeviceRequestConfig,
  { bill, partyId, rights }: Pick<PreparedClose, "bill" | "partyId" | "rights">,
  authz: { sessionId: string; override?: Override },
  operatorId: string,
  reason: string,
): Promise<SaleId | null> {
  const billId = bill.workingOrderId;
  const invoice = await readOrderInvoice(tx, billId);
  const waits = (await billsHoldingMoney(tx, [billId])).has(billId);
  let credit: SaleId | null = null;
  if (invoice !== undefined && rights[0] === "sale.void")
    await recordVoid(tx, deps.backend, invoice.id, reason, authz, cfg.nodeId);
  else if (invoice !== undefined)
    credit = await (waits ? creditToZero : creditWholeInvoice)(tx, deps, cfg, invoice, authz, {
      reason: "article_80",
      personId: operatorId,
      askedAt: cfg.origin,
    });
  if (bill.status !== "open") await stopDepartureKitchen(tx, cfg, [billId], operatorId, true);
  await recordOrderCancelled(tx, deps, cfg, billId, operatorId, reason);
  await giveAmountSharesBack(tx, billId);
  if (!waits) await endCancelledBill(tx, cfg, { billId, partyId }, deps.log);
  return credit;
}
