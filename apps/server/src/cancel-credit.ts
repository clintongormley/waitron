import "./errors.js";
import { prepareIssueClock } from "@waitron/fiscal";
import { requireEconomicWrite, type TradingAdmission } from "./trading-admission.js";
import { readSaleOperationDescription } from "./sale-operation-description.js";
import { eq } from "drizzle-orm";
import { readLiveSeriesIdTx, saleLines, sales } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import {
  correctionTargetFor,
  correctionTargetNamesACustomer,
  earlierCorrectionsOf,
  readCorrectionAdmission,
  recordCorrection,
  settleSale,
  standingCredit,
} from "@waitron/core";
import type { RecordCorrectionInput, RecordSaleLine } from "@waitron/core";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
import {
  basisPointsToDecimal,
  centsToDecimal,
  saleId as brandSaleId,
  seriesId as brandSeriesId,
  thousandthsToDecimal,
} from "@waitron/shared";
import { AppError, type SaleId } from "@waitron/shared";
import { holdsPayment } from "./bill-payment-rows.js";
import { readShownCorrectiveDelivery, sendFiledCorrective } from "./corrective-delivery.js";
import type { InvoiceCorrectionDeps } from "./invoice-corrections.js";
import { servedOrCharged } from "./served-dishes.js";
import type { DeviceRequestConfig } from "./trading-context.js";

/** The invoice a working order issued, as {@link creditWholeInvoice} credits it. */
export interface IssuedInvoice {
  id: SaleId;
  total: number;
}

/** The invoice this working order issued; `sales_working_order_id_key` allows at most one. */
export async function readOrderInvoice(
  tx: Transaction,
  workingOrderId: string,
): Promise<IssuedInvoice | undefined> {
  const [row] = await tx
    .select({ id: sales.id, total: sales.total })
    .from(sales)
    .where(eq(sales.workingOrderId, workingOrderId));
  return row === undefined ? undefined : { ...row, id: brandSaleId(row.id) };
}

/**
 * What a cancel files for the bill's invoice, by the permission it needs: a cancellation
 * (`sale.void`) when the bill never held a payment (one given back counts), the invoice has no
 * corrective or replacement and names no customer; otherwise a corrective (`sale.rectify`).
 */
export async function cancelPermission(
  tx: Transaction,
  workingOrderId: string,
  invoice: IssuedInvoice,
): Promise<"sale.void" | "sale.rectify"> {
  if (await holdsPayment(tx, workingOrderId)) return "sale.rectify";
  const [sale] = await tx
    .select({ counterpartyTaxId: sales.counterpartyTaxId })
    .from(sales)
    .where(eq(sales.id, invoice.id));
  if (sale!.counterpartyTaxId !== null) return "sale.rectify";
  const [corrective] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.correctsSaleId, invoice.id))
    .limit(1);
  return corrective === undefined ? "sale.void" : "sale.rectify";
}

/** Refuses `bill.served_dishes` while {@link servedOrCharged} names any of the bill's rows. */
export async function refuseServedDishes(tx: Transaction, workingOrderId: string): Promise<void> {
  const dishes = await servedOrCharged(tx, workingOrderId);
  if (dishes.length > 0) throw new AppError("bill.served_dishes", { workingOrderId, dishes });
}

/**
 * Credit the whole of an issued invoice, or what is left of one that corrections already correct
 * (`standingCredit`), with a corrective invoice filed under the request's device, then settle the
 * invoice owing nothing. An invoice naming no customer is credited in the node's live corrective
 * series, its lines the invoice's with their signs reversed; one naming a customer, once the
 * regime admits a correction of it as a full invoice's (`sale.correction_not_admitted` when it
 * admits none), in the full invoices' corrective series for `credit.reason`, and sent, under `credit.personId`, the way the give-back form would default
 * to (`readShownCorrectiveDelivery`).
 * `recordCorrection` checks `authz` and counts nothing, so an override in `authz` must already have
 * been checked under a wrong-PIN limit. Answers the corrective's id.
 */
