import { and, asc, eq, isNull, ne, or } from "drizzle-orm";
import { correctionTargetFor } from "@waitron/core";
import { saleLines, sales, type Transaction } from "@waitron/db";
import type { SaleId } from "@waitron/shared";
import {
  filedFamilyOf,
  filedPortionAmounts,
  isFree,
  pairFiling,
  readBillFiling,
} from "./cancellation-refund-value.js";

export async function freeAndPortionsByLine(
  tx: Transaction,
  saleId: SaleId,
  toLine: (filedRowId: string) => string | undefined,
  includePortions: boolean,
) {
  const free = new Set<string>();
  const portionAmounts = new Map<string, string[]>();
  const [sale] = await tx
    .select({ workingOrderId: sales.workingOrderId })
    .from(sales)
    .where(eq(sales.id, saleId));
  if (sale?.workingOrderId == null) return { free, portionAmounts };
  const filing = await readBillFiling(tx, sale.workingOrderId, saleId);
  const pairs = pairFiling(filing);
  for (const line of filing.stored.filter(isFree)) {
    const dish = filedFamilyOf(filing, pairs, line.id)?.[0];
    const id = dish === undefined ? undefined : toLine(dish.rowId);
    if (id !== undefined) free.add(id);
  }
  if (includePortions) {
    for (const row of filing.filed) {
      const id = toLine(row.id);
      const amounts = filedPortionAmounts(pairs, row);
      if (id !== undefined && amounts !== undefined) portionAmounts.set(id, amounts);
    }
  }
  return { free, portionAmounts };
}

const filedLines = (tx: Transaction, saleId: string, includeOptionSnapshots = false) =>
  tx
    .select({
      id: saleLines.id,
      lineNo: saleLines.lineNo,
      descriptions: saleLines.descriptions,
      quantity: saleLines.quantity,
      unitName: saleLines.unitName,
      hardwareUnit: saleLines.hardwareUnit,
      lineGross: saleLines.lineGross,
      listGross: saleLines.listGross,
      ...(includeOptionSnapshots ? { optionSnapshots: saleLines.optionSnapshots } : {}),
    })
    .from(saleLines)
    .where(
      and(
        eq(saleLines.saleId, saleId),
        or(isNull(saleLines.advanceRole), ne(saleLines.advanceRole, "deduction")),
      ),
    )
    .orderBy(asc(saleLines.lineNo));

/** The lines Correct invoice works on for `saleId` (those of the invoice `correctionTargetFor`
 * answers) and the line each of `saleId`'s own filed rows became, matched by line number. */
export async function correctionTargetLines(
  tx: Transaction,
  saleId: SaleId,
  includeOptionSnapshots = false,
) {
  const target = await correctionTargetFor(tx, saleId);
  const lines = await filedLines(tx, target, includeOptionSnapshots);
  if (target === saleId) return { lines, toLine: (id: string) => id };
  const byNumber = new Map(lines.map((line) => [line.lineNo, line.id]));
  const own = new Map(
    (await filedLines(tx, saleId)).map((line) => [line.id, byNumber.get(line.lineNo)]),
  );
  return { lines, toLine: (id: string) => own.get(id) };
}
