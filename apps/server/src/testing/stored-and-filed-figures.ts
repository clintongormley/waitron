import { eq } from "drizzle-orm";
import { sales, type Database } from "@waitron/db";
import { filedInvoiceOf, filedInvoicesOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";

/**
 * A corrective's stored change and restated figures, and what its one record filed: its kind, its
 * `Desglose` as [rate, base, VAT] rows sorted, and its `ImporteRectificacion`.
 */
export async function storedAndFiledFigures(db: Database, saleId: string) {
  const [stored] = await db
    .select({
      total: sales.total,
      vatBreakdown: sales.vatBreakdown,
      restatedTotal: sales.restatedTotal,
      restatedVatBreakdown: sales.restatedVatBreakdown,
    })
    .from(sales)
    .where(eq(sales.id, saleId));
  const [filed] = filedInvoicesOf(db, saleId, new Date());
  const { correctionKind, rectifiedAmount } = filedInvoiceOf(db, saleId);
  return {
    stored: stored!,
    filed: {
      kind: filed!.kind,
      correctionKind,
      total: filed!.total,
      breakdown: filed!.breakdown.map((row) => [...row]).sort(),
      rectification: rectifiedAmount ?? {},
      errors: filed!.errors,
    },
  };
}
