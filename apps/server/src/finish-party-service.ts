import { requireEconomicWrite, type TradingAdmission } from "./trading-admission.js";
import { and, eq, gt, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { isDeepStrictEqual } from "node:util";
import {
  correctivesOf,
  lineServiceCancellations,
  orderGroups,
  saleLines,
  sales,
  workingOrderLines,
  workingOrders,
  type Transaction,
  type DeferredClosurePartyBlocker,
} from "@waitron/db";
import { staffPresentationName } from "@waitron/menu";
import {
  AppError,
  centsToDecimal,
  compareDecimal,
  decimal,
  decimalToThousandths,
  thousandthsToDecimal,
  stringToThousandths,
  type Decimal,
  type ErrorCode,
} from "@waitron/shared";
import {
  orderedCancellationContext,
  readCancellationContext,
  type CancellationContext,
} from "./line-cancel-context.js";
import { readLineCancellations, serviceQuantities } from "./line-service-state.js";
import { dishKitchenItems } from "./dish-kitchen.js";
import { enqueueServiceCancellation, serviceCancellationFamilies } from "./line-service-cancel.js";
import {
  freeItemRefusal,
  freeItemsLeft,
  lastPaidDishes,
  readShareHolders,
} from "./cancellation-refund-value.js";
import { cancellationShares, type MenuRegroup } from "./working-order-removal.js";
import { cancelItem, type CancelItemCommand } from "./line-cancel.js";
import { reopenBill } from "./bill-reopen.js";
import { refuseGoodwillGivenAway } from "./bill-reopen-goodwill.js";
import { readBillBalance } from "./bill-balance.js";
import { closeSettledReopenedBill } from "./bill-reopen-close.js";
import { readListedCorrection, type ClosingCorrection } from "./refund-receipt-way.js";
import { closedBillMoney } from "./closed-bill-money.js";
import type { TillSaleDeps } from "./working-order-context.js";
import type { OriginConfig, TradingContext } from "./trading-context.js";
import { invalid, ZERO } from "./bill-allocation.js";
import { readBillFigures, refuseBillHoldingMoney } from "./bill-payment-rows.js";
import { readBillAdvances, refuseBelowAdvances } from "./bill-advances.js";
import { reopenedMoneyAt } from "./reopened-bill-money.js";
import type { OrderAttendance } from "./working-order-context.js";
import { partyFamily, partyRevision, requireOpenParty, runServiceCommand } from "./parties.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { finishTable, readFamilyOwing, requirePartyClosingEdits } from "./party-close.js";
import { hasBillSetMenuLines, notSetMenuLine } from "./set-menu-bill.js";
import { holdReceiptDiscountsAgain } from "./split-after-print-discounts.js";
import { readStaffDishUnits, type StaffUnit } from "./staff-unit-names.js";
import { dishSubmissionId } from "./several-dishes.js";
import "./errors.js";

export interface UnservedDish extends Partial<StaffUnit> {
  needsFinishPreview?: boolean;
  billId: string;
  billRevision: number;
  lineId: string;
  name: string;
  quantity: string;
  context: CancellationContext;
}

export interface FinishCancellation {
  lineId: string;
  quantity: string;
  expectedBillRevision: number;
  expectedContext: CancellationContext;
  preparationStarted?: boolean;
  refundHandoff?: boolean;
  reasonId?: string;
  note?: string;
}

export type FinishPartyArgs = Parameters<typeof finishTable>[1] & {
  operatorId: string;
  admission: TradingAdmission;
  submissionId?: string;
  cancellations?: FinishCancellation[];
  expectedRefunds?: { billId: string; overpaid: string }[];
  approver?: CancelItemCommand["approver"];
  reopen?: { deps: TillSaleDeps; sessionId: string; sameDay: "payment.take" };
};

export interface FinishRefund {
  billId: string;
  overpaid: string;
  receiptListed?: Omit<ClosingCorrection, "way" | "recipient">;
}

export type FinishPartyAnswer = {
  state: "closed" | "open";
  refunds?: FinishRefund[];
  changedBillIds?: string[];
};

export async function finishPartyService(
  tx: Transaction,
  cfg: OriginConfig,
  args: FinishPartyArgs,
  attendance?: OrderAttendance,
  /** Names a cancelled dish's reason for an operator with no language of their own. */
  fallbackLocale: string = cfg.locale,
): Promise<FinishPartyAnswer> {
  const { admission, ...command } = args;
  await requireEconomicWrite(tx, cfg, admission);
  const run = () => finish(tx, cfg, args, attendance, fallbackLocale);
  if (args.submissionId === undefined) {
    if (args.cancellations !== undefined) throw invalid("submissionId");
    return run();
  }
  return runServiceCommand(
    tx,
    { kind: "party", partyId: args.partyId },
    args.submissionId,
    "party.finish-service",
    {
      ...command,
      approver: undefined,
      reopen: undefined,
      approverId: args.approver?.personId,
      cancellations:
        args.cancellations === undefined
          ? undefined
          : args.cancellations
              .map((item) => ({
                ...item,
                expectedContext: orderedCancellationContext(item.expectedContext),
              }))
              .sort((a, b) => a.lineId.localeCompare(b.lineId)),
    },
    run,
    cfg.madeHereSink,
  );
}

async function finish(
  tx: Transaction,
  cfg: OriginConfig,
  args: FinishPartyArgs,
  attendance: OrderAttendance | undefined,
  fallbackLocale: string,
): Promise<FinishPartyAnswer> {
  const { remaining } = await readFinishState(tx, args);
  const units = await readStaffDishUnits(
    tx,
    remaining.map(({ line }) => line),
  );
  const previewBills = new Set<string>();
  for (const id of new Set(remaining.map(({ line }) => line.workingOrderId)))
    if (await needsFinishPreview(tx, id)) previewBills.add(id);
  const dishes: UnservedDish[] = [];
  for (const { line, billRevision, partyId, quantity } of remaining)
    dishes.push({
      ...(previewBills.has(line.workingOrderId) && { needsFinishPreview: true }),
      billId: line.workingOrderId,
      billRevision,
      lineId: line.id,
      name: staffPresentationName(line),
      ...units.get(line.id),
      quantity: thousandthsToDecimal(quantity),
      context: await readCancellationContext(tx, partyId!, line.id),
    });
  const refused = () => new AppError("party.unserved_dishes", { partyId: args.partyId, dishes });
  const requested = args.cancellations ?? [];
  const byLine = new Map(requested.map((item) => [item.lineId, item]));
  if (dishes.length !== requested.length || byLine.size !== requested.length) throw refused();
  for (const dish of dishes) {
    const item = byLine.get(dish.lineId);
    if (
      item === undefined ||
      item.quantity !== dish.quantity ||
      item.expectedBillRevision !== dish.billRevision ||
      !isDeepStrictEqual(orderedCancellationContext(item.expectedContext), dish.context)
    )
      throw refused();
  }
  await checkFreeItemPairing(
    tx,
    dishes,
    new Set(requested.filter((item) => item.refundHandoff === true).map((item) => item.lineId)),
  );
  for (const dish of dishes) {
    const item = byLine.get(dish.lineId)!;
    if (
      dish.context.stage === "not_started" &&
      dish.context.components.some((component) => component.firedAt !== null) &&
      item.preparationStarted === undefined
    )
      throw invalid("preparationStarted");
    if (item.reasonId === undefined) throw invalid("reasonId");
  }
  const reopened = new Map<string, UnservedDish[]>();
  for (const dish of dishes) {
    const item = byLine.get(dish.lineId)!;
    if (item.refundHandoff !== true) continue;
    reopened.set(dish.billId, [...(reopened.get(dish.billId) ?? []), dish]);
  }
  const reopening = reopened.size === 0 ? undefined : deviceReopening(cfg, args);
  const byBill = new Map<string, { dish: (typeof remaining)[number]["line"]; off: number }[]>();
  for (const { line, quantity } of remaining) {
    const taken = byBill.get(line.workingOrderId) ?? [];
    taken.push({ dish: line, off: quantity });
    byBill.set(line.workingOrderId, taken);
  }
  for (const [billId, taken] of byBill) {
    const ids = taken.map(({ dish }) => dish.id);
    const rows = await tx
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId));
    const priors = await tx
      .select()
      .from(lineServiceCancellations)
      .where(inArray(lineServiceCancellations.lineId, ids));
    const groups = await tx
      .select()
      .from(orderGroups)
      .where(
        inArray(orderGroups.id, [...new Set(taken.flatMap(({ dish }) => dish.groupId ?? []))]),
      );
    const byGroup = new Map(groups.map((group) => [group.id, group]));
    await enqueueServiceCancellation(
      tx,
      cfg,
      billId,
      serviceCancellationFamilies(rows, taken, priors),
      await dishKitchenItems(tx, ids),
      (dish) => byLine.get(dish.id)!.preparationStarted === true,
      { groupOf: (dish) => byGroup.get(dish.groupId ?? ""), stationGrouping: true },
    );
  }

  const cancel = async (
    dish: UnservedDish,
    outcome: "keep_charge" | "remove_charge",
    menuRegroup?: MenuRegroup,
    reopeningApprover?: string | null,
  ) => {
    const item = byLine.get(dish.lineId)!;
    const [bill] = await tx.select().from(workingOrders).where(eq(workingOrders.id, dish.billId));
    await cancelItem(
      tx,
      cfg,
      args.partyId,
      dish.lineId,
      {
        ...item,
        admission: args.admission,
        expectedEdit: args.expectedEdits.find((edit) => edit.billId === dish.billId)!,
        expectedPartyRevision: await partyRevision(tx, args.partyId),
        expectedBillRevision: bill!.revision,
        expectedContext:
          outcome === "keep_charge"
            ? item.expectedContext
            : await readCancellationContext(tx, args.partyId, dish.lineId),
        outcome,
        submissionId: dishSubmissionId(args.submissionId!, dish.lineId),
        approver: args.approver,
        atFinish: true,
      },
      args.operatorId,
      attendance,
      { fallbackLocale, menuRegroup, reopeningApprover },
    );
  };
  for (const dish of dishes)
    if (byLine.get(dish.lineId)!.refundHandoff !== true) await cancel(dish, "keep_charge");
  const refunds: FinishRefund[] = [];
  const waiting = new Map<string, Decimal>();
  for (const quote of args.expectedRefunds ?? []) {
    if (!reopened.has(quote.billId)) throw refused();
  }
  if (reopening !== undefined) {
    const { deps, sessionId, sameDay, cfg: deviceCfg } = reopening;
    let owes = false;
    for (const [billId, ticked] of reopened) {
      const [bill] = await tx.select().from(workingOrders).where(eq(workingOrders.id, billId));
      const { authorizedBy } = await reopenBill(
        tx,
        deps,
        deviceCfg,
        billId,
        bill!.revision,
        { personId: args.operatorId, sessionId, sameDay, attempts: args.approver?.attempts },
        args.approver,
      );
      if (await pricedByFinishPreview(tx, billId)) await holdReceiptDiscountsAgain(tx, billId);
      const shares = await cancellationShares(
        tx,
        billId,
        ticked.map((d) => [{ id: d.lineId, quantity: stringToThousandths(d.quantity) }]),
      );
      for (const [i, dish] of ticked.entries())
        await cancel(dish, "remove_charge", shares?.[i], authorizedBy);
      const { overpaid, waits } = await readFinishMoney(tx, deps, deviceCfg, billId);
      for (const quote of args.expectedRefunds ?? []) {
        if (quote.billId === billId && quote.overpaid !== centsToDecimal(overpaid)) throw refused();
      }
      if (overpaid < 0) owes = true;
      if (waits || (overpaid > 0 && (await bookingCanGoBack(tx, billId))))
        waiting.set(billId, centsToDecimal(overpaid));
    }
    if (owes) return { state: "open", changedBillIds: [...reopened.keys()] };
    for (const billId of reopened.keys())
      if (!waiting.has(billId))
        await closeSettledReopenedBill(tx, deps, deviceCfg, billId, args.operatorId, false);
    const money = await closedBillMoney(tx, [...reopened.keys()]);
    for (const billId of reopened.keys()) {
      const left = waiting.get(billId);
      if (left !== undefined) {
        refunds.push({ billId, overpaid: left });
        continue;
      }
      const owed = money.get(billId)?.owed ?? 0;
      if (owed > 0) throw new AppError("party.bill_outstanding", { partyId: args.partyId });
      if (owed >= 0) continue;
      const receiptListed = await readListedCorrection(tx, billId);
      refunds.push({
        billId,
        overpaid: centsToDecimal(-owed),
        ...(receiptListed && { receiptListed }),
      });
    }
  }
  if (waiting.size > 0) return { state: "open", refunds };
  const closed = await finishTable(
    tx,
    { ...args, expectedPartyRevision: await partyRevision(tx, args.partyId) },
    attendance === undefined ? undefined : { recorder: attendance.recorder },
  );
  return refunds.length === 0 ? closed : { ...closed, refunds };
}

