import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  readPendingDiscounts,
  restorePendingDiscounts,
  type PendingDiscount,
} from "@waitron/adjustments";
import {
  adjustments,
  billReopenings,
  lineServiceCancellations,
  nowIso,
  parties,
  reopeningTakeOffs,
  ticketItems,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { staffPresentationName } from "@waitron/menu";
import {
  centsToDecimal,
  divideDecimal,
  perDishOptionQuantity,
  QUANTITY_SCALE,
  thousandthsToDecimal,
  type PendingDiscountView,
} from "@waitron/shared";
import { familyAt, type Row } from "./adjustment-rows.js";
import type { Plan } from "./adjustments-apply.js";
import { money } from "./bill-allocation.js";
import { receiptDishesAmong } from "./kept-cancelled-dishes.js";
import type { CurrentOrderExtra } from "./order-group-reads.js";
import { canonicalJson } from "./parties.js";
import { dishesToRelease, type DiscountBefore } from "./reopening-discount-take-off.js";
import { readStaffDishUnits, type StaffUnit } from "./staff-unit-names.js";

interface TakenOffBase {
  /** The record that took it off; the put-back path names it. */
  recordId: string;
  /** What came off the bill, never negative. */
  amount: string;
  reasonName: string | null;
  canPutBack: boolean;
}

/** An extra as {@link CurrentOrderExtra} names it, without its prices. */
type TakenOffExtra = Pick<CurrentOrderExtra, "lineId" | "name" | "quantity"> &
  ({ perDish: number } | ({ amount: string } & StaffUnit));

export interface TakenOffDish extends TakenOffBase, Partial<StaffUnit> {
  kind: "dish";
  /** One line, or each portion taken off together. */
  lineIds: string[];
  /** The first of those lines' place on the bill. */
  lineNo: number;
  name: string;
  quantity: string;
  unitPrecision: number | null;
  /** What came off with it. */
  extras: TakenOffExtra[];
}

export interface TakenOffDiscount extends TakenOffBase {
  kind: "discount";
  discount: PendingDiscountView;
}

export type TakenOff = TakenOffDish | TakenOffDiscount;

type Line = typeof workingOrderLines.$inferSelect;
type Cancellation = typeof lineServiceCancellations.$inferSelect;
type Ticket = typeof ticketItems.$inferSelect;

/** A row the take-off changed: only the columns it changed, or the whole row where it added one
 * (`was` null) or deleted one (`now` null). */
interface RowChange<T> {
  id: string;
  was: Partial<T> | null;
  now: Partial<T> | null;
}

export interface BillChange {
  lines: RowChange<Line>[];
  cancellations: RowChange<Cancellation>[];
  tickets: RowChange<Ticket>[];
  discounts: RowChange<PendingDiscount>[];
  setMenusExact: { was: boolean; now: boolean };
}

interface DishBefore {
  kind: "dish";
  shown: Omit<TakenOffDish, keyof TakenOffBase | "kind">;
  /** The lines taken off whole, which `removedLine` (`@waitron/db`) reads. */
  whole: string[];
  /** The discounts the bill still held, by id. */
  beside: string[];
  change: BillChange;
}

export interface BillRows {
  lines: Map<string, Line>;
  cancellations: Map<string, Cancellation>;
  tickets: Map<string, Ticket>;
  discounts: Map<string, PendingDiscount>;
  setMenusExact: boolean;
}

const byId = <T>(rows: readonly T[], id: (row: T) => string) =>
  new Map(rows.map((row) => [id(row), row]));

/** Everything of the bill that taking something off and putting it back writes. */
export async function readBillRows(tx: Transaction, billId: string): Promise<BillRows> {
  const onBill = tx
    .select({ id: workingOrderLines.id })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, billId));
  const [bill] = await tx
    .select({ setMenusExact: workingOrders.setMenusExact })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  return {
    setMenusExact: bill!.setMenusExact,
    lines: byId(
      await tx
        .select()
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, billId))
        .orderBy(asc(workingOrderLines.lineNo)),
      ({ id }) => id,
    ),
    cancellations: byId(
      await tx
        .select()
        .from(lineServiceCancellations)
        .where(inArray(lineServiceCancellations.lineId, onBill)),
      ({ lineId }) => lineId,
    ),
    tickets: byId(
      await tx.select().from(ticketItems).where(inArray(ticketItems.workingOrderLineId, onBill)),
      ({ id }) => id,
    ),
    discounts: byId(await readPendingDiscounts(tx, [billId]), ({ id }) => id),
  };
}

const same = (a: unknown, b: unknown) => canonicalJson(a) === canonicalJson(b);

