import { hasBookingPayment } from "./bill-payment-method.js";
import { eq } from "drizzle-orm";
import { refundsOfPayments } from "./closed-bill-money.js";
import { readKeeps } from "./kept-tip-shares.js";
import {
  adjustmentLines,
  coveredBySetMenu,
  deletePendingDiscounts,
  lineGross,
  recordAdjustment,
  recordDiscountTakenOff,
  type BillDiscountRow,
  type PendingBillDiscount,
  type PendingDiscount,
  type WorkedBill,
  type WorkedBillDiscount,
} from "@waitron/adjustments";
import {
  billPayments,
  insertInChunks,
  recordActivity,
  type AdjustmentSplit,
  type Transaction,
} from "@waitron/db";
import { staffPresentationName } from "@waitron/menu";
import {
  AppError,
  centsToDecimal,
  decimalToCents,
  sumDecimals,
  thousandthsToDecimal,
  type ErrorParams,
} from "@waitron/shared";
import { listValue, readRows, stageOf, type Row } from "./adjustment-rows.js";
import { reprice, type Change, type Repriced } from "./adjustment-reprice.js";
import { isWholeBillPercent } from "./bill-discounts-moves.js";
import {
  givenTogether,
  readHeldBillDiscounts,
  type BillDiscounts,
  type HeldBill,
} from "./bill-discounts-read.js";
import type { TradingContext } from "./trading-context.js";
import { readPortionBindings } from "./order-portions.js";
import { withPlacedOrderOpenForDiscounts } from "./sent-order-open.js";
import { readLockedLines } from "./stored-order-lines.js";
import { bumpRevision } from "./working-order-edit-state.js";
import "./errors.js";

type NotHolding = ErrorParams["adjustment.no_longer_applies"]["discounts"][number];

/** A discount given as one till row that does not hold, as the refusal names it, the held row
 * of its first row and what its rows take together. */
interface Standing {
  entry: NotHolding;
  held: PendingDiscount;
  takes: number;
}

/** The discount given as `rows`, a till row's rows on `bill`, as a refusal names it: by the id of
 * its first row, with what they give together. */
function named(bill: HeldBill, rows: readonly PendingDiscount[]): Omit<NotHolding, "why"> {
  const row = rows[0]!;
  const line = bill.input.lines.find(({ id: lineId }) => lineId === row.lineId);
  const on: NotHolding["on"] =
    line !== undefined
      ? {
          kind: line.parentLineId === null ? "dish" : "extra",
          targetName: staffPresentationName(bill.names.get(line.id)!),
        }
      : row.setMenuName !== null
        ? { kind: "set_menu", targetName: row.setMenuName }
        : { kind: "bill", targetName: null };
  const given = rows.reduce((sum, one) => sum + (one.amount ?? 0), 0);
  return {
    discountId: row.id,
    on,
    action: row.action,
    percentBp: row.percentBp,
    amount: row.amount === null ? null : centsToDecimal(given),
  };
}

/** Held row `id` of `bill`, `worked` its worked-out discounts, as a refusal and the bill's list
 * name the till row it is part of, or undefined when the bill holds no such row. */
export function namedAsHeld(
  bill: HeldBill | undefined,
  worked: WorkedBill,
  id: string,
): Omit<NotHolding, "why"> | undefined {
  if (bill?.held.has(id) !== true) return undefined;
  const group = givenTogether(bill, worked.discounts).find((rows) =>
    rows.some((row) => row.id === id),
  )!;
  return named(
    bill,
    group.map((row) => bill.held.get(row.id)!),
  );
}

/**
 * Each discount of `worked` that does not hold: one for each till row, its rows sharing
 * `given_together`, under the id of its first row, by which Remove takes them all (plan D22), with
 * their amounts together.
 */
function notHolding(bill: HeldBill, worked: readonly WorkedBillDiscount[]): Standing[] {
  return givenTogether(bill, worked).flatMap((group): Standing[] => {
    const why = group
      .map(({ holds }) => holds)
      .find((holds): holds is NotHolding["why"] => holds !== "yes");
    if (why === undefined) return [];
    const rows = group.map(({ id }) => bill.held.get(id)!);
    return [
      {
        entry: { ...named(bill, rows), why },
        held: rows[0]!,
        takes: group.reduce((sum, { takes }) => sum + takes, 0),
      },
    ];
  });
}

