import { eq, sql } from "drizzle-orm";
import { correctionTargetFor, leavesNoMeal, mealStandsAtCents, standsAtCents } from "@waitron/core";
import { sales, type Transaction } from "@waitron/db";
import { leavesNothingOwing, receiptCreditSql } from "./find-bill-transactions.js";
import { saleId as brandSaleId, type SaleId } from "@waitron/shared";

/** Those of `saleIds` that {@link cancelsWhatItCorrects}, read in one query; an id with no sale here
 * is left out. */
export async function cancellingIds(
  tx: Transaction,
  saleIds: readonly string[],
): Promise<Set<string>> {
  if (saleIds.length === 0) return new Set();
  const rows = tx.all<{ id: string }>(sql`select s.id from sales s
    where s.id in (select value from json_each(${JSON.stringify(saleIds)}))
      and s.corrects_sale_id is not null and s.replaces_original = 0 and ${leavesNothingOwing}`);
  return new Set(rows.map((row) => row.id));
}

export type CorrectiveName = "receiptCredit" | "replacesOriginal" | "cancellation";

/** For those of `saleIds` Find a bill names beyond their invoice type, that name, read in one query:
 * a receipt's credit or that credit's replacement, before any other replacement, before a
 * cancellation as {@link cancellingIds} finds one. */
export async function correctiveNames(
  tx: Transaction,
  saleIds: readonly string[],
): Promise<Map<string, CorrectiveName>> {
  if (saleIds.length === 0) return new Map();
  const rows = tx.all<{ id: string; name: CorrectiveName }>(sql`select id, name from (
    select s.id, case when ${receiptCreditSql(sql`s`)} then 'receiptCredit'
      when s.replaces_original = 1 then 'replacesOriginal'
      when s.corrects_sale_id is not null and ${leavesNothingOwing} then 'cancellation' end as name
    from sales s where s.id in (select value from json_each(${JSON.stringify(saleIds)})))
    where name is not null`);
  return new Map(rows.map((row) => [row.id, row.name]));
}

/** Whether the sale `saleId` is a corrective Find a bill lists as a cancellation: a correction, not
 * a replacement, after which nothing of the meal on the sale it corrects stands, counting that sale
 * and each corrective of it written no later than this one (`takesToZero` in
 * `packages/orders-sales/src/invoice-typing.ts`). A receipt's credit corrects nothing
 * (`sales_credit_ck`), so it is never one. */
export async function cancelsWhatItCorrects(tx: Transaction, saleId: string): Promise<boolean> {
  const [sale] = await tx
    .select({
      correctsSaleId: sales.correctsSaleId,
      replacesOriginal: sales.replacesOriginal,
    })
    .from(sales)
    .where(eq(sales.id, saleId));
  if (sale!.correctsSaleId === null || sale!.replacesOriginal) return false;
  return leavesNoMeal(tx, brandSaleId(sale!.correctsSaleId), brandSaleId(saleId));
}

/** Whether a correction of `saleId` for `amountCents` would leave the invoice it is filed against
 * (`correctionTargetFor`) standing at zero. */
export async function wouldTakeToZero(
  tx: Transaction,
  saleId: SaleId,
  amountCents: number,
): Promise<boolean> {
  return (await standsAtCents(tx, await correctionTargetFor(tx, saleId))) === amountCents;
}

/** Whether a correction of `saleId` for `amountCents` would leave nothing of the meal on the invoice it
 * is filed against, as {@link cancelsWhatItCorrects} would then find. */
export async function wouldCancel(
  tx: Transaction,
  saleId: SaleId,
  amountCents: number,
): Promise<boolean> {
  return (await mealStandsAtCents(tx, await correctionTargetFor(tx, saleId))) === amountCents;
}
