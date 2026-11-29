import { eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { invoiceSeries, saleLines, sales, type Transaction } from "@waitron/db";
import type { VatBreakdownLine } from "@waitron/fiscal";
import {
  basisPointsToDecimal,
  centsToDecimal,
  compareDecimal,
  decimal,
  decimalToBasisPoints,
  decimalToCents,
  subtractDecimal,
  sumDecimals,
  thousandthsToDecimal,
  type Decimal,
  type SaleId,
} from "@waitron/shared";
import { remainingLines } from "./correction-allocation.js";
import { readCorrectionAmountHistory } from "./correction-history.js";
import { correctionTargetFor, earlierCorrectionsOf } from "./correction-target.js";
import { formatInvoiceNumber, type RecordSaleLine } from "./record-sale.js";
import "./errors.js";

export interface ReceiptStanding {
  /** The receipt as AEAT holds it: the receipt, or its replacement. */
  standsAs: SaleId;
  number: string;
  issuedAt: string;
  issuedOffsetMinutes: number;
  /** The replacement's `supply_day`, else the receipt's, else the receipt's filed date. */
  operationDay: string;
  /** What `standsAs` and every corrective of it (`correctivesOf`) total. */
  total: Decimal;
  /** At each rate, what the same sales' stored splits sum to; a rate netting to nothing drops. */
  vatBreakdown: VatBreakdownLine[];
  /** The lines with what is left of each, at their own line numbers; a line with nothing left
   * drops, and no check ties them to `vatBreakdown`, which may have been supplied. */
  lines: RecordSaleLine[];
}

/**
 * What the receipt `receiptId` stands at once every corrective of it is counted: what a full
 * invoice issued in its place repeats, and its credit negates. Refused as
 * `readCorrectionAmountHistory` refuses its history.
 */
export async function readReceiptStanding(
  tx: Transaction,
  receiptId: SaleId,
): Promise<ReceiptStanding> {
  const standsAs = await correctionTargetFor(tx, receiptId);
  const history = await readCorrectionAmountHistory(tx, standsAs);
  const remaining = remainingLines(history);
  const { corrections, lines: correctiveLines } = await earlierCorrectionsOf(tx, standsAs);

  const receipt = alias(sales, "receipt");
  const filedDate = sql<string>`date(${receipt.issuedAt}, printf('%+d minutes', ${receipt.issuedOffsetMinutes}))`;
  // readCorrectionAmountHistory has already refused an unknown sale.
  const [sale] = await tx
    .select({
      code: invoiceSeries.code,
      invoiceNumber: sales.invoiceNumber,
      issuedAt: sales.issuedAt,
      issuedOffsetMinutes: sales.issuedOffsetMinutes,
      total: sales.total,
      vatBreakdown: sales.vatBreakdown,
      operationDay: sql<string>`coalesce(
        case when ${sales.replacesOriginal} = 1 then ${sales.supplyDay} end,
        ${receipt.supplyDay},
        ${filedDate})`,
    })
    .from(sales)
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .innerJoin(
      receipt,
      eq(
        receipt.id,
        sql`case when ${sales.replacesOriginal} = 1 then ${sales.correctsSaleId} else ${sales.id} end`,
      ),
    )
    .where(eq(sales.id, standsAs));

  const rows = await tx.select().from(saleLines).where(eq(saleLines.saleId, standsAs));
  const rowById = new Map(rows.map((row) => [row.id, row]));
  const partsTaken = new Map<string, number>();
  for (const line of correctiveLines) {
    if (line.setMenuPart === null) continue;
    const id = line.correctsLineId!;
    partsTaken.set(id, (partsTaken.get(id) ?? 0) - line.setMenuPart);
  }

  const lines = remaining
    .filter((line) => compareDecimal(line.gross, decimal("0.00")) > 0)
    .map((line): RecordSaleLine => {
      const row = rowById.get(line.id)!;
      const baseTaken = sumDecimals(
        history.consumed
          .filter((allocation) => allocation.saleLineId === line.id)
          .map((allocation) => allocation.base),
      );
      const parent = row.parentLineId === null ? undefined : rowById.get(row.parentLineId);
      return {
        lineNo: row.lineNo,
        name: row.name,
        descriptions: row.descriptions,
        unitName: row.unitName,
        unitPrecision: row.unitPrecision,
        quantity: thousandthsToDecimal(row.quantity),
        priceQuantity: thousandthsToDecimal(row.priceQuantity),
        unitPrice: centsToDecimal(row.unitPrice),
        vatRate: basisPointsToDecimal(row.vatRate),
        lineTotal: subtractDecimal(line.base, baseTaken),
        lineGross: line.gross,
        optionSnapshots: row.optionSnapshots,
        variantName: row.variantName,
        variantDescriptions: row.variantDescriptions,
        variantKitchenName: row.variantKitchenName,
        category: row.category,
        kitchenName: row.kitchenName,
        productId: row.productId,
        parentProductId: row.parentProductId,
        menuId: row.menuId,
        menuVersionId: row.menuVersionId,
        listGross: centsToDecimal(row.listGross ?? row.lineGross!),
        listUnitPriceGross:
          row.listUnitPriceGross === null ? null : centsToDecimal(row.listUnitPriceGross),
        classification: row.classification,
        parentLineNo: parent?.lineNo ?? null,
        correctsLineId: null,
        advanceRole: row.advanceRole,
        deductsSaleId: row.deductsSaleId,
        setMenuRole: row.setMenuRole,
        setMenuPart:
          row.setMenuPart === null
            ? null
            : centsToDecimal(row.setMenuPart - (partsTaken.get(row.id) ?? 0)),
      } satisfies Required<RecordSaleLine>;
    });

  const figures = [sale!, ...corrections];
  const split = new Map<number, { rate: string; base: number; tax: number }>();
  for (const group of figures.flatMap((entry) => entry.vatBreakdown)) {
    const rate = decimalToBasisPoints(decimal(group.rate));
    const sum = split.get(rate) ?? { rate: group.rate, base: 0, tax: 0 };
    split.set(rate, {
      rate: sum.rate,
      base: sum.base + decimalToCents(decimal(group.base)),
      tax: sum.tax + decimalToCents(decimal(group.tax)),
    });
  }

  return {
    standsAs,
    number: formatInvoiceNumber(sale!.code, sale!.invoiceNumber),
    issuedAt: sale!.issuedAt,
    issuedOffsetMinutes: sale!.issuedOffsetMinutes,
    operationDay: sale!.operationDay,
    total: centsToDecimal(figures.reduce((sum, entry) => sum + entry.total, 0)),
    vatBreakdown: [...split.values()]
      .filter((group) => group.base !== 0 || group.tax !== 0)
      .map((group) => ({
        rate: decimal(group.rate),
        base: centsToDecimal(group.base),
        tax: centsToDecimal(group.tax),
      })),
    lines,
  };
}
