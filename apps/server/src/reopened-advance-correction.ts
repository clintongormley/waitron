import type { Transaction } from "@waitron/db";
import type { Authorization } from "@waitron/identity";
import { AppError, decimal, decimalToCents, type Decimal, type SaleId } from "@waitron/shared";
import {
  correctionSelection,
  openCorrectionOf,
  readCorrectionMoney,
  readCorrectionRow,
  type CorrectionRead,
} from "./invoice-correction-legs.js";
import {
  checkCorrectionOpenable,
  insertCorrection,
  type InvoiceCorrectionDeps,
} from "./invoice-corrections.js";
import { fingerprint } from "./parties.js";
import { readRefundableTenders } from "./tender-refund-balance.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import "./errors.js";

/**
 * The open correction that a refund of `ask.gross` on the advance `saleId` of a reopened bill goes
 * toward, checked for that refund: the advance's own when it has one, else a new one. The opening
 * checks run over all the money it will have given back. The caller has refused a bill with a
 * refund pending.
 */
export async function openReopenedAdvanceCorrection(
  tx: Transaction,
  deps: InvoiceCorrectionDeps,
  cfg: DeviceRequestConfig,
  saleId: SaleId,
  paymentId: string,
  ask: { submissionId: string; gross: Decimal; reason: string },
  actor: { personId: string; authorization: Authorization },
): Promise<CorrectionRead> {
  const reading = deps.clock.now();
  const left = decimalToCents(ask.gross);
  const openId = await openCorrectionOf(tx, saleId);
  if (openId !== undefined) {
    const correction = await readCorrectionRow(tx, openId);
    const [tender] = await readRefundableTenders(tx, saleId);
    if (tender && left > decimalToCents(decimal(tender.appliedRemaining)))
      throw new AppError("bill.refund_exceeds_payment", {
        paymentId,
        applied: tender.appliedRemaining,
        tip: tender.tipRemaining,
      });
    const { completed: back } = await readCorrectionMoney(tx, openId);
    const whole = correctionSelection(correction, back + left);
    await checkCorrectionOpenable(tx, deps.backend, cfg, reading, saleId, whole, { back });
    return { correction, left, fileableChecked: true };
  }
  const preview = await checkCorrectionOpenable(
    tx,
    deps.backend,
    cfg,
    reading,
    saleId,
    { gross: ask.gross },
    {},
  );
  const correction = await insertCorrection(
    tx,
    deps,
    cfg,
    saleId,
    ask,
    actor,
    preview,
    fingerprint(ask),
    ask.reason,
    reading.instant.toISOString(),
  );
  return { correction, left, fileableChecked: true };
}
