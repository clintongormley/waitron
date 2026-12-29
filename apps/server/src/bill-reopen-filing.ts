import {
  correctionTargetFor,
  recordCorrection,
  type StandingCredit,
  type RecordCorrectionInput,
} from "@waitron/core";
import { readLiveSeriesIdTx, type Transaction } from "@waitron/db";
import { prepareIssueClock } from "@waitron/fiscal";
import { seriesId as brandSeriesId, type SaleId } from "@waitron/shared";
import { fullInvoiceCorrectionFields } from "./bill-reopen-full-invoice.js";
import type { ReopenedBillChange } from "./bill-reopen-change.js";
import { readOrderInvoice, wholeCreditOf } from "./cancel-credit.js";
import { linkSaleDishes } from "./order-portions.js";
import { filedOrCurrentOperationDescription } from "./sale-operation-description.js";
import type { SaleOriginConfig } from "./trading-context.js";
import type { TillSaleDeps } from "./working-order-context.js";

/** Files `change` as one correction under its reopening. */
export async function fileChange(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "backend" | "clock">,
  cfg: SaleOriginConfig,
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

/** Files the credit of all that is left of the bill's invoice, `left` when given; nothing when that
 * is nothing. */
export async function fileWholeCredit(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "backend" | "clock">,
  cfg: SaleOriginConfig,
  billId: string,
  reopeningId: string,
  left: StandingCredit | null,
): Promise<SaleId | null> {
  if (left?.vatBreakdown.length === 0) return null;
  const invoice = (await readOrderInvoice(tx, billId))!;
  const target = await correctionTargetFor(tx, invoice.id);
  const { total, lines } = left ?? (await wholeCreditOf(tx, target, invoice));
  return fileCorrection(
    tx,
    deps,
    cfg,
    { correctsSaleId: target, total, lines, wholeInvoice: true, authz: { reopeningId } },
    { saleId: invoice.id, target },
    false,
  );
}

/** Files `request` under its reopening, in the corrective series of the kind of invoice it
 * corrects, its operation described as `described` names it. */
async function fileCorrection(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "backend" | "clock">,
  cfg: SaleOriginConfig,
  request: Pick<
    RecordCorrectionInput,
    "correctsSaleId" | "total" | "lines" | "wholeInvoice" | "partialVatBreakdown"
  > & { authz: { reopeningId: string } },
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
