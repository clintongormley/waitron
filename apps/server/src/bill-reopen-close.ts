import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import {
  correctionTargetFor,
  correctionTargetNamesACustomer,
  customerOfVersion,
  latestVersionOf,
  namesWaitingCustomer,
  readWaitingCustomers,
  storedCounterparty,
  type WaitingCustomer,
} from "@waitron/core";
import { sameCustomer } from "@waitron/country-packs";
import {
  billAdvances,
  billPayments,
  invoiceCorrections,
  billReopenings,
  correctivesOf,
  invoiceDeliveries,
  sales,
  withRecoverableWrite,
  workingOrderLines,
  workingOrders,
  type InvoiceCorrectionDelivery,
  type Transaction,
} from "@waitron/db";
import { payments } from "@waitron/payments";
import {
  AppError,
  centsToDecimal,
  decimalToCents,
  diskFullIn,
  hasCode,
  isAppError,
  saleId as brandSaleId,
  type Decimal,
  type SaleId,
  type SaleOrigin,
} from "@waitron/shared";
import { fileCorrectionIn } from "./invoice-corrections.js";
import { type BillFunds, ZERO } from "./bill-allocation.js";
import { coversBill, fundsOf, readBillFigures, readHeld } from "./bill-payment-rows.js";
import { issueIfFullyPaid } from "./bill-payment-settlement.js";
import { fileChange, fileWholeCredit } from "./bill-reopen-filing.js";
import {
  changeSinceLastClose,
  dishLinesStillCharged,
  productsChargedBeyondHeld,
  readLastClosed,
  type ReopenedBillChange,
} from "./bill-reopen-change.js";
import { readOrderInvoice } from "./cancel-credit.js";
import { refuseUnansweredCopiedBill } from "./copied-bill-mark.js";
import { readEmailNow, readShownCorrectiveDelivery } from "./corrective-delivery.js";
import { heldOf } from "./customer-reissue.js";
import { recordClosedByBox } from "./day-close-alert.js";
import { leaveOwing } from "./day-close-finish.js";
import {
  openedOrPaidBy,
  readySourceForDayClose,
  settleClosedWithNoTill,
} from "./day-close-reopened.js";
import { groupBy } from "./group-by.js";
import { productKey } from "./added-rows.js";
import { requestEmailDelivery } from "./invoice-delivery-actions.js";
import { readInvoiceDeliveryState } from "./invoice-delivery-status.js";
import { printsAsFullInvoice } from "./invoice-typing.js";
import { deliversAsFullInvoice } from "./invoice-selection.js";
import { pinnedAt } from "./issue-moment.js";
import { optionalDocument } from "./optional-document.js";
import { deliverOwedEarlier } from "./owed-earlier-documents.js";
import { billLinesToKeep, type KeptBillLines } from "./kept-bill-lines.js";
import { correctiveReceiptPrints, deliverPartialCorrective } from "./partial-corrective.js";
import { bumpPartyRevision } from "./parties.js";
import { refuseOtherEditor } from "./bill-editing.js";
import { assertBillHasNoUnsent } from "./bill-unsent.js";
import { chosenDelivery } from "./reopened-advance-correction.js";
import { isReopenedIn } from "./reopened-party-guard.js";
import { readCloseDelivery } from "./party-bill-reopen.js";
import { enqueueReceiptReprint } from "./receipt-again.js";
import { enqueueOriginalReceipt } from "./receipt-print.js";
import { recordReceiptUndelivered } from "./receipt-undelivered.js";
import { storedActingConfig } from "./request-config.js";
import { hasInvoice } from "./sent-order-open.js";
import { billCopiesOf, receiptDocumentsOf } from "./receipt-version.js";
import { correctionPrints } from "./restated-receipt-lines.js";
import type { TillSaleResult } from "./till-sale.js";
import { requireEconomicWrite } from "./trading-admission.js";
import {
  isDeviceConfig,
  type DeviceRequestConfig,
  type SaleOriginConfig,
  type TradingContext,
} from "./trading-context.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import { withTransactionUndone, withWriteUndone } from "./undone-write.js";
import { printOnDepartmentReceiptPrinter } from "./venue-print.js";
import { waitsForAnother } from "./waiting-customer.js";
import { fileWaitingCustomer } from "./waiting-customer-filing.js";
import type { TillSaleDeps } from "./working-order-context.js";
import { bumpRevisionKeepingPayment, refusePaymentInFlight } from "./working-order-edit-state.js";
import "./errors.js";

/** How a reopening was closed, as `bill_reopenings.closed_how` records it. */
export type ReopenCloseHow = "unchanged" | "printed" | "emailed" | "day_close" | "split";

/** How a reopened bill closes, and with it the reopened bills its dishes came from. */
export interface SourceClosing {
  /** False once money has moved, and at Finish table: a discount that no longer holds is written as
   * it stands (`crystalliseBillDiscounts`) instead of refused. */
  asked?: boolean;
  /** Closes without sending its correction, for a close about to be undone. */
  unsent?: true;
  /** As `crystalliseBillDiscounts` reads it, for the bill itself; not passed to its source bills. */
  chosenCardAllowed?: true;
}