function refuseStanding(billId: string, standing: readonly Standing[]): void {
  if (standing.length > 0) {
    throw new AppError("adjustment.no_longer_applies", {
      workingOrderId: billId,
      discounts: standing.map(({ entry }) => entry),
    });
  }
}

/**
 * Refuses `adjustment.no_longer_applies` when any discount held on `billId` would be written
 * other than as given (spec 6.6), naming each; writes nothing. `discounts` are the bill's when
 * read earlier in this transaction, with nothing since writing its lines or held discounts.
 */
export async function refuseDiscountsNotHolding(
  tx: Transaction,
  billId: string,
  discounts?: BillDiscounts,
): Promise<void> {
  const { bill, worked } = discounts ?? (await readHeldBillDiscounts(tx, billId));
  if (bill !== undefined) refuseStanding(billId, notHolding(bill, worked.discounts));
}

/** {@link refuseDiscountsNotHolding} for the discounts held on `billId` that are cut down only,
 * naming just those. */
export async function refuseDiscountsCutDown(tx: Transaction, billId: string): Promise<void> {
  const { bill, worked } = await readHeldBillDiscounts(tx, billId);
  if (bill === undefined) return;
  const cut = notHolding(bill, worked.discounts).filter(({ entry }) => entry.why === "cut_down");
  refuseStanding(billId, cut);
}

/** The bill's rows as crystallising leaves them, each under the id the working-out gives its
 * part: a line's own id for the line, or the id of a part split off it. */
interface Parts {
  rowOf: Map<string, Row>;
  partsOf: Map<string, string[]>;
}

/** The rows `discount` covers as its working-out spreads it, every part of each: a dish with its
 * extras (a share of a whole-bill discount, its dish alone), a set menu's row with the dishes it
 * covers that are charged, or every row. */
function coveredRows(discount: PendingBillDiscount, parts: Parts): Row[] {
  const { target } = discount;
  const rows = [...parts.rowOf.values()];
  if (target.kind === "bill") return rows;
  const lineId = target.lineId!;
  const own = parts.partsOf.get(lineId)!.map((id) => parts.rowOf.get(id)!);
  if (target.kind === "set_menu") return [...own, ...coveredBySetMenu(lineId, rows)];
  const extras =
    discount.origin === "given" ? rows.filter((row) => row.parentLineId === lineId) : [];
  return [...own, ...extras];
}

/** A change to one part, with the part `worked` split off it. */
interface PartChange {
  lineId: string;
  change: Change;
  priced: BillDiscountRow;
  split: BillDiscountRow | null;
}

/** What `worked` changes of each part: its new price and quantity, and the part split off it,
 * each split part paired with the part whose quantity fell by as much. */
function partChanges(worked: WorkedBillDiscount, parts: Parts): PartChange[] {
  return worked.lines.flatMap(({ lineId, rows: after }) => {
    const known = parts.partsOf.get(lineId)!;
    const afterOf = new Map(after.map((row) => [row.id, row]));
    if (known.some((id) => !afterOf.has(id))) throw new Error(`line ${lineId} lost a part`);
    const fell = new Map(
      known.map((id) => [id, parts.rowOf.get(id)!.quantity - afterOf.get(id)!.quantity]),
    );
    const splitOf = new Map<string, BillDiscountRow>();
    for (const split of after
      .filter(({ id }) => !known.includes(id))
      .sort((a, b) => a.lineNo - b.lineNo)) {
      const from = known.find((id) => !splitOf.has(id) && fell.get(id) === split.quantity);
      if (from === undefined) throw new Error(`part ${split.id} was split off no part of its line`);
      splitOf.set(from, split);
    }
    return known.flatMap((id): PartChange[] => {
      const row = parts.rowOf.get(id)!;
      const priced = afterOf.get(id)!;
      const split = splitOf.get(id) ?? null;
      if (split === null && fell.get(id) !== 0)
        throw new Error(`part ${id} lost what no part took`);
      if (split === null && priced.unit === row.unit) return [];
      return [
        {
          lineId,
          change: {
            row,
            carved: false,
            rows: [priced, ...(split === null ? [] : [split])].map(({ quantity, unit }) => ({
              quantity: thousandthsToDecimal(quantity),
              unitGross: centsToDecimal(unit),
            })),
            reduction: centsToDecimal(row.lineTotal - priced.total - (split?.total ?? 0)),
          },
          priced,
          split,
        },
      ];
    });
  });
}

