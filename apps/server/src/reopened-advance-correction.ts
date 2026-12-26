import type { Transaction } from "@waitron/db";
import type { Authorization } from "@waitron/identity";
import { decimalToCents, type Decimal, type SaleId } from "@waitron/shared";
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
import type { DeviceRequestConfig } from "./trading-context.js";

/**
 * The open correction that a refund of `ask.gross` on the advance `saleId` of a reopened bill, or
 * of one being taken off, goes toward, checked for that refund: the advance's own when it has one,
 * else a new one. The opening checks run over all the money it will have given back. The caller has refused a bill with a
 * refund pending.
 */
export async function openReopenedAdvanceCorrection(
  tx: Transaction,
  deps: InvoiceCorrectionDeps,
  cfg: DeviceRequestConfig,
  saleId: SaleId,
  ask: { submissionId: string; gross: Decimal; reason: string },
  actor: { personId: string; authorization: Authorization },
): Promise<CorrectionRead> {
  const reading = deps.clock.now();
  const left = decimalToCents(ask.gross);
  const openId = await openCorrectionOf(tx, saleId);
  const open = openId === undefined ? undefined : await readCorrectionRow(tx, openId);
  const back = open === undefined ? 0 : (await readCorrectionMoney(tx, open.id)).completed;
  const preview = await checkCorrectionOpenable(
    tx,
    deps.backend,
    cfg,
    reading,
    saleId,
    correctionSelection(open ?? { lineIds: null, allocation: null }, back + left),
    back,
  );
  const correction =
    open ??
    (await insertCorrection(
      tx,
      { deps, cfg, actor },
      saleId,
      ask,
      preview,
      fingerprint(ask),
      ask.reason,
      reading.instant.toISOString(),
    ));
  return { correction, left, fileableChecked: true };
}
