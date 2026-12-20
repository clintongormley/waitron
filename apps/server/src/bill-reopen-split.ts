import { sql } from "drizzle-orm";
import { correctivesOf, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { dishLinesStillCharged } from "./bill-reopen-change.js";
import { closeAndDeliverReopenedBill } from "./bill-reopen-close.js";
import type { SaleOriginConfig } from "./trading-context.js";
import type { TillSaleDeps } from "./working-order-context.js";
import "./errors.js";

/**
 * Closes, as `split`, every still-reopened bill that, as last closed, still charges a dish line now
 * on `billId` (`dishLinesStillCharged`), so that dish is never on two live receipts once `billId` issues, delivering
 * each correction as {@link closeAndDeliverReopenedBill} does. Bills in
 * `closing` are being closed further up the same call and are left to it. Refuses `bill.reopened`
 * for such a bill when `cfg` is not a device's: its close is filed under the device that asks.
 */
export async function closeReopenedSourcesFirst(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: SaleOriginConfig,
  billId: string,
  operator: { personId: string | null },
  closing: ReadonlySet<string> = new Set(),
): Promise<void> {
  const excluded = new Set([...closing, billId]);
  // Read again after each close: closing one may close another this bill also took dishes from.
  for (let source = await nextSource(tx, billId, excluded); source !== undefined;) {
    if (cfg.origin.source !== "device")
      throw new AppError("bill.reopened", { workingOrderId: source });
    await closeAndDeliverReopenedBill(
      tx,
      deps,
      { ...cfg, origin: cfg.origin },
      source,
      operator.personId,
      () => "split",
      excluded,
    );
    source = await nextSource(tx, billId, excluded);
  }
}

async function nextSource(
  tx: Transaction,
  billId: string,
  excluded: ReadonlySet<string>,
): Promise<string | undefined> {
  // Every reopened bill whose receipt or a corrective of it ever linked a dish now on `billId`;
  // one counts only while it still charges such a dish, as its own close would read it.
  const { rows } = await tx.execute<{ id: string; dish: string }>(sql`
    select r.working_order_id as id, dish.id as dish
    from bill_reopenings r
    join sales own on own.working_order_id = r.working_order_id
    join working_order_lines dish on dish.working_order_id = ${billId}
    where r.closed_at is null
      and r.working_order_id not in (select value from json_each(${JSON.stringify([...excluded])}))
      and exists (
        select 1 from sale_line_dishes link
        join sale_lines sl on sl.id = link.sale_line_id
        join sales filed on filed.id = sl.sale_id
        where link.dish_line_id = dish.id
          and (filed.id = own.id or ${correctivesOf(sql`filed`, sql`own.id`)})
      )
    order by r.rowid`);
  for (const [id, linked] of groupBy(rows)) {
    const charged = await dishLinesStillCharged(tx, id);
    if (linked.some((dish) => charged.has(dish))) return id;
  }
  return undefined;
}

function groupBy(rows: readonly { id: string; dish: string }[]): Map<string, string[]> {
  const dishes = new Map<string, string[]>();
  for (const { id, dish } of rows) dishes.set(id, [...(dishes.get(id) ?? []), dish]);
  return dishes;
}
