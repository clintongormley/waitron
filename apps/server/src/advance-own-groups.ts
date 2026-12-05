import { sql } from "drizzle-orm";
import { correctivesOf, type Transaction } from "@waitron/db";
import {
  addDecimal,
  centsToDecimal,
  decimal,
  rawCentsToDecimal,
  type Decimal,
} from "@waitron/shared";
import type { AdvanceGroup } from "./advance-deduction.js";
import { money } from "./bill-allocation.js";

export interface OwnAdvance {
  saleId: string;
  /** The advance's own total, in cents. */
  total: number;
  vatBreakdown: readonly { rate: string; base: string; tax: string }[];
}

/**
 * Each advance's own figures, by rate, and its gross: its own VAT breakdown plus its correctives'
 * (`correctivesOf`). With `issuedBy`, only the correctives issued at or before that moment count,
 * so a reprint shows the figures its original did. One read, whatever the number of advances.
 */
export async function advanceOwnGroups(
  tx: Transaction,
  advances: readonly OwnAdvance[],
  issuedBy?: string,
): Promise<Map<string, { groups: AdvanceGroup[]; gross: Decimal }>> {
  const own = new Map<string, { groups: AdvanceGroup[]; gross: Decimal }>();
  if (advances.length === 0) return own;
  const saleIds = sql.join(
    advances.map((advance) => sql`${advance.saleId}`),
    sql`, `,
  );
  const { rows: correctives } = await tx.execute<{
    advance_id: string;
    total: string;
    vat_breakdown: string;
  }>(sql`select a.id as advance_id, cast(c.total as text) as total, c.vat_breakdown
    from sales a join sales c on ${correctivesOf(sql`c`, sql`a.id`)}
    where a.id in (${saleIds})${issuedBy === undefined ? sql`` : sql` and c.issued_at <= ${issuedBy}`}`);
  for (const advance of advances) {
    const mine = correctives.filter((row) => row.advance_id === advance.saleId);
    const groups = new Map<string, AdvanceGroup>();
    const breakdowns = [
      advance.vatBreakdown,
      ...mine.map((row) => JSON.parse(row.vat_breakdown) as OwnAdvance["vatBreakdown"]),
    ];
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
    const gross = mine.reduce<Decimal>(
      (sum, row) => addDecimal(sum, rawCentsToDecimal(row.total)),
      centsToDecimal(advance.total),
    );
    own.set(advance.saleId, { groups: [...groups.values()], gross });
  }
  return own;
}

const ZERO = decimal("0.00");
