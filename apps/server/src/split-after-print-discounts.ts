import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import {
  adjustmentLines,
  adjustments,
  copyPendingDiscountsToParts,
  insertPendingDiscount,
  lineGross,
  readPendingDiscounts,
  shiftPendingDiscounts,
  type NewPendingDiscount,
} from "@waitron/adjustments";
import {
  removedLine,
  withTransaction,
  workingOrderLines,
  type Database,
  type Transaction,
} from "@waitron/db";
import { decimalToCents, hasCode, isAppError } from "@waitron/shared";
import { isReopenedIn } from "./reopened-party-guard.js";
import { bumpRevision } from "./working-order-edit-state.js";
import "./errors.js";

const GIVEN_AGAIN = ["comp", "discount_percent", "discount_amount"] as const;

/** `ids` as one bound value, so the statement's bound values do not grow with the bill. */
const listed = (ids: readonly string[]) =>
  sql`(select value from json_each(${JSON.stringify(ids)}))`;

type PricedLine = Pick<
  typeof workingOrderLines.$inferSelect,
  "id" | "quantity" | "priceQuantity" | "listUnitPriceGross"
>;

/** The lines of `billId` taken wholly off the bill after its receipt listed them, by id. */
export async function removedLineIds(tx: Transaction, billId: string): Promise<Set<string>> {
  const rows = await tx
    .select({ id: workingOrderLines.id })
    .from(workingOrderLines)
    .where(and(eq(workingOrderLines.workingOrderId, billId), removedLine(workingOrderLines.id)));
  return new Set(rows.map(({ id }) => id));
}

/**
 * The price columns that put `row` back at the list price its receipt's discounts were taken from,
 * clearing that list price; a line taken off (`removed`) keeps the price it stands at.
 */
export function atListPrice(
  row: PricedLine,
  removed: ReadonlySet<string>,
): Partial<typeof workingOrderLines.$inferInsert> {
  if (removed.has(row.id)) return { listUnitPriceGross: null };
  if (row.listUnitPriceGross === null) return {};
  return {
    unitPriceGross: row.listUnitPriceGross,
    lineTotal: decimalToCents(
      lineGross({ unit: row.listUnitPriceGross, priceQuantity: row.priceQuantity }, row.quantity),
    ),
    listUnitPriceGross: null,
  };
}

/** Whether the reopened bill `billId` still holds its receipt's discounts in its lines' prices,
 * not yet held again ({@link holdReceiptDiscountsAgain}). */
export async function receiptDiscountsUnheld(tx: Transaction, billId: string): Promise<boolean> {
  if (!(await isReopenedIn(tx, null, billId))) return false;
  const [priced] = await tx
    .select({ id: workingOrderLines.id })
    .from(workingOrderLines)
    .where(
      and(
        eq(workingOrderLines.workingOrderId, billId),
        isNotNull(workingOrderLines.listUnitPriceGross),
      ),
    )
    .limit(1);
  return priced !== undefined;
}

/**
 * Puts the reopened bill `billId`, whose receipt wrote its discounts into its lines' prices, back at
 * list prices and holds those discounts again on it ({@link giveDiscountsAgain}), ahead of any
 * discount given since, as they were given first. Does nothing on a bill not reopened, or no line
 * of which holds a list price, so it runs once per reopening.
 */
export async function holdReceiptDiscountsAgain(tx: Transaction, billId: string): Promise<boolean> {
  if (!(await isReopenedIn(tx, null, billId))) return false;
  const lines = await tx
    .select({
      id: workingOrderLines.id,
      quantity: workingOrderLines.quantity,
      priceQuantity: workingOrderLines.priceQuantity,
      listUnitPriceGross: workingOrderLines.listUnitPriceGross,
    })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, billId));
  const priced = lines.filter((line) => line.listUnitPriceGross !== null);
  if (priced.length === 0) return false;
  const removed = await removedLineIds(tx, billId);
  for (const row of priced)
    await tx
      .update(workingOrderLines)
      .set(atListPrice(row, removed))
      .where(eq(workingOrderLines.id, row.id));
  const since = await readPendingDiscounts(tx, [billId]);
  const given = await giveDiscountsAgain(
    tx,
    billId,
    billId,
    new Map(lines.map(({ id }) => [id, id])),
    new Map(),
    removed,
  );
  await shiftPendingDiscounts(
    tx,
    since.map(({ id }) => id),
    given,
  );
  return true;
}