function deviceReopening(cfg: OriginConfig, args: FinishPartyArgs) {
  const { origin } = cfg;
  if (args.reopen === undefined || origin.source !== "device") throw invalid("refundHandoff");
  return { ...args.reopen, cfg: { ...cfg, origin } };
}

/** Whether any of a booking's payment on the reopened bill `billId` can still go back, which its
 * close would end. */
async function bookingCanGoBack(tx: Transaction, billId: string): Promise<boolean> {
  const { payments } = await readBillBalance(tx, billId, { now: null });
  return payments.some(
    ({ method, refundable }) =>
      method === "booking_advance" && compareDecimal(refundable.applied, ZERO) > 0,
  );
}

/** What the reopened bill `billId` is overpaid once its dishes are off, in cents, and whether it waits
 * for that refund: worth less than its payments on account and what was already given back, it cannot
 * close first. Refuses `advance.exceeds_bill`, and `bill.dish_holds_goodwill` as its close would. */
export async function readFinishMoney(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: TradingContext,
  billId: string,
): Promise<{ overpaid: number; waits: boolean }> {
  await refuseBelowAdvances(tx, billId, () => storedOrderTotal(tx, billId), "adjustment");
  const { due } = await readBillFigures(tx, billId, await readBillAdvances(tx, [billId]));
  const money = (await reopenedMoneyAt(tx, billId, due))!;
  await refuseGoodwillGivenAway(tx, deps, cfg, billId);
  return { overpaid: -money.owed, waits: money.due < 0 };
}

