import { deleteDiscountsHeldOn } from "@waitron/adjustments";
import { requireEconomicWrite, type TradingAdmission } from "./trading-admission.js";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { guestTableOrders, newId, workingOrderLines, workingOrders } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { frozenLinesOf } from "@waitron/orders-sales/set-menu-grouping-plan.js";
import { AppError } from "@waitron/shared";
import { money } from "./bill-allocation.js";
import { refuseBelowAdvances } from "./bill-advances.js";
import { readBillExcess, receivedHoldsMoney, refuseBillWithPayments } from "./bill-payment-rows.js";
import { carryReopenedInvoiceCustomer } from "./bill-reopen-full-invoice.js";
import { enqueueMovedSlips } from "./kitchen-ticket-moves.js";
import { readSentWork } from "./kitchen-ticket-paper.js";
import { keptCancelledDishIds } from "./kept-cancelled-dishes.js";
import { moveKitchenPrintLinks } from "./kitchen-ticket-links.js";
import { readSplitOrderLabel } from "./receipt-order.js";
import type { AttendanceRecorder } from "./attendance-capture.js";
import { VENUE_SERVICE } from "./modules.js";
import { requireBillEditors } from "./bill-editing.js";
import { refuseUnansweredCopiedBill } from "./copied-bill-mark.js";
import {
  giveAmountSharesBack,
  setMenusHeldWhole,
  type DiscountMove,
  type OriginalDiscounts,
} from "./bill-discounts-moves.js";
import type { BillEditExpected } from "./order-drafts.js";
import {
  carryMergeInvoice,
  checkMergeInvoice,
  copyInvoiceChoice,
  parseMergeInvoiceChoice,
  type MergeInvoices,
} from "./merge-invoice.js";
import { moveDraftsToBill } from "./order-drafts.js";
import { inheritKitchenNote } from "./order-kitchen-note.js";
import { guardParty, refuseMovedParty, requireBillOfParty } from "./parties.js";
import { guardReopenedBillParty, refuseReopenedBills } from "./reopened-party-guard.js";
import { readGivenDiscountDishIds } from "./set-menu-freeze.js";
import { holdReceiptDiscountsAgain } from "./split-after-print-discounts.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import type { OrderOrigin } from "@waitron/shared";
import type { OriginConfig, TradingContext } from "./trading-context.js";
import { billsAwaitingAnother } from "./waiting-customer.js";
import {
  assertDistinctTransferLines,
  assertServiceModesMatch,
  carveOffLines,
  moveOrderLines,
} from "./working-order-transfer.js";
import { bumpRevision, refusePendingPartPayment } from "./working-order-edit-state.js";
import { createOpenOrder } from "./working-order-open.js";
import { type OrderAttendance } from "./working-order-context.js";
import "./errors.js";

/**
 * Merge bills and move dishes between the bills of one party. When the path bill belongs to a
 * party, each checks that party's revision before either bill's own state, so of two tills acting
 * from one read the second is refused `party.out_of_date` whichever ran first, never a code
 * describing what the first did.
 */

export interface BillCommand {
  expectedPartyRevision?: number;
  /** The party the till read the path bill under. */
  partyId?: string;
  operatorId: string;
}

export type MoveCommand =
  BillCommand | (Omit<BillCommand, "operatorId"> & { operatorId: null; guest: true });

type Transfers = { lineNo: number }[];

type BillStatus = (typeof workingOrders.$inferSelect)["status"];

/** The path bill as {@link guardPathParty} read it. */
interface PathBill {
  partyId: string | null;
  status: BillStatus;
}

interface PartyGuardOptions {
  bump?: boolean;
  guard?: typeof guardParty;
}

/** The bill's own state, without its payments. */
export function refuseClosedBill(billId: string, status: BillStatus): void {
  if (status === "settled") throw new AppError("bill.paid", { workingOrderId: billId });
  if (status === "abandoned") throw new AppError("tab.not_open", { tabId: billId });
  if (status === "placed") throw new AppError("bill.presented", { workingOrderId: billId });
}

/**
 * The party of the path bill, checked and moved on (`party.not_open`, then `party.out_of_date`).
 * A command naming a party the bill is not in is `party.out_of_date` whatever revision it sends,
 * or `party.not_open` when no party has that id; one that read the bill with no party
 * (`partyId: null`) once it has one is `party.out_of_date`, naming that party. A bill of no party
 * has no revision. `bump: false` checks without moving the revision on, and `guard` is the check
 * made of the party in place of {@link guardParty}.
 */