function changesBetween<T extends object>(
  before: ReadonlyMap<string, T>,
  after: ReadonlyMap<string, T>,
): RowChange<T>[] {
  return [...new Set([...before.keys(), ...after.keys()])].flatMap((id): RowChange<T>[] => {
    const was = before.get(id);
    const now = after.get(id);
    if (was === undefined || now === undefined) return [{ id, was: was ?? null, now: now ?? null }];
    const columns = (Object.keys(was) as (keyof T)[]).filter((key) => !same(was[key], now[key]));
    if (columns.length === 0) return [];
    const only = (row: T) =>
      Object.fromEntries(columns.map((key) => [key, row[key]])) as Partial<T>;
    return [{ id, was: only(was), now: only(now) }];
  });
}

export const sameBill = (a: BillRows, b: BillRows): boolean =>
  a.setMenusExact === b.setMenusExact &&
  (["lines", "cancellations", "tickets", "discounts"] as const).every(
    (rows) => changesBetween<object>(a[rows], b[rows]).length === 0,
  );

/** Whether the rows still read as the take-off left them. */
function untouched<T extends object>(
  current: ReadonlyMap<string, T>,
  changes: readonly RowChange<T>[],
): boolean {
  return changes.every(({ id, now }) => {
    const row = current.get(id);
    if (now === null || row === undefined) return now === null && row === undefined;
    return (Object.keys(now) as (keyof T)[]).every((key) => same(row[key], now[key]));
  });
}

/** A dish about to come off a reopened bill, for {@link recordTakeOff}. */
export interface TakingOff {
  billId: string;
  reopeningId: string;
  before: BillRows;
  shown: DishBefore["shown"];
  whole: string[];
  canPutBack: boolean;
}

/** What the cancel `plan` is about to take off `billId`; null unless the bill is reopened and the
 * plan takes a dish its receipt had. */
export async function readTakingOff(
  tx: Transaction,
  billId: string,
  plan: Pick<Plan, "portions" | "line" | "removed" | "rows" | "reason">,
): Promise<TakingOff | null> {
  const [reopening] = await tx
    .select({
      id: billReopenings.id,
      partyId: workingOrders.partyId,
      collectedAt: workingOrders.collectedAt,
    })
    .from(billReopenings)
    .innerJoin(workingOrders, eq(workingOrders.id, billReopenings.workingOrderId))
    .where(and(eq(billReopenings.workingOrderId, billId), isNull(billReopenings.closedAt)));
  if (reopening === undefined || plan.line === null || plan.line.parentLineId !== null) return null;
  const dishes = [...(plan.portions ?? [plan.line])].sort((a, b) => a.lineNo - b.lineNo);
  const ids = dishes.map(({ id }) => id);
  const onReceipt = new Set(await receiptDishesAmong(tx, ids));
  if (onReceipt.size === 0) return null;
  const before = await readBillRows(tx, billId);
  const removed = plan.portions === null ? plan.removed : null;
  return {
    billId,
    reopeningId: reopening.id,
    before,
    shown: await shownDish(tx, before, dishes, plan.rows, removed),
    whole: removed === null ? ids : [],
    canPutBack:
      plan.reason !== null &&
      onReceipt.size === ids.length &&
      // Counter handover applies to the whole order and leaves each line’s served quantity alone.
      ((reopening.partyId === null && reopening.collectedAt !== null) ||
        !ids.some((id) => waitsForKitchen(before, id))),
  };
}

function waitsForKitchen({ lines, cancellations, tickets }: BillRows, dishId: string): boolean {
  const dish = lines.get(dishId)!;
  const due = dish.quantity - (cancellations.get(dishId)?.quantity ?? 0);
  return (
    dish.servedQuantity < due &&
    [...tickets.values()].some(
      ({ workingOrderLineId: id }) => id === dishId || lines.get(id)!.parentLineId === dishId,
    )
  );
}

/** The dishes, one till row's portions or one line, as one row with the extras coming off with
 * them; `removed` is the part of one line taken, null for all of each. */
