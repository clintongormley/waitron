import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { billReopenings, parties, workingOrders, type Transaction } from "@waitron/db";
import { AppError, isAppError } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { refuseUnreopenable } from "./bill-reopen.js";
import { paidUncorrected } from "./day-close-reopened.js";
import type { BillRow } from "./find-bill-types.js";
import type { Logger } from "./logger.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { readTillPartyBills } from "./till-party-bills.js";
import type { SaleOriginConfig, TradingContext } from "./trading-context.js";
import type { TillSaleDeps } from "./working-order-context.js";
import "./errors.js";

export type BillReopening =
  | {
      reopened: false;
      revision: number;
      /** Reopen bill would admit it, whoever presses; false for a Counter order. */
      mayReopen: boolean;
      atTable: boolean;
    }
  | {
      reopened: true;
      bill: Awaited<ReturnType<typeof readTillPartyBills>>[number];
      /** The names the table finished with; none while it is open. */
      place: string[];
      /** Null for a bill closed but never settled. */
      paidAt: string | null;
      /** Its receipt is from before the current trading day. */
      earlierDay: boolean;
      atTable: boolean;
      edit: Awaited<ReturnType<typeof readBillEditState>>;
      /** The held discounts that may be taken off without the bill owing more than it did. */
      removable: string[];
    };

/** What a receipt asks before it offers Reopen bill, and what the reopened bill's screen draws. */
export async function readBillReopening(
  tx: Transaction,
  deps: Pick<TillApiDeps, "bookingPayments" | "clock">,
  cfg: TradingContext,
  log: Logger,
  billId: string,
): Promise<BillReopening> {
  const [found] = await tx
    .select({
      revision: workingOrders.revision,
      partyId: workingOrders.partyId,
      partyState: parties.state,
      tableNames: parties.tableNames,
      reopenedAt: billReopenings.reopenedAt,
      paidAt: billReopenings.settledAtBefore,
    })
    .from(workingOrders)
    .leftJoin(parties, eq(parties.id, workingOrders.partyId))
    .leftJoin(
      billReopenings,
      and(eq(billReopenings.workingOrderId, workingOrders.id), isNull(billReopenings.closedAt)),
    )
    .where(eq(workingOrders.id, billId));
  if (found === undefined)
    throw new AppError("working_order.not_found", { workingOrderId: billId });
  const { revision, partyId, reopenedAt, paidAt } = found;
  const atTable = found.partyState === "open";
  if (reopenedAt === null) {
    const mayReopen = partyId !== null && (await reopenable(tx, billId));
    return { reopened: false, revision, mayReopen, atTable };
  }
  if (partyId === null) throw new AppError("bill.not_at_table", { workingOrderId: billId });
  const bills = await readTillPartyBills(tx, deps, cfg, log, partyId);
  const bill = bills.find(({ workingOrderId }) => workingOrderId === billId)!;
  return {
    reopened: true,
    bill,
    place: found.tableNames ?? [],
    paidAt,
    earlierDay: bill.reopenNeedsRectify,
    atTable,
    edit: await readBillEditState(tx, billId),
    removable: await removableDiscounts(tx, billId, reopenedAt),
  };
}

async function reopenable(tx: Transaction, billId: string): Promise<boolean> {
  try {
    await refuseUnreopenable(tx, billId);
    return true;
  } catch (error) {
    if (isAppError(error)) return false;
    throw error;
  }
}

/** Taking one off after a refund would leave the bill owing what was refunded. */
async function removableDiscounts(tx: Transaction, billId: string, reopenedAt: string) {
  const paid = sql`(select id from bill_payments where working_order_id = ${billId})`;
  const { rows } = await tx.execute<{ id: string }>(sql`
    select d.id from bill_discounts d left join working_order_lines l on l.id = d.line_id
    where coalesce(d.working_order_id, l.working_order_id) = ${billId}
      and d.reapplies_adjustment_id is null
      and not exists (select 1 from refunds r where r.state <> 'failed'
        and r.created_at >= ${reopenedAt}
        and (r.bill_payment_id in ${paid}
          or r.tender_id in (select id from tenders where bill_payment_id in ${paid})))
    order by d.rowid`);
  return rows.map(({ id }) => id);
}

/** Of `billIds`, each one reopened whose table has finished, with when it was paid. */
export async function readReopenedAway(
  tx: Transaction,
  billIds: readonly string[],
): Promise<Map<string, { paidAt: string | null }>> {
  if (billIds.length === 0) return new Map();
  const rows = await tx
    .select({ id: workingOrders.id, paidAt: billReopenings.settledAtBefore })
    .from(billReopenings)
    .innerJoin(workingOrders, eq(workingOrders.id, billReopenings.workingOrderId))
    .innerJoin(parties, eq(parties.id, workingOrders.partyId))
    .where(
      and(
        inArray(workingOrders.id, [...billIds]),
        isNull(billReopenings.closedAt),
        eq(parties.state, "closed"),
      ),
    );
  return new Map(rows.map(({ id, paidAt }) => [id, { paidAt }]));
}

/** Marks each `reopenedAway` bill that only waits for its corrected receipt. Working that out writes
 * and undoes, so it runs after the read transaction, not in it. */
export async function markCorrectionsDue(
  deps: TillSaleDeps,
  cfg: SaleOriginConfig,
  bills: readonly Pick<BillRow, "workingOrderId" | "reopenedAway">[],
): Promise<void> {
  for (const { workingOrderId, reopenedAway } of bills)
    if (reopenedAway && (await paidUncorrected(deps, cfg, workingOrderId)))
      reopenedAway.correctionDue = true;
}
