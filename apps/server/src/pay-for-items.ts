import { releaseWhenNothingOwed } from "./after-staff-change.js";
import { GuestPaymentRefusal } from "./guest-payment.js";
import { refuseClosedCharge } from "./missing-reader-charge.js";
import { assertBillHasNoUnsent } from "./bill-unsent.js";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { withIssuanceTransaction } from "@waitron/core";
import type { TrustedReading } from "@waitron/fiscal";
import { billPayments, workingOrderLines, workingOrders, type Transaction } from "@waitron/db";
import { findPaymentByBillPayment, readPaymentsSettings } from "@waitron/payments";
import {
  AppError,
  centsToDecimal,
  decimal,
  decimalToThousandths,
  hasCode,
  isAppError,
  thousandthsToDecimal,
  type BillSetMenuState,
  type PendingDiscountView,
} from "@waitron/shared";
import {
  guardBillParty,
  guardPathParty,
  moveOrderDishes,
  refuseClosedBill,
  type MoveConfig,
  type MoveCommand,
} from "./bill-actions.js";
import { invalid, money, previewAllocation } from "./bill-allocation.js";
import { readBillEditState, requireBillEditors } from "./bill-editing.js";
import {
  checkBillPayable,
  checkCoveringPayment,
  checkIssuable,
  checkTradingFor,
  diskFullBeforePayment,
  takeBillPaymentIn,
} from "./bill-payments.js";
import { namedAsHeld } from "./bill-discounts-crystallise.js";
import { discountViewsOf } from "./bill-discounts-list.js";
import { readHeldBillDiscounts } from "./bill-discounts-read.js";
import { fundsOf, paysOff } from "./bill-payment-rows.js";
import {
  beginReaderBillPayment,
  collectBegunReaderPayment,
  type ReaderBillPaymentDeps,
  type ReaderPaymentHold,
} from "./bill-reader-payment.js";
import { afterCardCharged } from "./bill-payment-failures.js";
import { issueIfFullyPaid } from "./bill-payment-settlement.js";
import {
  type BillPaymentDeps,
  type BillPaymentRequest,
  type BillPaymentResult,
} from "./bill-payment-types.js";
import { getBillBalance, readBillBalance, type BillBalance } from "./bill-balance.js";
import { refuseCoveredWhileInvoiceRefused } from "./bill-payment-rows.js";
import {
  assertMayReopenPrinted,
  assertProfileAction,
  mayStopDishes,
  type DeviceBinding,
} from "./device-session.js";
import { outsideCardDetails } from "./outside-card.js";
import type { BillEditExpected } from "./order-drafts.js";
import { fingerprint, partyRevision } from "./parties.js";
import { keptCancelledDishIds } from "./kept-cancelled-dishes.js";
import { lastReopenedBill } from "./reopened-bills.js";
import { sentCounterOrderWithoutReceipt, withSentOrderOpen } from "./sent-order-open.js";
import { renamingByOrigin, setMenusHeldWhole } from "./bill-discounts-moves.js";
import { readBillSetMenus } from "./set-menu-bill.js";
import { refuseMovingDiscountedDishes } from "./set-menu-moves.js";
import { mealEndOf, reopenToSplitIn } from "./split-after-print.js";
import { reopenBill, reopenWantsRectify, type ReopenOperator } from "./bill-reopen.js";
import type { Override } from "@waitron/identity";
import { billReopenRefusal, isLeftUnpaid } from "./bill-reopen-state.js";
import { refuseSourcesNotClosing } from "./bill-reopen-close.js";
import { readTabLines, type TabLine } from "./stored-order-lines.js";
import type { TillSaleResult } from "./till-sale.js";
import { requireEconomicWrite, type TradingAdmission } from "./trading-admission.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import { withTransactionUndone, withWriteUndone } from "./undone-write.js";
import {
  assertDistinctTransferLines,
  checkLinePart,
  splitLinesWithinOrder,
  type PartLine,
  type SplitRow,
} from "./working-order-transfer.js";
import { readOrderRevision, type TillSaleDeps } from "./working-order-context.js";
import { lockPlacedOrder, type BillRead } from "./working-order-counter.js";
import { refuseChangedInvoice, type InvoiceIdentity } from "./merge-invoice.js";
import {
  applyItemsInvoice,
  checkItemsInvoice,
  itemsInvoiceDelivery,
  type ItemsInvoiceChoice,
} from "./pay-for-items-invoice.js";
import { invoiceEmailAvailableFor, isEmailDelivery } from "./invoice-choice-delivery.js";
import "./errors.js";

/** A dish chosen to pay for: the whole line, or `quantity` of it. */
export interface ItemPick {
  lineId: string;
  quantity?: string;
}

interface PickedLine {
  id: string;
  lineNo: number;
  /** The quantity chosen, when less than all of the line. */
  part?: string;
}