export async function guardPathParty(
  tx: Transaction,
  billId: string,
  command: Omit<BillCommand, "partyId" | "operatorId"> & {
    partyId?: string | null;
    operatorId: string | null;
  },
  options: PartyGuardOptions = {},
): Promise<PathBill> {
  const [bill] = await tx
    .select({ partyId: workingOrders.partyId, status: workingOrders.status })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  if (bill === undefined) throw new AppError("tab.not_open", { tabId: billId });
  await guardBillParty(tx, bill, command, options);
  return bill;
}

/** {@link guardPathParty} of a bill the caller has read in this transaction. */
export async function guardBillParty(
  tx: Transaction,
  bill: { partyId: string | null },
  command: Omit<BillCommand, "partyId" | "operatorId"> & {
    partyId?: string | null;
    operatorId: string | null;
  },
  { guard = guardParty, ...options }: PartyGuardOptions = {},
): Promise<void> {
  if (command.partyId !== undefined && command.partyId !== bill.partyId) {
    await refuseMovedParty(tx, command.partyId ?? bill.partyId!);
  }
  if (bill.partyId !== null) await guard(tx, bill.partyId, command, options);
}

/**
 * Move every line of `fromBillId` onto `intoBillId` and abandon it, which files nothing. Both must be
 * open bills of one party; the bill merged away must hold no payment.
 */
export async function mergeBills(
  tx: Transaction,
  cfg: TradingContext,
  intoBillId: string,
  fromBillId: string,
  command: BillCommand & {
    expectedEdits: BillEditExpected[];
    admission: TradingAdmission;
    invoiceChoice?: unknown;
    originalDiscounts?: OriginalDiscounts;
  },
  attendance?: OrderAttendance,
): Promise<void> {
  await requireEconomicWrite(tx, cfg, command.admission);
  if (intoBillId === fromBillId) throw new AppError("tab.merge_self", { tabId: intoBillId });
  const path = await guardPathParty(tx, intoBillId, command);
  if (path.partyId === null) throw new AppError("bill.other_party", { workingOrderId: fromBillId });
  await requireBillOfParty(tx, path.partyId, fromBillId);
  await refuseReopenedBills(tx, [fromBillId, intoBillId]);
  await refusePendingPartPayment(tx, [fromBillId], "any");
  await refuseBillWithPayments(tx, fromBillId);
  refuseClosedBill(intoBillId, path.status);
  await assertServiceModesMatch(tx, fromBillId, intoBillId);
  await mergeCheckedBills(tx, cfg, intoBillId, fromBillId, {
    operatorId: command.operatorId,
    expectedEdits: command.expectedEdits,
    invoiceChoice: command.invoiceChoice,
    originalDiscounts: command.originalDiscounts,
    ...(attendance === undefined
      ? {}
      : {
          attendance: {
            recorder: attendance.recorder,
            at: attendance.clock.now().instant.toISOString(),
          },
        }),
  });
}

/**
 * {@link mergeBills} after its checks, for a caller that has made them itself: both bills are
 * open bills of one party, in one service mode, with no payment on the bill merged away. Refuses
 * a copied bill still awaiting staff's answer on either side.
 * `known.invoiceChoice` is the request's, checked here by {@link checkMergeInvoice}.
 */
