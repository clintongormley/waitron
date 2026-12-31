import { and, eq, getTableColumns, inArray, or, sql, type SQL } from "drizzle-orm";
import { unionAll } from "drizzle-orm/sqlite-core";
import { billDiscounts, workingOrderLines, type Transaction } from "@waitron/db";
import {
  asLineDiscount,
  byQuantity,
  sharesOverParts,
  type BillDiscountLine,
  type PendingBillDiscount,
} from "./bill-discounts.js";

/** A discount to hold on an open bill until its invoice (plan A1621 D3). */
export type NewPendingDiscount = typeof billDiscounts.$inferInsert;

/** A held discount and the bill it is on: its own, or its line's. */
export type PendingDiscount = typeof billDiscounts.$inferSelect & { billId: string };

/** The new share's own columns: it is an amount, split from the row it moves from. */
export type NewShare = Omit<
  NewPendingDiscount,
  "action" | "percentBp" | "amount" | "sharedFrom" | "firstGiven"
>;

export async function insertPendingDiscount(
  tx: Transaction,
  row: NewPendingDiscount,
): Promise<string> {
  const [inserted] = await tx.insert(billDiscounts).values(row).returning({ id: billDiscounts.id });
  return inserted!.id;
}

/** Moves each of the discounts `ids` `by` positions later. */
export async function shiftPendingDiscounts(
  tx: Transaction,
  ids: readonly string[],
  by: number,
): Promise<void> {
  if (ids.length === 0 || by === 0) return;
  await tx
    .update(billDiscounts)
    .set({ position: sql`${billDiscounts.position} + ${by}` })
    .where(inArray(billDiscounts.id, [...ids]));
}

/**
 * Deletes the rows `ids`. Each row shared from one of them, and not deleted with it, is first
 * linked to the row that one was shared from instead.
 */
export async function deletePendingDiscounts(
  tx: Transaction,
  ids: readonly string[],
): Promise<void> {
  if (ids.length === 0) return;
  await relinkSharesOf(tx, new Set(ids));
  await tx.delete(billDiscounts).where(inArray(billDiscounts.id, [...ids]));
}

/** Deletes every discount held on `billId`, on the whole bill or on its lines, as abandoning it
 * would, but through {@link deletePendingDiscounts}, so the rows shared from them stay linked. */
export async function deleteDiscountsHeldOn(tx: Transaction, billId: string): Promise<void> {
  await deletePendingDiscounts(
    tx,
    (await readPendingDiscounts(tx, [billId])).map(({ id }) => id),
  );
}

/** Undoes a change to held discounts: inserts the `deleted` rows as they were, gives each `changed`
 * row its columns back and deletes the `added` ones. */
export async function restorePendingDiscounts(
  tx: Transaction,
  rows: {
    deleted: readonly (typeof billDiscounts.$inferSelect)[];
    changed: readonly { id: string; was: Partial<typeof billDiscounts.$inferSelect> }[];
    added: readonly string[];
  },
): Promise<void> {
  // A share names the row it was split from, so that row goes in first.
  const waiting = new Map(rows.deleted.map((row) => [row.id, row]));
  const insert = async (row: typeof billDiscounts.$inferSelect): Promise<void> => {
    if (!waiting.delete(row.id)) return;
    const from = row.sharedFrom === null ? undefined : waiting.get(row.sharedFrom);
    if (from !== undefined) await insert(from);
    await tx.insert(billDiscounts).values(row);
  };
  for (const row of rows.deleted) await insert(row);
  for (const { id, was } of rows.changed)
    await tx.update(billDiscounts).set(was).where(eq(billDiscounts.id, id));
  await deletePendingDiscounts(tx, rows.added);
}

const linkColumns = { id: billDiscounts.id, sharedFrom: billDiscounts.sharedFrom };

