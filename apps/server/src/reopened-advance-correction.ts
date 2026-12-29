import type { Transaction } from "@waitron/db";
import type { Authorization } from "@waitron/identity";
import { AppError, decimalToCents, type Decimal, type SaleId } from "@waitron/shared";
import type { ActingConfig } from "./acting-person.js";
import { correctiveReceiptEmail } from "./partial-corrective.js";
import { deviceMayPrintReceipts, resolveReceiptPrinter } from "./receipt-print.js";
import { emergencyRefundTenders } from "./closed-bill-money.js";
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
import "./errors.js";

/**
 * The open correction that a refund of `ask.gross` on the advance `saleId` of a reopened or closed
 * bill, or of one being taken off, goes toward, checked for that refund: the advance's own when it
 * has one, else a new one. The opening checks run over all the money it will have given back.
 */
export async function openReopenedAdvanceCorrection(
  tx: Transaction,
  deps: InvoiceCorrectionDeps,
  cfg: ActingConfig,
  saleId: SaleId,
  ask: {
    submissionId: string;
    gross: Decimal;
    reason: string;
    kept?: true;
    /** Null leaves each booking on its own delivery when a refund spans several. */
    bookingReceipt?: ActingConfig["receiptWay"] | null;
  },
  actor: { personId: string; authorization: Authorization },
): Promise<CorrectionRead> {
  // Keeping a tip moves no money, so another box's refund does not stop it.
  const [tenderId] = ask.kept ? [] : emergencyRefundTenders(tx, [saleId]);
  if (tenderId !== undefined) throw new AppError("tender.refunded_on_another_box", { tenderId });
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
    ask.kept ? back + left : back,
  );
  const { bookingReceipt: receipt, ...request } = ask;
  const previous =
    receipt === null && !preview.fullInvoice
      ? await correctiveReceiptEmail(tx, deps, saleId, saleId)
      : null;
  const email = previous?.emailAvailable ? previous.recipient : receipt?.email;
  const printer =
    receipt?.email === null &&
    cfg.origin.deviceId !== null &&
    (await deviceMayPrintReceipts(tx, cfg.origin.deviceId))
      ? await resolveReceiptPrinter(tx, cfg.origin)
      : undefined;
  const delivery = email
    ? { medium: "email" as const, recipient: email }
    : printer
      ? { medium: "print" as const, printerId: printer.id }
      : undefined;
  const correction =
    open ??
    (await insertCorrection(
      tx,
      { deps, cfg, actor },
      saleId,
      { ...request, delivery },
      preview,
      fingerprint(ask),
      ask.reason,
      reading.instant.toISOString(),
    ));
  return { correction, left, fileableChecked: true };
}