// Regrouping can dissolve a paid menu before the last dish comes back.
export async function needsFinishPreview(tx: Transaction, billId: string): Promise<boolean> {
  const [menu] = await tx
    .select({ id: saleLines.id })
    .from(sales)
    .innerJoin(saleLines, eq(sales.id, saleLines.saleId))
    .where(
      and(
        eq(sales.workingOrderId, billId),
        eq(saleLines.setMenuRole, "set_menu"),
        sql`${saleLines.lineGross} - coalesce(${saleLines.setMenuPart}, 0) > 0`,
      ),
    )
    .limit(1);
  if (menu) return true;
  const [sale] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.workingOrderId, billId));
  if (!sale) return false;
  // The till's own figure is the dish's share of the first receipt, which a correction has changed.
  const [corrected] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(correctivesOf(sql`${sales}`, sql`${sale.id}`))
    .limit(1);
  if (corrected) return true;
  // Discounts are worked out again on the dishes left, so a dish's share of the price paid is not
  // what taking it off gives back.
  const [discounted] = await tx
    .select({ id: workingOrderLines.id })
    .from(workingOrderLines)
    .where(
      and(
        eq(workingOrderLines.workingOrderId, billId),
        isNotNull(workingOrderLines.listUnitPriceGross),
        gt(workingOrderLines.unitPriceGross, 0),
      ),
    )
    .limit(1);
  if (discounted) return true;
  // Only the box can price the selection against the part a booking must still cover.
  const advances = await readBillAdvances(tx, [billId]);
  if ([...advances.payments.values()].some((payment) => payment.keptPart)) return true;
  // A free dish's filed share reduces the paid dish's share, not its price on reopening.
  const { free } = await readShareHolders(tx, billId, sale.id);
  return free.length > 0;
}

