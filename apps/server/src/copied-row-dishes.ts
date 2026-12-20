import { and, asc, eq, gt, gte, inArray, isNull, or, sql } from "drizzle-orm";
import {
  correctivesOf,
  saleLineDishes,
  saleLines,
  saleReissues,
  sales,
  type Transaction,
} from "@waitron/db";
import type { SaleId } from "@waitron/shared";

/**
 * The dish lines each of `rowIds` charges, by row id. A row of the bill's own sale `ownId`, or one a
 * correction added, links its own (`sale_line_dishes`). A row copied from another document takes
 * the dishes of the row it was copied from: a replacement's row the replaced invoice's row of its
 * number; a row of a full invoice Change customer made the row its credit's line of that number
 * names; a row of a full invoice made from a receipt the receipt's row of that number as the
 * reissue numbered them, the rows corrections added numbered on from the receipt's own.
 */
export async function dishLinesOfRows(
  tx: Transaction,
  ownId: SaleId,
  rowIds: readonly string[],
): Promise<Map<string, string[]>> {
  const sourceOf = await copiedRowSources(tx, ownId, rowIds);
  const links = await tx
    .select({ row: saleLineDishes.saleLineId, dish: saleLineDishes.dishLineId })
    .from(saleLineDishes)
    .where(inArray(saleLineDishes.saleLineId, [...new Set(sourceOf.values())]));
  return new Map(
    [...sourceOf].map(([id, source]) => [
      id,
      links.filter(({ row }) => row === source).map(({ dish }) => dish),
    ]),
  );
}

/** By row id, the row each of `rowIds` was copied from as {@link dishLinesOfRows} follows them:
 * a row of `ownId` or one a correction added is its own. */
export async function copiedRowSources(
  tx: Transaction,
  ownId: SaleId,
  rowIds: readonly string[],
): Promise<Map<string, string>> {
  if (rowIds.length === 0) return new Map();
  const rows = await tx
    .select({ id: saleLines.id, saleId: saleLines.saleId, lineNo: saleLines.lineNo })
    .from(saleLines)
    .where(inArray(saleLines.id, [...rowIds]));
  const groups = groupBy(rows, (row) => row.saleId);
  const groupSales = await tx
    .select({
      id: sales.id,
      correctsSaleId: sales.correctsSaleId,
      replaces: sales.replacesOriginal,
    })
    .from(sales)
    .where(inArray(sales.id, [...groups.keys()]));
  const sourceOf = new Map<string, string>();
  for (const [saleId, own] of groups) {
    const sale = groupSales.find(({ id }) => id === saleId);
    if (sale?.replaces !== true && (saleId === ownId || sale?.correctsSaleId !== null)) {
      for (const row of own) sourceOf.set(row.id, row.id);
      continue;
    }
    const sources = await sourcesOfSale(
      tx,
      ownId,
      saleId,
      sale,
      own.map(({ lineNo }) => lineNo),
    );
    for (const row of own) sourceOf.set(row.id, sources.get(row.lineNo) ?? row.id);
  }
  return sourceOf;
}

/** By line number, the row each of `saleId`'s rows `lineNos` was copied from, as
 * {@link dishLinesOfRows} follows them; a row copied from nothing it knows is its own source. */
async function sourcesOf(
  tx: Transaction,
  ownId: SaleId,
  saleId: string,
  lineNos: readonly number[],
): Promise<Map<number, string>> {
  const [sale] = await tx
    .select({ correctsSaleId: sales.correctsSaleId, replaces: sales.replacesOriginal })
    .from(sales)
    .where(eq(sales.id, saleId));
  return sourcesOfSale(tx, ownId, saleId, sale, lineNos);
}