/** What one discount's writing left to record: the parts it covered as it found them, the rows it
 * split off, what it took off each line, and what the lines' own totals fell by in cents. */
interface Written {
  covered: Row[];
  splits: AdjustmentSplit[];
  lines: LineTaken[];
  fell: number;
}

/** The ids of each group of bound portions among `covered` that the bill files as one line, in
 * portion order. */
async function boundGroups(tx: Transaction, billId: string, covered: Row[]): Promise<string[][]> {
  const bindings = await readPortionBindings(
    tx,
    covered.map(({ id }) => id),
  );
  if (bindings.size === 0) return [];
  return (await readLockedLines(tx, billId))
    .map(({ identity }) => identity.lineIds ?? [identity.id])
    .filter((ids) => ids.length > 1 && ids.every((id) => bindings.has(id)))
    .map((ids) => [...ids].sort((a, b) => bindings.get(a)!.ordinal - bindings.get(b)!.ordinal));
}

/** For each group of `bound` portions a whole-bill discount left at two prices, the split one
 * grouped line would record (plan D33): from its first portion to its first at the lower price. */
function twoPriceSplits(bound: string[][], parts: Parts): AdjustmentSplit[] {
  return bound.flatMap((ids) => {
    const units = ids.map((id) => parts.rowOf.get(id)!.unit);
    const lower = Math.min(...units);
    return units[0] === lower ? [] : [{ from: ids[0]!, to: ids[units.indexOf(lower)]! }];
  });
}

/** Writes `worked`'s figures into the parts it moved, leaving `parts` as the bill now stands. */
async function writeWorked(
  tx: Transaction,
  cfg: TradingContext,
  billId: string,
  parts: Parts,
  discount: PendingBillDiscount,
  worked: WorkedBillDiscount,
): Promise<Written> {
  const covered = coveredRows(discount, parts).map((row) => ({ ...row }));
  const bound = discount.target.kind === "bill" ? await boundGroups(tx, billId, covered) : [];
  const changed = partChanges(worked, parts);
  // Split parts numbered in the order the working-out numbered them.
  changed.sort((a, b) => (a.split?.lineNo ?? 0) - (b.split?.lineNo ?? 0));
  const { splits, taken, lineNoOf }: Pick<Repriced, "splits" | "taken" | "lineNoOf"> =
    changed.length === 0
      ? { splits: [], taken: [], lineNoOf: new Map<string, number>() }
      : await reprice(
          tx,
          cfg,
          billId,
          changed.map(({ change }) => change),
        );
  const splitOf = new Map(splits.map(({ from, to }) => [from, to]));
  for (const { lineId, priced, split } of changed) {
    const row = parts.rowOf.get(priced.id)!;
    row.list ??= row.unit;
    if (split !== null) {
      const id = splitOf.get(row.id)!;
      parts.rowOf.set(split.id, {
        ...row,
        id,
        lineNo: lineNoOf.get(id)!,
        quantity: split.quantity,
        unit: split.unit,
        lineTotal: split.total,
      });
      parts.partsOf.get(lineId)!.push(split.id);
    }
    Object.assign(row, { quantity: priced.quantity, unit: priced.unit, lineTotal: priced.total });
  }
  splits.push(...twoPriceSplits(bound, parts));
  const own = taken.map((one) => ({ ...one, reduction: decimalToCents(one.reduction) }));
  const lines = fitted(own, worked.takes, () => ({
    lineId: changed[0]!.change.row.id,
    quantity: changed[0]!.priced.quantity,
  }));
  return { covered, splits, lines, fell: own.reduce((sum, { reduction }) => sum + reduction, 0) };
}

/** One discount given as one row of the till (`given_together`), though a split left it on
 * several lines: the held row of its first part, the first of its lines in line order and that
 * line's dish, the quantity of every part's line, what writing each part left to record, and the
 * splits the give made of the till row it was given on. */
interface Given {
  held: PendingDiscount;
  line: Row | null;
  dish: Row | null;
  quantity: number;
  written: Written[];
  splits: AdjustmentSplit[];
}

/** An extra's product, list, name and variant, which a split leaves the same on both its parts. */
const extraKey = (row: Row) =>
  JSON.stringify([row.productId, row.extraListId, row.name, row.variantName]);