async function relinkSharesOf(tx: Transaction, gone: ReadonlySet<string>): Promise<void> {
  const shares = (
    await tx
      .select(linkColumns)
      .from(billDiscounts)
      .where(inArray(billDiscounts.sharedFrom, [...gone]))
  ).filter(({ id }) => !gone.has(id));
  if (shares.length === 0) return;
  const deleted = new Map(
    (
      await tx
        .select(linkColumns)
        .from(billDiscounts)
        .where(inArray(billDiscounts.id, [...gone]))
    ).map((row) => [row.id, row.sharedFrom]),
  );
  const above = (id: string): string | null => {
    let at = deleted.get(id)!;
    while (at !== null && deleted.has(at)) at = deleted.get(at)!;
    return at;
  };
  for (const parentId of new Set(shares.map(({ sharedFrom }) => sharedFrom!))) {
    await tx
      .update(billDiscounts)
      .set({ sharedFrom: above(parentId) })
      .where(
        inArray(
          billDiscounts.id,
          shares.filter(({ sharedFrom }) => sharedFrom === parentId).map(({ id }) => id),
        ),
      );
  }
}

/** Records `approvedBy` as the person who approved each of the rows `ids`. */
export async function approvePendingDiscounts(
  tx: Transaction,
  ids: readonly string[],
  approvedBy: string,
): Promise<void> {
  if (ids.length === 0) return;
  await tx
    .update(billDiscounts)
    .set({ approvedBy })
    .where(inArray(billDiscounts.id, [...ids]));
}

/**
 * Every discount held on `billIds`: each bill's own rows and the rows on its lines, bill by bill in
 * the order each bill first appears in `billIds`, each bill's by position, rows at one position by id.
 */
export async function readPendingDiscounts(
  tx: Transaction,
  billIds: readonly string[],
): Promise<PendingDiscount[]> {
  if (billIds.length === 0) return [];
  const bills = sql`(select value from json_each(${JSON.stringify(billIds)}))`;
  const columns = getTableColumns(billDiscounts);
  const rows = await unionAll(
    tx
      .select({ row: columns, billId: sql<string>`${billDiscounts.workingOrderId}` })
      .from(billDiscounts)
      .where(inArray(billDiscounts.workingOrderId, bills)),
    tx
      .select({ row: columns, billId: sql<string>`${workingOrderLines.workingOrderId}` })
      .from(workingOrderLines)
      .innerJoin(billDiscounts, eq(billDiscounts.lineId, workingOrderLines.id))
      .where(inArray(workingOrderLines.workingOrderId, bills)),
  );
  const order = new Map<string, number>();
  billIds.forEach((id, at) => {
    if (!order.has(id)) order.set(id, at);
  });
  return rows
    .map(({ row, billId }) => ({ ...row, billId }))
    .sort(
      (a, b) =>
        order.get(a.billId)! - order.get(b.billId)! ||
        a.position - b.position ||
        a.id.localeCompare(b.id),
    );
}

async function amountRow(
  tx: Transaction,
  id: string,
): Promise<{ amount: number; firstGiven: string | null }> {
  const [row] = await tx
    .select({
      action: billDiscounts.action,
      amount: billDiscounts.amount,
      firstGiven: billDiscounts.firstGiven,
    })
    .from(billDiscounts)
    .where(eq(billDiscounts.id, id));
  if (row?.action !== "discount_amount") throw new RangeError(`discount ${id} is not an amount`);
  return { amount: row.amount!, firstGiven: row.firstGiven };
}

/**
 * Moves `cents` of amount row `from` into amount row `to`, or into a new share of `from` when `to`
 * is a new row's columns, naming the percentage `from` was taken of; answers the row it moved
 * into. A `from` left at nothing is deleted, and each row shared from it is then linked to the row
 * `from` was shared from instead.
 */