async function shownDish(
  tx: Transaction,
  { lines }: BillRows,
  dishes: readonly Row[],
  rows: readonly Row[],
  removed: number | null,
): Promise<DishBefore["shown"]> {
  const [first] = dishes;
  const units = await readStaffDishUnits(tx, [...lines.values()]);
  const total = dishes.reduce((sum, dish) => sum + (removed ?? dish.quantity), 0);
  const quantity = thousandthsToDecimal(total);
  const extras = new Map<string, { row: Row; quantity: number }>();
  for (const dish of dishes) {
    const children = rows.filter(({ parentLineId }) => parentLineId === dish.id);
    const left = familyAt([dish, ...children], removed === null ? 0 : dish.quantity - removed);
    for (const row of children) {
      const key = canonicalJson([row.productId, row.extraListId, row.unit, row.priceQuantity]);
      const sum = extras.get(key) ?? { row, quantity: 0 };
      sum.quantity += row.quantity - (left.get(row.id) ?? 0);
      extras.set(key, sum);
    }
  }
  return {
    lineIds: dishes.map(({ id }) => id),
    lineNo: first!.lineNo,
    name: staffPresentationName(first!),
    quantity,
    unitPrecision: first!.unitPrecision,
    ...units.get(first!.id),
    extras: [...extras.values()].map(({ row, quantity: taken }): TakenOffExtra => {
      const extraQuantity = thousandthsToDecimal(taken);
      const unit = units.get(row.id);
      return {
        lineId: row.id,
        name: staffPresentationName(row),
        quantity: extraQuantity,
        ...(unit === undefined
          ? { perDish: perDishOptionQuantity(extraQuantity, quantity) }
          : { amount: divideDecimal(extraQuantity, quantity, QUANTITY_SCALE), ...unit }),
      };
    }),
  };
}

/** Keeps what `recordId` took off, and every row the take-off changed, so it can be put back. */
export async function recordTakeOff(
  tx: Transaction,
  recordId: string,
  taking: TakingOff | null,
): Promise<void> {
  if (taking === null) return;
  const { before, shown, whole } = taking;
  const after = await readBillRows(tx, taking.billId);
  const kept: DishBefore = {
    kind: "dish",
    shown,
    whole,
    beside: [...after.discounts.keys()],
    change: {
      lines: changesBetween(before.lines, after.lines),
      cancellations: changesBetween(before.cancellations, after.cancellations),
      tickets: changesBetween(before.tickets, after.tickets),
      discounts: changesBetween(before.discounts, after.discounts),
      setMenusExact: { was: before.setMenusExact, now: after.setMenusExact },
    },
  };
  const { reopeningId, canPutBack } = taking;
  await keepTakeOff(tx, recordId, { reopeningId, before: kept, canPutBack });
}

export async function keepTakeOff(
  tx: Transaction,
  recordId: string,
  kept: { reopeningId: string; before: DishBefore | DiscountBefore; canPutBack: boolean },
): Promise<void> {
  await tx.insert(reopeningTakeOffs).values({ recordId, ...kept });
}

/** Whether money left `billId` since it was reopened: refunded, a booking's payment included, or kept
 * as a tip. Putting back what was taken off would then leave it owing that much. */
export function refundedSinceReopening(billId: string) {
  const paid = sql`(select id from bill_payments where working_order_id = ${billId})`;
  const reopened = sql`(select reopened_at from bill_reopenings
    where working_order_id = ${billId} and closed_at is null)`;
  return sql`(exists (select 1 from bill_kept_tips
      where bill_payment_id in ${paid} and kept_at >= ${reopened})
    or exists (select 1 from refunds r where r.state <> 'failed' and r.created_at >= ${reopened}
      and (r.bill_payment_id in ${paid}
        or r.sale_id in (select advance_sale_id from bill_advances where bill_payment_id in ${paid})
        or r.tender_id in (select id from tenders where bill_payment_id in ${paid}))))`;
}

/** What came off `billId` since it was last reopened and is still off, oldest first, each with what
 * putting it back restores and the record saying that `recordId` no longer counts. */