async function readPicks(
  tx: Transaction,
  billId: string,
  picks: readonly ItemPick[],
  guest: boolean,
): Promise<PickedLine[]> {
  const rows = await tx
    .select({
      id: workingOrderLines.id,
      name: workingOrderLines.name,
      lineNo: workingOrderLines.lineNo,
      parentLineId: workingOrderLines.parentLineId,
      setMenuRole: workingOrderLines.setMenuRole,
      setMenuLineId: workingOrderLines.setMenuLineId,
      quantity: workingOrderLines.quantity,
      unitPriceGross: workingOrderLines.unitPriceGross,
      priceQuantity: workingOrderLines.priceQuantity,
      unitPrecision: workingOrderLines.unitPrecision,
    })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, billId));
  type Row = (typeof rows)[number];
  const byId = new Map(rows.map((row) => [row.id, row]));
  const extrasOf = new Map<string, Row[]>();
  const dishesOf = new Map<string, Row[]>();
  for (const row of rows) {
    if (row.parentLineId !== null)
      extrasOf.set(row.parentLineId, [...(extrasOf.get(row.parentLineId) ?? []), row]);
    else if (row.setMenuLineId !== null)
      dishesOf.set(row.setMenuLineId, [...(dishesOf.get(row.setMenuLineId) ?? []), row]);
  }
  const asPart = (row: Row): PartLine & { id: string } => ({
    id: row.id,
    lineNo: row.lineNo,
    quantity: thousandthsToDecimal(row.quantity),
    unitPriceGross: centsToDecimal(row.unitPriceGross),
    priceQuantity: thousandthsToDecimal(row.priceQuantity),
    unitPrecision: row.unitPrecision,
  });
  const lineIds: string[] = [];
  const chosen = picks.flatMap((pick) => {
    const row = byId.get(pick.lineId);
    if (!row && guest) {
      lineIds.push(pick.lineId);
      return [];
    }
    if (row === undefined)
      throw new AppError("tab.line_not_found", { tabId: billId, lineId: pick.lineId });
    if (row.parentLineId !== null)
      throw new AppError("tab.transfer_modifier_line", { tabId: billId, lineNo: row.lineNo });
    return { row, quantity: pick.quantity };
  });
  assertDistinctTransferLines(
    billId,
    chosen.map(({ row }) => row),
  );
  const picked = chosen.flatMap<PickedLine>(({ row, quantity }) => {
    try {
      const extras =
        quantity === undefined
          ? null
          : checkLinePart(billId, asPart(row), quantity, (extrasOf.get(row.id) ?? []).map(asPart), {
              splitExtras: true,
            });
      if (quantity === undefined || extras === null) return { id: row.id, lineNo: row.lineNo };
      return { id: row.id, lineNo: row.lineNo, part: quantity };
    } catch (error) {
      if (!guest || !isAppError(error) || error.code !== "tab.transfer_quantity_invalid")
        throw error;
      if (pickedThousandths(quantity!)! <= row.quantity) throw error;
      lineIds.push(row.id);
      return [];
    }
  });
  if (lineIds.length) throw new GuestPaymentRefusal(409, "payment.dishes_taken", { lineIds });
  const ids = new Set(picked.map((line) => line.id));
  const wholePickIds = picked.flatMap((line) => (line.part === undefined ? [line.id] : []));
  const whole = new Set(wholePickIds);
  // Adding a menu also moves its dishes, so check the current membership inside the move.
  for (const [id, dishes] of dishesOf) {
    const menu = byId.get(id);
    if (guest && dishes.some((dish) => !whole.has(dish.id))) {
      const row = dishes.find((dish) => ids.has(dish.id));
      if (row)
        throw new AppError("set_menu.moves_with_set_menu", { dishName: row.name, lineId: row.id });
    }
    if (
      menu?.setMenuRole !== "set_menu" ||
      ids.has(id) ||
      dishes.some((dish) => !whole.has(dish.id))
    )
      continue;
    picked.push({ id, lineNo: menu.lineNo });
    ids.add(id);
    whole.add(id);
  }
  for (const id of await setMenusHeldWhole(tx, billId, wholePickIds)) ids.add(id);
  await refuseMovingDiscountedDishes(
    tx,
    chosen.flatMap(({ row }) =>
      row.setMenuRole === "dish" && (row.setMenuLineId === null || !ids.has(row.setMenuLineId))
        ? [row.id]
        : [],
    ),
  );
  // A part leaves the rest behind unless a whole menu brings that dish along.
  const kept = await keptCancelledDishIds(tx, billId);
  const everyDish = rows.every(
    (row) =>
      row.parentLineId !== null ||
      kept.has(row.id) ||
      whole.has(row.id) ||
      (row.setMenuLineId !== null && whole.has(row.setMenuLineId)) ||
      dishesOf.has(row.id),
  );
  // D7, before the move: `moveDishes` would ask its merge-invoice question of a move that empties
  // the bill.
  if (everyDish) throw new AppError("bill.all_items_chosen", { workingOrderId: billId });
  return picked;
}

