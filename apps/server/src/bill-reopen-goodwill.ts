import { and, eq, sql } from "drizzle-orm";
import { correctivesOf, sales, type Transaction } from "@waitron/db";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
import { AppError, hasCode, isAppError } from "@waitron/shared";
import { changeSinceLastClose } from "./bill-reopen-change.js";
import { givenBackSql } from "./closed-bill-money.js";
import { pinnedAt } from "./issue-moment.js";
import type { TradingContext } from "./trading-context.js";
import { withWriteUndone } from "./undone-write.js";

/**
 * Refuses `bill.dish_holds_goodwill` when closing the reopened bill `billId` as it stands would,
 * writing nothing: an edit that takes a dish below what was given back on it is refused when made,
 * not at the close. Any other refusal of the close is left to the close. A box clock behind the
 * bill's own sale is read as that sale's time, which was recordable, so an unusable clock does not
 * hide the refusal.
 */
export async function refuseGoodwillGivenAway(
  tx: Transaction,
  deps: { clock: TrustedClock; backend: FiscalBackend },
  cfg: TradingContext,
  billId: string,
): Promise<void> {
  const [givenBack] = await tx
    .select({ issuedAt: sales.issuedAt })
    .from(sales)
    .where(
      and(
        eq(sales.workingOrderId, billId),
        sql`exists (select 1 from sales gc
          where ${correctivesOf(sql`gc`, sql`${sales}.id`)} and ${givenBackSql(sql`gc`)})`,
      ),
    );
  if (givenBack === undefined) return;
  const reading = deps.clock.now();
  const instant = new Date(Math.max(reading.instant.getTime(), Date.parse(givenBack.issuedAt)));
  const clock = pinnedAt(deps.clock, { ...reading, instant });
  const refused = await withWriteUndone(tx, () =>
    changeSinceLastClose(tx, { ...deps, clock }, cfg, billId, { dishesOnly: true }).then(
      () => undefined,
      (error: unknown) => error,
    ),
  );
  if (isAppError(refused) && refused.code === "bill.dish_holds_goodwill") throw refused;
}

/** Core's refusal `error` of the change a reopened bill's close files, naming the bill. A split
 * taking more at a rate than is left there is `bill.dish_holds_goodwill` when a refund another box
 * handed back, which comes back without its lines, took money off the bill. */
export function refusalNamingBill(tx: Transaction, billId: string, error: unknown): unknown {
  if (!isAppError(error)) return error;
  if (hasCode(error, "sale.correction_exceeds_total"))
    return new AppError(error.code, { ...error.params, workingOrderId: billId });
  if (!hasCode(error, "sale.correction_breakdown_invalid")) return error;
  const refundedThere = tx.get(sql`select 1 from sales own
    join sales c on ${correctivesOf(sql`c`, sql`own.id`)} and c.total < 0
    where own.working_order_id = ${billId}
      and not exists (select 1 from sale_lines l where l.sale_id = c.id)`);
  return refundedThere === undefined
    ? error
    : new AppError("bill.dish_holds_goodwill", { workingOrderId: billId });
}