export async function moveShare(
  tx: Transaction,
  from: string,
  cents: number,
  to: string | NewShare,
): Promise<string> {
  if (to === from) throw new RangeError(`discount ${from} cannot move into itself`);
  const { amount: held, firstGiven } = await amountRow(tx, from);
  if (!Number.isSafeInteger(cents) || cents <= 0 || cents > held) {
    throw new RangeError(`discount ${from} holds ${held}, not ${cents} to move`);
  }
  let into: string;
  if (typeof to === "string") {
    const { amount: has } = await amountRow(tx, to);
    await tx
      .update(billDiscounts)
      .set({ amount: has + cents })
      .where(eq(billDiscounts.id, to));
    into = to;
  } else {
    into = await insertPendingDiscount(tx, {
      ...to,
      action: "discount_amount",
      percentBp: null,
      amount: cents,
      sharedFrom: from,
      firstGiven,
    });
  }
  if (cents === held) await deletePendingDiscounts(tx, [from]);
  else
    await tx
      .update(billDiscounts)
      .set({ amount: held - cents })
      .where(eq(billDiscounts.id, from));
  return into;
}

/** For an update of the rows `values` names, by id: the row's new value, and the rows. `values`
 * binds as one JSON object, so the statement's bound values do not grow with the rows it changes. */
function byRow(values: ReadonlyMap<string, string | number>): { value: SQL; rows: SQL } {
  const json = JSON.stringify(Object.fromEntries(values));
  return {
    value: sql`json_extract(${json}, '$."' || ${billDiscounts.id} || '"')`,
    rows: sql`${billDiscounts.id} in (select key from json_each(${json}))`,
  };
}

/**
 * Gives the amount rows `rows` of one discount, each with what it holds now, a new total of
 * `cents`, more than nothing and no more than they hold together, shared by what each holds, the
 * cents left over one each from the first ({@link byQuantity}); a row whose share is nothing is
 * deleted.
 */
export async function setDiscountTotal(
  tx: Transaction,
  rows: readonly { id: string; amount: number }[],
  cents: number,
): Promise<void> {
  const total = rows.reduce((sum, { amount }) => sum + amount, 0);
  if (!Number.isSafeInteger(cents) || cents <= 0 || cents > total) {
    throw new RangeError(`discount rows holding ${total} cannot hold ${cents}`);
  }
  const shares = byQuantity(
    cents,
    rows.map(({ amount }) => amount),
  );
  const changed = new Map(
    rows.flatMap(({ id, amount }, at) =>
      shares[at] === 0 || shares[at] === amount ? [] : [[id, shares[at]!] as const],
    ),
  );
  if (changed.size > 0) {
    const { value, rows: changing } = byRow(changed);
    const set = await tx
      .update(billDiscounts)
      .set({ amount: value })
      .where(and(changing, eq(billDiscounts.action, "discount_amount")))
      .returning({ id: billDiscounts.id });
    if (set.length !== changed.size) {
      throw new RangeError(`discounts ${[...changed.keys()].join(", ")} are not all amounts`);
    }
  }
  await deletePendingDiscounts(
    tx,
    rows.flatMap(({ id }, at) => (shares[at] === 0 ? [id] : [])),
  );
}

/** Puts set-menu discount `id` on `billId`, on its row `setMenuLineId`, or on no row. */
export async function placeSetMenuDiscount(
  tx: Transaction,
  id: string,
  billId: string,
  setMenuLineId: string | null,
): Promise<void> {
  await tx
    .update(billDiscounts)
    .set({ workingOrderId: billId, setMenuLineId })
    .where(eq(billDiscounts.id, id));
}

/** Puts whole-bill discount `id` on `billId`. */
export async function placeBillDiscount(
  tx: Transaction,
  id: string,
  billId: string,
): Promise<void> {
  await tx.update(billDiscounts).set({ workingOrderId: billId }).where(eq(billDiscounts.id, id));
}

/** Puts discount `id`, held on a line (a dish's, an extra's, or a share of a bill, D8), on line
 * `lineId`. */
export async function placeLineDiscount(
  tx: Transaction,
  id: string,
  lineId: string,
): Promise<void> {
  await tx.update(billDiscounts).set({ lineId }).where(eq(billDiscounts.id, id));
}

/** {@link placeLineDiscount} for each of `moves`, in one statement. */
export async function placeLineDiscounts(
  tx: Transaction,
  moves: readonly { id: string; lineId: string }[],
): Promise<void> {
  if (moves.length === 0) return;
  const { value, rows } = byRow(new Map(moves.map(({ id, lineId }) => [id, lineId])));
  await tx.update(billDiscounts).set({ lineId: value }).where(rows);
}