/**
 * Runs `run`; when it refuses `adjustment.no_longer_applies` and the bill `billId` is reopened with
 * its receipt's discounts not yet held again, holds them again in a transaction of their own, which
 * counts as a write on the bill, and runs it once more, so that the refusal names discounts Remove
 * can take, not ones its own rollback undid.
 */
export async function withReceiptDiscountsHeldOnRefusal<T>(
  db: Database,
  billId: string,
  run: () => Promise<T>,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (!isAppError(error) || !hasCode(error, "adjustment.no_longer_applies")) throw error;
    const held = await withTransaction(db, async (tx) => {
      if (!(await holdReceiptDiscountsAgain(tx, billId))) return false;
      await bumpRevision(tx, [billId]);
      return true;
    });
    if (!held) throw error;
    return run();
  }
}

/**
 * Holds on `toBillId` each comp and discount the printed bill `fromBillId` was invoiced with, on
 * its target's copy (`copyOf`, each line's copy by its id): the same action, percentage, reason,
 * people, note and time, an amount as what its record took off, and a dish's or an extra's stage as
 * its record holds it, naming the record it gives again (plan A1621 D17). A share of another
 * bill's whole-bill discount is held again as a share, with no stage, on the line its record
 * names. An amount that took nothing off is not given again. A dish's discount over several of its rows is held on each, as giving holds it on
 * each portion of a till row. What an amount took off the dishes Close without paying took off the
 * bill (`closedOff`, the quantity of each by line id) is not given again, nor is a discount on a set
 * menu that came off with them. The lines taken wholly off the bill after its receipt listed them
 * (`removed`, by id) hold nothing again: what an amount took off them is not given again, and a
 * discount on nothing but them is not held. Of a chain of records each giving the one before
 * again, only the last is read. Answers how many positions the held discounts take, from 1.
 */
