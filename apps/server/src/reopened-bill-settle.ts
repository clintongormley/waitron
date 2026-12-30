import { IssuanceRefusal, markIncidentHandled, recordIncidentOnce } from "@waitron/core";
import { withTransaction, withRecoverableWrite, type Transaction } from "@waitron/db";
import {
  AppError,
  centsToDecimal,
  jobOrigin,
  saleId as asSaleId,
  compareDecimal,
  diskFullIn,
  isAppError,
} from "@waitron/shared";
import { readBillAdvances } from "./bill-advances.js";
import { ZERO } from "./bill-allocation.js";
import { advancesTakenOff, type BillFigures, readBillFigures } from "./bill-payment-rows.js";
import { refuseGoodwillGivenAway } from "./bill-reopen-goodwill.js";
import {
  type InvoiceCorrectionRow,
  readCorrectionMoney,
  readCorrectionRow,
} from "./invoice-correction-legs.js";
import {
  waitingAdvanceCorrections,
  closeSettledReopenedBill,
  refuseStoppingPendingPayment,
} from "./bill-reopen-close.js";
import { warnOfClose } from "./bill-reopen-pressed.js";
import { clearBillRequestIfPaid } from "./bill-request.js";
import { billHasUnsent } from "./bill-unsent.js";
import { clockUnusableAt } from "./clock-unusable.js";
import { openAlert } from "./correction-incidents.js";
import {
  type ReopenedBillMoney,
  reopenedBillMoney,
  reopenedMoneyAt,
} from "./reopened-bill-money.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import type { TillSaleDeps } from "./working-order-context.js";
import { refusePaymentInFlight } from "./working-order-edit-state.js";
import "./errors.js";

const UNDER_WAY: ReadonlySet<string> = new Set([
  "bill.refund_in_progress",
  "order.payment_in_flight",
]);

/**
 * The money of the reopened bill `billId` when it is settled (spec §2.3): no refund on it under
 * way, no pending card payment staff have made no choice about, no dish waiting to be sent, and
 * {@link reopenedBillMoney} reads it owing nothing. Undefined when it is not. `figures` are the
 * bill's when the caller has read them.
 */
async function settledMoney(
  tx: Transaction,
  billId: string,
  figures: BillFigures | undefined,
): Promise<ReopenedBillMoney | undefined> {
  try {
    await refusePaymentInFlight(tx, [billId], "chosen-allowed");
  } catch (error) {
    if (isAppError(error) && UNDER_WAY.has(error.code)) return undefined;
    throw error;
  }
  if (await billHasUnsent(tx, billId)) return undefined;
  const money =
    figures === undefined
      ? (await reopenedBillMoney(tx, [billId])).get(billId)
      : await reopenedMoneyAt(tx, billId, figures.due);
  return money?.owed === 0 ? money : undefined;
}

/**
 * The settle close: closes the reopened bill `billId` by {@link closeSettledReopenedBill} when it
 * is settled and the box may file now, answering its figures read after the close. Answers no
 * figures but `figures` when it closes nothing. A domain refusal from the close undoes only the
 * close, so the payment or refund that settled the bill stands and the bill stays reopened.
 * Refuses as {@link refuseGoodwillGivenAway} and {@link refuseStoppingPendingPayment} do first,
 * unless the press moved money, which a refusal would leave unrecorded. With `closeZero` "pressed",
 * staff asked for this close, so its refusal is thrown. Once money moved or was kept
 * as a tip (`keptAt`), the close writes a discount that no longer holds as it stands, so what moved
 * is filed.
 */
