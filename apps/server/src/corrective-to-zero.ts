import { eq, sql } from "drizzle-orm";
import { correctionTargetFor, standsAtCents } from "@waitron/core";
import { sales, type Transaction } from "@waitron/db";
import { leavesNothingOwing } from "./find-bill-transactions.js";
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

/** Whether the sale `saleId` is a corrective Find a bill lists as a cancellation: a correction, not
 * a replacement, after which the sale it corrects stands at zero, counting that sale's stored total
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
  return (await standsAtCents(tx, brandSaleId(sale!.correctsSaleId), brandSaleId(saleId))) === 0;
}

/** Whether a correction of `saleId` for `amountCents` would leave the invoice it is filed against
 * (`correctionTargetFor`) standing at zero, as {@link cancelsWhatItCorrects} would then find. */
export async function wouldCancel(
  tx: Transaction,
  saleId: SaleId,
  amountCents: number,
): Promise<boolean> {
  return (await standsAtCents(tx, await correctionTargetFor(tx, saleId))) === amountCents;
}