/**
 * Closes the open reopening of `billId`: files what changed since the bill was last closed as one
 * correction, authorised by the reopening, and puts the bill back to the status it had before it
 * was reopened, `settled_at` as it was. A bill that was `placed` and now owes nothing settles.
 * `unchanged` refuses `bill.changed_since_last_close` when there is something to file; every other
 * `how` files what there is, or nothing. A `closing` function is asked before anything is filed.
 * A bill whose copied-bill question is unanswered is refused (`copied_bill.unanswered`), and so is
 * one whose dishes come to less than its advances (`bill.overpaid`), except at the day close. A bill holding no dish files
 * a whole credit of its invoice. A customer waiting on it counts as something to file, and is filed
 * last ({@link fileWaitingCustomer}); a correction naming them is not filed again there, and the answer's `correctiveSaleId` is null. Every other reopened bill {@link nextSource} finds closes first
 * ({@link closeReopenedSourcesFirst}), but those in `closingAbove`.
 *
 * Filing and closing are one transaction: core cannot tell a correction already filed under an
 * open reopening from a new one until `corrective_sale_id` names it.
 */
export async function closeReopenedBill(
  tx: Transaction,
  live: TillSaleDeps,
  cfg: SaleOriginConfig,
  billId: string,
  closing:
    | ReopenCloseHow
    | ((changed: boolean, waiting: WaitingCustomer | undefined) => Promise<ReopenCloseHow>),
  operator: { personId: string | null },
  closingAbove: ReadonlySet<string> = new Set(),
  sources: SourceClosing = {},
): Promise<{ reopeningId: string; reopenedBy: string | null; correctiveSaleId: SaleId | null }> {
  // One reading for the whole close: `paymentCorrectionAtClose` finds what it filed by its `closedAt`.
  const reading = live.clock.now();
  const deps = { ...live, clock: pinnedAt(live.clock, reading) };
  await requireEconomicWrite(tx, cfg, deps.admission);
  await deps.backend.refuseUntilRecordable(tx, reading);
  const reopening = await openReopeningOf(tx, billId);
  await refuseUnansweredCopiedBill(tx, [billId]);
  await closeReopenedSourcesFirst(
    tx,
    deps,
    cfg,
    billId,
    { ...sources, chosenCardAllowed: undefined, personId: operator.personId },
    closingAbove,
  );
  const waiting = await waitingAdvanceCorrections(tx, billId);
  const pressed =
    waiting.length === 1
      ? await pressedForOnlyPayer(tx, deps, cfg, billId, waiting[0]!)
      : undefined;
  for (const { source, deviceId, advanceCorrectionId, billPaymentId } of waiting)
    await fileCorrectionIn(
      tx,
      deps,
      isDeviceConfig(cfg) ? cfg : storedActingConfig(cfg, { source, deviceId }),
      advanceCorrectionId,
      { advanceCorrectionId, billPaymentId },
      operator.personId,
      isDeviceConfig(cfg) ? cfg.origin : null,
      undefined,
      pressed,
    );
  // Pricing a bill with no dish for issue is refused (`sale.empty_basket`).
  const change = (await holdsADish(tx, billId))
    ? await changeSinceLastClose(tx, deps, cfg, billId, {
        asked: sources.asked,
        chosenCardAllowed: sources.chosenCardAllowed,
        closing: { reopenedAt: reopening.reopenedAt },
      })
    : null;
  const customer = (await readWaitingCustomers(tx, [billId])).get(billId);
  const changed = change === null || change.changed || customer !== undefined;
  const how = typeof closing === "function" ? await closing(changed, customer) : closing;
  if (how === "unchanged" && changed)
    throw new AppError("bill.changed_since_last_close", { workingOrderId: billId });
  const correctiveSaleId =
    change === null
      ? await fileWholeCredit(tx, deps, cfg, billId, reopening.id)
      : change.changed
        ? await fileChange(tx, deps, cfg, change, reopening.id).catch((error: unknown) => {
            if (!isAppError(error) || !hasCode(error, "sale.correction_exceeds_total")) throw error;
            throw new AppError(error.code, { ...error.params, workingOrderId: billId });
          })
        : null;
  const named =
    correctiveSaleId && (await namesWaitingCustomer(tx, reopening.versionId, correctiveSaleId));
  const filed = named ? correctiveSaleId : undefined;

  // While the bill is still open, which is the only status whose revision moves.
  await bumpRevisionKeepingPayment(tx, [billId]);
  // The reopening first: the bill's trigger refuses its status while the reopening is open.
  const closed = {
    closedAt: deps.clock.now().instant.toISOString(),
    closedBy: operator.personId,
    closedHow: how,
    correctiveSaleId,
  };
  const close = async (printedLines: KeptBillLines | null) => {
    await tx
      .update(billReopenings)
      .set({ ...closed, printedLines })
      .where(eq(billReopenings.id, reopening.id));
  };
  if (
    change === null ||
    correctiveSaleId === null ||
    !(await closeKeepingLines(tx, deps, billId, change, correctiveSaleId, close))
  )
    await close(null);
  await tx
    .update(workingOrders)
    .set({ status: reopening.statusBefore, settledAt: reopening.settledAtBefore })
    .where(eq(workingOrders.id, billId));
  if (reopening.partyId !== null) await bumpPartyRevision(tx, reopening.partyId);
  if (reopening.statusBefore === "placed") {
    if (isDeviceConfig(cfg))
      await issueIfFullyPaid(tx, deps, cfg, billId, operator.personId ?? undefined, {
        closeZero: true,
      });
    else await settleClosedWithNoTill(tx, deps, cfg, billId, reopening.countsAt);
  }
  if (customer !== undefined) {
    const sending = { ...operator, unsent: sources.unsent, reopeningId: reopening.id, filed };
    await fileWaitingCustomer(tx, deps, cfg, billId, customer, sending);
  }
  const toSend = filed ? null : correctiveSaleId;
  return { reopeningId: reopening.id, reopenedBy: reopening.reopenedBy, correctiveSaleId: toSend };
}