/** The bills `previewFinish` prices, and so those Finish takes dishes off with the discounts held. */
export async function pricedByFinishPreview(tx: Transaction, billId: string): Promise<boolean> {
  return (await hasBillSetMenuLines(tx, billId)) || (await needsFinishPreview(tx, billId));
}

// Waiting free portions share the price and must come back with the last paid dishes.
export async function checkFreeItemPairing(
  tx: Transaction,
  dishes: readonly Pick<UnservedDish, "lineId" | "billId" | "quantity">[],
  ticked: ReadonlySet<string>,
): Promise<void> {
  for (const billId of new Set(dishes.map((dish) => dish.billId))) {
    const [sale] = await tx
      .select({ id: sales.id })
      .from(sales)
      .where(eq(sales.workingOrderId, billId));
    if (sale === undefined) continue;
    const { free, paid } = await readShareHolders(tx, billId, sale.id);
    if (free.length === 0) continue;
    const listed = new Map(
      dishes
        .filter((dish) => dish.billId === billId)
        .map((dish) => [dish.lineId, decimalToThousandths(decimal(dish.quantity))]),
    );
    const back = lastPaidDishes(paid);
    const returned =
      back.size > 0 &&
      [...back].every(
        ([lineId, quantity]) => listed.get(lineId) === quantity && ticked.has(lineId),
      );
    const left = freeItemsLeft(free);
    for (const { line } of left) {
      if (!listed.has(line.id)) continue;
      if (ticked.has(line.id) && !returned) throw freeItemRefusal("free_item");
      if (!ticked.has(line.id) && returned) throw freeItemRefusal("not_listed");
    }
  }
}