export async function mergeCheckedBills(
  tx: Transaction,
  cfg: TradingContext,
  intoBillId: string,
  fromBillId: string,
  known: {
    operatorId: string;
    expectedEdits: BillEditExpected[];
    attendance?: { recorder: AttendanceRecorder; at: string };
    invoiceChoice: unknown;
    originalDiscounts?: OriginalDiscounts;
  },
): Promise<void> {
  await refuseUnansweredCopiedBill(tx, [fromBillId, intoBillId]);
  const invoices = await checkMergeInvoice(tx, intoBillId, fromBillId, known.invoiceChoice);
  await requireBillEditors(tx, [fromBillId, intoBillId], known.operatorId, known.expectedEdits);
  // Before the lines move: their check of the simplified-invoice limit reads the kept invoice type.
  await carryMergeInvoice(tx, intoBillId, invoices);
  const before = await readSentWork(tx, fromBillId);
  await moveOrderLines(tx, cfg, fromBillId, intoBillId, undefined, {
    actorId: known.operatorId,
    discounts: "into_existing",
    originalDiscounts: known.originalDiscounts,
  });
  await moveDraftsToBill(
    tx,
    fromBillId,
    intoBillId,
    known.operatorId,
    known.expectedEdits,
    known.attendance,
  );
  await moveKitchenPrintLinks(tx, fromBillId, intoBillId);
  await bumpRevision(tx, [fromBillId, intoBillId]);
  await giveAmountSharesBack(tx, fromBillId);
  await deleteDiscountsHeldOn(tx, fromBillId);
  await tx
    .update(workingOrders)
    .set({ status: "abandoned", mergedIntoBillId: intoBillId })
    .where(eq(workingOrders.id, fromBillId));
  await tx
    .update(guestTableOrders)
    .set({ acceptedBillId: intoBillId })
    .where(
      and(eq(guestTableOrders.acceptedBillId, fromBillId), eq(guestTableOrders.reason, "staff")),
    );
  await VENUE_SERVICE.withdrawPendingDepartmentTransfers(tx, [fromBillId]);
  await enqueueMovedSlips(tx, cfg, before, intoBillId);
}

/**
 * The ids travel as one JSON value, so they take one bound value however many are named. A set
 * menu holding a discount of its own or a share of a bill (D8) still to be written goes too once
 * every one of its dishes is named (D51, spec 6.4).
 */
export async function resolveMoveLines(
  tx: Transaction,
  billId: string,
  lineIds: readonly string[],
): Promise<{ transfers: { lineNo: number }[] }> {
  const rows = await tx
    .select({
      id: workingOrderLines.id,
      lineNo: workingOrderLines.lineNo,
      parentLineId: workingOrderLines.parentLineId,
      setMenuRole: workingOrderLines.setMenuRole,
    })
    .from(workingOrderLines)
    .where(
      and(
        eq(workingOrderLines.workingOrderId, billId),
        inArray(
          workingOrderLines.id,
          sql`(select value from json_each(${JSON.stringify(lineIds)}))`,
        ),
      ),
    );
  const byId = new Map(rows.map((row) => [row.id, row]));
  const kept = await keptCancelledDishIds(tx, billId);
  const transfers = lineIds.map((lineId) => {
    const row = byId.get(lineId);
    if (row === undefined || kept.has(row.id))
      throw new AppError("tab.line_not_found", { tabId: billId, lineId });
    if (row.parentLineId !== null) {
      throw new AppError("tab.transfer_modifier_line", { tabId: billId, lineNo: row.lineNo });
    }
    return { lineNo: row.lineNo };
  });
  assertDistinctTransferLines(billId, transfers);
  const menuIds = rows.filter((row) => row.setMenuRole === "set_menu").map((row) => row.id);
  const dishIds = rows.filter((row) => row.setMenuRole === "dish").map((row) => row.id);
  const wholeIds = await setMenusHeldWhole(tx, billId, dishIds);
  menuIds.push(...wholeIds);
  if (menuIds.length > 0) {
    const named = new Set(transfers.map(({ lineNo }) => lineNo));
    const dishes = await tx
      .select({ lineNo: workingOrderLines.lineNo })
      .from(workingOrderLines)
      .where(
        and(
          eq(workingOrderLines.workingOrderId, billId),
          or(
            inArray(
              workingOrderLines.setMenuLineId,
              sql`(select value from json_each(${JSON.stringify(menuIds)}))`,
            ),
            inArray(
              workingOrderLines.id,
              sql`(select value from json_each(${JSON.stringify(wholeIds)}))`,
            ),
          ),
        ),
      );
    for (const dish of dishes) {
      if (!named.has(dish.lineNo)) transfers.push(dish);
    }
  }
  return { transfers };
}

/**
 * Whether the move leaves the bill with nothing. An extra goes with its dish, a dish its receipt
 * lists kept wholly cancelled at no charge counts as gone, and the bill's regrouping deletes a set
 * menu none of whose dishes is left on it, unless a given dish discount keeps it in place.
 */
