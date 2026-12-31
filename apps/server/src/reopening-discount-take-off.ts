import { and, eq, inArray, isNull } from "drizzle-orm";
import {
  readPendingDiscounts,
  restorePendingDiscounts,
  type PendingDiscount,
  type WorkedBill,
} from "@waitron/adjustments";
import { billDiscounts, billReopenings, recordActivity, type Transaction } from "@waitron/db";
import type { PendingDiscountView } from "@waitron/shared";
import { readRows } from "./adjustment-rows.js";
import { approvedBy, type AdjustmentArgs } from "./adjustments-apply.js";
import { refuseBelowAdvances } from "./bill-advances.js";
import { namedAsHeld } from "./bill-discounts-crystallise.js";
import { discountViewsOf } from "./bill-discounts-list.js";
import { readHeldBillDiscounts, type HeldBill } from "./bill-discounts-read.js";
import { removalPastLimits } from "./bill-discounts-remove-limits.js";
import { withoutRows } from "./bill-discounts-standing.js";
import { keptCancelledAmong } from "./kept-cancelled-dishes.js";
import { readBillRows, sameBill, type BillRows } from "./reopening-take-offs.js";
import { atReleasedPrices, releaseDishes } from "./set-menu-dish-release.js";
import { regroupBills } from "./set-menu-regroup.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { withWriteUndone } from "./undone-write.js";

/** What putting back a discount taken off a reopened bill's receipt needs. */
export interface DiscountBefore {
  kind: "discount";
  discount: PendingDiscountView;
  rows: PendingDiscount[];
  /** Each line it is on, with the set menu the line was in. */
  places: { lineId: string; setMenuLineId: string | null }[];
  /** The discounts the bill still held, by id. */
  beside: string[];
}

/** A receipt's discount about to come off a reopened bill, for {@link discountTakeOff}. */
interface TakingOff {
  reopeningId: string;
  before: DiscountBefore;
  bill: BillRows;
}

/** What taking the rows `gone` off `billId` is about to take; null unless the bill is reopened and
 * its receipt had the discount. */
export async function readDiscountTakingOff(
  tx: Transaction,
  billId: string,
  { bill, worked }: { bill: HeldBill; worked: WorkedBill },
  gone: ReadonlySet<string>,
): Promise<TakingOff | null> {
  const [reopening] = await tx
    .select({ id: billReopenings.id })
    .from(billReopenings)
    .where(and(eq(billReopenings.workingOrderId, billId), isNull(billReopenings.closedAt)));
  const rows = [...bill.held.values()].filter(({ id }) => gone.has(id));
  if (reopening === undefined || rows[0]!.reappliesAdjustmentId === null) return null;
  const lineIds = new Set(rows.map(({ lineId }) => lineId));
  return {
    reopeningId: reopening.id,
    before: {
      kind: "discount",
      discount: { ...discountViewsOf(bill, worked).find(({ id }) => gone.has(id))!, lines: [] },
      rows,
      places: bill.input.lines
        .filter(({ id }) => lineIds.has(id))
        .map(({ id, setMenuLineId }) => ({ lineId: id, setMenuLineId })),
      beside: [...bill.held.keys()].filter((id) => !gone.has(id)),
    },
    bill: await readBillRows(tx, billId),
  };
}

/** What to keep of the discount now it is off, with whether putting it straight back would leave the
 * bill exactly as it was. */
export async function discountTakeOff(
  tx: Transaction,
  billId: string,
  { reopeningId, before, bill }: TakingOff,
): Promise<{ reopeningId: string; before: DiscountBefore; canPutBack: boolean }> {
  const canPutBack = await withWriteUndone(tx, async () => {
    const release = await dishesToRelease(tx, billId, before);
    if (release === null) return false;
    await holdAgain(tx, billId, before, release);
    return sameBill(await readBillRows(tx, billId), bill);
  });
  return { reopeningId, before, canPutBack };
}

/** The discount's dishes that joined a set menu since and leave it again for the discount; null when it
 * cannot be put back: a dish of it is off the bill, or cannot go back to where it was, or its set
 * menu is gone or has another discount. */
export async function dishesToRelease(
  tx: Transaction,
  billId: string,
  { rows: [first], places }: DiscountBefore,
): Promise<string[] | null> {
  const { action, setMenuId, setMenuLineId } = first!;
  const lines = await readRows(tx, billId);
  if (setMenuId !== null) {
    const held = await readPendingDiscounts(tx, [billId]);
    const free =
      lines.some(({ id }) => id === setMenuLineId) &&
      !held.some((row) => row.setMenuLineId === setMenuLineId);
    return free ? [] : null;
  }
  const now = places.map(({ lineId }) => lines.find(({ id }) => id === lineId));
  if (now.includes(undefined)) return null;
  const dishIds = now.map((line) => line!.parentLineId ?? line!.id);
  if ((await keptCancelledAmong(tx, dishIds)).size > 0) return null;
  const moved = places.filter((place, at) => now[at]!.setMenuLineId !== place.setMenuLineId);
  if (moved.length === 0) return [];
  const lineIds = moved.map(({ lineId }) => lineId);
  const ask = { orderId: billId, lineId: lineIds[0]!, lineIds, action };
  const { released } = await atReleasedPrices(tx, ask, lines);
  const may = moved.every((place) => place.setMenuLineId === null && released.has(place.lineId));
  return may ? lineIds : null;
}

