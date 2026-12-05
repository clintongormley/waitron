import { sql } from "drizzle-orm";
import { correctivesOf, type Transaction } from "@waitron/db";
import { addDecimal, decimal, rawCentsToDecimal, type Decimal } from "@waitron/shared";
import type { AdvanceGroup } from "./advance-deduction.js";
import { money, ZERO } from "./bill-allocation.js";

type VatBreakdown = readonly { rate: string; base: string; tax: string }[];

/**
 * Each advance's own figures, by rate, and its gross: its own VAT breakdown plus its correctives'
 * (`correctivesOf`). With `printedSaleId`, only the correctives written before that sale count, so
 * a reprint shows the figures its original did on the box that printed it. One read, whatever the
 * number of advances.
 */
export async function advanceOwnGroups(
  tx: Transaction,
  saleIds: readonly string[],
  printedSaleId?: string,
): Promise<Map<string, { groups: AdvanceGroup[]; gross: Decimal }>> {
  // Write order, not `issued_at`, which a clock stepped back puts out of order: as
  // `standingAtReissue` in orders-sales' `invoice-typing.ts` reads it.
  const writtenBefore =
    printedSaleId === undefined
      ? sql``
      : sql` and c.rowid < (select printed.rowid from sales printed where printed.id = ${printedSaleId})`;
  const { rows } = await tx.execute<{
    advance_id: string;
    advance_total: string;
    advance_vat_breakdown: string;
    total: string | null;
    vat_breakdown: string | null;
  }>(sql`select a.id as advance_id, cast(a.total as text) as advance_total,
      a.vat_breakdown as advance_vat_breakdown, cast(c.total as text) as total, c.vat_breakdown
    from sales a left join sales c on ${correctivesOf(sql`c`, sql`a.id`)}${writtenBefore}
    where a.id in (${sql.join(
      saleIds.map((id) => sql`${id}`),
      sql`, `,
    )})`);
  const byAdvance = new Map<string, { gross: Decimal; breakdowns: VatBreakdown[] }>();
  for (const row of rows) {
    let advance = byAdvance.get(row.advance_id);
    if (advance === undefined) {
      advance = {
        gross: rawCentsToDecimal(row.advance_total),
        breakdowns: [JSON.parse(row.advance_vat_breakdown) as VatBreakdown],
      };
      byAdvance.set(row.advance_id, advance);
    }
    if (row.total !== null) {
      advance.gross = addDecimal(advance.gross, rawCentsToDecimal(row.total));
      advance.breakdowns.push(JSON.parse(row.vat_breakdown!) as VatBreakdown);
    }
  }
  const own = new Map<string, { groups: AdvanceGroup[]; gross: Decimal }>();
  for (const [saleId, { gross, breakdowns }] of byAdvance) {
    const groups = new Map<string, AdvanceGroup>();
    for (const breakdown of breakdowns)
      for (const line of breakdown) {
        const rate = decimal(line.rate);
        const key = money(rate);
        const seen = groups.get(key);
        groups.set(key, {
          rate,
          base: addDecimal(seen?.base ?? ZERO, decimal(line.base)),
          tax: addDecimal(seen?.tax ?? ZERO, decimal(line.tax)),
        });
      }
    own.set(saleId, { groups: [...groups.values()], gross });
  }
  return own;
}
