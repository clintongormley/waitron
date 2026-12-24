import type { saleLines } from "@waitron/db";
import {
  basisPointsToDecimal,
  centsToDecimal,
  decimalToCents,
  newRowId,
  stringToBasisPoints,
  stringToCents,
  stringToThousandths,
  thousandthsToDecimal,
} from "@waitron/shared";
import type { RecordSaleLine } from "./record-sale.js";

/**
 * The `sale_lines` insert, and the only place a line's decimal literals become the whole numbers
 * those columns store, each at its own scale: amounts in cents, `quantity` in thousandths
 * (0.005 kg is 5), `vatRate` in basis points (21.00% is 2100). The fiscal breakdown is never built
 * from these rows. A child line's parent is resolved within the new sale. A line's `correctsLineId`
 * is stored only for a corrective invoice (`corrective`); any other sale's line stores null.
 * Callers must list each dish before its extras so chunked inserts satisfy the parent foreign key.
 */
export function saleLineRows(
  saleId: string,
  lines: readonly RecordSaleLine[],
  { corrective = false }: { corrective?: boolean } = {},
) {
  const ids = lines.map(() => newRowId());
  const byLineNo = new Map(lines.map((line, index) => [line.lineNo, ids[index]!]));
  return lines.map((line, index) => ({
    id: ids[index]!,
    saleId,
    lineNo: line.lineNo,
    parentLineId: line.parentLineNo == null ? null : (byLineNo.get(line.parentLineNo) ?? null),
    name: line.name,
    descriptions: line.descriptions,
    optionSnapshots: line.optionSnapshots ?? [],
    unitName: line.unitName ?? null,
    hardwareUnit: line.hardwareUnit ?? null,
    unitPrecision: line.unitPrecision ?? null,
    quantity: stringToThousandths(line.quantity),
    ...(line.priceQuantity === undefined
      ? {}
      : { priceQuantity: stringToThousandths(line.priceQuantity) }),
    unitPrice: stringToCents(line.unitPrice),
    vatRate: stringToBasisPoints(line.vatRate),
    lineTotal: stringToCents(line.lineTotal),
    category: line.category ?? null,
    variantName: line.variantName ?? null,
    variantDescriptions: line.variantDescriptions ?? null,
    variantKitchenName: line.variantKitchenName ?? null,
    kitchenName: line.kitchenName ?? null,
    productId: line.productId ?? null,
    parentProductId: line.parentProductId ?? null,
    menuId: line.menuId ?? null,
    menuVersionId: line.menuVersionId ?? null,
    lineGross: line.lineGross == null ? null : stringToCents(line.lineGross),
    ...(line.listGross == null ? {} : { listGross: stringToCents(line.listGross) }),
    ...(line.listUnitPriceGross == null
      ? {}
      : { listUnitPriceGross: stringToCents(line.listUnitPriceGross) }),
    classification: line.classification ?? null,
    correctsLineId: corrective ? (line.correctsLineId ?? null) : null,
    ...(line.advanceRole == null ? {} : { advanceRole: line.advanceRole }),
    ...(line.deductsSaleId == null ? {} : { deductsSaleId: line.deductsSaleId }),
    ...(line.setMenuRole == null ? {} : { setMenuRole: line.setMenuRole }),
    ...(line.setMenuPart == null ? {} : { setMenuPart: decimalToCents(line.setMenuPart) }),
  }));
}

/** What a line made from the stored line `row` repeats of it unchanged; the caller sets its number,
 * quantity, amounts, parent and what it corrects. */
export function storedLineFacts(row: typeof saleLines.$inferSelect) {
  return {
    name: row.name,
    descriptions: row.descriptions,
    unitName: row.unitName,
    hardwareUnit: row.hardwareUnit,
    unitPrecision: row.unitPrecision,
    priceQuantity: thousandthsToDecimal(row.priceQuantity),
    unitPrice: centsToDecimal(row.unitPrice),
    vatRate: basisPointsToDecimal(row.vatRate),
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
    listUnitPriceGross:
      row.listUnitPriceGross === null ? null : centsToDecimal(row.listUnitPriceGross),
    classification: row.classification,
    advanceRole: row.advanceRole,
    deductsSaleId: row.deductsSaleId,
    setMenuRole: row.setMenuRole,
  } satisfies Partial<RecordSaleLine>;
}