function pickedThousandths(quantity: string): number | null {
  try {
    return decimalToThousandths(decimal(quantity));
  } catch {
    return null;
  }
}

/**
 * Runs `run`, a move of items off `billId` and the checks after it; an
 * `adjustment.no_longer_applies` it refuses is named as the till that asked about `tillBillId`
 * knows it: each discount as the till row of `billId` that the row it stands for was part of
 * before the move.
 */
async function namingDiscountsAsBefore<T>(
  tx: Transaction,
  billId: string,
  tillBillId: string,
  run: () => Promise<T>,
): Promise<T> {
  const { bill, worked } = await readHeldBillDiscounts(tx, billId);
  return renamingByOrigin(tx, run, (error, standsFor) => {
    if (!isAppError(error) || !hasCode(error, "adjustment.no_longer_applies")) return error;
    const { discounts } = error.params;
    return new AppError("adjustment.no_longer_applies", {
      workingOrderId: tillBillId,
      discounts: discounts.map((entry) => {
        const origin = standsFor(entry.discountId);
        const before = namedAsHeld(bill, worked, origin);
        return before === undefined
          ? { ...entry, discountId: origin }
          : { ...before, why: entry.why };
      }),
    });
  });
}

/**
 * Move the chosen items, part of a line included, from an open bill or a sent Counter order with no
 * receipt ({@link withSentOrderOpen}) to a new bill of its party (a new counter order when it has
 * none) that names the bill they came from, and issue the source when what is left of it is paid,
 * unless `holdSourceInvoice`: a card reader's payment can still charge nothing and put the items
 * back, so its source is issued once that payment is received (`completeBillPayment`). The source
 * may be left holding more than it owes; the kitchen is not told of the move, as the items stay where
 * they are served, and the kitchen screen lists every order not yet collected, so the new bill takes the
 * source's hand-over. `sentOrder` is whether the source is a sent Counter order with no receipt,
 * when the caller has read it in this transaction. `mealEndedBy`, for a source reopened from a
 * printed bill, is when that bill's meal had ended by, so the source's invoice is dated no later; the
 * new bill then starts as the invoice the source had. A source left with nothing to pay sends its
 * waiting dishes ({@link releaseWhenNothingOwed}).
 */
export async function moveItemsToNewBill(
  tx: Transaction,
  cfg: MoveConfig,
  fromBillId: string,
  picks: readonly ItemPick[],
  command: MoveCommand & { expectedEdits: BillEditExpected[]; admission: TradingAdmission },
  sale: { deps: TillSaleDeps; cfg: DeviceRequestConfig } | null,
  options: { holdSourceInvoice?: boolean; sentOrder?: boolean; mealEndedBy?: string } = {},
): Promise<{ billId: string; invoice?: TillSaleResult }> {
  if (picks.length === 0) throw new AppError("sale.empty_basket", {});
  // `moveDishes` runs these too; here they come before the split, so a stale or closed bill gets
  // its own refusal.
  await requireEconomicWrite(tx, cfg, command.admission);
  if (options.sentOrder) await assertBillHasNoUnsent(tx, fromBillId);
  const { billId } = await withSentOrderOpen(
    tx,
    fromBillId,
    async () => {
      const path = await guardPathParty(tx, fromBillId, command, { bump: false });
      refuseClosedBill(fromBillId, path.status);
      const picked = await readPicks(tx, fromBillId, picks, command.operatorId === null);
      const parts = picked.flatMap((line) =>
        line.part === undefined ? [] : [{ lineNo: line.lineNo, quantity: line.part }],
      );
      const split: ReadonlyMap<string, SplitRow> =
        parts.length === 0
          ? new Map()
          : await splitLinesWithinOrder(tx, cfg, fromBillId, parts, { splitExtras: true });
      const lineIds = picked.map((line) =>
        line.part === undefined ? line.id : split.get(line.id)!.id,
      );
      return moveOrderDishes(tx, cfg, fromBillId, null, lineIds, command, {
        tellKitchen: false,
        startsAsReceipt: options.mealEndedBy === undefined,
      });
    },
    options.sentOrder,
  );
  const ofSource = (
    column: typeof workingOrders.receiptLocale | typeof workingOrders.collectedAt,
  ) =>
    sql`(${tx.select({ value: column }).from(workingOrders).where(eq(workingOrders.id, fromBillId))})`;
  await tx
    .update(workingOrders)
    .set({
      itemsPaidFrom: fromBillId,
      receiptLocale: ofSource(workingOrders.receiptLocale),
      collectedAt: ofSource(workingOrders.collectedAt),
    })
    .where(eq(workingOrders.id, billId));
  if (options.holdSourceInvoice === true || command.operatorId === null || sale === null) {
    // Another action on the source can still issue it while the card is collected; a declined card
    // then leaves the items on their own bill (`putItemsBack`), which keeps the money consistent.
    await refuseCoveredWhileInvoiceRefused(tx, fromBillId);
    return { billId };
  }
  const invoice = await issueIfFullyPaid(
    tx,
    sale.deps,
    sale.cfg,
    fromBillId,
    command.operatorId,
    options.mealEndedBy === undefined
      ? {}
      : { datedByLatestAcceptance: true, mealEndedBy: options.mealEndedBy },
  );
  if (invoice === null) await releaseWhenNothingOwed(tx, sale.deps, sale.cfg, fromBillId);
  return { billId, ...(invoice === null ? {} : { invoice }) };
}

