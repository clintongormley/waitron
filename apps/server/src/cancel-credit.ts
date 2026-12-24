import "./errors.js";
import { prepareIssueClock } from "@waitron/fiscal";
import { requireEconomicWrite, type TradingAdmission } from "./trading-admission.js";
import { filedOrCurrentOperationDescription } from "./sale-operation-description.js";
import { eq } from "drizzle-orm";
import { readLiveSeriesIdTx, saleLines, sales } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import {
  correctionTargetFor,
  correctionTargetNamesACustomer,
  earlierCorrectionsOf,
  readTargetAdmission,
  recordCorrection,
  settleSale,
  standingCredit,
  targetNamesACustomer,
} from "@waitron/core";
import type { RecordCorrectionInput, RecordSaleLine } from "@waitron/core";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
import type { CorrectiveGoes } from "@waitron/module";
import {
  basisPointsToDecimal,
  centsToDecimal,
  saleId as brandSaleId,
  seriesId as brandSeriesId,
  thousandthsToDecimal,
} from "@waitron/shared";
import { AppError, type DeviceOrigin, type SaleId } from "@waitron/shared";
import { holdsPayment } from "./bill-payment-rows.js";
import { readEmailNow, readShownCorrectiveDelivery } from "./corrective-delivery.js";
import type { InvoiceCorrectionDeps } from "./invoice-corrections.js";
import { correctiveReceiptEmail, deliverPartialCorrective } from "./partial-corrective.js";
import type { DeviceRequestConfig, SaleOriginConfig } from "./trading-context.js";
import type { VenuePrinterSet } from "./venue-printers.js";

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
 * corrective or replacement, and neither it nor a full invoice made from it names a customer;
 * otherwise a corrective (`sale.rectify`).
 */
export async function cancelPermission(
  tx: Transaction,
  workingOrderId: string,
  invoice: Pick<IssuedInvoice, "id">,
): Promise<"sale.void" | "sale.rectify"> {
  if (await holdsPayment(tx, workingOrderId)) return "sale.rectify";
  if (await correctionTargetNamesACustomer(tx, invoice.id)) return "sale.rectify";
  return (await hasCorrective(tx, invoice)) ? "sale.rectify" : "sale.void";
}

export async function hasCorrective(tx: Transaction, invoice: { id: string }) {
  const [corrective] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.correctsSaleId, invoice.id))
    .limit(1);
  return corrective !== undefined;
}

/**
 * {@link creditToZero} for a person asking at a till, then settle the invoice owing nothing.
 * Answers the corrective's id.
 */
export async function creditWholeInvoice(
  tx: Transaction,
  deps: CreditDeps & { admission: TradingAdmission },
  cfg: DeviceRequestConfig,
  invoice: IssuedInvoice,
  authz: RecordCorrectionInput["authz"],
  credit: { reason: "article_80" | "other"; personId: string },
): Promise<SaleId> {
  await requireEconomicWrite(tx, cfg, deps.admission);
  const corrective = await creditToZero(tx, deps, cfg, invoice, authz, {
    ...credit,
    askedAt: cfg.origin,
  });
  await settleSale(tx, { saleId: invoice.id, tenders: [] });
  return corrective;
}

type CreditDeps = { backend: FiscalBackend; clock: TrustedClock } & Pick<
  InvoiceCorrectionDeps,
  "invoiceEmailAvailable"
>;

/**
 * Credit the invoice a correction of `invoice` is filed against (`correctionTargetFor`): what is
 * left of it (`standingCredit`), or each of its own lines reversed whole while no correction
 * changes what it owes (`earlierCorrectionsOf`), a line taking an advance off included. Filed
 * under the request's origin; settles nothing. Delivered by `deliverPartialCorrective`: a
 * corrective the regime admits as a full invoice's goes in the full invoices' corrective series
 * and is sent under `credit.personId` the way the give-back form would default to
 * (`readShownCorrectiveDelivery`), recorded as unsent when the form would show none; a receipt's
 * goes out as that function sends it.
 * `recordCorrection` checks `authz` and counts nothing, so an override in `authz` must already have
 * been checked under a wrong-PIN limit, and the caller checks the economic write
 * (`requireEconomicWrite`). Answers the corrective's id.
 */
