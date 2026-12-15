import { IssuanceRefusal, recordIncidentOnce } from "@waitron/core";
import { withRecoverableWrite, type Transaction } from "@waitron/db";
import { AppError, diskFullIn, isAppError } from "@waitron/shared";
import { readBillAdvances } from "./bill-advances.js";
import { type BillFigures, readBillFigures } from "./bill-payment-rows.js";
import { refuseGoodwillGivenAway } from "./bill-reopen-change.js";
import { closeSettledReopenedBill } from "./bill-reopen-close.js";
import { clearBillRequestIfPaid } from "./bill-request.js";
import { readBillUnsent } from "./bill-unsent.js";
import { clockUnusableAt } from "./clock-unusable.js";
import { reopenedBillMoney } from "./reopened-bill-money.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import type { TillSaleDeps } from "./working-order-context.js";
import { refusePaymentInFlight } from "./working-order-edit-state.js";
import "./errors.js";

const UNDER_WAY: ReadonlySet<string> = new Set([
  "bill.refund_in_progress",
  "order.payment_in_flight",
]);

/**
 * Whether the reopened bill `billId` is settled (spec §2.3): no payment or refund on it under way,
 * as {@link refusePaymentInFlight} reads it, no dish waiting to be sent, and the money its sale has
 * kept equal to its live total less its advances.
 */
async function isSettled(tx: Transaction, billId: string): Promise<boolean> {
  try {
    await refusePaymentInFlight(tx, [billId]);
  } catch (error) {
    if (isAppError(error) && UNDER_WAY.has(error.code)) return false;
    throw error;
  }
  if ((await readBillUnsent(tx, billId)).length > 0) return false;
  return (await reopenedBillMoney(tx, [billId])).get(billId)?.owed === 0;
}

/**
 * The settle close: closes the reopened bill `billId` by {@link closeSettledReopenedBill} when it
 * is settled and the box may file now, answering its figures read after the close. Answers no
 * figures but `figures` when it closes nothing. A domain refusal from the close undoes only the
 * close, so the payment or refund that settled the bill stands and the bill stays reopened.
 * Refuses as {@link refuseGoodwillGivenAway} does first, unless the press moved money, which a
 * refusal would leave unrecorded.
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
    unattended?: true;
    beforeClosing?: () => Promise<void>;
  },
): Promise<{ invoice: null; figures?: BillFigures }> {
  const notYet = { invoice: null, figures: options.figures };
  const moneyMoved =
    options.received !== undefined || options.moneyMoved === true || options.unattended === true;
  if (!moneyMoved) await refuseGoodwillGivenAway(tx, deps, cfg, billId);
  if (!(await isSettled(tx, billId))) return notYet;
  // The start's wait is in the seat's wrapper, not in its own check, so it is asked here first.
  if (cfg.clockUnconfirmed?.() === true || clockUnusableAt(deps.backend, deps.clock.now()))
    return notYet;
  await options.beforeClosing?.();
  const refused = await withRecoverableWrite(
    tx,
    async () => {
      await closeSettledReopenedBill(tx, deps, cfg, billId, operatorId ?? null);
      return undefined;
    },
    (error: unknown) => {
      if (!isAppError(error) || error.code.startsWith("storage.") || diskFullIn(error)) throw error;
      return error;
    },
  );
  if (refused !== undefined) {
    await reportRefusedClose(tx, deps, billId, refused);
    return notYet;
  }
  await clearBillRequestIfPaid(tx, billId, deps.log, {
    at: options.received ?? deps.clock.now().instant.toISOString(),
    paid: true,
  });
  return {
    invoice: null,
    figures: await readBillFigures(tx, billId, await readBillAdvances(tx, [billId])),
  };
}

/** Records an absorbed issuance refusal's incident, which only an escaping refusal would have
 * recorded, and logs the refused close's code. */
async function reportRefusedClose(
  tx: Transaction,
  deps: TillSaleDeps,
  billId: string,
  refused: AppError,
): Promise<void> {
  if (refused instanceof IssuanceRefusal)
    await recordIncidentOnce(tx, {
      origin: refused.incident.origin,
      detectedAt: refused.incident.detectedAt,
      error: refused,
      severity: "error",
    });
  try {
    deps.log?.("warn", "bill.reopened_close_refused", {
      workingOrderId: billId,
      code: refused.code,
    });
  } catch {
    // Reporting must not undo the payment or refund.
  }
}