async function sourcesOfSale(
  tx: Transaction,
  ownId: SaleId,
  saleId: string,
  sale: { correctsSaleId: string | null; replaces: boolean } | undefined,
  lineNos: readonly number[],
): Promise<Map<number, string>> {
  if (sale?.replaces === true) return sourcesOf(tx, ownId, sale.correctsSaleId!, lineNos);
  const [link] =
    saleId === ownId || sale?.correctsSaleId !== null
      ? []
      : await tx
          .select({
            originalId: saleReissues.originalSaleId,
            creditId: saleReissues.creditSaleId,
            customer: sales.counterpartyTaxId,
          })
          .from(saleReissues)
          .innerJoin(sales, eq(sales.id, saleReissues.originalSaleId))
          .where(eq(saleReissues.invoiceSaleId, saleId));
  if (link === undefined) return rowsNumbered(tx, saleId, lineNos);
  if (link.customer !== null) {
    // Change customer's credit names, line by line, the rows the new invoice repeats.
    const named = await tx
      .select({ lineNo: saleLines.lineNo, row: saleLines.correctsLineId })
      .from(saleLines)
      .where(and(eq(saleLines.saleId, link.creditId), inArray(saleLines.lineNo, [...lineNos])));
    const rows = await tx
      .select({ id: saleLines.id, saleId: saleLines.saleId, lineNo: saleLines.lineNo })
      .from(saleLines)
      .where(
        inArray(
          saleLines.id,
          named.flatMap(({ row }) => (row === null ? [] : [row])),
        ),
      );
    const sourceOf = new Map<string, string>();
    for (const [from, copied] of groupBy(rows, (row) => row.saleId)) {
      const sources = await sourcesOf(
        tx,
        ownId,
        from,
        copied.map((row) => row.lineNo),
      );
      for (const row of copied) sourceOf.set(row.id, sources.get(row.lineNo)!);
    }
    return new Map(named.map(({ lineNo, row }) => [lineNo, sourceOf.get(row!)!]));
  }
  // A receipt made a full invoice: the full invoice repeats the receipt's rows by number, then the
  // rows corrections filed before it added (`readCorrectionHistorySources`, `@waitron/core`).
  const [replacement] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(and(eq(sales.correctsSaleId, link.originalId), eq(sales.replacesOriginal, true)));
  const standsAs = replacement?.id ?? link.originalId;
  const receiptRows = await tx
    .select({ lineNo: saleLines.lineNo })
    .from(saleLines)
    .where(eq(saleLines.saleId, standsAs));
  const last = Math.max(0, ...receiptRows.map(({ lineNo }) => lineNo));
  const sources = await sourcesOf(
    tx,
    ownId,
    standsAs,
    lineNos.filter((lineNo) => lineNo <= last),
  );
  if (lineNos.some((lineNo) => lineNo > last)) {
    const added = await tx
      .select({ id: saleLines.id })
      .from(saleLines)
      .innerJoin(sales, eq(sales.id, saleLines.saleId))
      .where(
        and(
          correctivesOf(sql`${sales}`, sql`${link.originalId}`),
          sql`${sales}.rowid < (select rowid from ${sales} x where x.id = ${saleId})`,
          isNull(saleLines.correctsLineId),
          gt(saleLines.quantity, 0),
          or(gte(saleLines.lineGross, 0), eq(saleLines.advanceRole, "deduction")),
        ),
      )
      .orderBy(sql`${sales}.rowid`, asc(saleLines.lineNo));
    added.forEach(({ id }, index) => sources.set(last + index + 1, id));
  }
  return sources;
}

async function rowsNumbered(
  tx: Transaction,
  saleId: string,
  lineNos: readonly number[],
): Promise<Map<number, string>> {
  const rows = await tx
    .select({ id: saleLines.id, lineNo: saleLines.lineNo })
    .from(saleLines)
    .where(and(eq(saleLines.saleId, saleId), inArray(saleLines.lineNo, [...lineNos])));
  return new Map(rows.map(({ id, lineNo }) => [lineNo, id]));
}

function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), item]);
  return groups;
}