export async function creditToZero(
  tx: Transaction,
  deps: CreditDeps,
  cfg: SaleOriginConfig,
  invoice: IssuedInvoice,
  authz: RecordCorrectionInput["authz"],
  credit: {
    reason: "article_80" | "other";
    personId: string;
    /** The device of the person at a till waiting on this filing; null for a background pass. */
    askedAt: DeviceOrigin | null;
    /** With no device, the corrective prints on these where it is not emailed. */
    venue?: VenuePrinterSet;
  },
): Promise<SaleId> {
  const target = await correctionTargetFor(tx, invoice.id);
  const fullInvoice = await correctiveIsFullInvoice(tx, deps, cfg, target);
  const way = fullInvoice
    ? await readShownCorrectiveDelivery(tx, deps, cfg, invoice.id, target, {
        venueInvoice: credit.venue?.invoice,
      })
    : null;
  const clock = await prepareIssueClock(tx, cfg, deps.clock);
  const seriesId = brandSeriesId(
    await readLiveSeriesIdTx(tx, cfg.nodeId, fullInvoice ? "full_corrective" : "corrective"),
  );
  const { total, lines } = await wholeCreditOf(tx, target, invoice);
  const operationDescription = await filedOrCurrentOperationDescription(
    tx,
    deps.backend,
    cfg,
    invoice.id,
    target,
  );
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
  await deliverPartialCorrective(
    tx,
    deps,
    credit.askedAt === null ? cfg : { ...cfg, origin: credit.askedAt },
    { saleId: corrective.saleId, fullInvoice },
    {
      id: corrective.saleId,
      requestedBy: credit.personId,
      delivery: way,
      personAsked: credit.askedAt !== null,
      venue: credit.venue,
    },
  );
  return corrective.saleId;
}

/** What a whole credit of `target`, the correction target of `invoice`, files: what is left of it
 * (`standingCredit`), or each of its own lines reversed whole while no correction changes what it
 * owes. */
export async function wholeCreditOf(
  tx: Transaction,
  target: SaleId,
  invoice: IssuedInvoice,
): Promise<Pick<RecordCorrectionInput, "total" | "lines">> {
  return (await earlierCorrectionsOf(tx, target)).corrections.length > 0
    ? await standingCredit(tx, target)
    : {
        total: centsToDecimal(-(await totalOf(tx, target, invoice))),
        lines: reversedLines(
          await tx
            .select()
            .from(saleLines)
            .where(eq(saleLines.saleId, target))
            .orderBy(saleLines.lineNo),
        ),
      };
}

/** Whether a corrective filed against `target`, an invoice's `correctionTargetFor`, goes in the
 * full invoices' corrective series; refuses `sale.correction_not_admitted` when the regime admits
 * no corrective of it. */
async function correctiveIsFullInvoice(
  tx: Transaction,
  deps: Pick<CreditDeps, "backend">,
  cfg: SaleOriginConfig,
  target: SaleId,
): Promise<boolean> {
  if (!(await targetNamesACustomer(tx, target))) return false;
  const admission = await readTargetAdmission(tx, deps.backend, target, cfg.nodeId);
  if (!admission.eligible)
    throw new AppError("sale.correction_not_admitted", { reason: admission.reason });
  return admission.fullInvoice === true;
}

/**
 * How the corrective {@link creditToZero} would file now for `invoiceId`, with no person asking at
 * a device and `venue`, goes: `"email"` when it is queued by email (a full invoice's when the
 * way it is sent by default, `readShownCorrectiveDelivery`, is email and this box can email it now,
 * a receipt's when `correctiveReceiptEmail` finds an address and this box can email it now); the
 * venue printer's name when it prints there instead; `"none"` otherwise, and when the regime admits
 * no corrective of it. `target` is `invoiceId`'s `correctionTargetFor`.
 */
export async function wholeCreditGoes(
  tx: Transaction,
  deps: CreditDeps,
  cfg: SaleOriginConfig,
  invoiceId: SaleId,
  target: SaleId,
  venue: VenuePrinterSet,
): Promise<CorrectiveGoes> {
  let fullInvoice: boolean;
  try {
    fullInvoice = await correctiveIsFullInvoice(tx, deps, cfg, target);
  } catch (error) {
    if (error instanceof AppError && error.code === "sale.correction_not_admitted") return "none";
    throw error;
  }
  if (fullInvoice) {
    const way = await readShownCorrectiveDelivery(tx, deps, cfg, invoiceId, target, {
      venueInvoice: venue.invoice,
    });
    if (way?.medium === "print")
      return venue.invoice === undefined ? "none" : { kind: "print", printer: venue.invoice.name };
    return way?.medium === "email" && (await readEmailNow(tx, deps, invoiceId)).emailAvailable
      ? "email"
      : "none";
  }
  const email = await correctiveReceiptEmail(tx, deps, target, invoiceId);
  // An address found while this box cannot email is recorded as an unsent email, not printed.
  if (email !== null) return email.emailAvailable ? "email" : "none";
  return venue.receipt === undefined ? "none" : { kind: "print", printer: venue.receipt.name };
}

async function totalOf(tx: Transaction, saleId: SaleId, known: IssuedInvoice): Promise<number> {
  if (saleId === known.id) return known.total;
  const [sale] = await tx.select({ total: sales.total }).from(sales).where(eq(sales.id, saleId));
  return sale!.total;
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
        hardwareUnit: row.hardwareUnit,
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
