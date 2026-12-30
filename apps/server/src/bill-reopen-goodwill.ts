import { and, eq, sql } from "drizzle-orm";
import { correctivesOf, sales, type Transaction } from "@waitron/db";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
import { AppError, isAppError } from "@waitron/shared";
import { changeSinceLastClose } from "./bill-reopen-change.js";
import { waitingAdvanceCorrections } from "./bill-reopen-close.js";
import { givenBackSql } from "./closed-bill-money.js";
import { fileCorrectionIn } from "./invoice-corrections.js";
import { pinnedAt } from "./issue-moment.js";
import { storedActingConfig } from "./request-config.js";
import type { TradingContext } from "./trading-context.js";
import { withWriteUndone } from "./undone-write.js";
import type { TillSaleDeps } from "./working-order-context.js";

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

/** Refuses a payment of the reopened bill `billId` when its close would refuse what
 * changed here beside another box's corrections, writing nothing. As the close does, it first files
 * the waiting corrections of payments on account. Any other refusal is left to the close. */
export async function refusePayingUnclosable(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: TradingContext,
  billId: string,
): Promise<void> {
  const trying = { ...deps, log: undefined, invoiceEmailAvailable: undefined };
  const close = async () => {
    for (const { source, deviceId, ...authz } of await waitingAdvanceCorrections(tx, billId)) {
      const acting = storedActingConfig(cfg, { source, deviceId });
      await fileCorrectionIn(tx, trying, acting, authz.advanceCorrectionId, authz, null, null);
    }
    await changeSinceLastClose(tx, trying, cfg, billId, { asked: false });
  };
  const refused = await withWriteUndone(tx, () => close().catch((error: unknown) => error));
  if (isAppError(refused) && refused.reason === "changed_after_return")
    throw new AppError("sale.correction_history_unusable", {});
}
