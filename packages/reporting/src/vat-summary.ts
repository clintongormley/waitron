import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import type { Decimal, NodeId } from "@waitron/shared";
import {
  addDecimal,
  compareDecimal,
  decimal,
  MONEY_SCALE,
  negateDecimal,
  toScale,
} from "@waitron/shared";
import {
  businessDayWindow,
  issuedSalesClause,
  nodeScopeClause,
  reversedSalesClause,
  validatedRangeWindow,
} from "./business-day.js";
import type { DailyCloseInput, PeriodVatInput, VatSummary } from "./types.js";

/**
 * The shared VAT-aggregation core behind every per-rate summary. Reads the per-rate desglose from
 * `sales.vat_breakdown`, which on a restatement holds the change rather than the filed split, and
 * sums base and tax per rate. `counted` selects the sales added, from `s`; `reversed`,
 * when given, selects voided sales (`sv` joined to `s`) whose breakdown is subtracted.
 */
async function aggregateVatByRate(
  tx: Transaction,
  scope: { nodeIds?: readonly NodeId[]; counted: SQL; reversed?: SQL },
): Promise<VatSummary> {
  const nodeClause = nodeScopeClause(scope.nodeIds);
  // `sales.vat_breakdown` is a JSON document whose `base` and `tax` are decimal literals, not
  // integer cents, and this engine has no exact decimal type, so the sum is
  // taken in Decimal arithmetic by `sumByRate`, one JSON element per row. Nothing in this path
  // bounds an element's width: an amount of any width is summed, and a rate of any width keys its
  // own line, rather than either being refused.
  const reversals =
    scope.reversed === undefined
      ? sql``
      : sql`
    union all
    select
      b.value ->> 'rate' as rate,
      b.value ->> 'base' as base,
      b.value ->> 'tax' as tax,
      1 as reversal
    from sale_voids sv
    join sales s on s.id = sv.sale_id, json_each(s.vat_breakdown) b
    where ${scope.reversed}
      ${nodeClause}`;
  const { rows } = await tx.execute<{ rate: string; base: string; tax: string; reversal: number }>(
    sql`
    select
      b.value ->> 'rate' as rate,
      b.value ->> 'base' as base,
      b.value ->> 'tax' as tax,
      0 as reversal
    from sales s, json_each(s.vat_breakdown) b
    where ${scope.counted}
      ${nodeClause}
    ${reversals}
  `,
  );

  return sumByRate(
    rows.map((r) =>
      r.reversal === 1
        ? { rate: r.rate, base: negateDecimal(decimal(r.base)), tax: negateDecimal(decimal(r.tax)) }
        : r,
    ),
  );
}

/**
 * Sums signed rate lines per rate, each amount rounded to cents (half away from zero) before it is
 * added and each rate normalised the same way, so "21" and "21.00" cannot split into two lines.
 * Lines come out in numeric rate order.
 */
export function sumByRate(
  rows: readonly { rate: string; base: string; tax: string }[],
): VatSummary {
  const byRate = new Map<string, { rate: Decimal; base: Decimal; tax: Decimal }>();
  for (const r of rows) {
    const rate = toScale(decimal(r.rate), MONEY_SCALE);
    let line = byRate.get(rate);
    if (line === undefined) {
      line = { rate, base: decimal("0.00"), tax: decimal("0.00") };
      byRate.set(rate, line);
    }
    line.base = addDecimal(line.base, toScale(decimal(r.base), MONEY_SCALE));
    line.tax = addDecimal(line.tax, toScale(decimal(r.tax), MONEY_SCALE));
  }

  // Numerically, never in text order (4.00 before 21.00), so the Map's insertion order — whichever
  // sale the engine returned first — never reaches a caller.
  const lines = [...byRate.values()].sort((a, b) => compareDecimal(a.rate, b.rate));

  let baseTotal = decimal("0.00");
  let taxTotal = decimal("0.00");
  for (const line of lines) {
    baseTotal = addDecimal(baseTotal, line.base);
    taxTotal = addDecimal(taxTotal, line.tax);
  }

  return {
    byRate: lines,
    baseTotal,
    taxTotal,
    grossTotal: addDecimal(baseTotal, taxTotal),
  };
}

/** VAT summary for a list of boxes, or the whole venue, over one business day; with `only`, of the
 * sales and voids whose ids it holds for. */
export async function computeVatSummary(
  tx: Transaction,
  input: DailyCloseInput,
  only?: (id: SQL) => SQL,
): Promise<VatSummary> {
  const window = businessDayWindow(input);
  const and = (id: SQL) => (only === undefined ? sql`` : sql`and ${only(id)}`);
  return aggregateVatByRate(tx, {
    nodeIds: input.nodeIds,
    counted: sql`${issuedSalesClause(window)} ${and(sql`s.id`)}`,
    reversed: sql`${reversedSalesClause(window, and(sql`s.id`))} ${and(sql`sv.id`)}`,
  });
}

/**
 * VAT summary over a closed RANGE of business days, for a list of boxes or, when `nodeIds` is
 * omitted, the whole venue. Invalid inputs are a caller precondition and throw a plain `Error`.
 */
export async function computeVatSummaryForPeriod(
  tx: Transaction,
  input: PeriodVatInput,
): Promise<VatSummary> {
  const window = validatedRangeWindow(input);
  return aggregateVatByRate(tx, {
    nodeIds: input.nodeIds,
    counted: issuedSalesClause(window),
    reversed: reversedSalesClause(window),
  });
}