/** What {@link sharesOverParts} works out a split over: the split lines, their parts and their
 * extras, and, when `amounts` (only an amount is shared by what is left of its parts), the
 * discounts on them other than the `shared` ones. */
async function readSplitLines(
  tx: Transaction,
  partsOf: ReadonlyMap<string, readonly string[]>,
  amounts: boolean,
  shared: ReadonlySet<string>,
): Promise<{ lines: BillDiscountLine[]; decided: PendingBillDiscount[] }> {
  const ids = [...partsOf].flatMap(([from, parts]) => [from, ...parts]);
  const read = await tx
    .select({
      id: workingOrderLines.id,
      lineNo: workingOrderLines.lineNo,
      parentLineId: workingOrderLines.parentLineId,
      quantity: workingOrderLines.quantity,
      priceQuantity: workingOrderLines.priceQuantity,
      unit: workingOrderLines.unitPriceGross,
      unitPrecision: workingOrderLines.unitPrecision,
      lineTotal: workingOrderLines.lineTotal,
    })
    .from(workingOrderLines)
    .where(or(inArray(workingOrderLines.id, ids), inArray(workingOrderLines.parentLineId, ids)));
  const present = new Set(read.map(({ id }) => id));
  const lines: BillDiscountLine[] = read.map((line) => ({
    ...line,
    parentLineId:
      line.parentLineId !== null && present.has(line.parentLineId) ? line.parentLineId : null,
    setMenuLineId: null,
    portion: null,
  }));
  if (!amounts) return { lines, decided: [] };
  const onLines = await tx
    .select()
    .from(billDiscounts)
    .where(inArray(billDiscounts.lineId, [...present]));
  const decided = onLines
    .filter(({ id }) => !shared.has(id))
    .map((row) => asLineDiscount(row, row.lineId!, row.amount));
  return { lines, decided };
}

/**
 * Copies each discount held on a split line to the parts `splits` cut off it (plan A1621 D10): a
 * percentage or Free as it is, an amount shared over the line and its parts in line order, the
 * cents left over one each from the earliest, as `workOutBillDiscounts` shares it, within what each
 * part costs ({@link sharesOverParts}). A part whose share is nothing holds no copy, and nor then
 * does the line. Answers each copy made, `from` the row it copies. With `only`, only those of the
 * split lines' discounts are copied, the others staying where they are.
 */
export async function copyPendingDiscountsToParts(
  tx: Transaction,
  splits: readonly { from: string; to: string }[],
  only?: ReadonlySet<string>,
): Promise<{ id: string; from: string }[]> {
  const partsOf = new Map<string, string[]>();
  for (const { from, to } of splits) {
    const parts = partsOf.get(from);
    if (parts === undefined) partsOf.set(from, [to]);
    else parts.push(to);
  }
  if (partsOf.size === 0) return [];
  const held = (
    await tx
      .select()
      .from(billDiscounts)
      .where(inArray(billDiscounts.lineId, [...partsOf.keys()]))
  ).filter(({ id }) => only?.has(id) ?? true);
  if (held.length === 0) return [];
  const { lines, decided } = await readSplitLines(
    tx,
    partsOf,
    held.some(({ action }) => action === "discount_amount"),
    new Set(held.map(({ id }) => id)),
  );
  const shares = sharesOverParts(lines, partsOf, held, decided);
  const copies: { id: string; from: string }[] = [];
  for (const { id, ...row } of held) {
    for (const { lineId, amount } of shares.get(id)!) {
      if (lineId === row.lineId) {
        if (amount === 0) await deletePendingDiscounts(tx, [id]);
        else if (amount !== row.amount) {
          await tx.update(billDiscounts).set({ amount }).where(eq(billDiscounts.id, id));
        }
      } else if (amount !== 0) {
        copies.push({ id: await insertPendingDiscount(tx, { ...row, lineId, amount }), from: id });
      }
    }
  }
  return copies;
}