/**
 * Closes the open reopening of `billId`: `unchanged`, sending nothing, when there is nothing to
 * file; otherwise its correction is delivered as {@link closeAndDeliverReopenedBill} does. `asked`
 * and `chosenCardAllowed` are {@link SourceClosing}'s.
 */
export async function closeSettledReopenedBill(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  billId: string,
  personId: string | null,
  asked: boolean,
  chosenCardAllowed?: true,
): Promise<void> {
  await closeAndDeliverReopenedBill(
    tx,
    deps,
    cfg,
    billId,
    personId,
    (changed, emailing) => (!changed ? "unchanged" : emailing ? "emailed" : "printed"),
    undefined,
    { asked, chosenCardAllowed },
  );
}

/**
 * Closes the open reopening of `billId` as `howFor` names it, then delivers the correction the
 * close filed, if any: emailed to the address `cfg.receiptWay` chooses for this bill (unless
 * another customer waits), or with no choice to the recipient {@link readCloseDelivery} names, when
 * this box can email it now and `personId` is known. When it is not emailed so, a `split` close
 * whose `personId` is known sends it by {@link deliverSplitCorrection}; any other prints it where
 * {@link correctiveReceiptPrints} says it prints, else lists it as not delivered and logs that.
 * With no till, the email names whoever reopened the bill, else {@link openedOrPaidBy}, and what is
 * not emailed goes by {@link printOnDepartmentReceiptPrinter}. A failure to choose or send never
 * undoes the close, nor the payment or refund it is part of.
 */
export async function closeAndDeliverReopenedBill(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: SaleOriginConfig,
  billId: string,
  personId: string | null,
  howFor: (changed: boolean, emailing: boolean) => ReopenCloseHow,
  closingAbove: ReadonlySet<string> = new Set(),
  sources: SourceClosing = {},
): Promise<void> {
  let emailTo = null as string | null;
  const chosen = cfg.receiptWay?.billId === billId ? cfg.receiptWay : undefined;
  let how = null as ReopenCloseHow | null;
  const { reopeningId, reopenedBy, correctiveSaleId } = await closeReopenedBill(
    tx,
    deps,
    cfg,
    billId,
    // Read before the correction is filed, which is then the newest document itself.
    async (changed, waiting) => {
      // An address typed while another customer waits is for their invoice, so the dishes' correction goes
      // as it would with none typed.
      const theirs =
        chosen?.email != null && waiting !== undefined && (await waitsForAnother(tx, waiting));
      if (changed && (personId !== null || !isDeviceConfig(cfg)))
        emailTo = await readEmailToOrWarn(tx, deps, billId, theirs ? undefined : chosen);
      return (how = howFor(changed, theirs || emailTo !== null));
    },
    { personId },
    closingAbove,
    sources,
  );
  if (correctiveSaleId === null) return;
  // A delivery by email names a person, even when nobody closed the bill.
  const sender = isDeviceConfig(cfg)
    ? personId
    : (reopenedBy ?? (await openedOrPaidBy(tx, billId)));
  if (emailTo !== null && sender !== null) {
    const recipient = emailTo;
    const emailed = await optionalDocument(
      tx,
      "emailCorrectiveReceipt",
      correctiveSaleId,
      async () => {
        await emailClosedBill(tx, billId, correctiveSaleId, {
          recipient,
          requestKey: reopeningId,
          personId: sender,
          // Already answered for this close.
          transport: () => Promise.resolve(true),
        });
        return true;
      },
    );
    if (emailed === true) return;
  }
  if (!isDeviceConfig(cfg))
    return printOnDepartmentReceiptPrinter(tx, deps, cfg, correctiveSaleId, sender);
  if (how === "split" && personId !== null)
    return deliverSplitCorrection(tx, deps, cfg, correctiveSaleId, personId, emailTo !== null);
  const printed = await optionalDocument(
    tx,
    "enqueueCorrectiveReceipt",
    correctiveSaleId,
    async () => {
      if (!(await correctiveReceiptPrints(tx, cfg))) return false;
      return (await queueBillOriginal(tx, deps, cfg, correctiveSaleId, personId)) !== "not_queued";
    },
  );
  if (printed === true) return;
  await recordReceiptUndelivered(tx, correctiveSaleId, personId);
  warnOfClose(deps, "bill.reopened_close_not_sent", { billId, saleId: correctiveSaleId });
}

/**
 * Sends `saleId`, the correction a `split` close filed, by {@link deliverPartialCorrective}: a full
 * invoice's the way {@link readShownCorrectiveDelivery} answers, email left out once `emailFailed`.
 * It is listed as not delivered when that leaves no record of an attempt.
 */