/** What Pay for items is asked: the items, the move's party read, and the payment the till showed. */
export interface PayForItemsRequest {
  noReceiptRequest?: boolean;
  submissionId: string;
  picks: ItemPick[];
  expectedPartyRevision?: number;
  partyId?: string;
  expectedEdits: BillEditExpected[];
  method: "cash" | "card";
  applied: string;
  tip: string;
  tendered?: string;
  addedTip?: string;
  entry?: "reader";
  /** A reader card only, passed to the provider's `collect`. */
  simulationOutcome?: "captured" | "declined" | "attempting";
  /** A hand-keyed card only: its terminal operation number and which machine took it. */
  externalRef?: string;
  otherCardMachineId?: string;
  externalProvider?: "connected_account" | "other";
  externalMachine?: string;
  /** The invoice the till showed for the source bill ({@link parseShownInvoice}). */
  shownInvoice?: InvoiceIdentity | null;
  /** In place of the full invoice the items start as (`itemsStartAsFullInvoice`). */
  invoice?: ItemsInvoiceChoice;
}

/** The request as its retry fingerprint reads it: amounts at the money scale, an absent added tip
 * as none, the picks in line order. */
function retryPrintOf(req: PayForItemsRequest): string {
  const scaled = (value: string | undefined) =>
    value === undefined ? undefined : money(decimal(value));
  return fingerprint({
    itemPayment: {
      ...req,
      submissionId: undefined,
      noReceiptRequest: undefined,
      picks: req.picks
        .map(({ lineId, quantity }) => ({
          lineId,
          quantity: quantity === undefined ? undefined : pickedThousandths(quantity),
        }))
        .sort((a, b) => a.lineId.localeCompare(b.lineId)),
      applied: scaled(req.applied),
      tip: scaled(req.tip),
      tendered: scaled(req.tendered),
      addedTip: scaled(req.addedTip ?? "0"),
    },
  });
}

/**
 * The bill an earlier request with this submission id paid for items of `fromBillId` on (D6), or,
 * when `fromBillId` was a printed bill, of the bill reopened from it (PR4-D7); and the table's bill
 * those items came from, as it is now: the last bill reopened from that one, if it was printed and
 * reopened again since.
 */
export async function earlierItemsBill(
  tx: Transaction,
  fromBillId: string,
  submissionId: string,
): Promise<{ billId: string; sourceId: string } | undefined> {
  const reopened = tx
    .select({ id: workingOrders.id })
    .from(workingOrders)
    .where(eq(workingOrders.reopenedFrom, fromBillId));
  const [row] = await tx
    .select({ billId: billPayments.workingOrderId, sourceId: workingOrders.itemsPaidFrom })
    .from(billPayments)
    .innerJoin(workingOrders, eq(workingOrders.id, billPayments.workingOrderId))
    .where(
      and(
        or(
          eq(workingOrders.itemsPaidFrom, fromBillId),
          inArray(workingOrders.itemsPaidFrom, reopened),
        ),
        eq(billPayments.submissionId, submissionId),
      ),
    );
  return row === undefined
    ? undefined
    : { billId: row.billId, sourceId: await lastReopenedBill(tx, row.sourceId!) };
}

/** Who pays for the items. `approver`: a holder of `sale.rectify` approving, by PIN, the reopen of a
 * bill printed on an earlier trading day ({@link reopenBill}). */
export interface ItemsOperator extends ReopenOperator {
  approver?: Override;
}

/** The bill the items move from, and the move's party read and picks, as the till sent them. */
interface ItemsSource {
  fromBillId: string;
  picks: readonly ItemPick[];
  party: { partyId?: string; expectedPartyRevision?: number };
  expectedEdits: BillEditExpected[];
}

/**
 * A printed bill reopened in place ({@link reopenBill}), its party read and edit state checked first
 * against what the till read: the items then move from it under the party's revision and the edit
 * state as the reopen left them, and paying for them closes it first, as a split. Any other bill is
 * answered as sent. Runs in the caller's transaction: the item payment's issuance transaction, or
 * the preview's, which is undone whole. `read` is the bill as the caller has read it in this
 * transaction, when it has.
 */