type FinishStateArgs = Pick<
  FinishPartyArgs,
  "partyId" | "expectedPartyRevision" | "operatorId" | "expectedEdits"
>;

/**
 * Explicit finish's refusals, in its order, then the family's bills and every paid dish's unserved
 * remainder. Reads only.
 */
export async function readFinishState(tx: Transaction, args: FinishStateArgs) {
  await requireOpenParty(tx, args.partyId);
  const revision = await partyRevision(tx, args.partyId);
  if (revision !== args.expectedPartyRevision)
    throw new AppError("party.out_of_date", { partyId: args.partyId, revision });
  const { bills, owes, settledOverpaid } = await readFamilyOwing(
    tx,
    await partyFamily(tx, args.partyId),
  );
  if (owes || settledOverpaid)
    throw new AppError("party.bill_outstanding", { partyId: args.partyId });
  await requirePartyClosingEdits(tx, args.partyId, args.operatorId, args.expectedEdits);
  const rows = await tx
    .select({
      line: workingOrderLines,
      billRevision: workingOrders.revision,
      partyId: workingOrders.partyId,
    })
    .from(workingOrderLines)
    .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
    .where(
      and(
        inArray(
          workingOrders.id,
          bills
            .filter((bill) => bill.status === "settled" && !bill.leftUnpaid)
            .map((bill) => bill.id),
        ),
        isNull(sql`+${workingOrderLines.parentLineId}`),
        notSetMenuLine(),
      ),
    )
    .orderBy(workingOrders.id, workingOrderLines.lineNo);
  const cancelled = await readLineCancellations(
    tx,
    rows.map(({ line }) => line.id),
  );
  const remaining = rows
    .map((row) => ({
      ...row,
      quantity: serviceQuantities(
        row.line.quantity,
        row.line.servedQuantity,
        cancelled.get(row.line.id) ?? 0,
      ).remaining,
    }))
    .filter((row) => row.quantity !== 0);
  return { bills, remaining };
}

export type PartyFinishBlocker = DeferredClosurePartyBlocker;

const BLOCKERS: Partial<Record<ErrorCode, PartyFinishBlocker>> = {
  "party.out_of_date": "revision",
  "party.bill_outstanding": "other_bills",
  "draft.taken_over": "editor",
  "draft.out_of_date": "editor",
  "bill.unsent_dishes": "editor",
  "bill.payments_received": "other_bills",
};

/**
 * Whether explicit finish would close the party with nothing to cancel, and if not the first
 * blocker it meets. Writes nothing; a refusal it cannot name as a blocker is thrown as it came.
 */
export async function readPartyFinishReadiness(
  tx: Transaction,
  args: FinishStateArgs,
): Promise<{ ready: true } | { ready: false; blockers: PartyFinishBlocker[] }> {
  try {
    const { bills, remaining } = await readFinishState(tx, args);
    if (remaining.length > 0) return { ready: false, blockers: ["service"] };
    // Explicit finish meets this refusal only in closeParty, after its own writes.
    await refuseBillHoldingMoney(
      tx,
      bills.filter((bill) => bill.status === "open").map((bill) => bill.id),
    );
    return { ready: true };
  } catch (error) {
    const code: ErrorCode | undefined = error instanceof AppError ? error.code : undefined;
    const blocker = code === undefined ? undefined : BLOCKERS[code];
    if (blocker === undefined) throw error;
    return { ready: false, blockers: [blocker] };
  }
}
