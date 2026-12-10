import {
  recordCorrection,
  type CorrectionPreview,
  type RecordCorrectionInput,
} from "@waitron/core";
import { readLiveSeriesIdTx, type InvoiceCorrectionDelivery, type Transaction } from "@waitron/db";
import { prepareIssueClock, type TrustedClock } from "@waitron/fiscal";
import {
  centsToDecimal,
  decimal,
  decimalToCents,
  negateDecimal,
  seriesId as brandSeriesId,
  type Decimal,
  type SaleId,
} from "@waitron/shared";
import { sendFiledCorrective } from "./corrective-delivery.js";
import type { InvoiceCorrectionDeps } from "./invoice-corrections.js";
import { optionalDocument } from "./optional-document.js";
import {
  deviceMayPrintReceipts,
  enqueueOriginalReceipt,
  resolveReceiptPrinter,
} from "./receipt-print.js";
import { filedOrCurrentOperationDescription } from "./sale-operation-description.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import { readTransactionReceipt } from "./transaction-receipt.js";

/**
 * Files the corrective of `saleId` for the amounts `preview` worked out, in the series its kind
 * takes. Answers the corrective's id and the clock it was dated by. The caller has checked any
 * override under a wrong-PIN limit and decided what a failed integrity check does.
 */
export async function filePartialCorrective(
  tx: Transaction,
  deps: Pick<InvoiceCorrectionDeps, "backend" | "clock">,
  cfg: DeviceRequestConfig,
  saleId: SaleId,
  preview: CorrectionPreview,
  authz: RecordCorrectionInput["authz"],
): Promise<{ saleId: SaleId; clock: TrustedClock }> {
  const fullInvoice = preview.fullInvoice === true;
  const clock = await prepareIssueClock(tx, cfg, deps.clock);
  const seriesId = brandSeriesId(
    await readLiveSeriesIdTx(tx, cfg.nodeId, fullInvoice ? "full_corrective" : "corrective"),
  );
  const corrective = await recordCorrection(tx, deps.backend, {
    operationDescription: await filedOrCurrentOperationDescription(tx, deps.backend, cfg, saleId),
    origin: cfg.origin,
    nodeId: cfg.nodeId,
    seriesId,
    correctsSaleId: saleId,
    total: preview.total,
    lines: preview.lines,
    partialVatBreakdown: splitOf(preview).map(({ rate, base, tax }) => ({
      rate,
      base: negateDecimal(base),
      tax: negateDecimal(tax),
    })),
    authz,
    clock,
    ...(fullInvoice && { fullInvoice: true as const }),
  });
  return { saleId: corrective.saleId, clock };
}

/** Whether a receipt's corrective prints at `cfg`'s device: its profile may print receipts and its
 * receipt printer resolves. */
export async function correctiveReceiptPrints(
  tx: Transaction,
  { origin }: DeviceRequestConfig,
): Promise<boolean> {
  return (
    (await deviceMayPrintReceipts(tx, origin.deviceId)) &&
    (await resolveReceiptPrinter(tx, origin)) !== undefined
  );
}

/**
 * Sends a filed full invoice's corrective the way `request` holds ({@link sendFiledCorrective});
 * for a receipt's, when `printReceipt` and `cfg`'s device may print receipts, queues its original on
 * that device's receipt printer when one resolves.
 */
export async function deliverPartialCorrective(
  tx: Transaction,
  deps: Pick<InvoiceCorrectionDeps, "backend" | "invoiceEmailAvailable">,
  cfg: DeviceRequestConfig,
  corrective: { saleId: SaleId; fullInvoice: boolean },
  request: {
    id: string;
    requestedBy: string;
    delivery: InvoiceCorrectionDelivery | null;
    printReceipt: boolean;
  },
): Promise<void> {
  const { saleId, fullInvoice } = corrective;
  if (fullInvoice)
    await sendFiledCorrective(tx, deps, cfg, request, saleId, request.delivery ?? undefined);
  else if (request.printReceipt)
    await optionalDocument(tx, "enqueueCorrectiveReceipt", saleId, async () => {
      if (!(await deviceMayPrintReceipts(tx, cfg.origin.deviceId))) return;
      await enqueueOriginalReceipt(
        tx,
        cfg,
        await readTransactionReceipt(deps.backend, tx, cfg, saleId),
        saleId,
      );
    });
}

/**
 * The change filing `preview` files, rate by rate, as money off: the dishes' split less each
 * deduction line it reverses whole (`CorrectionSelection.backOut`): the dishes' rates in their order,
 * then any rate only a reversed deduction holds.
 */
export function splitOf(
  preview: Pick<CorrectionPreview, "vatBreakdown" | "lines">,
): { rate: Decimal; base: Decimal; tax: Decimal }[] {
  const byRate = new Map<number, { rate: Decimal; base: number; tax: number }>();
  const add = (rate: Decimal, base: number, tax: number) => {
    const key = decimalToCents(rate);
    const was = byRate.get(key) ?? { rate, base: 0, tax: 0 };
    byRate.set(key, { rate: was.rate, base: was.base + base, tax: was.tax + tax });
  };
  for (const { rate, base, tax } of preview.vatBreakdown)
    add(rate, decimalToCents(base), decimalToCents(tax));
  for (const line of preview.lines) {
    if (line.advanceRole !== "deduction") continue;
    const base = decimalToCents(decimal(line.lineTotal));
    add(decimal(line.vatRate), -base, base - decimalToCents(decimal(line.lineGross!)));
  }
  return [...byRate.values()].map(({ rate, base, tax }) => ({
    rate,
    base: centsToDecimal(base),
    tax: centsToDecimal(tax),
  }));
}