export async function takesEveryDish(
  tx: Transaction,
  billId: string,
  transfers: Transfers,
): Promise<boolean> {
  const rows = await tx
    .select({
      id: workingOrderLines.id,
      lineNo: workingOrderLines.lineNo,
      parentLineId: workingOrderLines.parentLineId,
      setMenuRole: workingOrderLines.setMenuRole,
      setMenuLineId: workingOrderLines.setMenuLineId,
    })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, billId));
  const moving = new Set(transfers.map(({ lineNo }) => lineNo));
  const kept = await keptCancelledDishIds(tx, billId);
  const left = rows.filter(
    (row) => row.parentLineId === null && !moving.has(row.lineNo) && !kept.has(row.id),
  );
  if (left.length === 0) return true;
  if (left.some(({ setMenuRole }) => setMenuRole !== "set_menu")) return false;
  const sources = await readGivenDiscountDishIds(
    tx,
    rows.map(({ id }) => id),
  );
  const frozen = frozenLinesOf(rows, sources);
  return !left.some(({ id }) => frozen.has(id));
}

/**
 * A move that empties the bill is a merge for its invoice, asked as {@link checkMergeInvoice}
 * asks. A choice sent with a move that leaves something on the bill is refused rather than dropped:
 * the till sent it for a bill it saw emptied.
 */
async function checkMoveInvoice(
  tx: Transaction,
  intoBillId: string,
  fromBillId: string,
  empties: boolean,
  invoiceChoice: unknown,
): Promise<MergeInvoices | null> {
  if (empties) return checkMergeInvoice(tx, intoBillId, fromBillId, invoiceChoice);
  if (parseMergeInvoiceChoice(invoiceChoice) !== undefined) {
    throw new AppError("bill.merge_invoice_choice_required", {
      workingOrderId: fromBillId,
      intoWorkingOrderId: intoBillId,
    });
  }
  return null;
}

/** A move may leave plain money over the revised total while there is still a dish on the bill. */
export async function refuseMoveLeavingMoney(
  tx: Transaction,
  workingOrderId: string,
  empties: boolean,
): Promise<void> {
  await refuseBelowAdvances(tx, workingOrderId, () => storedOrderTotal(tx, workingOrderId));
  if (!empties) return;
  const { excess, held } = await readBillExcess(tx, workingOrderId);
  if (excess !== undefined)
    throw new AppError("bill.received_exceeds_total", { workingOrderId, excess: money(excess) });
  if (held.some(receivedHoldsMoney))
    throw new AppError("bill.payments_received", { workingOrderId });
}

export const moveDishes = moveOrderDishes<OriginConfig, BillCommand>;

export type MoveConfig = TradingContext & { origin: OrderOrigin };

/**
 * Move the chosen dishes, whole and with their extras, from an open bill to another bill of its
 * party, or to a new bill (a new counter order when the bill has none). Both bills must still cover
 * their advances, and a source that holds money must keep a dish.
 * `tellKitchen: false` leaves out the MOVED slips and station notices. `paidItems`, for
 * Pay for items, starts the new bill as a receipt while another customer waits on the bill.
 */