/** The splits a dish's discount given on part of a line made when it was given, from that line,
 * still on this bill (`lineOf`), to `given`'s, the dish's and then each of its extras', paired by
 * {@link extraKey} in line order; none on any other discount. Recorded as a discount written when
 * given recorded them; the dish's marks its parts as one dish on a full invoice. */
function splitsGiven(given: Given, lineOf: ReadonlyMap<string, Row>): AdjustmentSplit[] {
  const from = given.held.carvedFrom;
  if (from === null || given.line === null || !lineOf.has(from)) return [];
  const to = given.line.id;
  const extrasOf = (dishId: string) =>
    [...lineOf.values()].filter(({ parentLineId }) => parentLineId === dishId);
  const left = extrasOf(from);
  const extras = extrasOf(to).flatMap((extra): AdjustmentSplit[] => {
    const at = left.findIndex((one) => extraKey(one) === extraKey(extra));
    return at === -1 ? [] : [{ from: left.splice(at, 1)[0]!.id, to: extra.id }];
  });
  return [{ from, to }, ...extras];
}

/**
 * Records `given` once over every line and part its parts covered (plan D5). On a bill whose
 * filed rows round apart from its lines, what the discount takes off the invoice differs from what
 * the lines' own totals fell by, so the record's after amount is what the lines it covered cost
 * now, never below nothing, and its before amount that plus what it took off.
 */
async function recordGiven(tx: Transaction, billId: string, given: Given): Promise<void> {
  const { held, line, dish, quantity } = given;
  const covered = given.written.flatMap((one) => one.covered);
  const after =
    decimalToCents(sumDecimals(covered.map((row) => lineGross(row, row.quantity)))) -
    given.written.reduce((sum, { fell }) => sum + fell, 0);
  const lines = given.written.flatMap((one) => one.lines);
  const takes = lines.reduce((sum, { reduction }) => sum + reduction, 0);
  const id = await recordAdjustment(tx, {
    workingOrderId: billId,
    line:
      line === null
        ? null
        : {
            id: line.id,
            name: staffPresentationName(line),
            quantity: thousandthsToDecimal(quantity),
            listUnitPriceGross: centsToDecimal(line.list ?? line.unit),
            creditedTo: line.creditedTo,
            // Only a bill's share on a line, or a set menu's row, has no stage of its own.
            stage: held.givenStage ?? stageOf(dish!),
          },
    splits: [...given.written.flatMap(({ splits }) => splits), ...given.splits],
    quantity: line === null ? null : thousandthsToDecimal(quantity),
    reason: { id: held.reasonId, name: held.reasonName, policy: held.policySnapshot },
    action: held.action,
    percentBp: held.percentBp,
    beforeAmount: centsToDecimal(after + takes),
    afterAmount: centsToDecimal(after),
    reduction: centsToDecimal(takes),
    nominalValue: sumDecimals(covered.map((row) => listValue(row, row.quantity))),
    requestedBy: held.requestedBy,
    approvedBy: held.approvedBy,
    note: held.note,
    reappliesAdjustmentId: held.reappliesAdjustmentId,
    firstGiven: held.firstGiven ?? (isWholeBillPercent(held) ? held.id : null),
    sharedFrom:
      held.origin === "bill_share"
        ? { billName: held.sharedFromBillName!, percentBp: held.sharedFromPercentBp }
        : null,
  });
  if (lines.length > 0) {
    await insertInChunks(
      tx,
      adjustmentLines,
      lines.map((one) => ({ adjustmentId: id, ...one })),
    );
  }
}

type LineTaken = { lineId: string; reduction: number; quantity: number };

/**
 * `taken`, each line's own fall in cents, made to sum to `takes`, what the filed rows lose: the
 * cents a filed row's rounding adds go to the first line, or to `first`, the first part the
 * discount moved, when no line's own total fell; the cents it saves come off the lines in order,
 * none below nothing.
 */
function fitted(
  taken: readonly LineTaken[],
  takes: number,
  first: () => Omit<LineTaken, "reduction">,
): LineTaken[] {
  const lines = taken.map((one) => ({ ...one }));
  let left = takes - lines.reduce((sum, { reduction }) => sum + reduction, 0);
  if (left > 0) {
    if (lines.length === 0) lines.push({ ...first(), reduction: 0 });
    lines[0]!.reduction += left;
  }
  for (const one of lines) {
    if (left >= 0) break;
    const off = Math.min(one.reduction, -left);
    one.reduction -= off;
    left += off;
  }
  return lines.filter(({ reduction }) => reduction !== 0);
}

