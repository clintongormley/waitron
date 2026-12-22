import "./errors.js";
import type { Transaction } from "@waitron/db";
import type { Override } from "@waitron/identity";
import { AppError, type SaleId } from "@waitron/shared";
import type { CloseDeps, CloseOnReceipt } from "./close-without-paying.js";
import {
  deliverPartialCorrective,
  filePartialCorrective,
  readCorrectionReceiptPrint,
  type CorrectionReceiptPrint,
} from "./partial-corrective.js";
import type { DeviceRequestConfig } from "./trading-context.js";

/** Files and sends the corrective, answering its id; refuses `invoice_correction.chain_unsound`
 * while the chain has issues. */
export async function fileDishesOff(
  tx: Transaction,
  deps: CloseDeps,
  cfg: DeviceRequestConfig,
  saleId: SaleId,
  { preview, delivery }: NonNullable<CloseOnReceipt["corrective"]>,
  authz: { sessionId: string; override?: Override },
  operatorId: string,
): Promise<SaleId> {
  if ((await deps.backend.checkIntegrity(tx, cfg.nodeId)).issues.length > 0)
    throw new AppError("invoice_correction.chain_unsound", { saleId });
  const corrective = await filePartialCorrective(tx, deps, cfg, saleId, preview, authz);
  await deliverPartialCorrective(
    tx,
    deps,
    cfg,
    { saleId: corrective.saleId, fullInvoice: preview.fullInvoice === true },
    { id: corrective.saleId, requestedBy: operatorId, delivery, personAsked: true },
  );
  return corrective.saleId;
}

/** How the receipt this close filed stands ({@link readCorrectionReceiptPrint}), only when it did
 * not print and is not going by email; empty when it filed none or that
 * names a customer. */
export async function unprintedReceipt(
  tx: Transaction,
  cfg: DeviceRequestConfig,
  filed: SaleId | null,
): Promise<{ receiptPrint?: CorrectionReceiptPrint }> {
  const receiptPrint = await readCorrectionReceiptPrint(tx, cfg, { correctiveSaleId: filed });
  return receiptPrint?.status === "not_queued" || receiptPrint?.status === "failed"
    ? { receiptPrint }
    : {};
}