export async function readTakeOffs(tx: Transaction, billId: string) {
  const rows = await tx
    .select({
      recordId: reopeningTakeOffs.recordId,
      before: reopeningTakeOffs.before,
      canPutBack: reopeningTakeOffs.canPutBack,
      reduction: adjustments.reduction,
      reasonId: adjustments.reasonId,
      reasonName: adjustments.reasonName,
      policySnapshot: adjustments.policySnapshot,
      reopenedAt: billReopenings.reopenedAt,
      barred: sql<number>`(${workingOrders.partyId} is null or ${parties.state} is 'closed')
        and ${refundedSinceReopening(billId)}`,
    })
    .from(reopeningTakeOffs)
    .innerJoin(billReopenings, eq(billReopenings.id, reopeningTakeOffs.reopeningId))
    .innerJoin(adjustments, eq(adjustments.id, reopeningTakeOffs.recordId))
    .innerJoin(workingOrders, eq(workingOrders.id, billReopenings.workingOrderId))
    .leftJoin(parties, eq(parties.id, workingOrders.partyId))
    .where(
      and(
        eq(billReopenings.workingOrderId, billId),
        isNull(billReopenings.closedAt),
        isNull(reopeningTakeOffs.putBackAt),
      ),
    )
    .orderBy(sql`${reopeningTakeOffs}.rowid`);
  if (rows.length === 0) return [];
  const current = await readBillRows(tx, billId);
  const takenOff = [];
  for (const { recordId, reasonId, reasonName, policySnapshot, reduction, ...row } of rows) {
    const before = row.before as DishBefore | DiscountBefore;
    const exact =
      before.kind === "dish"
        ? restorable(current, before.change)
        : (await dishesToRelease(tx, billId, before)) !== null;
    const base = { recordId, reasonName, canPutBack: row.canPutBack && row.barred === 0 && exact };
    const shown: TakenOff =
      before.kind === "dish"
        ? { ...base, kind: "dish", amount: money(centsToDecimal(reduction)), ...before.shown }
        : { ...base, kind: "discount", amount: before.discount.takes, discount: before.discount };
    // What has no reason is never offered.
    const why = { reasonId: reasonId!, reasonName: reasonName!, policySnapshot: policySnapshot! };
    const record = { ...why, reappliesAdjustmentId: recordId };
    takenOff.push({ shown, before, reopenedAt: row.reopenedAt, record });
  }
  return takenOff;
}

/** Whether every row the take-off changed is as it left it, and no dish that would change set menu,
 * nor a set menu that would go, has been discounted since. */
function restorable(current: BillRows, change: BillChange): boolean {
  const regrouped = new Set(
    change.lines.flatMap(({ id, was }) =>
      was === null || "setMenuRole" in was || "setMenuLineId" in was ? [id] : [],
    ),
  );
  const changedDiscounts = new Set(change.discounts.map(({ id }) => id));
  return (
    current.setMenusExact === change.setMenusExact.now &&
    untouched(current.lines, change.lines) &&
    untouched(current.cancellations, change.cancellations) &&
    untouched(current.tickets, change.tickets) &&
    untouched(current.discounts, change.discounts) &&
    ![...current.discounts.values()].some(
      ({ id, lineId, setMenuLineId }) =>
        !changedDiscounts.has(id) &&
        (regrouped.has(lineId ?? "") || regrouped.has(setMenuLineId ?? "")),
    )
  );
}

const gone = <T>(changes: readonly RowChange<T>[]) =>
  changes.flatMap(({ was, now }) => (now === null ? [was as T] : []));
const added = <T>(changes: readonly RowChange<T>[]) =>
  changes.flatMap(({ id, was }) => (was === null ? [id] : []));
const altered = <T>(changes: readonly RowChange<T>[]) =>
  changes.flatMap(({ id, was, now }) => (was === null || now === null ? [] : [{ id, was }]));

export async function markPutBack(tx: Transaction, recordId: string): Promise<void> {
  await tx
    .update(reopeningTakeOffs)
    .set({ putBackAt: nowIso() })
    .where(eq(reopeningTakeOffs.recordId, recordId));
}

/** Puts every row of `change` back as it was. A line whose number another has taken since gets the
 * next free one. */
export async function restoreTakenOff(
  tx: Transaction,
  billId: string,
  { lines, cancellations, tickets, discounts, setMenusExact }: BillChange,
): Promise<void> {
  for (const row of gone(lines))
    await tx.insert(workingOrderLines).values({
      ...row,
      lineNo: sql`(select case when max(line_no = ${row.lineNo}) then max(line_no) + 1
        else ${row.lineNo} end from working_order_lines where working_order_id = ${billId})`,
    });
  for (const { id, was } of altered(lines))
    await tx.update(workingOrderLines).set(was).where(eq(workingOrderLines.id, id));
  await restorePendingDiscounts(tx, {
    deleted: gone(discounts),
    changed: altered(discounts),
    added: added(discounts),
  });
  if (added(lines).length > 0)
    await tx.delete(workingOrderLines).where(inArray(workingOrderLines.id, added(lines)));
  await tx
    .delete(lineServiceCancellations)
    .where(inArray(lineServiceCancellations.lineId, added(cancellations)));
  for (const { id, was } of altered(cancellations))
    await tx
      .update(lineServiceCancellations)
      .set(was)
      .where(eq(lineServiceCancellations.lineId, id));
  for (const { id, was } of altered(tickets))
    await tx.update(ticketItems).set(was).where(eq(ticketItems.id, id));
  for (const row of gone(tickets)) await tx.insert(ticketItems).values(row);
  if (setMenusExact.was !== setMenusExact.now)
    await tx
      .update(workingOrders)
      .set({ setMenusExact: setMenusExact.was })
      .where(eq(workingOrders.id, billId));
}
