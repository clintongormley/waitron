import { and, eq, inArray, isNull } from "drizzle-orm";
import { recordCorrection } from "@waitron/core";
import {
  billReopenings,
  invoiceDeliveries,
  readLiveSeriesIdTx,
  sales,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { prepareIssueClock } from "@waitron/fiscal";
import { AppError, seriesId as brandSeriesId, type SaleId } from "@waitron/shared";
import { issueIfFullyPaid } from "./bill-payment-settlement.js";
import { changeSinceLastClose, type ReopenedBillChange } from "./bill-reopen-change.js";
import { requestEmailDelivery } from "./invoice-delivery-actions.js";
import { linkSaleDishes } from "./order-portions.js";
import { bumpPartyRevision } from "./parties.js";
import {
  enqueueOriginalReceipt,
  enqueueReceiptReprint,
  resolveReceiptPrinter,
} from "./receipt-print.js";
import { readReceiptCopies, receiptDocumentsOf } from "./receipt-version.js";
import { filedOrCurrentOperationDescription } from "./sale-operation-description.js";
import { requireEconomicWrite } from "./trading-admission.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import type { TillSaleDeps } from "./working-order-context.js";
import { bumpRevisionKeepingPayment } from "./working-order-edit-state.js";
import "./errors.js";

/** How a reopening was closed, as `bill_reopenings.closed_how` records it. */
export type ReopenCloseHow = "unchanged" | "printed" | "emailed" | "day_close" | "split";

/**
 * Closes the open reopening of `billId`: files what changed since the bill was last closed as one
 * correction, authorised by the reopening, and puts the bill back to the status it had before it
 * was reopened, `settled_at` as it was. A bill that was `placed` and now owes nothing settles.
 * `unchanged` refuses `bill.changed_since_last_close` when there is something to file; every other
 * `how` files what there is, or nothing.
 *
 * Filing and closing are one transaction: core cannot tell a correction already filed under an
 * open reopening from a new one until `corrective_sale_id` names it.
 */
export async function closeReopenedBill(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  billId: string,
  how: ReopenCloseHow,
  operator: { personId: string },
): Promise<{ correctiveSaleId: SaleId | null }> {
  await requireEconomicWrite(tx, cfg, deps.admission);
  await deps.backend.refuseUntilRecordable(tx, deps.clock.now());
  const reopening = await openReopeningOf(tx, billId);
  const change = await changeSinceLastClose(tx, deps, cfg, billId);
  if (how === "unchanged" && change.changed)
    throw new AppError("bill.changed_since_last_close", { workingOrderId: billId });
  const correctiveSaleId = change.changed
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
    await issueIfFullyPaid(tx, deps, cfg, billId, operator.personId, { closeZero: true });
  return { correctiveSaleId };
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
  personId: string,
): Promise<void> {
  if (correctiveSaleId === null) {
    const [own] = await tx
      .select({ id: sales.id })
      .from(sales)
      .where(eq(sales.workingOrderId, billId));
    for (const { saleId, ticket } of await readReceiptCopies(
      deps.backend,
      tx,
      cfg,
      billId,
      own!.id,
    ))
      await enqueueReceiptReprint(tx, cfg, ticket, saleId, undefined, personId);
    return;
  }
  if ((await resolveReceiptPrinter(tx, cfg.origin)) === undefined)
    throw new AppError("receipt.no_printer", {});
  await enqueueOriginalReceipt(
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
  const [own] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.workingOrderId, billId));
  const documents =
    correctiveSaleId === null ? await receiptDocumentsOf(tx, billId, own!.id) : [correctiveSaleId];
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
  const { saleId } = await recordCorrection(tx, deps.backend, {
    operationDescription: await filedOrCurrentOperationDescription(
      tx,
      deps.backend,
      cfg,
      change.correctsSaleId,
    ),
    origin: cfg.origin,
    nodeId: cfg.nodeId,
    seriesId: brandSeriesId(await readLiveSeriesIdTx(tx, cfg.nodeId, "corrective")),
    clock: await prepareIssueClock(tx, cfg, deps.clock),
    correctsSaleId: change.correctsSaleId,
    total: change.total,
    lines: change.lines,
    partialVatBreakdown: change.split,
    authz: { reopeningId },
  });
  await linkSaleDishes(tx, saleId, change.identities);
  return saleId;
}
