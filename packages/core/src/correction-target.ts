import { and, asc, eq, gt, gte, inArray, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import {
  advancesStillTakenOff,
  cameBackSql,
  correctivesOf,
  firstOfRepeatsSql,
  saleLines,
  newestVersionFirst,
  standingDocumentId,
  sales,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { AppError, decimalToCents, saleId as brandSaleId } from "@waitron/shared";
import type { SaleId } from "@waitron/shared";
import {
  restate,
  storedFigures,
  versionFigureColumns,
  type Figures,
} from "./restatement-figures.js";

export { newestVersionFirst };

/**
 * The invoice a correction of `saleId` is filed against. A sale invoiced again (`sale_reissues`),
 * an invoice made or moved from it, or a replacement of either, answers the newest of those invoices
 * (`standingDocumentId`). That invoice, or any other sale, then answers
 * `replacementOrSelf`, a credit included; correcting a credit or its replacement is refused by
 * `refuseCreditCorrection`.
 */
export async function correctionTargetFor(tx: Transaction, saleId: SaleId): Promise<SaleId> {
  return (await correctionTargetsFor(tx, [saleId])).get(saleId)!;
}

/** {@link correctionTargetFor} of each of `saleIds`, in two statements whatever their number. */
export async function correctionTargetsFor(
  tx: Transaction,
  saleIds: readonly SaleId[],
): Promise<Map<SaleId, SaleId>> {
  if (saleIds.length === 0) return new Map();
  const base = sql`case when ${sales.replacesOriginal} = 1 then ${sales.correctsSaleId} else ${sales.id} end`;
  const original = sql`coalesce((select prior.original_sale_id from sale_reissues prior
    where prior.invoice_sale_id = ${base}), ${base})`;
  const rows = await tx
    .select({
      id: sales.id,
      target: sql<string>`coalesce(${standingDocumentId(original, "invoice")}, ${base})`,
    })
    .from(sales)
    .where(inArray(sales.id, [...saleIds]));
  const standing = new Map(saleIds.map((id) => [id, id]));
  for (const row of rows) standing.set(brandSaleId(row.id), brandSaleId(row.target));
  const replaced = await replacementsOf(tx, [...standing.values()]);
  return new Map([...standing].map(([saleId, target]) => [saleId, replaced.get(target) ?? target]));
}

/** The first correction in the line of repeats ending at `saleId`, the one carrying the change:
 * `saleId`'s own sale when it repeats none. */
export async function firstOfRepeats(
  tx: Transaction,
  saleId: SaleId,
): Promise<typeof sales.$inferSelect> {
  const [first] = await tx
    .select()
    .from(sales)
    .where(eq(sales.id, firstOfRepeatsSql(sql`${saleId}`)));
  if (first === undefined) throw new AppError("sale.not_found", { saleId });
  return first;
}

/** `saleId`'s replacement when it has one, else `saleId`. */
export async function replacementOrSelf(tx: Transaction, saleId: SaleId): Promise<SaleId> {
  return (await replacementsOf(tx, [saleId])).get(saleId) ?? saleId;
}

/** The replacement of each of `saleIds` that has one, in one statement. */
async function replacementsOf(
  tx: Transaction,
  saleIds: readonly SaleId[],
): Promise<Map<SaleId, SaleId>> {
  const rows = await tx
    .select({ id: sales.id, replacement: standingDocumentId(sql`${sales.id}`, "replacement") })
    .from(sales)
    .where(inArray(sales.id, [...saleIds]));
  const replacements = new Map<SaleId, SaleId>();
  for (const { id, replacement } of rows) {
    if (replacement !== null) replacements.set(brandSaleId(id), brandSaleId(replacement));
  }
  return replacements;
}

const boundOf = (upTo: SaleId) =>
  sql`(select bound.rowid from ${sales} bound where bound.id = ${firstOfRepeatsSql(sql`${upTo}`)})`;

/**
 * The condition selecting the `sales` rows {@link earlierCorrectionsOf} reads for `targetId`,
 * bounded by `upTo` when given, and the invoice `targetId` replaced, if it is a replacement.
 */
async function correctionsSelection(
  tx: Transaction,
  targetId: SaleId,
  upTo?: SaleId,
): Promise<{ ofTarget: SQL | undefined; replaced: SaleId | null }> {
  const [target] = await tx
    .select({ correctsSaleId: sales.correctsSaleId, replacesOriginal: sales.replacesOriginal })
    .from(sales)
    .where(eq(sales.id, targetId));
  const replaced =
    target?.replacesOriginal === true && target.correctsSaleId !== null
      ? brandSaleId(target.correctsSaleId)
      : null;
  const ofTarget = and(
    correctivesOf(sql`${sales}`, sql`${replaced ?? targetId}`),
    upTo === undefined ? undefined : sql`${sales}.rowid <= ${boundOf(upTo)}`,
  );
  return { ofTarget, replaced };
}

/**
 * The total of each correction {@link earlierCorrectionsOf} reads for `targetId`, without their
 * lines; with `upTo`, only those written no later than that sale, or than the first one it repeats,
 * in the order this box wrote its rows (`rowid`).
 */
export async function earlierCorrectionTotalsOf(
  tx: Transaction,
  targetId: SaleId,
  upTo?: SaleId,
): Promise<Pick<typeof sales.$inferSelect, "id" | "total">[]> {
  const { ofTarget } = await correctionsSelection(tx, targetId, upTo);
  return tx.select({ id: sales.id, total: sales.total }).from(sales).where(ofTarget);
}

/**
 * What the correction target `targetId` stands at, in cents: its own stored total plus each
 * correction {@link earlierCorrectionTotalsOf} reads, with `upTo` only those written no later than
 * that sale.
 */
export async function standsAtCents(
  tx: Transaction,
  targetId: SaleId,
  upTo?: SaleId,
): Promise<number> {
  return decimalToCents((await standingFigures(tx, targetId, upTo)).total);
}

/** What `targetId` and the correctives {@link standsAtCents} counts still take off for advances
 * (`advancesStillTakenOff`). */
async function takenOffForAdvances(tx: Transaction, targetId: SaleId, upTo?: SaleId) {
  const { replaced } = await correctionsSelection(tx, targetId, upTo);
  return tx.get<{ cents: number }>(
    sql`select ${advancesStillTakenOff(sql`${replaced ?? targetId}`, upTo && boundOf(upTo))} as cents`,
  )!.cents;
}

/** Whether nothing of the meal on `targetId` stands: the invoice stands at zero ({@link standsAtCents})
 * and no advance still pays for part of it. */
export async function leavesNoMeal(
  tx: Transaction,
  targetId: SaleId,
  upTo: SaleId,
): Promise<boolean> {
  return (
    (await standsAtCents(tx, targetId, upTo)) === 0 &&
    (await takenOffForAdvances(tx, targetId, upTo)) === 0
  );
}

/** {@link standsAtCents} with what advances still pay for added back, in cents; the same as
 * {@link standsAtCents} where `advancesStillTakenOff` cannot tell. */
export async function mealStandsAtCents(tx: Transaction, targetId: SaleId): Promise<number> {
  return (await standsAtCents(tx, targetId)) - (await takenOffForAdvances(tx, targetId));
}

/** What {@link standsAtCents} counts, with its VAT split. */
export async function standingFigures(
  tx: Transaction,
  targetId: SaleId,
  upTo?: SaleId,
): Promise<Figures> {
  const { ofTarget } = await correctionsSelection(tx, targetId, upTo);
  const read = (which: SQL | undefined) =>
    tx.select({ total: sales.total, vatBreakdown: sales.vatBreakdown }).from(sales).where(which);
  const [own] = await read(eq(sales.id, targetId));
  return (await read(ofTarget)).map(storedFigures).reduce(restate, storedFigures(own!));
}

/** Leaves out the lines of another box's correction that came back, so the corrections filed after it
 * are worked out as if it had none. */
const filedHere = sql`not ${cameBackSql(sql`${sales}`)}`;

/** What `earlierCorrectionsOf` reads: the corrections' stored figures and their lines. */
export interface EarlierCorrections {
  corrections: Pick<
    typeof sales.$inferSelect,
    | "id"
    | "total"
    | "vatBreakdown"
    | "correctsSaleId"
    | "restatesSaleId"
    | "restatedTotal"
    | "restatedVatBreakdown"
    | "repeatsSaleId"
  >[];
  lines: Pick<
    typeof saleLines.$inferSelect,
    | "id"
    | "saleId"
    | "correctsLineId"
    | "quantity"
    | "vatRate"
    | "lineTotal"
    | "lineGross"
    | "setMenuPart"
  >[];
}

/**
 * The corrections already recorded that change what the correction target `targetId`
 * (`correctionTargetFor`) owes, read through `correctivesOf`: for a replacement, the replaced
 * invoice's own (the replacement left out) and the replacement's. A correction's line naming a line
 * of the replaced invoice is read as naming the replacement's line with the same line number.
 */
export async function earlierCorrectionsOf(
  tx: Transaction,
  targetId: SaleId,
): Promise<EarlierCorrections> {
  const { ofTarget, replaced } = await correctionsSelection(tx, targetId);
  const corrections = await tx
    .select({
      ...versionFigureColumns,
      correctsSaleId: sales.correctsSaleId,
      restatesSaleId: sales.restatesSaleId,
    })
    .from(sales)
    .where(ofTarget);
  const lines = await tx
    .select({
      id: saleLines.id,
      saleId: saleLines.saleId,
      correctsLineId: saleLines.correctsLineId,
      quantity: saleLines.quantity,
      vatRate: saleLines.vatRate,
      lineTotal: saleLines.lineTotal,
      lineGross: saleLines.lineGross,
      setMenuPart: saleLines.setMenuPart,
    })
    .from(saleLines)
    .innerJoin(sales, eq(sales.id, saleLines.saleId))
    .where(and(ofTarget, filedHere))
    .orderBy(saleLines.saleId, saleLines.lineNo);
  if (replaced === null) return { corrections, lines };
  const numbered = (saleId: SaleId) =>
    tx
      .select({ id: saleLines.id, lineNo: saleLines.lineNo })
      .from(saleLines)
      .where(eq(saleLines.saleId, saleId));
  const byNumber = new Map((await numbered(targetId)).map((line) => [line.lineNo, line.id]));
  const onReplaced = new Map(
    (await numbered(replaced)).map((line) => [line.id, byNumber.get(line.lineNo) ?? null]),
  );
  return {
    corrections,
    lines: lines.map((line) =>
      line.correctsLineId !== null && onReplaced.has(line.correctsLineId)
        ? { ...line, correctsLineId: onReplaced.get(line.correctsLineId) ?? null }
        : line,
    ),
  };
}

/**
 * The rows `earlier`'s corrections added to the invoice, oldest first: naming no row, with a
 * quantity above zero and a gross of zero or more, or a new deduction. A later correction takes money off one by
 * naming it.
 */
export async function rowsAddedBy(
  tx: Transaction,
  { corrections, lines }: EarlierCorrections,
): Promise<(typeof saleLines.$inferSelect)[]> {
  if (lines.every((line) => line.correctsLineId !== null)) return [];
  return rowsAddedByCorrections(
    tx,
    corrections.map(({ id }) => id),
  );
}

/** {@link rowsAddedBy}'s rows for the corrections `correctionIds`, oldest first. */
export async function rowsAddedByCorrections(
  tx: Transaction,
  correctionIds: readonly string[],
): Promise<(typeof saleLines.$inferSelect)[]> {
  const rows = await tx
    .select({ line: saleLines })
    .from(saleLines)
    .innerJoin(sales, eq(sales.id, saleLines.saleId))
    .where(
      and(
        inArray(saleLines.saleId, [...correctionIds]),
        filedHere,
        isNull(saleLines.correctsLineId),
        gt(saleLines.quantity, 0),
        or(gte(saleLines.lineGross, 0), eq(saleLines.advanceRole, "deduction")),
      ),
    )
    .orderBy(sql`${sales}.rowid`, asc(saleLines.lineNo));
  return rows.map(({ line }) => line);
}

/**
 * The latest version of the invoice `targetId`: the sale at the end of its line of restatements,
 * the one no sale restates, or `targetId` itself when nothing does. A version is restated at most
 * once by each box (`sales_one_restatement_uq`), so the line branches only where a box that was taken
 * over returned its own restatement; {@link newestVersionFirst} then picks the end.
 */
export async function latestVersionOf(tx: Transaction, targetId: SaleId): Promise<SaleId> {
  // UNION, not UNION ALL: a row already in the line is not added again, so a cycle ends the walk.
  const { rows } = await tx.execute<{ id: string }>(sql`
    with recursive line(id) as (
      select ${targetId}
      union
      select restatement.id from ${sales} restatement
        join line on restatement.restates_sale_id = line.id
    )
    select line.id from line join ${sales} version on version.id = line.id
    where not exists (select 1 from ${sales} later where later.restates_sale_id = line.id)
    order by ${newestVersionFirst} limit 1
  `);
  const [latest] = rows;
  if (latest === undefined) {
    throw new Error(`sales: the restatements of ${targetId} never reach one nothing restates`);
  }
  return brandSaleId(latest.id);
}

/**
 * The version of the invoice `targetId` that the correction by differences `correctionId` named
 * when filed: the newest its own box held, or the invoice. A box that took over, itself or through
 * others, can hold its own restatement before the earlier box's corrections arrive, and those never
 * name it. Another box's restatement that arrived by a return ({@link cameBackSql}) is left out too,
 * except one of the customer's details: that never has lines, so nothing here tells it was returned.
 */
export function versionNamedBySql(correctionId: SQL, targetId: SQL): SQL<string> {
  return sql<string>`coalesce((select version.id from sales version
    join sales correction on correction.id = ${correctionId}
    where version.corrects_sale_id = ${targetId} and version.restates_sale_id is not null
      and version.rowid < correction.rowid
      and (version.node_id = correction.node_id or version.total = 0
        or not ${cameBackSql(sql`version`)})
      and version.node_id not in (with recursive later(id) as (
          select destination_node_id from handover_activations
            where source_node_id = correction.node_id
          union select taken.destination_node_id from handover_activations taken
            join later on later.id = taken.source_node_id)
        select id from later)
    order by ${newestVersionFirst} limit 1), ${targetId})`;
}

export async function deductionLinesOf(
  tx: Transaction,
  saleId: string,
): Promise<{ id: string; advanceId: string; gross: number | null }[]> {
  const lines = await tx
    .select({ id: saleLines.id, advanceId: saleLines.deductsSaleId, gross: saleLines.lineGross })
    .from(saleLines)
    .where(
      and(
        eq(saleLines.saleId, saleId),
        eq(saleLines.advanceRole, "deduction"),
        isNotNull(saleLines.deductsSaleId),
      ),
    )
    .orderBy(asc(saleLines.lineNo));
  return lines.map((line) => ({ ...line, advanceId: line.advanceId! }));
}

export async function correctionDeductions(
  tx: Transaction,
  target: SaleId,
  original?: Awaited<ReturnType<typeof deductionLinesOf>>,
) {
  const own = original ?? (await deductionLinesOf(tx, target));
  const earlier = await earlierCorrectionsOf(tx, target);
  const reversed = new Set(earlier.lines.map((line) => line.correctsLineId));
  const added = (await rowsAddedBy(tx, earlier))
    .filter((line) => line.advanceRole === "deduction" && line.deductsSaleId !== null)
    .map((line) => ({ id: line.id, advanceId: line.deductsSaleId!, gross: line.lineGross }));
  return [...own, ...added].map((line) => ({ ...line, reversed: reversed.has(line.id) }));
}