async function reopenIfPrinted(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  sent: ItemsSource,
  operator: ItemsOperator,
  device: DeviceBinding | null,
  read?: BillRead,
): Promise<ItemsSource & { sentOrder: boolean; mealEndedBy?: string }> {
  const [bill] =
    read === undefined
      ? await tx
          .select({
            status: workingOrders.status,
            partyId: workingOrders.partyId,
            beforeRestore: workingOrders.beforeRestore,
          })
          .from(workingOrders)
          .where(eq(workingOrders.id, sent.fromBillId))
      : [read];
  if (bill?.status !== "placed") return { ...sent, sentOrder: false };
  if (await sentCounterOrderWithoutReceipt(tx, sent.fromBillId, bill))
    return { ...sent, sentOrder: true };
  assertMayReopenPrinted(device, { stopsDishes: false });
  await guardBillParty(tx, bill, { operatorId: operator.personId, ...sent.party }, { bump: false });
  await requireBillEditors(tx, [sent.fromBillId], operator.personId, sent.expectedEdits);
  // A bill left unpaid is not reopened in place until Reopen takes it (plan A1950, Task 3.8a),
  // nor one whose refusal would leave its discount where the till cannot yet remove it, nor an
  // earlier day's for staff without `sale.rectify`, the till sending no holder's PIN yet (plan
  // A1950, PR 3-i-a).
  if (
    (await isLeftUnpaid(tx, sent.fromBillId)) ||
    (await reopenWantsRectify(tx, deps, sent.fromBillId, operator.sessionId, operator.approver)) ||
    (await breaksInPlace(tx, deps, cfg, sent, operator, bill))
  )
    return reopenedAsCopy(tx, deps, cfg, sent, operator, device, bill);
  return reopenedInPlace(tx, deps, cfg, sent, operator, bill);
}

/** {@link reopenIfPrinted}'s bill reopened in place, its party and edit state read again. */
async function reopenedInPlace(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  sent: ItemsSource,
  operator: ItemsOperator,
  bill: BillRead,
): Promise<ItemsSource & { sentOrder: boolean; mealEndedBy?: string }> {
  const { partyId, invoice } = await lockPlacedOrder(tx, deps, cfg, sent.fromBillId, bill);
  const refusal = await billReopenRefusal(tx, sent.fromBillId, partyId, invoice?.id, "unnamed");
  if (refusal !== undefined) throw refusal;
  const revision = await readOrderRevision(tx, sent.fromBillId);
  await reopenBill(tx, deps, cfg, sent.fromBillId, revision, operator, operator.approver);
  return {
    ...sent,
    party: { partyId: partyId!, expectedPartyRevision: await partyRevision(tx, partyId!) },
    expectedEdits: [await readBillEditState(tx, sent.fromBillId)],
    sentOrder: false,
    mealEndedBy: await mealEndOf(tx, invoice!.id),
  };
}

/**
 * Whether closing `sent`'s printed bill, reopened in place with the items moved off, would refuse
 * over a discount or a goodwill refund: tried, then undone. Any other refusal is thrown.
 */
async function breaksInPlace(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  sent: ItemsSource,
  operator: ItemsOperator,
  bill: BillRead,
): Promise<boolean> {
  return withWriteUndone(tx, async () => {
    const source = await reopenedInPlace(tx, deps, cfg, sent, operator, bill);
    const { billId } = await moveItemsToNewBill(
      tx,
      cfg,
      source.fromBillId,
      source.picks,
      {
        operatorId: operator.personId,
        ...source.party,
        expectedEdits: source.expectedEdits,
        admission: deps.admission,
      },
      { deps, cfg },
      { holdSourceInvoice: true, mealEndedBy: source.mealEndedBy },
    );
    return refuseSourcesNotClosing(tx, deps, cfg, billId).then(
      () => false,
      (error: unknown) => {
        if (
          isAppError(error) &&
          (hasCode(error, "adjustment.no_longer_applies") ||
            hasCode(error, "bill.dish_holds_goodwill"))
        )
          return true;
        throw error;
      },
    );
  });
}

/** The printed bill credited whole and its dishes copied to a new open bill
 * ({@link reopenToSplitIn}), each pick naming its line's copy. */
async function reopenedAsCopy(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  sent: ItemsSource,
  operator: { personId: string; sessionId: string },
  device: DeviceBinding | null,
  read: BillRead,
): Promise<ItemsSource & { sentOrder: boolean; mealEndedBy?: string }> {
  const { billId, party, lineCopies, mealEndedBy } = await reopenToSplitIn(
    tx,
    deps,
    cfg,
    sent.fromBillId,
    operator,
    { read, stop: { stopUnserved: false, mayStop: mayStopDishes(device) } },
  );
  const picks = sent.picks.map((pick) => {
    const copy = lineCopies.get(pick.lineId);
    if (copy === undefined)
      throw new AppError("tab.line_not_found", { tabId: sent.fromBillId, lineId: pick.lineId });
    return { ...pick, lineId: copy };
  });
  return {
    fromBillId: billId,
    picks,
    party: { partyId: party.id, expectedPartyRevision: party.revision },
    expectedEdits: [await readBillEditState(tx, billId)],
    sentOrder: false,
    mealEndedBy,
  };
}