export async function settleReopenedBill(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  billId: string,
  operatorId: string | undefined,
  options: {
    figures?: BillFigures;
    received?: string;
    moneyMoved?: boolean;
    keptAt?: string;
    unattended?: true;
    closeZero?: boolean | "pressed";
    manualClose?: { refused?: AppError };
  },
): Promise<{ invoice: null; figures?: BillFigures; closedReopened?: true }> {
  const notYet = { invoice: null, figures: options.figures };
  const moneyMoved =
    options.received !== undefined || options.moneyMoved === true || options.unattended === true;
  if (!moneyMoved) {
    await refuseGoodwillGivenAway(tx, deps, cfg, billId);
    await refuseStoppingPendingPayment(tx, deps, cfg, billId);
  }
  const money = await settledMoney(tx, billId, options.figures);
  if (money === undefined) return notYet;
  // The start's wait is in the seat's wrapper, not in its own check, so it is asked here first.
  if (cfg.clockUnconfirmed?.() === true || clockUnusableAt(deps.backend, deps.clock.now()))
    return notYet;
  const refused = await withRecoverableWrite(
    tx,
    async () => {
      const asked = !moneyMoved && options.keptAt === undefined;
      await closeSettledReopenedBill(tx, deps, cfg, billId, operatorId ?? null, {
        asked,
        chosenCardAllowed: true,
      });
      return undefined;
    },
    (error: unknown) => {
      if (!isAppError(error) || diskFullIn(error)) throw error;
      if (options.closeZero === "pressed") {
        if (options.manualClose) options.manualClose.refused = error;
        throw error;
      }
      return error;
    },
  );
  if (refused !== undefined) {
    await reportRefusedClose(tx, deps, billId, refused);
    return notYet;
  }
  const advances = await readBillAdvances(tx, [billId]);
  await clearBillRequestIfPaid(tx, billId, deps.log, {
    at: options.received ?? deps.clock.now().instant.toISOString(),
    // What the sale kept leaves out an advance's money, which sits on the advance's own sale.
    paid: money.kept > 0 || compareDecimal(advancesTakenOff(advances, billId), ZERO) > 0,
  });
  return {
    invoice: null,
    figures: await readBillFigures(tx, billId, advances),
    closedReopened: true,
  };
}

// A manual close rolls back the whole issuance before its advance alerts can be saved.
export async function reportManualClose(deps: TillSaleDeps, billId: string, refused: AppError) {
  try {
    await withTransaction(deps.db, (tx) => reportRefusedClose(tx, deps, billId, refused, true));
  } catch {
    warnOfClose(deps, "bill.reopened_close_refused", {
      billId,
      errorCode: refused.code,
      alertFailed: true,
    });
  }
}

async function reportRefusedClose(
  tx: Transaction,
  deps: TillSaleDeps,
  billId: string,
  refused: AppError,
  alreadyReported = false,
): Promise<void> {
  for (const { advanceCorrectionId: id } of await waitingAdvanceCorrections(tx, billId)) {
    const row = await readCorrectionRow(tx, id);
    const { completed, kept, pendingRefundId } = await readCorrectionMoney(tx, id);
    if (pendingRefundId === null && completed >= row.gross)
      await recordFilingRefusal(tx, row, completed - kept, refused, deps.clock.now().instant);
  }
  if (!alreadyReported && refused instanceof IssuanceRefusal)
    await recordIncidentOnce(tx, {
      origin: refused.incident.origin,
      detectedAt: refused.incident.detectedAt,
      error: refused,
      severity: "error",
    });
  warnOfClose(deps, "bill.reopened_close_refused", { billId, errorCode: refused.code });
}

/** Raises the alert that the correction `row` could not be filed. One already open stays, unless it
 * names other money than `back`: it is then marked handled and a new one raised. */
export async function recordFilingRefusal(
  tx: Transaction,
  row: InvoiceCorrectionRow,
  /** What its completed refunds gave back, in cents. */
  back: number,
  refused: AppError,
  detectedAt: Date,
) {
  const moneyBack = centsToDecimal(back);
  const [open] = await openAlert(tx, "invoice_correction.filing_refused", row.originalSaleId);
  if (open !== undefined && open.params.moneyBack !== moneyBack)
    await markIncidentHandled(tx, { id: open.id, personId: null, handledAt: detectedAt });
  return recordIncidentOnce(tx, {
    origin: jobOrigin("payment_check"),
    saleId: asSaleId(row.originalSaleId),
    error: new AppError("invoice_correction.filing_refused", {
      correctionId: row.id,
      saleId: row.originalSaleId,
      moneyBack,
      refusal: refused.code,
    }),
    severity: "error",
    detectedAt,
  });
}