async function deliverSplitCorrection(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  saleId: SaleId,
  personId: string,
  emailFailed: boolean,
): Promise<void> {
  // `saleId` itself has no way yet, so the read passes over it.
  const full = await optionalDocument(tx, "sendFiledCorrective", saleId, async () => {
    const [filed] = await tx
      .select({
        counterpartyTaxId: sales.counterpartyTaxId,
        corrects: sales.correctsSaleId,
      })
      .from(sales)
      .where(eq(sales.id, saleId));
    if (!deliversAsFullInvoice(filed!)) return null;
    const target = brandSaleId(filed!.corrects!);
    const email = emailFailed ? {} : deps;
    return { way: await readShownCorrectiveDelivery(tx, email, cfg, target, target) };
  });
  await deliverPartialCorrective(
    tx,
    deps,
    cfg,
    { saleId, fullInvoice: full != null },
    { id: saleId, requestedBy: personId, delivery: full?.way ?? null, personAsked: true },
  );
  if (full != null) await recordReceiptUndelivered(tx, saleId, personId);
}

/**
 * Refuses what would stop {@link closeReopenedBillFirst} closing whichever of `billIds` is still
 * reopened, writing nothing: `draft.taken_over` while someone other than `personId` edits it and
 * `bill.unsent_dishes` while a dish waits to be sent, which the close would strand; then
 * `bill.refund_in_progress` or `order.payment_in_flight` while its money is moving, which the close
 * would file around.
 */
export async function refuseClosingFirst(
  tx: Transaction,
  billIds: readonly string[],
  personId: string,
): Promise<void> {
  for (const billId of billIds)
    if (await isReopenedIn(tx, null, billId)) await refuseClosing(tx, billId, personId);
}

export async function refuseClosing(
  tx: Transaction,
  billId: string,
  personId: string,
): Promise<void> {
  await refuseOtherEditor(tx, billId, personId);
  await assertBillHasNoUnsent(tx, billId);
  await refusePaymentInFlight(tx, [billId]);
}

/**
 * Closes the reopened bill `billId` as {@link closeSettledReopenedBill} does, after refusing as
 * {@link refuseClosingFirst} does.
 */
export async function closeReopenedBillFirst(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  billId: string,
  personId: string,
): Promise<void> {
  await refuseClosing(tx, billId, personId);
  await closeSettledReopenedBill(tx, deps, cfg, billId, personId, true);
}

/** The address `chosen` names, or with no choice {@link readCloseDelivery}'s, when this box can
 * email it now. */
async function readEmailTo(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "invoiceEmailAvailable">,
  billId: string,
  chosen?: { email: string | null },
): Promise<string | null> {
  const { newest, emailedTo } = (await readCloseDelivery(tx, billId))!;
  const address = chosen === undefined ? emailedTo : chosen.email;
  if (address === null) return null;
  return (await readEmailNow(tx, deps, newest)).emailAvailable ? address : null;
}

/** {@link readEmailTo}, or none, logged, when it cannot be read. */
async function readEmailToOrWarn(
  tx: Transaction,
  deps: TillSaleDeps,
  billId: string,
  chosen?: { email: string | null },
): Promise<string | null> {
  return withRecoverableWrite(
    tx,
    () => readEmailTo(tx, deps, billId, chosen),
    () => {
      warnOfClose(deps, "bill.reopened_close_email_unread", { billId });
      return null;
    },
  );
}

/** The way staff pressed, for the correction of a payment's own receipt: only on a bill with that one
 * payment and no other customer waiting, whose own invoice names no other customer than the receipt,
 * since an address typed may otherwise be somebody else's, and an email only when this box can email
 * it now. */
async function pressedForOnlyPayer(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: SaleOriginConfig,
  billId: string,
  correcting: { billPaymentId: string; receiptId: string },
): Promise<InvoiceCorrectionDelivery | undefined> {
  const choice = cfg.receiptWay;
  if (choice?.billId !== billId) return undefined;
  const received = await tx
    .select({ id: billPayments.id })
    .from(billPayments)
    .where(and(eq(billPayments.workingOrderId, billId), eq(billPayments.state, "received")));
  if (received.length !== 1 || received[0]!.id !== correcting.billPaymentId) return undefined;
  const waiting = (await readWaitingCustomers(tx, [billId])).get(billId);
  if (waiting !== undefined && (await waitsForAnother(tx, waiting))) return undefined;
  const own = await customerNamedOn(tx, (await readOrderInvoice(tx, billId))!.id);
  const payer = await customerNamedOn(tx, brandSaleId(correcting.receiptId));
  if (own !== null && payer !== null && !sameCustomer(own, payer)) return undefined;
  if (choice.email !== null && (await readEmailToOrWarn(tx, deps, billId, choice)) === null)
    return undefined;
  return chosenDelivery(tx, cfg, choice);
}

/** The customer the latest version of `saleId`, or of the full invoice made from it, names. */
async function customerNamedOn(tx: Transaction, saleId: SaleId) {
  const latest = await latestVersionOf(tx, await correctionTargetFor(tx, saleId));
  return storedCounterparty(await customerOfVersion(tx, latest));
}