/**
 * `sent`'s bill, reopened first when printed ({@link reopenIfPrinted}), and the move of its chosen
 * items to a new bill ({@link moveItemsToNewBill}) for the caller to run: the item payment and its
 * preview, so the two move alike.
 */
async function itemsMove(
  tx: Transaction,
  deps: BillPaymentDeps,
  cfg: DeviceRequestConfig,
  sent: ItemsSource,
  operator: ItemsOperator,
  device: DeviceBinding | null,
  holdSourceInvoice: boolean,
  invoice: { choice?: ItemsInvoiceChoice; emailAvailable: boolean },
  read?: BillRead,
): Promise<{
  sourceId: string;
  mealEndedBy?: string;
  move: () => Promise<{ billId: string }>;
}> {
  // As `PUT /invoice-choice` does, on an open bill as on a printed one.
  if (invoice.choice !== undefined) assertProfileAction(device, "take-orders");
  const chosen =
    invoice.choice &&
    (await checkItemsInvoice(tx, deps.backend, cfg, sent.fromBillId, invoice.choice, {
      personId: operator.personId,
      emailAvailable: invoice.emailAvailable,
    }));
  const source = await reopenIfPrinted(tx, deps, cfg, sent, operator, device, read);
  return {
    sourceId: source.fromBillId,
    ...(source.mealEndedBy === undefined ? {} : { mealEndedBy: source.mealEndedBy }),
    move: async () => {
      const moved = await moveItemsToNewBill(
        tx,
        cfg,
        source.fromBillId,
        source.picks,
        {
          operatorId: operator.personId,
          ...source.party,
          expectedEdits: source.expectedEdits,
          admission: deps.admission,
        },
        { deps, cfg },
        { holdSourceInvoice, sentOrder: source.sentOrder, mealEndedBy: source.mealEndedBy },
      );
      if (chosen !== undefined) await applyItemsInvoice(tx, moved.billId, chosen);
      return moved;
    },
  };
}

/**
 * Pay for the chosen items on a bill of their own: in one transaction they move to a new bill
 * ({@link moveItemsToNewBill}) and the payment covers it whole. Cash and a hand-keyed card issue its
 * ticket in that transaction; a reader card is collected after it commits, and one that charges
 * nothing puts the items back (`failBillPayment`). A resend of the same submission answers as the
 * first did. A printed bill is reopened first, in the same transaction ({@link reopenIfPrinted}), on
 * a profile that takes orders or any payment ({@link assertMayReopenPrinted}); an `invoice` choice
 * needs `take-orders`.
 */
