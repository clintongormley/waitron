import { and, eq, sql } from "drizzle-orm";
import { correctivesOf, sales, type Transaction } from "@waitron/db";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
import { isAppError } from "@waitron/shared";
import { anotherBoxFiled } from "./bill-put-right.js";
import { changeSinceLastClose } from "./bill-reopen-change.js";
import { givenBackSql } from "./closed-bill-money.js";
import { pinnedAt } from "./issue-moment.js";
import type { TradingContext } from "./trading-context.js";
import { withWriteUndone } from "./undone-write.js";

/**
 * Refuses `bill.dish_holds_goodwill` when closing the reopened bill `billId` as it stands would,
 * writing nothing: an edit that takes a dish below what was given back on it is refused when made,
 * not at the close, unless that close would file the difference instead ({@link anotherBoxFiled}).
 * Any other refusal of the close is left to the close. A box clock behind the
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
  const options = { dishesOnly: true, chosenCardAllowed: true } as const;
  const refused = await withWriteUndone(tx, () =>
    changeSinceLastClose(tx, { ...deps, clock }, cfg, billId, options).then(
      () => undefined,
      (error: unknown) => error,
    ),
  );
  if (
    isAppError(refused) &&
    refused.code === "bill.dish_holds_goodwill" &&
    !anotherBoxFiled(tx, billId)
  )
    throw refused;
}