/** The correction closing a reopened bill now would file, whether or not it was paid before. */
export interface CorrectionDue {
  /** The document there is now is a full invoice. */
  fullInvoice: boolean;
  /** While a customer waits: whether the close issues a new invoice or corrects the one there is. */
  files?: WaitingCustomer["files"];
  /** The address {@link closeSettledReopenedBill} would email it to with no choice. */
  emailedTo?: string;
}

/**
 * The correction due on `billId`, its address only with `showAddress`, or `nothingToCorrect` when
 * the reopened bill is as it was last closed and nobody waits on it. Another customer who waits, or
 * any on an invoice the authority refused ({@link heldOf}), is offered only the address chosen at the
 * change, never the old customer's. Neither for a bill not reopened, nor for one whose
 * change cannot be worked out. A discount that no longer holds is not refused: the refund this is
 * read for closes the bill with it as it stands.
 * Working it out writes the bill's discounts, so all of it is undone.
 */
export async function readCorrectionDue(
  deps: TillSaleDeps,
  cfg: SaleOriginConfig,
  billId: string,
  showAddress: boolean,
): Promise<{ correctionDue?: CorrectionDue; nothingToCorrect?: true }> {
  // Most bills are not reopened, and this read takes no write lock.
  if (!(await isReopenedIn(deps.db, null, billId))) return {};
  try {
    return await withTransactionUndone(deps.db, async (tx) => {
      if (!(await isReopenedIn(tx, null, billId))) return {};
      let waiting = (await readWaitingCustomers(tx, [billId])).get(billId);
      // The close files an advance's waiting correction before it compares the bill.
      if (
        waiting === undefined &&
        (await waitingAdvanceCorrections(tx, billId)).length === 0 &&
        (await holdsADish(tx, billId)) &&
        !(await changeSinceLastClose(tx, deps, cfg, billId, { asked: false })).changed
      )
        return { nothingToCorrect: true };
      if (waiting !== undefined) {
        const { advances } = await readHeld(tx, [billId]);
        // A bill left at nothing takes no customer. Its payments on account do not count: one may
        // still be refunded first, which leaves an invoice to issue.
        if (decimalToCents((await readBillFigures(tx, billId, advances)).meal) === 0)
          waiting = undefined;
      }
      const { id } = (await readOrderInvoice(tx, billId))!;
      const fullInvoice = await correctionTargetNamesACustomer(tx, id);
      const way = waiting?.delivery?.way;
      const email = way?.medium === "email" ? way.recipient : null;
      const theirs =
        waiting !== undefined &&
        ((await waitsForAnother(tx, waiting)) || (await heldOf(tx, deps, cfg, id)) === "nothing");
      const chosen = email !== null || theirs ? { email } : undefined;
      const emailedTo = showAddress ? await readEmailTo(tx, deps, billId, chosen) : null;
      return {
        correctionDue: {
          fullInvoice,
          ...(waiting && { files: waiting.files }),
          ...(emailedTo === null ? {} : { emailedTo }),
        },
      };
    });
  } catch (error) {
    if (isAppError(error)) return {};
    throw error;
  }
}

/** Logs `event` about a close. */
export function warnOfClose(
  deps: Pick<TillSaleDeps, "log">,
  event: string,
  fields: Record<string, unknown>,
): void {
  try {
    deps.log?.("warn", event, fields);
  } catch {
    // Reporting must not undo the close.
  }
}

/**
 * Closes the open reopening of `billId` as {@link closeAndDeliverReopenedBill} does, printing what
 * it files. With no customer waiting, it also prints the bill's receipts again when it filed
 * nothing, then the bill's earlier documents still owed. A till that cannot print closes all the
 * same: what it filed and those earlier documents are listed as not delivered. The caller sets
 * `cfg.printsNothing` for one that may not. `howFor` is asked as there.
 */
export async function closeAndPrintReopenedBill(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  billId: string,
  personId: string,
  howFor: (changed: boolean) => ReopenCloseHow,
): Promise<void> {
  const waits = (await readWaitingCustomers(tx, [billId])).has(billId);
  const printing = { ...cfg, receiptWay: { billId, email: null } };
  let filed = false;
  await closeAndDeliverReopenedBill(tx, deps, printing, billId, personId, (changed) => {
    filed = changed;
    return howFor(changed);
  });
  if (waits) return;
  const own = await ownSaleOf(tx, billId);
  const { documents, owedEarlier } = await billCopiesOf(deps.backend, tx, cfg, billId, own);
  if (!(await correctiveReceiptPrints(tx, cfg))) {
    for (const { saleId } of owedEarlier) await recordReceiptUndelivered(tx, saleId, personId);
    return;
  }
  const printAgain = (saleId: SaleId, ticket: TillSaleResult) =>
    enqueueReceiptReprint(tx, cfg, ticket, saleId, undefined, personId);
  if (!filed)
    for (const { saleId, readTicket } of documents) {
      const ticket = await readTicket();
      if (
        !(await owesInvoiceOriginal(tx, saleId, ticket)) ||
        typeof (await queueBillOriginal(tx, deps, cfg, saleId, personId, true)) === "string"
      )
        await printAgain(saleId, ticket);
    }
  await deliverOwedEarlier(tx, owedEarlier, personId, async ({ saleId, readTicket }) =>
    printAgain(saleId, await readTicket()),
  );
}