// A refund or tip from a previous close cannot excuse a new discount.
async function returnedOrKept(tx: Transaction, billId: string, since: string): Promise<boolean> {
  const payments = await tx
    .select({ id: billPayments.id, method: billPayments.method, state: billPayments.state })
    .from(billPayments)
    .where(eq(billPayments.workingOrderId, billId));
  if (hasBookingPayment(payments)) return false;
  const tips = await readKeeps(tx, [billId]);
  if (tips.some(({ keptAt }) => keptAt >= since)) return true;
  const refunds = await refundsOfPayments(
    tx,
    payments.map(({ id }) => id),
  );
  return refunds.some(
    ({ state, completedAt }) =>
      state === "completed" && completedAt !== null && completedAt >= since,
  );
}

/**
 * Close must record the discount as it stands once money has gone back or become a tip.
 * Removing the discount first could leave the guest owing money again.
 */
export async function crystalliseBillDiscounts(
  tx: Transaction,
  cfg: TradingContext,
  billId: string,
  options: { asked: boolean; discounts?: BillDiscounts; closing?: { reopenedAt?: string } },
): Promise<void> {
  const { bill, worked } = options.discounts ?? (await readHeldBillDiscounts(tx, billId));
  if (bill === undefined) return;
  const { input } = bill;
  const standing = notHolding(bill, worked.discounts);
  if (
    options.asked &&
    standing.length > 0 &&
    (!options.closing ||
      !(await returnedOrKept(
        tx,
        billId,
        standing.reduce(
          (latest, { held }) => (held.givenAt > latest ? held.givenAt : latest),
          options.closing.reopenedAt ?? "",
        ),
      )))
  )
    refuseStanding(billId, standing);
  await withPlacedOrderOpenForDiscounts(tx, billId, async () => {
    const discountOf = new Map(input.discounts.map((discount) => [discount.id, discount]));
    // Before any price changes, so a split made while writing copies no pending row to its part.
    await deletePendingDiscounts(tx, [...discountOf.keys()]);
    const rows = await readRows(tx, billId);
    const lineOf = new Map(rows.map((row) => [row.id, row]));
    const record = async (given: Given) =>
      recordGiven(tx, billId, { ...given, splits: splitsGiven(given, lineOf) });
    const parts: Parts = {
      rowOf: new Map(rows.map((row) => [row.id, { ...row }])),
      partsOf: new Map(rows.map(({ id }) => [id, [id]])),
    };
    // Recorded before the next discount writes, so a split it makes carries the record's lines.
    let open: Given | null = null;
    for (const one of worked.discounts) {
      const discount = discountOf.get(one.id)!;
      const held = bill.held.get(one.id)!;
      if (one.holds !== "set_menu_gone") {
        const line = discount.target.kind === "bill" ? null : lineOf.get(discount.target.lineId!)!;
        if (open !== null && open.held.givenTogether !== held.givenTogether) {
          await record(open);
          open = null;
        }
        const written = await writeWorked(tx, cfg, billId, parts, discount, one);
        const dish = line?.parentLineId == null ? line : lineOf.get(line.parentLineId)!;
        if (open === null) {
          open = { held, line, dish, quantity: 0, written: [], splits: [] };
        } else if (line !== null && open.line !== null && line.lineNo < open.line.lineNo) {
          // Rows held together at one moment have ids in no order; the record names the first line.
          Object.assign(open, { line, dish });
        }
        open.written.push(written);
        open.quantity += line?.quantity ?? 0;
      } else await recordDiscountTakenOff(tx, billId, held, held.requestedBy, held.approvedBy);
    }
    if (open !== null) await record(open);
    for (const { entry, held, takes } of standing) {
      await recordActivity(tx, {
        kind: "discount.written_as_it_stood",
        subjectId: billId,
        personId: held.requestedBy,
        data: {
          ...entry,
          takes: centsToDecimal(takes),
          reasonId: held.reasonId,
          reasonName: held.reasonName,
          requestedBy: held.requestedBy,
          approvedBy: held.approvedBy,
        },
      });
    }
    await bumpRevision(tx, [billId]);
  });
}
