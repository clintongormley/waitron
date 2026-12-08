import { inArray, eq } from "drizzle-orm";
import { saleReissues, sales, type Transaction } from "@waitron/db";

/** The customer of the new invoice each of `saleIds` was reissued as, by the original's sale id;
 * absent for a sale never reissued. */
export async function readReissuedCustomers(
  tx: Transaction,
  saleIds: string[],
): Promise<Map<string, { reissuedTo: string; reissuedTaxId: string }>> {
  if (saleIds.length === 0) return new Map();
  const rows = await tx
    .select({
      saleId: saleReissues.originalSaleId,
      legalName: sales.counterpartyLegalName,
      taxId: sales.counterpartyTaxId,
    })
    .from(saleReissues)
    .innerJoin(sales, eq(sales.id, saleReissues.invoiceSaleId))
    .where(inArray(saleReissues.originalSaleId, saleIds));
  return new Map(
    rows.flatMap(({ saleId, legalName, taxId }) =>
      legalName === null || taxId === null
        ? []
        : [[saleId, { reissuedTo: legalName, reissuedTaxId: taxId }] as const],
    ),
  );
}