async function owesInvoiceOriginal(tx: Transaction, saleId: SaleId, ticket: TillSaleResult) {
  if (!printsAsFullInvoice(ticket.invoiceType)) return false;
  const state = await readInvoiceDeliveryState(tx, saleId, { emailAvailable: false });
  return !state!.status.originalCompleted;
}

async function queueBillOriginal(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "backend">,
  cfg: DeviceRequestConfig,
  saleId: SaleId,
  personId: string | null,
  retryInvoice = false,
) {
  return enqueueOriginalReceipt(
    tx,
    cfg,
    await readTransactionReceipt(deps.backend, tx, cfg, saleId),
    saleId,
    { personId, retryInvoice },
  );
}

/**
 * Emails the bill a close just closed to `request.recipient`, as the till's receipt email does
 * ({@link requestEmailDelivery}): the correction it filed, or, when it filed none, each document
 * {@link receiptDocumentsOf} names. Refuses `invoice_delivery.email_unavailable` when this box cannot send it now,
 * and `submission.id_reused` when one of those documents already has a delivery under
 * `request.requestKey`, which would otherwise answer for that earlier delivery in place of sending.
 */
export async function emailClosedBill(
  tx: Transaction,
  billId: string,
  correctiveSaleId: SaleId | null,
  request: Parameters<typeof requestEmailDelivery>[2],
): Promise<void> {
  const documents =
    correctiveSaleId === null
      ? await receiptDocumentsOf(tx, billId, await ownSaleOf(tx, billId))
      : [correctiveSaleId];
  const [used] = await tx
    .select({ id: invoiceDeliveries.id })
    .from(invoiceDeliveries)
    .where(
      and(
        inArray(invoiceDeliveries.saleId, documents),
        eq(invoiceDeliveries.requestKey, request.requestKey),
      ),
    )
    .limit(1);
  if (used !== undefined)
    throw new AppError("submission.id_reused", { submissionId: request.requestKey });
  for (const saleId of documents) await requestEmailDelivery(tx, saleId, request);
}

/** The id of closed bill `billId`'s own sale. */
export async function ownSaleOf(tx: Transaction, billId: string): Promise<string> {
  const [own] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.workingOrderId, billId));
  return own!.id;
}

/** Runs `close` with the lines of `change`, kept beside its correction `saleId`, and answers whether
 * it did. False, and logged, when {@link correctionPrints} refuses them or when building, checking
 * or storing them fails, any writes undone: a card may already have been charged. */
async function closeKeepingLines(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "log">,
  billId: string,
  change: ReopenedBillChange,
  saleId: SaleId,
  close: (lines: KeptBillLines) => Promise<void>,
): Promise<boolean> {
  let failure: { error?: string } = {};
  const kept = await withRecoverableWrite(
    tx,
    async () => {
      const lines = await billLinesToKeep(tx, change);
      if (!(await correctionPrints(tx, saleId, lines))) return false;
      await close(lines);
      return true;
    },
    (error) => {
      failure = { error: String(error) };
      return false;
    },
  );
  if (!kept) warnOfClose(deps, "bill.receipt_lines_not_kept", { billId, saleId, ...failure });
  return kept;
}

async function openReopeningOf(tx: Transaction, billId: string) {
  const [bill] = await tx
    .select({
      partyId: workingOrders.partyId,
      openedAt: workingOrders.trustedOpenedAt,
      reopening: {
        id: billReopenings.id,
        versionId: billReopenings.reopenedVersionId,
        statusBefore: billReopenings.statusBefore,
        settledAtBefore: billReopenings.settledAtBefore,
        reopenedAt: billReopenings.reopenedAt,
        reopenedBy: billReopenings.reopenedBy,
        byClose: billReopenings.reopenedByClose,
      },
    })
    .from(workingOrders)
    .leftJoin(
      billReopenings,
      and(eq(billReopenings.workingOrderId, workingOrders.id), isNull(billReopenings.closedAt)),
    )
    .where(eq(workingOrders.id, billId));
  if (bill === undefined) throw new AppError("working_order.not_found", { workingOrderId: billId });
  if (bill.reopening === null) throw new AppError("bill.not_reopened", { workingOrderId: billId });
  // The day close reopens a bill after its day has ended, only to take off a dish never sent.
  const countsAt = bill.reopening.byClose ? bill.openedAt! : bill.reopening.reopenedAt;
  return { partyId: bill.partyId, ...bill.reopening, countsAt };
}

async function holdsADish(tx: Transaction, billId: string): Promise<boolean> {
  const [dish] = await tx
    .select({ id: workingOrderLines.id })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, billId))
    .limit(1);
  return dish !== undefined;
}

/**
 * Closes, as `split`, every still-reopened bill {@link nextSource} finds for `billId`, oldest first,
 * so no dish is charged on two live receipts once `billId` issues, delivering each correction as {@link closeAndDeliverReopenedBill} does. Bills in
 * `closing` are being closed further up the same call and are left to it. The day close first makes
 * each ready ({@link readySourceForDayClose}), closes it naming nobody, writing a discount that no
 * longer holds as it stands, records that the box closed it, and marks one whose day has ended left unpaid if it owes
 * ({@link leaveOwing}). Refuses `bill.reopened` for such a bill when `cfg` is neither a
 * device's nor the day close's, or when the day close may not close it.
 */