export async function payForItems(
  deps: BillPaymentDeps | ReaderBillPaymentDeps,
  cfg: DeviceRequestConfig,
  fromBillId: string,
  req: PayForItemsRequest,
  operator: ItemsOperator,
  device: DeviceBinding | null,
  invoiceEmailAvailable?: (tx: Transaction) => Promise<boolean>,
): Promise<{ billId: string; payment: BillPaymentResult; sourceBalance: BillBalance }> {
  if (req.entry === "reader" && !("provider" in deps)) throw invalid("entry");
  if (req.method === "cash" ? req.tendered === undefined : req.tendered !== undefined)
    throw invalid("tendered");
  // Read before the payment's transaction, and not for a resend, which answers as the first did.
  // A failed read is thrown only once the payment is to be written: a resend that overlapped the
  // first send answers as the first did.
  let emailAvailable = false;
  let emailUnreadable: { error: unknown } | undefined;
  if (
    isEmailDelivery(itemsInvoiceDelivery(req.invoice)) &&
    (await earlierItemsBill(deps.db, fromBillId, req.submissionId)) === undefined
  ) {
    try {
      emailAvailable = (await invoiceEmailAvailable?.(deps.db)) === true;
    } catch (error) {
      emailUnreadable = { error };
    }
  }
  const print = retryPrintOf(req);
  const payment = (expectedEdit: BillEditExpected | null): BillPaymentRequest => ({
    ...(req.noReceiptRequest ? { noReceiptRequest: true } : {}),
    submissionId: req.submissionId,
    kind: "share",
    shareOf: 1,
    method: req.method,
    applied: req.applied,
    tip: req.tip,
    expectedEdit,
    ...(req.method === "cash"
      ? { tendered: req.tendered! }
      : { entry: req.entry === "reader" ? ("reader" as const) : ("manual" as const) }),
    ...(req.addedTip === undefined ? {} : { addedTip: req.addedTip }),
    ...(req.simulationOutcome === undefined ? {} : { simulationOutcome: req.simulationOutcome }),
    ...(req.externalRef === undefined ? {} : { externalRef: req.externalRef }),
    ...outsideCardDetails(req),
    ...(req.otherCardMachineId === undefined ? {} : { otherCardMachineId: req.otherCardMachineId }),
  });
  /** The bill an earlier request paid on, else the new bill the items move to, and its edit state;
   * and the bill the items came from, on a replay as {@link earlierItemsBill} answers it, never
   * `fromBillId`, which on a printed bill names the abandoned bill (PR4-D10). */
  const billFor = async (tx: Transaction, holdSourceInvoice: boolean) => {
    const earlier = await earlierItemsBill(tx, fromBillId, req.submissionId);
    if (earlier !== undefined) return { ...earlier, request: payment(null), replay: true };
    if (req.entry === "reader") await refuseClosedCharge(tx, fromBillId, req.submissionId);
    if (emailUnreadable !== undefined) throw emailUnreadable.error;
    await refuseChangedInvoice(tx, fromBillId, req.shownInvoice);
    const { sourceId, mealEndedBy, move } = await itemsMove(
      tx,
      deps,
      cfg,
      {
        fromBillId,
        picks: req.picks,
        party: {
          ...(req.partyId === undefined ? {} : { partyId: req.partyId }),
          ...(req.expectedPartyRevision === undefined
            ? {}
            : { expectedPartyRevision: req.expectedPartyRevision }),
        },
        expectedEdits: req.expectedEdits,
      },
      operator,
      device,
      holdSourceInvoice,
      { choice: req.invoice, emailAvailable },
    );
    const { billId } = await move();
    return {
      billId,
      sourceId,
      request: payment(await readBillEditState(tx, billId)),
      replay: false,
      mealEndedBy,
    };
  };
  const pending = diskFullBeforePayment(deps);
  const preRead = pending !== false && (await pending);
  if ("provider" in deps && req.entry === "reader") {
    const hold: ReaderPaymentHold = { release: () => {}, capturedReplay: false };
    let billId = fromBillId;
    let sourceId = fromBillId;
    let replay = false;
    try {
      const begun = await withIssuanceTransaction(
        deps.db,
        async (tx) => {
          const bill = await billFor(tx, true);
          billId = bill.billId;
          sourceId = bill.sourceId;
          replay = bill.replay;
          const started = await beginReaderBillPayment(
            tx,
            deps,
            cfg,
            billId,
            bill.request,
            operator,
            { preRead, hold, fingerprint: print },
          );
          return started.kind === "replay"
            ? {
                ...started,
                result: await asFirstAnswered(tx, started.result as BillPaymentResult),
              }
            : started;
        },
        deps.log,
      );
      const paid =
        begun.kind === "replay" ? begun.result : await collectBegunReaderPayment(deps, cfg, begun);
      return {
        billId,
        payment: paid,
        sourceBalance: await getBillBalance(deps, sourceId, {
          now: replay ? null : deps.clock.now().instant,
        }),
      };
    } catch (error) {
      if (!hold.capturedReplay) throw error;
      return afterCardCharged(deps, billId, () => Promise.reject(error));
    } finally {
      hold.release();
    }
  }
  return withIssuanceTransaction(
    deps.db,
    async (tx) => {
      const { billId, sourceId, request, mealEndedBy } = await billFor(tx, false);
      let reading: TrustedReading | undefined;
      const paid = await takeBillPaymentIn(tx, deps, cfg, billId, request, operator, {
        preRead,
        print,
        read: () => (reading = deps.clock.now()),
        ...(mealEndedBy === undefined ? {} : { mealEndedBy }),
      });
      return {
        billId,
        payment: paid,
        sourceBalance: await readBillBalance(tx, sourceId, {
          // A replayed payment takes no reading, so its source's balance answers no refund advice.
          now: reading?.instant ?? null,
        }),
      };
    },
    deps.log,
  );
}

/**
 * A replayed reader payment, a failed one answered `declined` when its provider recorded the card
 * failed or refunded, as `collectBegunReaderPayment` words that outcome. Begun with no basket, so a
 * replay answers the payment, never a settled counter order.
 */
async function asFirstAnswered(
  tx: Transaction,
  result: BillPaymentResult,
): Promise<BillPaymentResult> {
  if (result.outcome !== "failed") return result;
  const provided = await findPaymentByBillPayment(tx, result.payment.id);
  return provided?.state === "failed" || provided?.state === "refunded"
    ? { ...result, outcome: "declined" }
    : result;
}

/** What a preview of Pay for items is asked. */
export interface PayForItemsAsk {
  picks: ItemPick[];
  method: "cash" | "card";
  tendered?: string;
  addedTip?: string;
  entry?: "reader";
  invoice?: ItemsInvoiceChoice;
}