async function holdAgain(
  tx: Transaction,
  billId: string,
  { rows }: DiscountBefore,
  release: readonly string[],
): Promise<void> {
  await releaseDishes(tx, release);
  // The row a share was split from can have gone since.
  const parents = await tx
    .select({ id: billDiscounts.id })
    .from(billDiscounts)
    .where(
      inArray(
        billDiscounts.id,
        rows.map(({ sharedFrom }) => sharedFrom ?? ""),
      ),
    );
  const there = new Set([...parents, ...rows].map(({ id }) => id));
  const deleted = rows.map((row) => ({
    ...row,
    sharedFrom: there.has(row.sharedFrom ?? "") ? row.sharedFrom : null,
  }));
  await restorePendingDiscounts(tx, { deleted, changed: [], added: [] });
  await regroupBills(tx, [billId]);
}

/** Holds the discount again on the record it was held on, one {@link dishesToRelease} admits, with the
 * approver {@link approvedBeside} asks for. */
export async function putDiscountBack(
  tx: Transaction,
  billId: string,
  { before, reopenedAt }: { before: DiscountBefore; reopenedAt: string },
  by: { personId: string; approver: AdjustmentArgs["approver"]; at: Date | undefined },
): Promise<void> {
  const { personId, at } = by;
  await holdAgain(tx, billId, before, (await dishesToRelease(tx, billId, before))!);
  await refuseBelowAdvances(tx, billId, () => storedOrderTotal(tx, billId));
  const held = await readHeldBillDiscounts(tx, billId);
  const { bill, worked } = held;
  const given = new Set(before.rows.map(({ id }) => id));
  const { reasonId, reasonName } = before.rows[0]!;
  const off = { before, reopenedAt };
  const approved = await approvedBeside(tx, billId, held, before.rows, off, by);
  await recordActivity(tx, {
    ...(at === undefined ? {} : { at }),
    kind: "discount.given",
    subjectId: billId,
    personId,
    data: {
      ...namedAsHeld(bill, worked, before.rows[0]!.id)!,
      takes: discountViewsOf(bill!, worked).find(({ id }) => given.has(id))!.takes,
      reasonId,
      reasonName,
      requestedBy: personId,
      approvedBy: approved,
      replaces: null,
    },
  });
}

/** Who approved holding `rows` again on `billId`, whose `held` has them; null when nobody need. An
 * approver is needed when, beside a discount given or put back since they came off, they pass its
 * reason's limit or the bill's, unless the bill holds only its receipt's own. The refusal names each
 * reason by the one given or put back since, which the till still shows. */
export async function approvedBeside(
  tx: Transaction,
  billId: string,
  { bill, worked }: Awaited<ReturnType<typeof readHeldBillDiscounts>>,
  rows: readonly { id: string }[],
  { before: { beside }, reopenedAt }: { before: { beside: string[] }; reopenedAt: string },
  { personId, approver }: { personId: string; approver: AdjustmentArgs["approver"] },
): Promise<string | null> {
  const given = new Set(rows.map(({ id }) => id));
  const others = [...bill!.held.keys()].filter((id) => !given.has(id));
  if ([...bill!.held.values()].every(({ givenAt }) => givenAt < reopenedAt)) return null;
  const since = new Map(
    discountViewsOf(bill!, worked)
      .map(({ id }) => bill!.held.get(id)!)
      .filter(({ id }) => !given.has(id) && !beside.includes(id))
      .map(({ id, reasonId }) => [reasonId, id]),
  );
  if (since.size === 0) return null;
  const past = await removalPastLimits(tx, billId, {
    before: withoutRows(bill!, given),
    after: bill!,
    changed: new Set(others),
    given,
    operatorId: personId,
  });
  const discounts = past?.named.discounts?.flatMap((one) => {
    const discountId = since.get(one.reasonId);
    return discountId === undefined ? [] : [{ ...one, discountId }];
  });
  const { billLimit } = past?.named ?? {};
  if (!discounts?.length && billLimit === undefined) return null;
  return approvedBy(tx, past!.approval, approver, {
    ...(discounts?.length && { discounts }),
    ...(billLimit !== undefined && { billLimit }),
  });
}