export async function closeReopenedSourcesFirst(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: TradingContext & { origin: SaleOrigin },
  billId: string,
  { personId: askedBy, ...asked }: SourceClosing & { personId: string | null },
  closing: ReadonlySet<string> = new Set(),
): Promise<void> {
  const excluded = new Set([...closing, billId]);
  const { origin } = cfg;
  const dayClose = origin.source === "business_day_close";
  const personId = dayClose ? null : askedBy;
  const how = dayClose ? { ...asked, asked: false } : asked;
  for await (const source of reopenedSources(tx, billId, excluded)) {
    if (origin.source !== "device" && origin.source !== "business_day_close")
      throw new AppError("bill.reopened", { workingOrderId: source });
    const closer = { ...cfg, origin };
    const ready = dayClose ? await readySourceForDayClose(tx, deps, closer, source) : undefined;
    // Either closes `source`'s own sources first, through this function.
    if (how.unsent)
      await closeReopenedBill(tx, deps, closer, source, "split", { personId }, excluded, how);
    else
      await closeAndDeliverReopenedBill(
        tx,
        deps,
        closer,
        source,
        personId,
        () => "split",
        excluded,
        how,
      );
    if (ready !== undefined)
      await (ready.due ? leaveOwing : recordClosedByBox)(tx, deps, closer, source, ready.takenOff);
  }
}

/**
 * Refuses what {@link closeReopenedSourcesFirst} would for `billId`, leaving nothing written, so a
 * payment that closes those bills is refused before any money moves: it closes them as the payment
 * would, but for sending their corrections, and undoes it.
 */
export async function refuseSourcesNotClosing(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: TradingContext & { origin: SaleOrigin },
  billId: string,
  asked = true,
): Promise<void> {
  await withWriteUndone(tx, () =>
    closeReopenedSourcesFirst(tx, { ...deps, log: undefined }, cfg, billId, {
      asked,
      personId: null,
      unsent: true,
    }),
  );
}

/** A pending bill payment, joined to its card, whose card may yet be charged. */
const mayBeCharged = and(
  eq(billPayments.state, "pending"),
  or(isNull(payments.id), inArray(payments.state, ["initiated", "attempting"])),
);

/**
 * Refuses `order.payment_in_flight`, naming the bill the card waits on, when the reopened bill
 * `billId`, as it now stands, would stop payments whose cards may yet be charged, and which could
 * issue their own bill's invoice, from closing it first ({@link closeReopenedSourcesFirst}). A card
 * already charged refuses nothing here: only a change to the bill can let it complete.
 */
export async function refuseStoppingPendingPayment(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: SaleOriginConfig,
  billId: string,
): Promise<void> {
  const paying = await tx
    .selectDistinct({ id: billPayments.workingOrderId })
    .from(billPayments)
    .leftJoin(payments, eq(payments.billPaymentId, billPayments.id))
    .where(mayBeCharged);
  for (const { id } of paying) {
    if (id === billId || !(await closesBefore(tx, id, new Set([id]))).has(billId)) continue;
    if (!(await issuesWhenTaken(tx, id))) continue;
    try {
      await refuseSourcesNotClosing(tx, deps, cfg, id, false);
    } catch (error) {
      if (!isAppError(error) || diskFullIn(error)) throw error;
      throw new AppError("order.payment_in_flight", { workingOrderId: id });
    }
  }
}

/** Whether the cards bill `id` waits on may leave it paid in full once taken ({@link mayCoverBill}). */
async function issuesWhenTaken(tx: Transaction, id: string): Promise<boolean> {
  const { held, advances } = await readHeld(tx, [id]);
  const { meal } = await readBillFigures(tx, id, advances);
  return mayCoverBill(tx, { invoiced: await hasInvoice(tx, id) }, fundsOf(id, meal, held), ZERO);
}

/**
 * Whether paying `applied` covers the bill ({@link coversBill}), by itself or with any of the cards
 * staff chose to replace that may yet be charged, which `funds` do not count.
 */
export async function mayCoverBill(
  tx: Transaction,
  payable: { invoiced?: boolean },
  funds: BillFunds,
  applied: Decimal,
): Promise<boolean> {
  if (coversBill(payable, funds, applied)) return true;
  const replaced = await tx
    .select({ applied: billPayments.applied })
    .from(billPayments)
    .leftJoin(payments, eq(payments.billPaymentId, billPayments.id))
    .where(
      and(
        eq(billPayments.workingOrderId, funds.workingOrderId),
        eq(billPayments.readerChoice, "replace"),
        mayBeCharged,
      ),
    );
  const left =
    decimalToCents(funds.total) - decimalToCents(funds.received) - decimalToCents(funds.reserved);
  const sums = new Set([decimalToCents(applied)]);
  for (const card of replaced)
    for (const sum of [...sums]) if (sum + card.applied <= left) sums.add(sum + card.applied);
  return [...sums].some((sum) => coversBill(payable, funds, centsToDecimal(sum)));
}

/** `found` with every reopened bill closing `billId`'s sources would close, their own included. */
export async function closesBefore(
  tx: Transaction,
  billId: string,
  found: Set<string>,
): Promise<ReadonlySet<string>> {
  for await (const source of reopenedSources(tx, billId, found))
    await closesBefore(tx, source, found);
  return found;
}

