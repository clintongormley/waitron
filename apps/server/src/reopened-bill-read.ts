import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import {
  billReopenings,
  collectionSchedule,
  parties,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { AppError, isAppError } from "@waitron/shared";
import { holdsPayment } from "./bill-payment-rows.js";
import { readBillEditState } from "./bill-editing.js";
import { isLeftUnpaid } from "./bill-reopen-state.js";
import { refuseUnreopenable } from "./bill-reopen.js";
import { readOrderInvoice } from "./cancel-credit.js";
import { paidUncorrected } from "./day-close-reopened.js";
import type { BillRow } from "./find-bill-types.js";
import type { Logger } from "./logger.js";
import { readPartyBillReopen, withReopenedMoney } from "./party-bill-reopen.js";
import { readHeldOrder } from "./working-order-held-read.js";
import { readBillDishes, type CurrentOrderRow } from "./order-group-reads.js";
import { newestDocumentsOf } from "./receipt-version.js";
import { documentToOpen } from "./refund-receipt-way.js";
import { readTakeOffs } from "./reopening-take-offs.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { readTillPartyBills } from "./till-party-bills.js";
import type { SaleOriginConfig, TradingContext } from "./trading-context.js";
import type { TillSaleDeps } from "./working-order-context.js";
import "./errors.js";

/** The document {@link documentToOpen} names for a bill; `workingOrderId` is null for a correction, as
 * in the lists. */
interface NewestReceipt {
  saleId: string;
  workingOrderId: string | null;
}

export type BillReopening =
  | {
      reopened: false;
      revision: number;
      mayReopen: boolean;
      closedAt?: string;
      receipt?: NewestReceipt;
    }
  | {
      reopened: true;
      bill:
        | Awaited<ReturnType<typeof readTillPartyBills>>[number]
        | Awaited<ReturnType<typeof counterBill>>;
      /** The names the table finished with; none while it is open. */
      place: string[];
      /** Null for a bill closed but never settled. */
      paidAt: string | null;
      atTable: boolean;
      receipt?: NewestReceipt;
      dishes: CurrentOrderRow[];
      edit: Awaited<ReturnType<typeof readBillEditState>>;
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
      closedAt: sql<string | null>`(select case when r.closed_by is not null then r.closed_at end
        from bill_reopenings r where r.working_order_id = ${workingOrders.id}
        order by r.rowid desc limit 1)`,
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
  const receipt = await newestReceipt(tx, billId);
  if (reopenedAt === null) {
    const mayReopen = await mayReopenBill(tx, billId);
    return {
      reopened: false,
      revision,
      mayReopen,
      ...receipt,
      ...(found.closedAt && { closedAt: found.closedAt }),
    };
  }
  const bill =
    partyId === null
      ? await counterBill(tx, deps, billId)
      : (await readTillPartyBills(tx, deps, cfg, log, partyId)).find(
          ({ workingOrderId }) => workingOrderId === billId,
        )!;
  return {
    reopened: true,
    bill,
    place: found.tableNames ?? [],
    paidAt,
    atTable: found.partyState === "open",
    ...receipt,
    dishes: await readBillDishes(tx, billId),
    edit: await readBillEditState(tx, billId),
    removable: bill.discounts.map(({ id }) => id),
  };
}

async function counterBill(tx: Transaction, deps: Pick<TillApiDeps, "clock">, billId: string) {
  const order = await readHeldOrder(tx, billId);
  const reopening = (await readPartyBillReopen(tx, deps.clock, [billId])).get(billId)!;
  const [priced] = await withReopenedMoney(
    tx,
    [
      {
        workingOrderId: billId,
        total: order.total,
        outstanding: order.total,
        stillOwed: order.total,
      },
    ],
    new Set([billId]),
  );
  const takenOff = (await readTakeOffs(tx, billId)).map(({ shown }) => shown);
  return {
    ...priced!,
    ...(takenOff.length > 0 && { takenOff }),
    ...reopening,
    ...(order.fromCopy && { fromCopy: true as const }),
    partyId: null,
    billNumber: null,
    status: "open" as const,
    orderNumber: order.orderNumber,
    revision: order.revision,
    label: order.label,
    billName: order.billName ?? null,
    dining: order.dining,
    diningChoice: order.diningChoice,
    invoiceType: order.invoiceType,
    recipient: order.recipient ?? null,
    invoiceDelivery: order.invoiceDelivery,
    invoiceNumber: reopening.closedReceipt!.number,
    receiptAvailable: true,
    receiptLanguage: order.receiptLanguage,
    hasPayments: await holdsPayment(tx, billId),
    discounts: order.discounts,
    setMenus: order.setMenus,
    setMenuCopies: order.setMenuCopies,
  };
}

async function newestReceipt(
  tx: Transaction,
  billId: string,
): Promise<{ receipt?: NewestReceipt }> {
  const own = await readOrderInvoice(tx, billId);
  if (!own) return {};
  const { newest } = (await newestDocumentsOf(tx, [own.id])).get(own.id)!;
  const saleId = await documentToOpen(tx, billId, newest);
  return { receipt: { saleId, workingOrderId: saleId === own.id ? billId : null } };
}

/** Whether to offer Reopen bill on the closed bill `billId`: on a Counter order once it is paid, and
 * handed over if its collection was scheduled, or left unpaid. False for a bill already reopened. */
export async function mayReopenBill(tx: Transaction, billId: string): Promise<boolean> {
  const [bill] = await tx
    .select({
      partyId: workingOrders.partyId,
      status: workingOrders.status,
      collectedAt: workingOrders.collectedAt,
      scheduled: collectionSchedule.orderId,
    })
    .from(workingOrders)
    .leftJoin(collectionSchedule, eq(collectionSchedule.orderId, workingOrders.id))
    .where(eq(workingOrders.id, billId));
  const clearOfHandover =
    bill!.partyId !== null ||
    (bill!.status === "settled" && (bill!.collectedAt !== null || bill!.scheduled === null)) ||
    (await isLeftUnpaid(tx, billId));
  return clearOfHandover && (await reopenable(tx, billId));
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

/** Of `billIds`, each one reopened away from a table, with when it was paid. */
export async function readBillsOffTable(
  tx: Transaction,
  billIds: readonly string[],
): Promise<Map<string, { paidAt: string | null }>> {
  if (billIds.length === 0) return new Map();
  const rows = await tx
    .select({ id: workingOrders.id, paidAt: billReopenings.settledAtBefore })
    .from(billReopenings)
    .innerJoin(workingOrders, eq(workingOrders.id, billReopenings.workingOrderId))
    .leftJoin(parties, eq(parties.id, workingOrders.partyId))
    .where(
      and(
        inArray(workingOrders.id, [...billIds]),
        isNull(billReopenings.closedAt),
        or(eq(parties.state, "closed"), isNull(workingOrders.partyId)),
      ),
    );
  return new Map(rows.map(({ id, paidAt }) => [id, { paidAt }]));
}

/** Marks each `offTable` bill that only waits for its corrected receipt. Working that out writes
 * and undoes, so it runs after the read transaction, not in it. */
export async function markCorrectionsDue(
  deps: TillSaleDeps,
  cfg: SaleOriginConfig,
  bills: readonly Pick<BillRow, "workingOrderId" | "offTable">[],
): Promise<void> {
  for (const { workingOrderId, offTable } of bills)
    if (offTable && (await paidUncorrected(deps, cfg, workingOrderId)))
      offTable.correctionDue = true;
}
