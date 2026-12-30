import { eq } from "drizzle-orm";
import { correctionTargetFor, latestVersionOf } from "@waitron/core";
import { parties, sales, type Transaction } from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import { AppError, centsToDecimal, decimalToCents, saleId as brandSaleId } from "@waitron/shared";
import { readBillBalance } from "./bill-balance.js";
import { clearBillRequestIfPaid } from "./bill-request.js";
import type { ClosingBill } from "./close-without-paying-counter.js";
import type { Logger } from "./logger.js";
import { unservedDishes } from "./meal-end.js";
import { refuseChangedInvoice } from "./merge-invoice.js";
import { optionalDocument } from "./optional-document.js";
import { departureOwesReceipt } from "./owed-receipts.js";
import { checkAndBumpParty, readBillsOfParties } from "./parties.js";
import { deliverDepartureReceipt } from "./receipt-undelivered.js";
import { handedOver, servedOrCharged } from "./served-dishes.js";
import { settledBillOwing } from "./settled-bill-payable.js";
import { refuseBillPaymentInFlight } from "./till-sale.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import {
  closePartyIfReady,
  insertDeparture,
  type RecordedDeparture,
  type UnpaidDepartureRequest,
} from "./unpaid-departure.js";
import "./errors.js";

/**
 * Records a settled bill that a refund left owing (frame 8) as left unpaid for what it owes. Its
 * receipt is filed and settled already, so nothing is issued or filed, and its party may already be closed.
 * A receipt still owed, with no original queued and no later version replacing it, is delivered
 * here, as the job that prints owed receipts skips a bill left unpaid.
 * With `closing`, it then closes the party unless something else keeps it open.
 */
export async function leaveSettledUnpaid(
  tx: Transaction,
  backend: FiscalBackend,
  cfg: DeviceRequestConfig,
  partyId: string,
  req: UnpaidDepartureRequest,
  by: { operatorId: string; authorizedBy: string },
  log: Logger | undefined,
  closing?: Parameters<typeof closePartyIfReady>[1],
): Promise<{ state: "open" | "closed"; departures: RecordedDeparture[] }> {
  const bill = (await readBillsOfParties(tx, [partyId]))
    .get(partyId)
    ?.find((row) => row.workingOrderId === req.billId);
  const owed =
    bill === undefined || bill.leftUnpaid ? undefined : await settledBillOwing(tx, req.billId);
  if (owed === undefined) throw new AppError("unpaid_departure.nothing_outstanding", { partyId });
  await refuseChangedInvoice(tx, req.billId, req.shownInvoice);
  await checkAndBumpParty(tx, partyId, req.expectedPartyRevision, "any");
  await refuseBillPaymentInFlight(tx, req.billId, "settled");
  const [sale] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.workingOrderId, req.billId));
  // Read before the departure is inserted, which ends what the sale owes.
  const owesReceipt = await optionalDocument(
    tx,
    "enqueueDepartureReceipt",
    sale!.id,
    async () =>
      (await departureOwesReceipt(tx, sale!.id)) &&
      (await latestVersionOf(tx, await correctionTargetFor(tx, brandSaleId(sale!.id)))) ===
        sale!.id,
  );
  // A failed read still delivers: an original is never queued twice.
  if (owesReceipt !== false)
    await deliverDepartureReceipt(tx, backend, cfg, {
      workingOrderId: req.billId,
      saleId: sale!.id,
      personId: by.operatorId,
    });
  const departures = await insertDeparture(
    tx,
    req.billId,
    brandSaleId(sale!.id),
    centsToDecimal(owed),
    {
      partyId,
      reason: req.reason,
      recordedBy: by.operatorId,
      authorizedBy: by.authorizedBy,
      source: cfg.origin.source,
      deviceId: cfg.origin.deviceId,
    },
  );
  await clearBillRequestIfPaid(tx, req.billId, log);
  if (closing !== undefined)
    await closePartyIfReady(tx, closing, partyId, by.operatorId, req.expectedEdits);
  const [party] = await tx
    .select({ state: parties.state })
    .from(parties)
    .where(eq(parties.id, partyId));
  return { state: party!.state === "open" ? "open" : "closed", departures };
}

/** What a settled bill still owes and what Pay says it received, in cents. Undefined when it owes
 * nothing, was left unpaid, has a dish not served, or has none served: closing it would file. */
export async function settledCloseMoney(
  tx: Transaction,
  { workingOrderId: billId, status, leftUnpaid }: ClosingBill,
): Promise<{ settledOwed: number; paid: number } | undefined> {
  if (status !== "settled" || leftUnpaid) return undefined;
  const settledOwed = await settledBillOwing(tx, billId);
  const unserved = !(await handedOver(tx, billId)) && (await unservedDishes(tx, billId)).length > 0;
  if (settledOwed === undefined || unserved || (await servedOrCharged(tx, billId)).length === 0)
    return undefined;
  const { received } = await readBillBalance(tx, billId, { now: null });
  return { settledOwed, paid: decimalToCents(received) };
}