/**
 * Each still-reopened bill {@link nextSource} finds for `billId` outside `excluded`, added to
 * `excluded` as it is yielded; read again after the caller is done with each, as closing one may
 * close another this bill also took dishes from.
 */
async function* reopenedSources(
  tx: Transaction,
  billId: string,
  excluded: Set<string>,
): AsyncGenerator<string> {
  for (let source = await nextSource(tx, billId, excluded); source !== undefined;) {
    excluded.add(source);
    yield source;
    source = await nextSource(tx, billId, excluded);
  }
}

async function nextSource(
  tx: Transaction,
  billId: string,
  excluded: ReadonlySet<string>,
): Promise<string | undefined> {
  // Every reopened bill, oldest reopening first, that still charges, as its own close would read
  // it, a dish now on `billId` or one a dish there was split off, where its receipt or a
  // corrective of it linked that dish; or, by product, a dish there that none of its rows links,
  // where the bill is of the same party, `billId` holds items paid for from it, or it holds a line
  // one on `billId` was split off. Nothing records where a line moved whole came from, so a
  // reopened bill of the same party charging a product beyond what it holds closes first. So does
  // the bill `billId`, with no receipt yet, holds items paid for from: a dish whose own row was
  // taken off when it joined a set menu is still charged there, in the menu's price.
  const open = sql`r.closed_at is null
    and r.working_order_id not in (select value from json_each(${JSON.stringify([...excluded])}))`;
  const family = sql`(filed.id = own.id or ${correctivesOf(sql`filed`, sql`own.id`)})`;
  const { rows } = await tx.execute<{ id: string; dish: string | null; paid: number }>(sql`
    with recursive dish(id) as (
      select id from working_order_lines where working_order_id = ${billId}
      union
      select line.split_from from working_order_lines line join dish on line.id = dish.id
      where line.split_from is not null
    )
    select r.working_order_id as id, dish.id as dish, r.rowid as seq, 0 as paid
    from bill_reopenings r join sales own on own.working_order_id = r.working_order_id join dish
    where ${open} and exists (
      select 1 from sale_line_dishes link
      join sale_lines sl on sl.id = link.sale_line_id
      join sales filed on filed.id = sl.sale_id
      where link.dish_line_id = dish.id and ${family})
    union all
    select r.working_order_id, null, r.rowid, 1
    from bill_reopenings r join working_orders bill on bill.items_paid_from = r.working_order_id
    where ${open} and bill.id = ${billId}
      and not exists (select 1 from sales where working_order_id = bill.id)
    union all
    select r.working_order_id, null, r.rowid, 0
    from bill_reopenings r join sales own on own.working_order_id = r.working_order_id
    join working_orders source on source.id = r.working_order_id
    join working_orders bill on bill.id = ${billId}
    where ${open} and (source.party_id = bill.party_id or bill.items_paid_from = source.id
      or exists (select 1 from dish join working_order_lines line on line.id = dish.id
        where line.working_order_id = source.id))
    and exists (
      select 1 from sale_lines sl join sales filed on filed.id = sl.sale_id
      join working_order_lines held on held.working_order_id = ${billId}
        and held.product_id is sl.product_id and held.name = sl.name
        and held.variant_name is sl.variant_name
      where ${family} and sl.corrects_line_id is null
        and not exists (select 1 from sale_line_dishes link where link.sale_line_id = sl.id))
    order by seq`);
  const products = rows.some(({ dish }) => dish === null)
    ? new Set(
        (
          await tx
            .select({
              productId: workingOrderLines.productId,
              name: workingOrderLines.name,
              variantName: workingOrderLines.variantName,
            })
            .from(workingOrderLines)
            .where(eq(workingOrderLines.workingOrderId, billId))
        ).map(productKey),
      )
    : new Set<string>();
  for (const [id, lines] of groupBy(rows, (row) => row.id)) {
    const lastClosed = await readLastClosed(tx, id);
    if (lines.some(({ paid }) => paid === 1)) return id;
    const dishes = lines.flatMap(({ dish }) => (dish === null ? [] : [dish]));
    if (dishes.length > 0) {
      const charged = dishLinesStillCharged(lastClosed);
      if (dishes.some((dish) => charged.has(dish))) return id;
    }
    if (dishes.length < lines.length)
      for (const product of await productsChargedBeyondHeld(tx, lastClosed))
        if (products.has(product)) return id;
  }
  return undefined;
}

export function waitingAdvanceCorrections(tx: Transaction, billId: string) {
  return tx
    .select({
      advanceCorrectionId: invoiceCorrections.id,
      billPaymentId: billPayments.id,
      receiptId: billAdvances.advanceSaleId,
      source: invoiceCorrections.source,
      deviceId: invoiceCorrections.deviceId,
    })
    .from(billPayments)
    .innerJoin(billAdvances, eq(billAdvances.billPaymentId, billPayments.id))
    .innerJoin(
      invoiceCorrections,
      eq(invoiceCorrections.originalSaleId, billAdvances.advanceSaleId),
    )
    .where(and(eq(billPayments.workingOrderId, billId), eq(invoiceCorrections.state, "open")));
}
