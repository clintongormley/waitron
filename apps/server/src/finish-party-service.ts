import { requireEconomicWrite, type TradingAdmission } from "./trading-admission.js";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { isDeepStrictEqual } from "node:util";
import {
  lineServiceCancellations,
  orderGroups,
  sales,
  workingOrderLines,
  workingOrders,
  type Transaction,
  type DeferredClosurePartyBlocker,
} from "@waitron/db";
import { staffPresentationName } from "@waitron/menu";
import {
  AppError,
  decimal,
  decimalToThousandths,
  thousandthsToDecimal,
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
import {
  cancelItem,
  type CancelItemAsk,
  type CancelItemCommand,
  type RefundLink,
} from "./line-cancel.js";
import type { OriginConfig } from "./trading-context.js";
import { moveSettledBillToCounter } from "./move-bill.js";
import { releaseHeldWorkOf } from "./order-group-release.js";
import { invalid } from "./bill-allocation.js";
import { refuseBillHoldingMoney } from "./bill-payment-rows.js";
import type { OrderAttendance } from "./working-order-context.js";
import { partyFamily, partyRevision, requireOpenParty, runServiceCommand } from "./parties.js";
import { finishTable, readFamilyOwing, requirePartyClosingEdits } from "./party-close.js";
import { notSetMenuLine } from "./set-menu-bill.js";
import { readStaffDishUnits } from "./staff-unit-names.js";
import { dishSubmissionId } from "./several-dishes.js";
import "./errors.js";

export interface UnservedDish {
  billId: string;
  billRevision: number;
  lineId: string;
  name: string;
  quantity: string;
  unitName?: Record<string, string>;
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

export interface CounterCollection {
  bills: { billId: string; expectedBillRevision: number }[];
}

export type FinishPartyArgs = Parameters<typeof finishTable>[1] & {
  admission: TradingAdmission;
  submissionId?: string;
  cancellations?: FinishCancellation[];
  collect?: CounterCollection;
  approver?: CancelItemCommand["approver"];
  refundApprovedBy?: CancelItemAsk["refundApprovedBy"];
};

export type FinishPartyAnswer = { state: "closed"; refundLinks?: RefundLink[] };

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
    if (args.cancellations !== undefined || args.collect !== undefined)
      throw invalid("submissionId");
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
      refundApprovedBy: undefined,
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
      collect:
        args.collect === undefined
          ? undefined
          : {
              bills: [...args.collect.bills].sort((a, b) => a.billId.localeCompare(b.billId)),
            },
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
  const dishes: UnservedDish[] = [];
  for (const { line, billRevision, partyId, quantity } of remaining)
    dishes.push({
      billId: line.workingOrderId,
      billRevision,
      lineId: line.id,
      name: staffPresentationName(line),
      ...(units.has(line.id) && { unitName: units.get(line.id)! }),
      quantity: thousandthsToDecimal(quantity),
      context: await readCancellationContext(tx, partyId!, line.id),
    });
  const refused = () => new AppError("party.unserved_dishes", { partyId: args.partyId, dishes });
  if (args.collect !== undefined) {
    const moved = await collectAtCounter(tx, cfg, args, args.collect, dishes, refused, attendance);
    return finishTable(
      tx,
      {
        ...args,
        expectedPartyRevision: await partyRevision(tx, args.partyId),
        expectedEdits: args.expectedEdits.filter((edit) => !moved.includes(edit.billId)),
      },
      attendance === undefined ? undefined : { recorder: attendance.recorder },
    );
  }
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
  await checkFreeItemPairing(tx, dishes, requested);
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

  const refundLinks: RefundLink[] = [];
  for (const dish of dishes) {
    const item = byLine.get(dish.lineId)!;
    const [bill] = await tx.select().from(workingOrders).where(eq(workingOrders.id, dish.billId));
    const answer = await cancelItem(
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
        outcome: "keep_charge",
        submissionId: dishSubmissionId(args.submissionId!, dish.lineId),
        approver: args.approver,
        refundApprovedBy: args.refundApprovedBy,
        freeItemsChecked: true,
        correctionsQueued: true,
      },
      args.operatorId,
      attendance,
      { fallbackLocale },
    );
    refundLinks.push(...(answer.refundLinks ?? []));
  }
  const closed = await finishTable(
    tx,
    { ...args, expectedPartyRevision: await partyRevision(tx, args.partyId) },
    attendance === undefined ? undefined : { recorder: attendance.recorder },
  );
  return refundLinks.length === 0 ? closed : { ...closed, refundLinks };
}

/**
 * Checks the Refund ticks of the free items holding a share among `dishes` (plan 2026-11-19
 * §4.3.1) over the whole request: a free item's tick stands only when the request lists and ticks
 * every one of its bill's {@link lastPaidDishes} (the cancellation read's `comesBackWith`), and then
 * every free item of that bill must be ticked and none may have a served portion.
 */
async function checkFreeItemPairing(
  tx: Transaction,
  dishes: readonly UnservedDish[],
  requested: readonly FinishCancellation[],
): Promise<void> {
  const ticked = (lineId: string) =>
    requested.find((item) => item.lineId === lineId)?.refundHandoff === true;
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
      [...back].every(([lineId, quantity]) => listed.get(lineId) === quantity && ticked(lineId));
    const left = freeItemsLeft(free);
    if (returned && left.some(({ line }) => line.servedQuantity > 0))
      throw freeItemRefusal("served");
    for (const { line } of left) {
      if (!listed.has(line.id)) continue;
      if (ticked(line.id) && !returned) throw freeItemRefusal("free_item");
      if (!ticked(line.id) && returned) throw freeItemRefusal("not_listed");
    }
  }
}

/**
 * Fire the held work of the named bills with kitchen work to come, then move each to the counter.
 * The request's bills, with their revisions, must be exactly the bills `dishes` lists. Answers the
 * bills moved.
 */
async function collectAtCounter(
  tx: Transaction,
  cfg: OriginConfig,
  args: FinishPartyArgs,
  collect: CounterCollection,
  dishes: UnservedDish[],
  refused: () => AppError,
  attendance?: OrderAttendance,
): Promise<string[]> {
  const listed = new Map(dishes.map((dish) => [dish.billId, dish.billRevision]));
  if (
    listed.size !== collect.bills.length ||
    collect.bills.some((bill) => listed.get(bill.billId) !== bill.expectedBillRevision)
  )
    throw refused();
  const moving = [
    ...new Set(
      dishes
        .filter((dish) => dish.context.components.some((component) => component.id !== null))
        .map((dish) => dish.billId),
    ),
  ].sort();
  if (moving.length === 0) throw invalid("collect");
  await releaseHeldWorkOf(tx, cfg, args.partyId, moving, args.operatorId, attendance);
  for (const billId of moving)
    await moveSettledBillToCounter(
      tx,
      cfg,
      billId,
      { partyId: args.partyId },
      args.expectedEdits.find((edit) => edit.billId === billId)!,
      args.operatorId,
    );
  return moving;
}

type FinishStateArgs = Pick<
  FinishPartyArgs,
  "partyId" | "expectedPartyRevision" | "operatorId" | "expectedEdits"
>;

/**
 * Explicit finish's refusals, in its order, then the family's bills and every paid dish's unserved
 * remainder. Reads only.
 */
async function readFinishState(tx: Transaction, args: FinishStateArgs) {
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
