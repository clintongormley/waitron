import { eq } from "drizzle-orm";
import { standsAtCents } from "@waitron/core";
import { sales, type Transaction } from "@waitron/db";
import { saleId as brandSaleId } from "@waitron/shared";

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
