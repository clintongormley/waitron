import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  correctionTargetFor,
  correctionTargetNamesACustomer,
  recordCorrection,
  type RestatementRequest,
} from "@waitron/core";
import {
  billAdvances,
  billPayments,
  invoiceCorrections,
  billReopenings,
  correctivesOf,
  invoiceDeliveries,
  readLiveSeriesIdTx,
  sales,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { prepareIssueClock } from "@waitron/fiscal";
import { AppError, isAppError, seriesId as brandSeriesId, type SaleId } from "@waitron/shared";
import { fileCorrectionIn } from "./invoice-corrections.js";
import { issueIfFullyPaid } from "./bill-payment-settlement.js";
import { fullInvoiceCorrectionFields } from "./bill-reopen-full-invoice.js";
import {
  changeSinceLastClose,
  dishLinesStillCharged,
  type ReopenedBillChange,
} from "./bill-reopen-change.js";
import { readOrderInvoice, wholeCreditOf } from "./cancel-credit.js";
import { refuseUnansweredCopiedBill } from "./copied-bill-mark.js";
import { readEmailNow } from "./corrective-delivery.js";
import { groupBy } from "./group-by.js";
import { requestEmailDelivery } from "./invoice-delivery-actions.js";
import { linkSaleDishes } from "./order-portions.js";
import { correctiveReceiptPrints } from "./partial-corrective.js";
import { bumpPartyRevision } from "./parties.js";
import { refuseOtherEditor } from "./bill-editing.js";
import { assertBillHasNoUnsent } from "./bill-unsent.js";
import { isReopenedIn } from "./reopened-party-guard.js";
import { readCloseDelivery } from "./party-bill-reopen.js";
import {
  deviceMayPrintReceipts,
  enqueueOriginalReceipt,
  enqueueReceiptReprint,
  resolveReceiptPrinter,
} from "./receipt-print.js";
import { recordReceiptUndelivered } from "./receipt-undelivered.js";
import { readReceiptCopies, receiptDocumentsOf } from "./receipt-version.js";
import { filedOrCurrentOperationDescription } from "./sale-operation-description.js";
import { requireEconomicWrite } from "./trading-admission.js";
import type { DeviceRequestConfig, SaleOriginConfig } from "./trading-context.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import { withTransactionUndone } from "./undone-write.js";
import type { TillSaleDeps } from "./working-order-context.js";
import { bumpRevisionKeepingPayment, refusePaymentInFlight } from "./working-order-edit-state.js";
import "./errors.js";

/** How a reopening was closed, as `bill_reopenings.closed_how` records it. */
export type ReopenCloseHow = "unchanged" | "printed" | "emailed" | "day_close" | "split";

/**
 * Closes the open reopening of `billId`: files what changed since the bill was last closed as one
 * correction, authorised by the reopening, and puts the bill back to the status it had before it
 * was reopened, `settled_at` as it was. A bill that was `placed` and now owes nothing settles.
 * `unchanged` refuses `bill.changed_since_last_close` when there is something to file; every other
 * `how` files what there is, or nothing. A `closing` function is asked before anything is filed.
 * A bill whose copied-bill question is unanswered is refused (`copied_bill.unanswered`).
 * A bill holding no dish files a whole credit of its invoice. Every other reopened bill a dish on
 * this one came from, while it still charges that dish, closes first
 * ({@link closeReopenedSourcesFirst}), but those in `closingAbove`.
 *
 * Filing and closing are one transaction: core cannot tell a correction already filed under an
 * open reopening from a new one until `corrective_sale_id` names it.
 */
export async function closeReopenedBill(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  billId: string,
  closing: ReopenCloseHow | ((changed: boolean) => Promise<ReopenCloseHow>),
  operator: { personId: string | null },
  closingAbove: ReadonlySet<string> = new Set(),
): Promise<{ reopeningId: string; correctiveSaleId: SaleId | null }> {
  await requireEconomicWrite(tx, cfg, deps.admission);
  await deps.backend.refuseUntilRecordable(tx, deps.clock.now());
  const reopening = await openReopeningOf(tx, billId);
  await refuseUnansweredCopiedBill(tx, [billId]);
  await closeReopenedSourcesFirst(tx, deps, cfg, billId, operator, closingAbove);
  const waiting = await waitingAdvanceCorrections(tx, billId);
  for (const approval of waiting)
    await fileCorrectionIn(
      tx,
      deps,
      cfg,
      approval.advanceCorrectionId,
      approval,
      operator.personId,
      cfg.origin,
    );
  // Pricing a bill with no dish for issue is refused (`sale.empty_basket`).
  const change = (await holdsADish(tx, billId))
    ? await changeSinceLastClose(tx, deps, cfg, billId)
    : null;
  const changed = change === null || change.changed;
  const how = typeof closing === "function" ? await closing(changed) : closing;
  if (how === "unchanged" && changed)
    throw new AppError("bill.changed_since_last_close", { workingOrderId: billId });
  const correctiveSaleId =
    change === null
      ? await fileWholeCredit(tx, deps, cfg, billId, reopening.id)
      : change.changed
        ? await fileChange(tx, deps, cfg, change, reopening.id)
        : null;

  // While the bill is still open, which is the only status whose revision moves.
  await bumpRevisionKeepingPayment(tx, [billId]);
  // The reopening first: the bill's trigger refuses its status while the reopening is open.
  await tx
    .update(billReopenings)
    .set({
      closedAt: deps.clock.now().instant.toISOString(),
      closedBy: operator.personId,
      closedHow: how,
      correctiveSaleId,
    })
    .where(eq(billReopenings.id, reopening.id));
  await tx
    .update(workingOrders)
    .set({ status: reopening.statusBefore, settledAt: reopening.settledAtBefore })
    .where(eq(workingOrders.id, billId));
  if (reopening.partyId !== null) await bumpPartyRevision(tx, reopening.partyId);
  if (reopening.statusBefore === "placed")
    await issueIfFullyPaid(tx, deps, cfg, billId, operator.personId ?? undefined, {
      closeZero: true,
    });
  return { reopeningId: reopening.id, correctiveSaleId };
}

/**
 * Closes the open reopening of `billId`: `unchanged`, sending nothing, when there is nothing to
 * file; otherwise its correction is delivered as {@link closeAndDeliverReopenedBill} does.
 */
export async function closeSettledReopenedBill(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  billId: string,
  personId: string | null,
): Promise<void> {
  await closeAndDeliverReopenedBill(tx, deps, cfg, billId, personId, (changed, emailing) =>
    !changed ? "unchanged" : emailing ? "emailed" : "printed",
  );
}

/**
 * Closes the open reopening of `billId` as `howFor` names it, then delivers the correction the
 * close filed, if any: emailed to the address `cfg.receiptWay` chooses for this bill, or with no
 * choice to the recipient {@link readCloseDelivery} names, when this box can email it now and
 * `personId` is known, else printed where {@link correctiveReceiptPrints} says it
 * prints, else listed as not delivered and logged.
 */
export async function closeAndDeliverReopenedBill(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  billId: string,
  personId: string | null,
  howFor: (changed: boolean, emailing: boolean) => ReopenCloseHow,
  closingAbove: ReadonlySet<string> = new Set(),
): Promise<void> {
  let emailTo = null as string | null;
  const chosen = cfg.receiptWay?.billId === billId ? cfg.receiptWay : undefined;
  const { reopeningId, correctiveSaleId } = await closeReopenedBill(
    tx,
    deps,
    cfg,
    billId,
    // Read before the correction is filed, which is then the newest document itself.
    async (changed) => {
      if (changed && personId !== null) emailTo = await readEmailTo(tx, deps, billId, chosen);
      return howFor(changed, emailTo !== null);
    },
    { personId },
    closingAbove,
  );
  if (correctiveSaleId === null) return;
  if (emailTo !== null)
    await emailClosedBill(tx, billId, correctiveSaleId, {
      recipient: emailTo,
      requestKey: reopeningId,
      personId: personId!,
      // Already answered for this close: asked again, a no would undo the close.
      transport: () => Promise.resolve(true),
    });
  else if (await correctiveReceiptPrints(tx, cfg))
    await printClosedBill(tx, deps, cfg, billId, correctiveSaleId, personId);
  else {
    await recordReceiptUndelivered(tx, correctiveSaleId, personId);
    warnOfClose(deps, "bill.reopened_close_not_sent", {
      billId,
      saleId: correctiveSaleId,
    });
  }
}

/**
 * Refuses, writing nothing, as {@link closeReopenedBillFirst} would when the correction of any of
 * `billIds` still reopened and changed can be neither emailed nor printed
 * ({@link chooseFirstCloseDelivery}).
 */
export async function refuseUnsendableFirstClose(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  billIds: readonly string[],
): Promise<void> {
  for (const billId of billIds)
    if (
      (await isReopenedIn(tx, null, billId)) &&
      (await changeSinceLastClose(tx, deps, cfg, billId)).changed
    )
      await chooseFirstCloseDelivery(tx, deps, cfg, billId);
}

/**
 * Refuses what would stop {@link closeReopenedBillsFirst} closing whichever of `billIds` is still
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

async function refuseClosing(tx: Transaction, billId: string, personId: string): Promise<void> {
  await refuseOtherEditor(tx, billId, personId);
  await assertBillHasNoUnsent(tx, billId);
  await refusePaymentInFlight(tx, [billId]);
}

/**
 * Closes each of `billIds` still reopened as {@link closeReopenedBillFirst} does, before a press
 * that files on its invoice.
 */
export async function closeReopenedBillsFirst(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  billIds: readonly string[],
  personId: string,
): Promise<void> {
  for (const billId of billIds)
    if (await isReopenedIn(tx, null, billId))
      await closeReopenedBillFirst(tx, deps, cfg, billId, personId);
}

/**
 * Closes the reopened bill `billId`, after refusing as {@link refuseClosingFirst} does: `unchanged`
 * when there is nothing to file, else its correction is sent the way
 * {@link chooseFirstCloseDelivery} chooses before it is filed, and recorded as sent that way.
 */
export async function closeReopenedBillFirst(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  billId: string,
  personId: string,
): Promise<void> {
  await refuseClosing(tx, billId, personId);
  let emailTo: string | null = null;
  const { reopeningId, correctiveSaleId } = await closeReopenedBill(
    tx,
    deps,
    cfg,
    billId,
    async (changed) => {
      if (!changed) return "unchanged";
      emailTo = await chooseFirstCloseDelivery(tx, deps, cfg, billId);
      return emailTo === null ? "printed" : "emailed";
    },
    { personId },
  );
  if (correctiveSaleId === null) return;
  if (emailTo !== null)
    await emailClosedBill(tx, billId, correctiveSaleId, {
      recipient: emailTo,
      requestKey: reopeningId,
      personId,
      transport: async () => (await deps.invoiceEmailAvailable?.(tx)) === true,
    });
  else if (typeof (await queueCorrection(tx, deps, cfg, correctiveSaleId, personId)) !== "object")
    throw new AppError("receipt.no_printer", {});
}

/**
 * The address {@link readEmailTo} reads, else null where `cfg`'s device may print receipts and has
 * a receipt printer switched on; otherwise refuses `device.forbidden_action` or `receipt.no_printer`.
 */
async function chooseFirstCloseDelivery(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "invoiceEmailAvailable">,
  cfg: DeviceRequestConfig,
  billId: string,
): Promise<string | null> {
  const emailTo = await readEmailTo(tx, deps, billId);
  if (emailTo !== null) return emailTo;
  if (!(await deviceMayPrintReceipts(tx, cfg.origin.deviceId)))
    throw new AppError("device.forbidden_action", { action: "receipt" });
  if ((await resolveReceiptPrinter(tx, cfg.origin)) === undefined)
    throw new AppError("receipt.no_printer", {});
  return null;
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

/** The correction closing a reopened bill now would file, whether or not it was paid before. */
export interface CorrectionDue {
  /** It corrects a full invoice. */
  fullInvoice: boolean;
  /** The address {@link closeSettledReopenedBill} would email it to with no choice. */
  emailedTo?: string;
}

/**
 * The correction due on `billId`, its address only with `showAddress`. Undefined for a bill not
 * reopened, one unchanged since its last close, and one whose change is refused.
 * Working it out writes the bill's discounts, so all of it is undone.
 */
export async function readCorrectionDue(
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  billId: string,
  showAddress: boolean,
): Promise<CorrectionDue | undefined> {
  // Most bills are not reopened, and this read takes no write lock.
  if (!(await isReopenedIn(deps.db, null, billId))) return undefined;
  try {
    return await withTransactionUndone(deps.db, async (tx) => {
      if (!(await isReopenedIn(tx, null, billId))) return undefined;
      if (
        (await holdsADish(tx, billId)) &&
        !(await changeSinceLastClose(tx, deps, cfg, billId)).changed
      )
        return undefined;
      const { id } = (await readOrderInvoice(tx, billId))!;
      const fullInvoice = await correctionTargetNamesACustomer(tx, id);
      const emailedTo = showAddress ? await readEmailTo(tx, deps, billId) : null;
      return { fullInvoice, ...(emailedTo === null ? {} : { emailedTo }) };
    });
  } catch (error) {
    if (isAppError(error)) return undefined;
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
 * Prints the bill a close just closed on `cfg`'s receipt printer: the correction it filed, or,
 * when it filed none, a copy of each document {@link readReceiptCopies} reads. Refuses `receipt.no_printer` when no receipt
 * printer resolves.
 */
export async function printClosedBill(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "backend">,
  cfg: DeviceRequestConfig,
  billId: string,
  correctiveSaleId: SaleId | null,
  personId: string | null,
): Promise<void> {
  if (correctiveSaleId === null) {
    for (const { saleId, ticket } of await readReceiptCopies(
      deps.backend,
      tx,
      cfg,
      billId,
      await ownSaleOf(tx, billId),
    ))
      await enqueueReceiptReprint(tx, cfg, ticket, saleId, undefined, personId ?? undefined);
    return;
  }
  if ((await resolveReceiptPrinter(tx, cfg.origin)) === undefined)
    throw new AppError("receipt.no_printer", {});
  await queueCorrection(tx, deps, cfg, correctiveSaleId, personId);
}

async function queueCorrection(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "backend">,
  cfg: DeviceRequestConfig,
  correctiveSaleId: SaleId,
  personId: string | null,
) {
  return enqueueOriginalReceipt(
    tx,
    cfg,
    await readTransactionReceipt(deps.backend, tx, cfg, correctiveSaleId),
    correctiveSaleId,
    { personId },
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

async function openReopeningOf(tx: Transaction, billId: string) {
  const [bill] = await tx
    .select({
      partyId: workingOrders.partyId,
      reopening: {
        id: billReopenings.id,
        statusBefore: billReopenings.statusBefore,
        settledAtBefore: billReopenings.settledAtBefore,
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
  return { partyId: bill.partyId, ...bill.reopening };
}

async function fileChange(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "backend" | "clock">,
  cfg: DeviceRequestConfig,
  change: ReopenedBillChange,
  reopeningId: string,
): Promise<SaleId> {
  const saleId = await fileCorrection(
    tx,
    deps,
    cfg,
    {
      correctsSaleId: change.correctsSaleId,
      total: change.total,
      lines: change.lines,
      partialVatBreakdown: change.split,
      authz: { reopeningId },
    },
    { saleId: change.correctsSaleId },
    change.onlyMovedOff,
  );
  await linkSaleDishes(tx, saleId, change.identities);
  return saleId;
}

async function holdsADish(tx: Transaction, billId: string): Promise<boolean> {
  const [dish] = await tx
    .select({ id: workingOrderLines.id })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, billId))
    .limit(1);
  return dish !== undefined;
}

async function fileWholeCredit(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "backend" | "clock">,
  cfg: DeviceRequestConfig,
  billId: string,
  reopeningId: string,
): Promise<SaleId> {
  const invoice = (await readOrderInvoice(tx, billId))!;
  const target = await correctionTargetFor(tx, invoice.id);
  return fileCorrection(
    tx,
    deps,
    cfg,
    {
      correctsSaleId: target,
      ...(await wholeCreditOf(tx, target, invoice)),
      wholeInvoice: true,
      authz: { reopeningId },
    },
    { saleId: invoice.id, target },
    false,
  );
}

/** Files `request` under its reopening, in the corrective series of the kind of invoice it
 * corrects, its operation described as `described` names it. */
async function fileCorrection(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "backend" | "clock">,
  cfg: DeviceRequestConfig,
  request: RestatementRequest & { authz: { reopeningId: string } },
  described: { saleId: SaleId; target?: SaleId },
  onlyMovedOff: boolean,
): Promise<SaleId> {
  const fullInvoice = await fullInvoiceCorrectionFields(tx, request, onlyMovedOff);
  const { saleId } = await recordCorrection(tx, deps.backend, {
    operationDescription: await filedOrCurrentOperationDescription(
      tx,
      deps.backend,
      cfg,
      described.saleId,
      described.target,
    ),
    origin: cfg.origin,
    nodeId: cfg.nodeId,
    seriesId: brandSeriesId(
      await readLiveSeriesIdTx(
        tx,
        cfg.nodeId,
        fullInvoice === null ? "corrective" : "full_corrective",
      ),
    ),
    clock: await prepareIssueClock(tx, cfg, deps.clock),
    ...request,
    ...fullInvoice,
  });
  return saleId;
}

/**
 * Closes, as `split`, every still-reopened bill that, as last closed, still charges a dish line now
 * on `billId` (`dishLinesStillCharged`), so that dish is never charged on two live receipts once `billId` issues, delivering
 * each correction as {@link closeAndDeliverReopenedBill} does. Bills in
 * `closing` are being closed further up the same call and are left to it. Refuses `bill.reopened`
 * for such a bill when `cfg` is not a device's: its close is filed under the device that asks.
 */
export async function closeReopenedSourcesFirst(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: SaleOriginConfig,
  billId: string,
  operator: { personId: string | null },
  closing: ReadonlySet<string> = new Set(),
): Promise<void> {
  const excluded = new Set([...closing, billId]);
  // Read again after each close: closing one may close another this bill also took dishes from.
  for (let source = await nextSource(tx, billId, excluded); source !== undefined;) {
    if (cfg.origin.source !== "device")
      throw new AppError("bill.reopened", { workingOrderId: source });
    await closeAndDeliverReopenedBill(
      tx,
      deps,
      { ...cfg, origin: cfg.origin },
      source,
      operator.personId,
      () => "split",
      excluded,
    );
    source = await nextSource(tx, billId, excluded);
  }
}

async function nextSource(
  tx: Transaction,
  billId: string,
  excluded: ReadonlySet<string>,
): Promise<string | undefined> {
  // Every reopened bill whose receipt or a corrective of it ever linked a dish now on `billId`;
  // one counts only while it still charges such a dish, as its own close would read it.
  const { rows } = await tx.execute<{ id: string; dish: string }>(sql`
    select r.working_order_id as id, dish.id as dish
    from bill_reopenings r
    join sales own on own.working_order_id = r.working_order_id
    join working_order_lines dish on dish.working_order_id = ${billId}
    where r.closed_at is null
      and r.working_order_id not in (select value from json_each(${JSON.stringify([...excluded])}))
      and exists (
        select 1 from sale_line_dishes link
        join sale_lines sl on sl.id = link.sale_line_id
        join sales filed on filed.id = sl.sale_id
        where link.dish_line_id = dish.id
          and (filed.id = own.id or ${correctivesOf(sql`filed`, sql`own.id`)})
      )
    order by r.rowid`);
  for (const [id, linked] of groupBy(rows, (row) => row.id)) {
    const charged = await dishLinesStillCharged(tx, id);
    if (linked.some(({ dish }) => charged.has(dish))) return id;
  }
  return undefined;
}

export function waitingAdvanceCorrections(tx: Transaction, billId: string) {
  return tx
    .select({ advanceCorrectionId: invoiceCorrections.id, billPaymentId: billPayments.id })
    .from(billPayments)
    .innerJoin(billAdvances, eq(billAdvances.billPaymentId, billPayments.id))
    .innerJoin(
      invoiceCorrections,
      eq(invoiceCorrections.originalSaleId, billAdvances.advanceSaleId),
    )
    .where(and(eq(billPayments.workingOrderId, billId), eq(invoiceCorrections.state, "open")));
}