export async function creditWholeInvoice(
  tx: Transaction,
  deps: { backend: FiscalBackend; clock: TrustedClock; admission: TradingAdmission } & Pick<
    InvoiceCorrectionDeps,
    "invoiceEmailAvailable"
  >,
  cfg: DeviceRequestConfig,
  invoice: IssuedInvoice,
  authz: RecordCorrectionInput["authz"],
  credit: { reason: "article_80" | "other"; personId: string },
): Promise<SaleId> {
  await requireEconomicWrite(tx, cfg, deps.admission);
  const target = await correctionTargetFor(tx, invoice.id);
  let fullInvoice = false;
  if (await correctionTargetNamesACustomer(tx, invoice.id)) {
    const admission = await readCorrectionAdmission(tx, deps.backend, invoice.id, cfg.nodeId);
    if (!admission.eligible)
      throw new AppError("sale.correction_not_admitted", { reason: admission.reason });
    fullInvoice = admission.fullInvoice === true;
  }
  const way = fullInvoice ? await readShownCorrectiveDelivery(tx, deps, cfg, invoice.id) : null;
  const clock = await prepareIssueClock(tx, cfg, deps.clock);
  const seriesId = brandSeriesId(
    await readLiveSeriesIdTx(tx, cfg.nodeId, fullInvoice ? "full_corrective" : "corrective"),
  );
  const { total, lines } =
    (await earlierCorrectionsOf(tx, target)).corrections.length > 0
      ? await standingCredit(tx, target)
      : {
          total: centsToDecimal(-invoice.total),
          lines: reversedLines(
            await tx
              .select()
              .from(saleLines)
              .where(eq(saleLines.saleId, target))
              .orderBy(saleLines.lineNo),
          ),
        };
  const operationDescription = await readSaleOperationDescription(tx, cfg, {
    kind: "sale",
    saleId: invoice.id,
  });
  const corrective = await recordCorrection(tx, deps.backend, {
    operationDescription,
    origin: cfg.origin,
    nodeId: cfg.nodeId,
    seriesId,
    correctsSaleId: target,
    total,
    lines,
    wholeInvoice: true,
    authz,
    clock,
    ...(fullInvoice && { fullInvoice: true as const, reason: credit.reason }),
  });
  await settleSale(tx, { saleId: invoice.id, tenders: [] });
  if (fullInvoice)
    await sendFiledCorrective(
      tx,
      deps,
      cfg,
      { id: corrective.saleId, requestedBy: credit.personId },
      corrective.saleId,
      way ?? undefined,
    );
  return corrective.saleId;
}

export function reversedLines(rows: (typeof saleLines.$inferSelect)[]): RecordSaleLine[] {
  const lineNoOf = new Map(rows.map((row) => [row.id, row.lineNo]));
  return rows.map(
    (row) =>
      ({
        lineNo: row.lineNo,
        name: row.name,
        descriptions: row.descriptions,
        unitName: row.unitName,
        unitPrecision: row.unitPrecision,
        quantity: thousandthsToDecimal(-row.quantity),
        priceQuantity: thousandthsToDecimal(row.priceQuantity),
        unitPrice: centsToDecimal(row.unitPrice),
        vatRate: basisPointsToDecimal(row.vatRate),
        lineTotal: centsToDecimal(-row.lineTotal),
        category: row.category,
        parentLineNo: row.parentLineId === null ? null : lineNoOf.get(row.parentLineId)!,
        optionSnapshots: row.optionSnapshots,
        variantName: row.variantName,
        variantDescriptions: row.variantDescriptions,
        variantKitchenName: row.variantKitchenName,
        kitchenName: row.kitchenName,
        productId: row.productId,
        parentProductId: row.parentProductId,
        menuId: row.menuId,
        menuVersionId: row.menuVersionId,
        lineGross: row.lineGross === null ? null : centsToDecimal(-row.lineGross),
        listGross: row.listGross === null ? null : centsToDecimal(-row.listGross),
        listUnitPriceGross:
          row.listUnitPriceGross === null ? null : centsToDecimal(row.listUnitPriceGross),
        classification: row.classification,
        correctsLineId: row.id,
        advanceRole: row.advanceRole,
        deductsSaleId: row.deductsSaleId,
        setMenuRole: row.setMenuRole,
        setMenuPart: row.setMenuPart === null ? null : centsToDecimal(-row.setMenuPart),
      }) satisfies Required<RecordSaleLine>,
  );
}