/** What a preview of Pay for items answers. */
export interface ItemsPreview {
  total: string;
  applied: string;
  tip: string;
  change: string | null;
  bill: {
    lines: TabLine[];
    setMenus: BillSetMenuState;
    discounts: PendingDiscountView[];
  };
}

/**
 * What paying for the chosen items would take: the payment's own steps, run on the bill as it is
 * now and then undone whole, so the figure is the one the payment charges and each refusal is its
 * own. A printed bill is reopened ({@link reopenIfPrinted}), the items move to a new bill
 * ({@link moveItemsToNewBill}, holding the source's invoice for a reader card), and the new bill
 * meets the payment's checks; a discount that would not hold is named as the row the till shows,
 * on the bill it asked about.
 */
export async function previewPayForItems(
  deps: BillPaymentDeps,
  cfg: DeviceRequestConfig,
  fromBillId: string,
  ask: PayForItemsAsk,
  operator: { personId: string; sessionId: string },
  device: DeviceBinding | null,
  invoiceEmailAvailable?: (tx: Transaction) => Promise<boolean>,
): Promise<ItemsPreview> {
  if (ask.method === "cash" ? ask.tendered === undefined : ask.tendered !== undefined)
    throw invalid("tendered");
  const pending = diskFullBeforePayment(deps);
  const preRead = pending !== false && (await pending);
  const diskFull = () => preRead || (deps.disk?.noted() ?? false);
  const emailAvailable = await invoiceEmailAvailableFor(
    deps.db,
    itemsInvoiceDelivery(ask.invoice),
    invoiceEmailAvailable,
  );
  return withTransactionUndone(deps.db, (tx) =>
    previewIn(tx, deps, cfg, fromBillId, ask, operator, device, { diskFull, emailAvailable }),
  );
}

async function previewIn(
  tx: Transaction,
  deps: BillPaymentDeps,
  cfg: DeviceRequestConfig,
  fromBillId: string,
  ask: PayForItemsAsk,
  operator: { personId: string; sessionId: string },
  device: DeviceBinding | null,
  { diskFull, emailAvailable }: { diskFull: () => boolean; emailAvailable: boolean },
): Promise<ItemsPreview> {
  const [bill] = await tx
    .select({
      status: workingOrders.status,
      partyId: workingOrders.partyId,
      beforeRestore: workingOrders.beforeRestore,
    })
    .from(workingOrders)
    .where(eq(workingOrders.id, fromBillId));
  if (bill === undefined) throw new AppError("tab.not_open", { tabId: fromBillId });
  // The bill as it is now: one changed since the till read it is the payment's to refuse.
  const { sourceId, move } = await itemsMove(
    tx,
    deps,
    cfg,
    {
      fromBillId,
      picks: ask.picks,
      party:
        bill.partyId === null
          ? {}
          : { partyId: bill.partyId, expectedPartyRevision: await partyRevision(tx, bill.partyId) },
      expectedEdits: [await readBillEditState(tx, fromBillId)],
    },
    operator,
    device,
    ask.entry === "reader",
    { choice: ask.invoice, emailAvailable },
    bill,
  );
  return namingDiscountsAsBefore(tx, sourceId, fromBillId, async () => {
    const { billId } = await move();
    const reading = deps.clock.now();
    await checkTradingFor(tx, deps, cfg, reading);
    const { payable, held, advances, figures } = await checkBillPayable(tx, billId, operator, {
      expectedEdit: await readBillEditState(tx, billId),
    });
    const { doc } = await readPaymentsSettings(tx);
    const total = figures.meal;
    await checkIssuable(
      tx,
      deps,
      cfg,
      billId,
      { payable, total, reading },
      {
        diskFull,
        log: deps.log,
      },
    );
    const funds = fundsOf(fromBillId, total, held);
    const allocated = previewAllocation(
      funds,
      {
        kind: "share",
        shareOf: 1,
        payment:
          ask.method === "cash"
            ? { method: "cash", tendered: decimal(ask.tendered!) }
            : { method: "card", addedTip: decimal(ask.addedTip ?? "0.00") },
      },
      { tipsEnabled: doc.tipsEnabled },
    );
    if (paysOff(funds, allocated.applied))
      await checkCoveringPayment(tx, deps, cfg, billId, { payable, advances, figures });
    const discounts = figures.discounts;
    return {
      total: money(total),
      applied: money(allocated.applied),
      tip: money(allocated.tip),
      change: allocated.change === null ? null : money(allocated.change),
      bill: {
        lines: await readTabLines(tx, billId),
        setMenus: await readBillSetMenus(tx, billId),
        discounts:
          discounts?.bill === undefined ? [] : discountViewsOf(discounts.bill, discounts.worked),
      },
    };
  });
}
