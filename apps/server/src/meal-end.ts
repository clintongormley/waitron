import { eq, inArray, and, isNull, sql } from "drizzle-orm";
import {
  invoiceDeliveries,
  orderGroups,
  ticketItems,
  unpaidDepartures,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
import { staffPresentationName } from "@waitron/menu";
import { AppError, decimalToCents, thousandthsToDecimal } from "@waitron/shared";
import type { AttendanceRecorder } from "./attendance-capture.js";
import { parseBillEditExpecteds, requireBillEditors } from "./bill-editing.js";
import { stillOwedOnIssuedBill } from "./bill-payment-rows.js";
import { issuedBillStanding } from "./bill-payment-money.js";
import { assertBillHasNoUnsent } from "./bill-unsent.js";
import { assertProfileAction, type DeviceBinding } from "./device-session.js";
import { pinnedAt } from "./issue-moment.js";
import { readLineCancellations, serviceQuantities } from "./line-service-state.js";
import type { Logger } from "./logger.js";
import type { BillEditExpected } from "./order-drafts.js";
import {
  checkAndBumpParty,
  checkPartyRevision,
  partyFamily,
  runServiceCommand,
} from "./parties.js";
import { coveredWithCountedCards, owesBeforeSettlement } from "./party-close.js";
import { enqueueOriginalReceipt, printerLookup, type InvoiceFallback } from "./receipt-print.js";
import {
  invoiceFallback,
  usedInvoiceDelivery,
  usedReceiptLookup,
} from "./staged-invoice-printer.js";
import {
  isAdmittedInClosedParty,
  refuseReopenedBills,
  requireReopenedBillParty,
} from "./reopened-party-guard.js";
import { readIssuedSales } from "./sale-due.js";
import { readSettledTicket, refuseBillPaymentInFlight, settleIssuedOrder } from "./till-sale.js";
import { requireEconomicWrite, type TradingAdmission } from "./trading-admission.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import { markOrderPlaced } from "./working-order-counter.js";
import { issueUnpaidInvoice, priceForIssuance } from "./working-order-invoice.js";
import { readInvoiceNumbers } from "./stored-order-lines.js";
import { isReleased } from "./working-order-serving.js";
import { refuseChangedInvoice, type InvoiceIdentity } from "./merge-invoice.js";
import { refuseUnansweredCopiedBill } from "./copied-bill-mark.js";
import "./errors.js";
import { refuseCancelledBill } from "./cancelled-bill.js";

export interface EndMealRequest {
  billId: string;
  expectedPartyRevision: number;
  expectedEdits: BillEditExpected[];
  submissionId: string;
  printAnyway: boolean;
  shownInvoice?: InvoiceIdentity | null;
}

export interface EndedMeal {
  revision: number;
  workingOrderId: string;
  saleId: string;
  invoiceNumber: string;
  total: string;
  owed: string;
  fallback?: InvoiceFallback;
}

/**
 * Print the bill: issue one bill's ticket for its whole total now, paid or not, and leave its party
 * seated. A bill already holding a ticket is refused, so a bill is never issued twice. A bill that
 * needs paper is refused, as `POST /api/sales/:id/receipt` is, when `device`'s profile may not print
 * receipts; `null` (no device) passes.
 */
export async function endMeal(
  tx: Transaction,
  deps: {
    admission: TradingAdmission;
    db: Database;
    backend: FiscalBackend;
    clock: TrustedClock;
    log?: Logger;
    attendance?: AttendanceRecorder;
  },
  cfg: DeviceRequestConfig,
  partyId: string,
  req: EndMealRequest,
  operatorId: string,
  device: DeviceBinding | null,
): Promise<EndedMeal> {
  // A closed party is admitted for its open bill: one reopened, or one a dish moved to off it.
  const partyState = (await isAdmittedInClosedParty(tx, partyId, req.billId)) ? "any" : "open";
  return runServiceCommand(
    tx,
    { kind: "party", partyId },
    req.submissionId,
    "party.end_meal",
    {
      partyId,
      billId: req.billId,
      printAnyway: req.printAnyway,
      operatorId,
      shownInvoice: req.shownInvoice,
    },
    async () => {
      await requireEconomicWrite(tx, cfg, deps.admission);
      const reading = deps.clock.now();
      await deps.backend.refuseUntilRecordable(tx, reading);
      await checkPartyRevision(tx, partyId, req.expectedPartyRevision, partyState);
      const bill = await readFamilyBill(tx, partyId, req.billId);
      if (bill === undefined)
        throw new AppError("working_order.not_open", { workingOrderId: req.billId });
      await refuseCancelledBill(tx, req.billId);
      await refuseChangedInvoice(tx, req.billId, req.shownInvoice);
      await refuseUnansweredCopiedBill(tx, [req.billId]);
      const revision = await checkAndBumpParty(tx, partyId, req.expectedPartyRevision, partyState);
      await requireBillEditors(
        tx,
        [req.billId],
        operatorId,
        parseBillEditExpecteds(req.expectedEdits).filter((edit) => edit.billId === req.billId),
      );
      await assertBillHasNoUnsent(tx, req.billId);
      await refuseReopenedBills(tx, [req.billId]);
      if ((await readIssuedSales(tx, [req.billId])).has(req.billId))
        throw new AppError("meal_end.already_issued", { workingOrderId: req.billId });
      // An issued bill, settled ones included, was refused above.
      if (!(await owesBeforeSettlement(tx, req.billId, bill)))
        throw new AppError("bill.nothing_outstanding", { workingOrderId: req.billId });
      await refuseBillPaymentInFlight(tx, req.billId, bill.status);
      const { used, paper, printers, receipt } = await billDelivery(
        tx,
        cfg,
        req.billId,
        bill,
        device,
      );
      if (!req.printAnyway) {
        const dishes = await unservedDishes(tx, req.billId);
        if (dishes.length > 0)
          throw new AppError("meal_end.unserved_dishes", { workingOrderId: req.billId, dishes });
      }

      const invoice = await priceForIssuance(
        tx,
        pinnedAt(deps.clock, reading),
        deps.backend,
        cfg,
        req.billId,
        { asked: true },
        deps.log,
      );
      const total = invoice.priced.total;
      const owed = await stillOwedOnIssuedBill(tx, req.billId, total);
      const standing = issuedBillStanding(total, owed);
      if (standing === "overpaid")
        throw new AppError("bill.overpaid", { workingOrderId: req.billId });
      if (standing === "nothing_owed")
        throw new AppError("bill.nothing_outstanding", { workingOrderId: req.billId });
      const { saleId } = await issueUnpaidInvoice(tx, deps, cfg, invoice, operatorId);
      if (used !== null && used.medium !== "receipt")
        await assertDeliveryQueued(tx, req.billId, used.medium, saleId);
      if (bill.status === "open")
        await markOrderPlaced(tx, deps.clock, cfg, req.billId, operatorId, deps.attendance);
      if (decimalToCents(total) === 0) {
        await settleIssuedOrder(
          tx,
          { workingOrderId: req.billId, saleId, paid: false },
          [],
          deps.clock.now().instant,
          deps.log,
        );
      }
      let invoiceNumber: string;
      if (paper) {
        const ticket = await readSettledTicket(deps.backend, tx, cfg, req.billId);
        await enqueueOriginalReceipt(tx, cfg, ticket, saleId, { printers, personId: operatorId });
        invoiceNumber = ticket.invoiceNumber;
      } else {
        invoiceNumber = (await readInvoiceNumbers(tx, [saleId])).get(saleId)!;
      }
      const fallback = receipt && (await invoiceFallback(tx, used, receipt.id));
      return {
        revision,
        workingOrderId: req.billId,
        saleId,
        invoiceNumber,
        total,
        owed,
        ...(fallback !== undefined && { fallback }),
      };
    },
    undefined,
    (inner, id) => requireReopenedBillParty(inner, id, req.billId),
  );
}

/**
 * `issueUnpaidInvoice` reserves a staged A4 or email delivery as an optional document, so a
 * destination switched off since staging, or a reservation that failed, still issues. Printing the
 * bill exists to put it in front of the guest, so here either refuses and the issue rolls back.
 */
async function assertDeliveryQueued(
  tx: Transaction,
  billId: string,
  medium: "a4" | "email",
  saleId: string,
) {
  const [delivery] = await tx
    .select({ status: invoiceDeliveries.status })
    .from(invoiceDeliveries)
    .where(
      and(
        eq(invoiceDeliveries.saleId, saleId),
        eq(invoiceDeliveries.requestKey, `issuance:${saleId}`),
      ),
    );
  if (delivery === undefined || delivery.status === "failed")
    throw new AppError("meal_end.delivery_unavailable", {
      workingOrderId: billId,
      medium,
    });
}

async function billDelivery(
  tx: Transaction,
  cfg: DeviceRequestConfig,
  billId: string,
  bill: Pick<NonNullable<Awaited<ReturnType<typeof readFamilyBill>>>, "invoiceType" | "delivery">,
  device: DeviceBinding | null,
) {
  const used =
    bill.invoiceType === "F1" && bill.delivery !== null
      ? await usedInvoiceDelivery(tx, bill.delivery, cfg.origin.deviceId)
      : null;
  const paper = used === null || used.medium === "receipt";
  const printers = usedReceiptLookup(tx, cfg, used, printerLookup(tx, cfg.origin));
  if (paper) assertProfileAction(device, "print-receipt", "receipt");
  const receipt = paper ? await printers("receipt") : undefined;
  if (paper && receipt === undefined)
    throw new AppError("meal_end.no_printer", { workingOrderId: billId });
  return { used, paper, printers, receipt };
}

export async function issueCountedBill(
  tx: Transaction,
  deps: Parameters<typeof endMeal>[1],
  cfg: DeviceRequestConfig,
  billId: string,
  operatorId: string,
  device: DeviceBinding,
) {
  if (
    !(await coveredWithCountedCards(tx, billId)) ||
    (await readIssuedSales(tx, [billId])).has(billId)
  )
    return;
  const [bill] = await tx
    .select({
      status: workingOrders.status,
      invoiceType: workingOrders.invoiceType,
      delivery: workingOrders.invoiceDelivery,
    })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  const reading = deps.clock.now();
  await deps.backend.refuseUntilRecordable(tx, reading);
  await assertBillHasNoUnsent(tx, billId);
  const { used, printers } = await billDelivery(tx, cfg, billId, bill!, device);
  const invoice = await priceForIssuance(
    tx,
    pinnedAt(deps.clock, reading),
    deps.backend,
    cfg,
    billId,
    { asked: true },
    deps.log,
  );
  const { saleId } = await issueUnpaidInvoice(
    tx,
    deps.backend,
    cfg,
    invoice,
    operatorId,
    deps.admission,
  );
  if (bill!.status === "open")
    await markOrderPlaced(tx, deps.clock, cfg, billId, operatorId, deps.attendance);
  if (used && used.medium !== "receipt")
    return assertDeliveryQueued(tx, billId, used.medium, saleId);
  const ticket = await readSettledTicket(deps.backend, tx, cfg, billId);
  const job = await enqueueOriginalReceipt(tx, cfg, ticket, saleId, {
    printers,
    personId: operatorId,
  });
  if (job === "not_queued") throw new AppError("meal_end.no_printer", { workingOrderId: billId });
}

/** The bill, when it belongs to the party's family, with what Print the bill decides on. */
async function readFamilyBill(tx: Transaction, partyId: string, billId: string) {
  const [bill] = await tx
    .select({
      status: workingOrders.status,
      leftUnpaid: sql<boolean>`${unpaidDepartures.id} is not null`.mapWith(Boolean),
      lines: sql<number>`count(${workingOrderLines.id})`,
      invoiceType: workingOrders.invoiceType,
      delivery: workingOrders.invoiceDelivery,
    })
    .from(workingOrders)
    .leftJoin(unpaidDepartures, eq(unpaidDepartures.workingOrderId, workingOrders.id))
    .leftJoin(workingOrderLines, eq(workingOrderLines.workingOrderId, workingOrders.id))
    .where(
      and(
        eq(workingOrders.id, billId),
        inArray(workingOrders.partyId, await partyFamily(tx, partyId)),
      ),
    )
    .groupBy(workingOrders.id);
  return bill;
}

/** A dish of one bill left to serve; `released` says whether the kitchen has it. */
export interface UnservedBillDish {
  lineId: string;
  dishName: string;
  quantity: string;
  released: boolean;
}

/** The bill's dishes neither served in full nor cancelled, as Finish table reckons them. */
export async function unservedDishes(tx: Transaction, billId: string): Promise<UnservedBillDish[]> {
  const lines = await tx
    .select({
      line: workingOrderLines,
      groupState: orderGroups.state,
      ticketItemId: ticketItems.id,
      ticketFiredAt: ticketItems.firedAt,
      ticketMadeHere: ticketItems.madeHere,
    })
    .from(workingOrderLines)
    .leftJoin(orderGroups, eq(orderGroups.id, workingOrderLines.groupId))
    .leftJoin(ticketItems, eq(ticketItems.workingOrderLineId, workingOrderLines.id))
    .where(
      and(
        eq(workingOrderLines.workingOrderId, billId),
        isNull(sql`+${workingOrderLines.parentLineId}`),
      ),
    )
    .orderBy(workingOrderLines.lineNo);
  const cancelled = await readLineCancellations(
    tx,
    lines.map(({ line }) => line.id),
  );
  return lines.flatMap((row) => {
    const { remaining } = serviceQuantities(
      row.line.quantity,
      row.line.servedQuantity,
      cancelled.get(row.line.id) ?? 0,
    );
    return remaining === 0
      ? []
      : [
          {
            lineId: row.line.id,
            dishName: staffPresentationName(row.line),
            quantity: thousandthsToDecimal(remaining),
            released: isReleased({ ...row, sentAt: row.line.sentAt }),
          },
        ];
  });
}