export async function moveOrderDishes<C extends MoveConfig, M extends MoveCommand>(
  tx: Transaction,
  cfg: C,
  fromBillId: string,
  toBillId: string | null,
  lineIds: readonly string[],
  command: M & {
    expectedEdits: BillEditExpected[];
    admission: TradingAdmission;
    invoiceChoice?: unknown;
    originalDiscounts?: OriginalDiscounts;
  },
  options: { tellKitchen?: boolean; paidItems?: boolean } = {},
): Promise<{ billId: string }> {
  await requireEconomicWrite(tx, cfg, command.admission);
  if (lineIds.length === 0) throw new AppError("sale.empty_basket", {});
  if (toBillId === fromBillId) throw new AppError("tab.transfer_self", { tabId: fromBillId });
  const path = await guardPathParty(tx, fromBillId, command, {
    guard: (inner, partyId, read, options) =>
      guardReopenedBillParty(inner, partyId, read, { billId: fromBillId, ...options }),
  });
  refuseClosedBill(fromBillId, path.status);
  if (toBillId !== null) {
    if (path.partyId === null) {
      throw new AppError("bill.other_party", { workingOrderId: toBillId });
    }
    await requireBillOfParty(tx, path.partyId, toBillId);
    await assertServiceModesMatch(tx, fromBillId, toBillId);
  }
  // A move regroups set menus and re-homes shares, which read held discounts, not printed prices.
  for (const billId of toBillId === null ? [fromBillId] : [fromBillId, toBillId])
    await holdReceiptDiscountsAgain(tx, billId);
  const { transfers } = await resolveMoveLines(tx, fromBillId, lineIds);
  const empties = await takesEveryDish(tx, fromBillId, transfers);
  let invoices =
    toBillId === null
      ? null
      : await checkMoveInvoice(tx, toBillId, fromBillId, empties, command.invoiceChoice);
  await requireBillEditors(
    tx,
    toBillId === null ? [fromBillId] : [fromBillId, toBillId],
    command.operatorId,
    command.expectedEdits,
    "guest" in command && command.guest ? "guest-payment" : undefined,
  );

  let destinationId = toBillId;
  if (destinationId === null) {
    destinationId = newId();
    await createOpenOrder(tx, cfg, destinationId, [], await readSplitOrderLabel(tx, fromBillId), {
      partyId: path.partyId,
      existingService: true,
      copyServiceContextFrom: fromBillId,
    });
    if (path.partyId === null) {
      await inheritKitchenNote(
        tx,
        cfg,
        { workingOrderId: fromBillId },
        { workingOrderId: destinationId },
        "copy",
      );
      const [delivery] = await tx
        .select({
          billName: workingOrders.billName,
          deliveryTableId: workingOrders.deliveryTableId,
          deliveryTableLabel: workingOrders.deliveryTableLabel,
        })
        .from(workingOrders)
        .where(eq(workingOrders.id, fromBillId));
      await tx.update(workingOrders).set(delivery!).where(eq(workingOrders.id, destinationId));
    }
    // Before the check: a move emptying the bill asks no choice when both bills name one customer.
    const asReceipt =
      options.paidItems === true && (await billsAwaitingAnother(tx, [fromBillId])).size > 0;
    if (!asReceipt) await carryReopenedInvoiceCustomer(tx, fromBillId, destinationId);
    invoices = await checkMoveInvoice(
      tx,
      destinationId,
      fromBillId,
      empties,
      command.invoiceChoice,
    );
    const [source] = await tx
      .select({ reopenedFrom: workingOrders.reopenedFrom, invoiceType: workingOrders.invoiceType })
      .from(workingOrders)
      .where(eq(workingOrders.id, fromBillId));
    if (!asReceipt && source!.reopenedFrom !== null && source!.invoiceType === "F1")
      await copyInvoiceChoice(tx, fromBillId, destinationId);
  }
  // Before the dishes move: their check of the simplified-invoice limit reads the kept invoice type.
  if (invoices !== null) await carryMergeInvoice(tx, destinationId, invoices);
  const before = options.tellKitchen === false ? null : await readSentWork(tx, fromBillId);
  await moveCheckedDishes(tx, cfg, fromBillId, destinationId, transfers, {
    actorId: command.operatorId ?? undefined,
    paymentMode: command.operatorId === null ? "fixed-online-allowed" : undefined,
    discounts: toBillId === null ? "into_new" : "into_existing",
    originalDiscounts: command.originalDiscounts,
  });
  await refuseMoveLeavingMoney(tx, fromBillId, empties);
  if (before !== null) await enqueueMovedSlips(tx, cfg, before, destinationId);
  return { billId: destinationId };
}

/**
 * {@link moveDishes} after its checks: the dishes cross, and both bills count one more write,
 * refused on a copied bill still awaiting staff's answer. The caller checks
 * what the source is left with and tells the kitchen.
 */
export async function moveCheckedDishes(
  tx: Transaction,
  cfg: TradingContext,
  fromBillId: string,
  toBillId: string,
  transfers: Transfers,
  options: {
    actorId: string | undefined;
    paymentMode?: "fixed-online-allowed" | undefined;
    deferTarget?: boolean;
    discounts?: DiscountMove;
    originalDiscounts?: OriginalDiscounts;
  },
): Promise<string[]> {
  await refuseUnansweredCopiedBill(tx, [fromBillId, toBillId]);
  const { movedLineIds } = await carveOffLines(tx, cfg, fromBillId, toBillId, transfers, options);
  await bumpRevision(tx, [fromBillId, toBillId], options.paymentMode);
  return movedLineIds;
}
