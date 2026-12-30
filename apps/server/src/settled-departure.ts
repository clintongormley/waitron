import { eq, sql } from "drizzle-orm";
import { correctionTargetFor, latestVersionOf } from "@waitron/core";
import { parties, sales, type Transaction } from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import {
  AppError,
  addDecimal,
  centsToDecimal,
  decimalToCents,
  saleId as brandSaleId,
  subtractDecimal,
  sumDecimals,
  type Decimal,
} from "@waitron/shared";
import { ZERO } from "./bill-allocation.js";
import { readBillBalance } from "./bill-balance.js";
import type { BillPaymentMethod } from "./bill-payment-method.js";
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

/** What a settled bill still owes and what Pay says it received, in cents, and the payments that make
 * that up, except a deferred payment, which Pay counts as received. Undefined when it owes nothing,
 * was left unpaid, or has no dish served or charged. Refuses `bill.unserved_dishes` when it owes and
 * has a dish not served: taking it off would file. */
export async function settledCloseMoney(
  tx: Transaction,
  { workingOrderId: billId, status, leftUnpaid }: ClosingBill,
): Promise<
  | { settledOwed: number; paid: number; kept: { method: BillPaymentMethod; amount: Decimal }[] }
  | undefined
> {
  if (status !== "settled" || leftUnpaid) return undefined;
  const settledOwed = await settledBillOwing(tx, billId);
  if (settledOwed === undefined) return undefined;
  const dishes = (await handedOver(tx, billId)) ? [] : await unservedDishes(tx, billId);
  if (dishes.length > 0)
    throw new AppError("bill.unserved_dishes", { workingOrderId: billId, dishes, canStop: false });
  if ((await servedOrCharged(tx, billId)).length === 0) return undefined;
  const { received, payments } = await readBillBalance(tx, billId, { now: null });
  const paid = decimalToCents(received);
  // As in keptCentsSql, a refund counts once its correction is filed.
  const unfiled = tx.all<{ id: string }>(sql`select l.tender_refund_id as id
    from invoice_correction_refunds l join invoice_corrections c on c.id = l.invoice_correction_id
    join sales s on s.id = c.original_sale_id
    where s.working_order_id = ${billId} and c.state <> 'filed'`);
  // Advances last: each counts for what is left of it, within what the others leave of `paid`.
  let rest = paid;
  const kept = payments
    .filter(({ state }) => state === "received")
    .sort((a, b) => Number(a.saleId !== undefined) - Number(b.saleId !== undefined))
    .flatMap(({ method, left, applied, held, refunds }) => {
      const back = refunds.filter(
        ({ id, state }) => state === "completed" && !unfiled.some((refund) => refund.id === id),
      );
      const holds =
        left ??
        subtractDecimal(
          addDecimal(applied, held ?? ZERO),
          sumDecimals(back.map((refund) => refund.appliedAmount)),
        );
      const cents = Math.min(rest, decimalToCents(holds));
      if (cents <= 0) return [];
      rest -= cents;
      return [{ method, amount: centsToDecimal(cents) }];
    });
  return { settledOwed, paid, kept };
}
