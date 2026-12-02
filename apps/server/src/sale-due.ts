import { eq, inArray, sql } from "drizzle-orm";
import { correctivesOf, sales, saleVoids } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import {
  addDecimal,
  centsToDecimal,
  decimal,
  rawCentsToDecimal,
  saleId as brandSaleId,
} from "@waitron/shared";
import type { Decimal, SaleId } from "@waitron/shared";

/**
 * The signed sum, in whole cents, of the correctives (`correctivesOf`) of the `sales` row a query
 * reads. `${sales}.id` (not `${sales.id}`) renders the column table-qualified so the `sales c` subquery
 * cannot capture a bare `"id"`.
 */
export const correctionsCents = sql`coalesce((select sum(c.total) from sales c where ${correctivesOf(sql`c`, sql`${sales}.id`)}), 0)`;

export interface IssuedSale {
  saleId: SaleId;
  locale: string;
  amountDue: Decimal;
  dayClosed?: true;
}

/**
 * The sale each named working order has already issued, with its language and what it owes:
 * `total + corrections`, the same `due` `settleSale` re-derives, so a card charged `amountDue + tip`
 * settles the sale exactly; 0.00 once voided. An order with no sale is absent.
 */
export async function readIssuedSales(
  tx: Transaction,
  workingOrderIds: readonly string[],
): Promise<Map<string, IssuedSale>> {
  if (workingOrderIds.length === 0) return new Map();
  const rows = await tx
    .select({
      id: sales.id,
      workingOrderId: sales.workingOrderId,
      locale: sales.locale,
      total: sales.total,
      source: sales.source,
      // Cast to text for `rawCentsToDecimal`, which refuses a number.
      corrections: sql<string>`cast(${correctionsCents} as text)`,
      voidId: saleVoids.id,
    })
    .from(sales)
    .leftJoin(saleVoids, eq(saleVoids.saleId, sales.id))
    .where(inArray(sales.workingOrderId, [...workingOrderIds]));
  return new Map(
    rows.map((row) => [
      row.workingOrderId!,
      {
        saleId: brandSaleId(row.id),
        locale: row.locale,
        ...(row.voidId === null && row.source === "business_day_close" && { dayClosed: true }),
        amountDue:
          row.voidId === null
            ? addDecimal(centsToDecimal(row.total), rawCentsToDecimal(row.corrections))
            : decimal("0.00"),
      },
    ]),
  );
}
