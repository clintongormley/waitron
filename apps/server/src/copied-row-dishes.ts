import { and, eq, inArray, sql } from "drizzle-orm";
import {
  earlierCorrectionTotalsOf,
  readStored,
  receiptStandingAndLines,
  replacementOrSelf,
  rowsAddedByCorrections,
} from "@waitron/core";
import {
  originalIsReceipt,
  saleLineDishes,
  saleLines,
  saleReissues,
  sales,
  type Transaction,
} from "@waitron/db";
import { saleId as brandSaleId, type SaleId } from "@waitron/shared";
import { productKey } from "./added-rows.js";
import { groupBy } from "./group-by.js";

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
            nodeId: sql<string>`(select node_id from sales where id = ${saleId})`,
            receipt: originalIsReceipt(saleReissues.originalSaleId).mapWith(Boolean),
          })
          .from(saleReissues)
          .where(eq(saleReissues.invoiceSaleId, saleId));
  if (link === undefined) return rowsNumbered(tx, saleId, lineNos);
  const standsAs = await replacementOrSelf(tx, brandSaleId(link.originalId));
  if (!link.receipt) {
    // Change customer's credit names, line by line, the rows the new invoice repeats.
    const named = await tx
      .select({ lineNo: saleLines.lineNo, row: saleLines.correctsLineId })
      .from(saleLines)
      .where(and(eq(saleLines.saleId, link.creditId), inArray(saleLines.lineNo, [...lineNos])));
    if (named.length === 0) {
      // Another box's credit comes back without its lines: number the rows as `standingCreditAndLines`
      // numbered them there, over the corrections that box had filed.
      const stored = await readStored(tx, standsAs);
      const lined = groupBy(stored.earlierLines, (line) => line.saleId);
      const corrections = stored.corrections.filter(
        (c) => c.nodeId === link.nodeId && c.correctsSaleId === standsAs && lined.has(c.id),
      );
      const earlierLines = corrections.flatMap(({ id }) => lined.get(id)!);
      const theirs = { ...stored, corrections, earlierLines };
      const read = await receiptStandingAndLines(tx, standsAs, theirs, { keepDeductions: true });
      const rowOf = new Map(read.invoiceLines.map((row) => [row.lineNo, row]));
      const rows = read.standing.lines.map(({ lineNo }) => rowOf.get(lineNo)!);
      const ids = rows.map(({ id }) => id);
      const sources = await copiedRowSources(tx, ownId, ids);
      const copies = await tx
        .select()
        .from(saleLines)
        .where(eq(saleLines.saleId, saleId))
        .orderBy(saleLines.lineNo);
      // The new invoice leaves out a row given back whole, which that refund, without its lines,
      // does not name: each copy is of the next row of its product.
      const sourceOf = (copy: (typeof copies)[number]) => {
        const at = rows.findIndex((row) => productKey(row) === productKey(copy));
        return sources.get(rows.splice(0, at + 1).at(-1)?.id ?? "") ?? copy.id;
      };
      return new Map(copies.map((copy) => [copy.lineNo, sourceOf(copy)]));
    }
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
  // rows corrections filed before it added, numbered on as `readCorrectionHistorySources` numbers them.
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
    const corrections = await earlierCorrectionTotalsOf(tx, standsAs, brandSaleId(saleId));
    const added = await rowsAddedByCorrections(
      tx,
      corrections.map(({ id }) => id),
    );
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
