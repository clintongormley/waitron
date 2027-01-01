import { requireEconomicWrite, type TradingAdmission } from "./trading-admission.js";
import type { AttendanceRecorder } from "./attendance-capture.js";
import { clearBillRequestIfPaid } from "./bill-request.js";
import { captureKitchenActivity } from "./attendance-capture.js";
import { and, inArray, isNull, eq, getTableColumns } from "drizzle-orm";
import {
  lineServiceCancellations,
  nowIso,
  orderGroups,
  reopeningsByPerson,
  standingDeparture,
  ticketItems,
  unpaidDepartures,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import type { TrustedClock, TrustedReading, FiscalBackend } from "@waitron/fiscal";
import { authorize } from "@waitron/identity";
import type { Override, PinAttempts } from "@waitron/identity";
import { AppError, decimalToCents } from "@waitron/shared";
import type { Decimal, DeviceId, SaleId, SaleSource } from "@waitron/shared";
import {
  checkAndBumpParty,
  checkPartyRevision,
  partyRevision,
  readBillsOfParties,
  type FamilyBill,
} from "./parties.js";
import { owesBeforeSettlement, closeParty, handOverFinishedBills } from "./party-close.js";
import { parseBillEditExpecteds, requireBillEditors } from "./bill-editing.js";
import { assertBillHasNoUnsent } from "./bill-unsent.js";
import { readPartyFinishReadiness } from "./finish-party-service.js";
import type { BillEditExpected } from "./order-drafts.js";
import { stillOwedOnIssuedBill } from "./bill-payment-rows.js";
import { issuedBillStanding } from "./bill-payment-money.js";
import { refuseWhileAdvanceCorrectionOpen } from "./bill-advances.js";
import { isCancelled } from "./cancelled-bill.js";
import { isReopenedIn } from "./reopened-party-guard.js";
import { closeReopenedBillFirst } from "./bill-reopen-close.js";
import { readIssuedSales } from "./sale-due.js";
import type { Logger } from "./logger.js";
import { pinnedAt } from "./issue-moment.js";
import type { DeviceRequestConfig, TradingContext } from "./trading-context.js";
import { deliverDepartureReceipt } from "./receipt-undelivered.js";
import {
  completePrepaidBooking,
  refuseBillPaymentInFlight,
  settleIssuedOwingNothing,
} from "./till-sale.js";
import { markOrderPlaced } from "./working-order-counter.js";
import { issueUnpaidInvoice, priceForIssuance } from "./working-order-invoice.js";
import { readInvoiceNumbers } from "./stored-order-lines.js";
import { ordersWithUnfiredDish } from "./working-order-serving.js";
import { refuseChangedInvoice, type InvoiceIdentity } from "./merge-invoice.js";
import "./errors.js";
import { leaveSettledUnpaid } from "./settled-departure.js";
import { settledBillOwing } from "./settled-bill-payable.js";
import { dishKitchenItems } from "./dish-kitchen.js";
import { isStarted } from "./kitchen-ticket-state.js";
import {
  serviceCancellationFamilies,
  enqueueServiceCancellation,
  writeServiceCancellations,
} from "./line-service-cancel.js";

export interface UnpaidDepartureRequest {
  billId: string;
  expectedPartyRevision: number;
  expectedEdits: BillEditExpected[];
  /** Trimmed, 1 to 500 characters. */
  reason: string;
  override?: Override;
  shownInvoice?: InvoiceIdentity | null;
}

/** One bill left unpaid, as the departure answers it. */
export interface RecordedDeparture {
  id: string;
  workingOrderId: string;
  saleId: string;
  invoiceNumber: string;
  amount: string;
}

export interface UnpaidDepartureDeps {
  admission: TradingAdmission;
  db: Database;
  backend: FiscalBackend;
  clock: TrustedClock;
  log?: Logger;
  attendance?: AttendanceRecorder;
  invoiceEmailAvailable?: (tx: Transaction) => Promise<boolean>;
}

export async function recordUnpaidDeparture(
  tx: Transaction,
  deps: UnpaidDepartureDeps,
  cfg: DeviceRequestConfig,
  partyId: string,
  req: UnpaidDepartureRequest,
  operator: { personId: string; sessionId: string; attempts: PinAttempts },
): Promise<{ state: "open" | "closed"; departures: RecordedDeparture[] }> {
  await requireEconomicWrite(tx, cfg, deps.admission);
  const { authorizedBy } = await authorize(
    tx,
    { sessionId: operator.sessionId, permission: "sale.void", override: req.override },
    operator.attempts,
  );
  const reading = deps.clock.now();
  await deps.backend.refuseUntilRecordable(tx, reading);
  // Closing a reopened bill moves the party's revision on: the checks after it read the new one.
  let expectedPartyRevision = req.expectedPartyRevision;
  if (await isReopenedIn(tx, partyId, req.billId)) {
    await checkPartyRevision(tx, partyId, expectedPartyRevision, "any");
    await requireBillEditors(
      tx,
      [req.billId],
      operator.personId,
      parseBillEditExpecteds(req.expectedEdits).filter((edit) => edit.billId === req.billId),
    );
    await closeReopenedBillFirst(tx, deps, cfg, req.billId, operator.personId);
    expectedPartyRevision = await partyRevision(tx, partyId);
  }
  const [target] = await tx
    .select({ status: workingOrders.status })
    .from(workingOrders)
    .where(eq(workingOrders.id, req.billId));
  if (target?.status === "settled" && (await settledBillOwing(tx, req.billId)) !== undefined)
    return leaveSettledUnpaid(
      tx,
      deps.backend,
      cfg,
      partyId,
      { ...req, expectedPartyRevision },
      { operatorId: operator.personId, authorizedBy },
      deps.log,
    );
  await checkPartyRevision(tx, partyId, expectedPartyRevision, "open");
  const bills = (await readBillsOfParties(tx, [partyId])).get(partyId)!;
  const bill = bills.find((row) => row.workingOrderId === req.billId);
  // A settled bill that owes was recorded by leaveSettledUnpaid above.
  if (bill === undefined || !(await owesBeforeSettlement(tx, req.billId, bill)))
    throw new AppError("unpaid_departure.nothing_outstanding", { partyId });
  await refuseChangedInvoice(tx, req.billId, req.shownInvoice);
  // An issued bill files nothing here, so the refusal cannot wait for issueUnpaidInvoice.
  if (bill.fromCopy) throw new AppError("copied_bill.unanswered", { workingOrderId: req.billId });
  await checkAndBumpParty(tx, partyId, expectedPartyRevision, "open");
  const expectedEdits = parseBillEditExpecteds(req.expectedEdits);
  await requireBillEditors(
    tx,
    [req.billId],
    operator.personId,
    expectedEdits.filter((edit) => edit.billId === req.billId),
  );
  await assertBillHasNoUnsent(tx, req.billId);
  const issued = (await readIssuedSales(tx, [req.billId])).get(req.billId);
  if (issued === undefined && (await ordersWithUnfiredDish(tx, [req.billId])).has(req.billId))
    throw new AppError("unpaid_departure.unfired_dishes", { workingOrderId: req.billId });
  await refuseBillPaymentInFlight(tx, req.billId, bill.status);
  // Filing the correction reopens the bill in a person's name, so it would stop reading as left unpaid.
  if (issued !== undefined) await refuseWhileAdvanceCorrectionOpen(tx, req.billId);
  if (await isCancelled(tx, req.billId))
    throw new AppError("unpaid_departure.nothing_outstanding", { partyId });

  const { saleId, amountDue: due } =
    issued ?? (await issueOwing(tx, deps, cfg, bill, reading, operator.personId));
  const owed = await stillOwedOnIssuedBill(tx, req.billId, due);
  const standing = issuedBillStanding(due, owed);
  if (standing === "overpaid") throw new AppError("bill.overpaid", { workingOrderId: req.billId });
  if (standing === "nothing_owed")
    throw new AppError("unpaid_departure.nothing_outstanding", { partyId });
  return leaveUnpaid(tx, deps, cfg, {
    bill,
    saleId,
    issuedNow: issued === undefined,
    due,
    owed,
    partyId,
    expectedEdits,
    reason: req.reason,
    operatorId: operator.personId,
    authorizedBy,
    activityKey: `unpaid-departure:${partyId}:${req.expectedPartyRevision}`,
  });
}

/** Issues the invoice `bill` is owed against, dated at `reading`, and places the bill if it was open.
 * `mealEndedAt` is when the meal ended, for an invoice issued after it. */
export async function issueOwing(
  tx: Transaction,
  deps: UnpaidDepartureDeps,
  cfg: DeviceRequestConfig,
  bill: Pick<FamilyBill, "workingOrderId" | "status">,
  reading: TrustedReading,
  operatorId: string,
  mealEndedAt?: string,
): Promise<{ saleId: SaleId; amountDue: Decimal }> {
  const invoice = await priceForIssuance(
    tx,
    pinnedAt(deps.clock, reading),
    deps.backend,
    cfg,
    bill.workingOrderId,
    { asked: true, ...(mealEndedAt === undefined ? {} : { mealEndedAt }) },
    deps.log,
  );
  const { saleId } = await issueUnpaidInvoice(tx, deps, cfg, invoice, operatorId);
  if (bill.status === "open")
    await markOrderPlaced(tx, deps.clock, cfg, bill.workingOrderId, operatorId, deps.attendance);
  return { saleId, amountDue: invoice.priced.total };
}

/**
 * Records the issued `bill` left unpaid for `owed`, or settles it when `due` is 0.00; delivers the
 * receipt of a sale `issuedNow` ({@link deliverDepartureReceipt}); stops its kitchen work, or with
 * `stopEveryDish` every dish not served, and closes the party when nothing else keeps it open. A
 * bill with no party answers `closed`.
 */
export async function leaveUnpaid(
  tx: Transaction,
  deps: UnpaidDepartureDeps,
  cfg: DeviceRequestConfig,
  left: {
    /** As read before {@link issueOwing} placed it. */
    bill: Pick<FamilyBill, "workingOrderId" | "status">;
    saleId: SaleId;
    /** Whether this request issued the sale, whose receipt then still has to reach the customer. */
    issuedNow: boolean;
    due: Decimal;
    owed: Decimal;
    partyId: string | null;
    expectedEdits: BillEditExpected[];
    reason: string;
    operatorId: string;
    authorizedBy: string;
    /** Names this request's attendance activity. */
    activityKey: string;
    stopEveryDish?: true;
  },
): Promise<{ state: "open" | "closed"; departures: RecordedDeparture[] }> {
  const { bill, saleId, due, partyId, expectedEdits, operatorId } = left;
  const billId = bill.workingOrderId;
  // Written before the kitchen stop, which gives its cancellations this row's time, and before the
  // stamp below: `servedOrCharged` compares the times.
  const departures =
    decimalToCents(due) === 0
      ? []
      : await insertDeparture(tx, billId, saleId, left.owed, {
          partyId,
          reason: left.reason,
          recordedBy: operatorId,
          authorizedBy: left.authorizedBy,
          source: cfg.origin.source,
          deviceId: cfg.origin.deviceId,
        });
  if (decimalToCents(due) === 0) await settleIssuedOwingNothing(tx, deps, billId, saleId);
  if (left.issuedNow)
    await deliverDepartureReceipt(tx, deps.backend, cfg, {
      workingOrderId: billId,
      saleId,
      personId: operatorId,
    });
  const stopped = await stopDepartureKitchen(
    tx,
    cfg,
    [billId],
    operatorId,
    left.stopEveryDish === true,
  );
  await captureKitchenActivity(
    tx,
    deps.attendance === undefined ? undefined : { recorder: deps.attendance, clock: deps.clock },
    operatorId,
    bill.status === "open"
      ? []
      : [...new Set([...departures.map((row) => row.workingOrderId), ...stopped.cancelledBillIds])],
    left.activityKey,
  );
  // Service stops when the bill departs, even while other guests keep the table. A Counter order
  // left unpaid here has nobody left to hand anything to, so it is stamped collected whatever its
  // dishes and amount.
  await tx
    .update(workingOrders)
    .set({ collectedAt: nowIso() })
    .where(
      and(
        inArray(workingOrders.id, partyId === null ? [billId] : stopped.kitchenBillIds),
        isNull(workingOrders.collectedAt),
      ),
    );
  await clearBillRequestIfPaid(tx, billId, deps.log);
  if (partyId === null) return { state: "closed", departures };
  const readiness = await readPartyFinishReadiness(tx, {
    partyId,
    expectedPartyRevision: await partyRevision(tx, partyId),
    operatorId,
    expectedEdits,
  });
  if (!readiness.ready) return { state: "open", departures };
  // Read now: issuing may have closed an emptied reopened bill.
  const bills = (await readBillsOfParties(tx, [partyId])).get(partyId)!;
  const closed = await closeParty(
    tx,
    partyId,
    bills
      .filter((row) => row.status === "open" && row.lines === 0)
      .map((row) => row.workingOrderId),
    operatorId,
    deps.attendance === undefined ? undefined : { recorder: deps.attendance },
    expectedEdits,
  );
  await handOverFinishedBills(tx, partyId);
  return { ...closed, departures };
}

/** Takes the bills' unserved dishes off service: those with a fired kitchen item not `madeHere`, or
 * with `everyDish` all of them, correcting the hold paper of the held ones. On a bill `operatorId`
 * left unpaid they carry the departure's own time, which is how `servedOrCharged` knows them. */
export async function stopDepartureKitchen(
  tx: Transaction,
  cfg: TradingContext,
  billIds: string[],
  operatorId: string | undefined,
  everyDish: boolean,
): Promise<{ kitchenBillIds: string[]; cancelledBillIds: string[] }> {
  const bills = await tx
    .select({ id: workingOrders.id })
    .from(workingOrders)
    .where(
      and(
        inArray(workingOrders.id, billIds),
        inArray(
          workingOrders.status,
          operatorId === undefined ? ["open", "settled"] : ["placed", "settled"],
        ),
        isNull(workingOrders.collectedAt),
      ),
    );
  const ids = bills.map((bill) => bill.id);
  const tickets = await tx
    .select({ ...getTableColumns(ticketItems), workingOrderId: workingOrderLines.workingOrderId })
    .from(ticketItems)
    .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
    .where(inArray(workingOrderLines.workingOrderId, ids));
  const remote = new Set(
    tickets.filter((item) => !item.madeHere).map((item) => item.workingOrderLineId),
  );
  const kitchenBillIds = [
    ...new Set(tickets.filter((item) => !item.madeHere).map((item) => item.workingOrderId)),
  ];
  const rows = await tx
    .select()
    .from(workingOrderLines)
    .where(inArray(workingOrderLines.workingOrderId, everyDish ? ids : kitchenBillIds));
  const dishes = rows.filter((line) => line.parentLineId === null);
  const priors = await tx
    .select()
    .from(lineServiceCancellations)
    .where(
      inArray(
        lineServiceCancellations.lineId,
        dishes.map((row) => row.id),
      ),
    );
  const work = await dishKitchenItems(
    tx,
    dishes.map((row) => row.id),
  );
  const taken = dishes.flatMap((dish) => {
    const off =
      dish.quantity -
      dish.servedQuantity -
      (priors.find((row) => row.lineId === dish.id)?.quantity ?? 0);
    return off > 0 &&
      (everyDish ||
        (work.get(dish.id) ?? []).some(
          (item) => remote.has(item.workingOrderLineId) && item.firedAt !== null,
        ))
      ? [{ dish, off }]
      : [];
  });
  const families = serviceCancellationFamilies(rows, taken, priors);
  let hold: Parameters<typeof enqueueServiceCancellation>[6];
  if (everyDish) {
    const groupIds = taken.flatMap(({ dish }) => dish.groupId ?? []);
    const groups = await tx.select().from(orderGroups).where(inArray(orderGroups.id, groupIds));
    const onPaper = groups.filter(
      (group) => group.state !== "held" || group.holdPrintedAt !== null,
    );
    hold = { groupOf: (dish) => onPaper.find((group) => group.id === dish.groupId) };
  }
  const cancelledBillIds = [...new Set(taken.map(({ dish }) => dish.workingOrderId))];
  for (const billId of cancelledBillIds) {
    const selected = families.filter(({ dish }) => dish.workingOrderId === billId);
    await enqueueServiceCancellation(tx, cfg, billId, selected, work, undefined, hold);
    const stoppedAt = (await departedAt(tx, billId, operatorId)) ?? nowIso();
    for (const family of selected)
      await writeServiceCancellations(
        tx,
        [family],
        operatorId,
        (work.get(family.dish.id) ?? []).some(
          (item) => (everyDish || remote.has(item.workingOrderLineId)) && isStarted(item.state),
        ),
        // A row that already holds a kept charge keeps its time, so it still counts as charged.
        family.prior?.cancelledAt ?? stoppedAt,
      );
  }
  return { kitchenBillIds, cancelledBillIds };
}

/** When `personId` recorded the bill as left unpaid, if it still is. */
async function departedAt(
  tx: Transaction,
  billId: string,
  personId: string | undefined,
): Promise<string | undefined> {
  if (personId === undefined) return undefined;
  const [departure] = await tx
    .select({ at: unpaidDepartures.recordedAt })
    .from(unpaidDepartures)
    .where(
      and(standingDeparture(unpaidDepartures, billId), eq(unpaidDepartures.recordedBy, personId)),
    );
  return departure?.at;
}

export async function insertDeparture(
  tx: Transaction,
  workingOrderId: string,
  saleId: SaleId,
  amount: Decimal,
  common: {
    partyId: string | null;
    reason: string;
    /** Both null for the day close, and only for it. */
    recordedBy: string | null;
    authorizedBy: string | null;
    source: SaleSource;
    deviceId: DeviceId | null;
  },
): Promise<RecordedDeparture[]> {
  const numbers = await readInvoiceNumbers(tx, [saleId]);
  const [row] = await tx
    .insert(unpaidDepartures)
    .values({
      ...common,
      workingOrderId,
      saleId,
      amount: decimalToCents(amount),
      recordedAt: nowIso(),
      reopenings: reopeningsByPerson(workingOrderId),
    })
    .returning({ id: unpaidDepartures.id });
  await completePrepaidBooking(tx, workingOrderId);
  return [{ id: row!.id, workingOrderId, saleId, invoiceNumber: numbers.get(saleId)!, amount }];
}