export async function giveDiscountsAgain(
  tx: Transaction,
  fromBillId: string,
  toBillId: string,
  copyOf: ReadonlyMap<string, string>,
  closedOff: ReadonlyMap<string, number>,
  removed: ReadonlySet<string>,
): Promise<number> {
  const records = await tx
    .select()
    .from(adjustments)
    .where(
      and(
        eq(adjustments.workingOrderId, fromBillId),
        inArray(adjustments.action, [...GIVEN_AGAIN]),
        sql`not exists (select 1 from ${adjustments} as given_again_by
          where given_again_by.reapplies_adjustment_id = ${adjustments.id})`,
      ),
    )
    .orderBy(sql`${adjustments}.rowid`);
  if (records.length === 0) return 0;
  const ids = records.map(({ id }) => id);
  const standing = records.filter(
    ({ action, reduction }) => !(action === "discount_amount" && reduction === 0),
  );
  const lines = await tx
    .select({
      id: workingOrderLines.id,
      lineNo: workingOrderLines.lineNo,
      name: workingOrderLines.name,
      quantity: workingOrderLines.quantity,
      parentLineId: workingOrderLines.parentLineId,
      setMenuLineId: workingOrderLines.setMenuLineId,
      setMenuRole: workingOrderLines.setMenuRole,
      setMenuId: workingOrderLines.setMenuId,
    })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, fromBillId));
  const lineOf = new Map(lines.map((line) => [line.id, line]));
  const takenOff = new Map([
    ...closedOff,
    ...lines.flatMap((line): [string, number][] =>
      line.parentLineId === null && removed.has(line.id) ? [[line.id, line.quantity]] : [],
    ),
  ]);
  const covered = await tx
    .select({
      adjustmentId: adjustmentLines.adjustmentId,
      lineId: adjustmentLines.lineId,
      reduction: adjustmentLines.reduction,
      quantity: adjustmentLines.quantity,
    })
    .from(adjustmentLines)
    .where(inArray(adjustmentLines.adjustmentId, listed(ids)));
  // A set menu loses a dish's charge only by coming off whole.
  const menusOff = new Set([...takenOff.keys()].map((id) => lineOf.get(id)!.setMenuLineId));
  /** What the amount `adjustmentId` took off row `rowId` and its extras, or off every row, less what
   * came off with the dishes. */
  const amountLeft = (adjustmentId: string, rowId?: string) => {
    let sum = 0;
    for (const taken of covered.filter((one) => one.adjustmentId === adjustmentId)) {
      const row = lineOf.get(taken.lineId)!;
      if (menusOff.has(row.id)) continue;
      const dish = lineOf.get(row.parentLineId ?? row.id)!;
      if (rowId !== undefined && rowId !== row.id && rowId !== dish.id) continue;
      const left = (row.quantity * (dish.quantity - (takenOff.get(dish.id) ?? 0))) / dish.quantity;
      // A row split since repeats what was taken off the quantity it was split from.
      sum += Math.round((taken.reduction * left) / taken.quantity);
    }
    return sum;
  };
  let position = 0;
  for (const record of standing) {
    const shared = record.sharedFromBillName !== null;
    const reduced = takenOff.size > 0 && record.action === "discount_amount";
    const given: NewPendingDiscount = {
      action: record.action as (typeof GIVEN_AGAIN)[number],
      percentBp: record.action === "discount_percent" ? record.percentBp : null,
      amount: record.action === "discount_amount" ? record.reduction : null,
      origin: shared ? "bill_share" : "given",
      sharedFromBillName: record.sharedFromBillName,
      sharedFromPercentBp: record.sharedFromPercentBp,
      givenTogether: randomUUID(),
      position: (position += 1),
      // Only a cancel may lack a reason (`adjustments_reason_ck`); GIVEN_AGAIN reads no cancel.
      reasonId: record.reasonId!,
      reasonName: record.reasonName!,
      policySnapshot: record.policySnapshot!,
      requestedBy: record.requestedBy,
      approvedBy: record.approvedBy,
      note: record.note,
      givenAt: record.createdAt,
      reappliesAdjustmentId: record.id,
      firstGiven: record.firstGiven,
    };
    if (record.lineId === null) {
      const amount = reduced ? amountLeft(record.id) : given.amount;
      if (amount !== 0)
        await insertPendingDiscount(tx, { ...given, amount, workingOrderId: toBillId });
      continue;
    }
    const line = lineOf.get(record.lineId);
    if (line === undefined) continue;
    if (line.setMenuRole === "set_menu" && !shared) {
      if (menusOff.has(line.id)) continue;
      await insertPendingDiscount(tx, {
        ...given,
        workingOrderId: toBillId,
        setMenuLineId: copyOf.get(line.id)!,
        setMenuId: line.setMenuId!,
        setMenuName: line.name,
      });
      continue;
    }
    // An extra's own discount is on the extra alone; a dish's covers each of its rows.
    const rows =
      line.parentLineId !== null
        ? [line]
        : [
            line,
            ...covered
              .filter(({ adjustmentId }) => adjustmentId === record.id)
              .map(({ lineId }) => lineOf.get(lineId))
              .filter(
                (row): row is (typeof lines)[number] =>
                  row !== undefined &&
                  row.id !== line.id &&
                  row.parentLineId === null &&
                  row.setMenuRole !== "set_menu",
              )
              .sort((a, b) => a.lineNo - b.lineNo),
          ];
    const carved = record.splits.find(
      ({ from, to }) => to === line.id && !rows.some(({ id }) => id === from),
    );
    const kept = rows.filter(({ id }) => !removed.has(id));
    if (kept.length === 0) continue;
    const first = copyOf.get(kept[0]!.id)!;
    const onLine: NewPendingDiscount = {
      ...given,
      lineId: first,
      carvedFrom: carved === undefined ? null : (copyOf.get(carved.from) ?? null),
      givenStage: shared ? null : record.stage,
    };
    if (reduced) {
      for (const { id } of rows) {
        const amount = amountLeft(record.id, id);
        if (amount > 0)
          await insertPendingDiscount(tx, { ...onLine, lineId: copyOf.get(id)!, amount });
      }
      continue;
    }
    const id = await insertPendingDiscount(tx, onLine);
    await copyPendingDiscountsToParts(
      tx,
      kept.slice(1).map((row) => ({ from: first, to: copyOf.get(row.id)! })),
      new Set([id]),
    );
  }
  return position;
}
