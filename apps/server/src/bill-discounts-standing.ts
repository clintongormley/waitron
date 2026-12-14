import type {
  PendingDiscount,
  PricedRow,
  WorkedBill,
  WorkedBillDiscount,
} from "@waitron/adjustments";
import type { Transaction } from "@waitron/db";
import {
  AppError,
  centsToDecimal,
  compareDecimal,
  decimalToCents,
  thousandthsToDecimal,
  type Decimal,
} from "@waitron/shared";
import type { AdjustmentAsk } from "./adjustments-apply.js";
import { money } from "./bill-allocation.js";
import {
  gatherHeldBills,
  readBillDiscountLines,
  workOutHeldBill,
  type HeldBill,
} from "./bill-discounts-read.js";
import { storedOrderFigures, type StoredOrderFigures } from "./stored-order-lines.js";
import "./errors.js";

/** The id a discount asked for stands under while it is worked out among the held ones. */
export const ASKED = "asked";

/** Where a new discount is worked out among `held`: where the rows it replaces, `gone`, stood
 * (Give a different discount changes that discount, not the order), else after every other. */
export function askedPosition(
  held: readonly { position: number }[],
  gone: readonly { position: number }[],
): number {
  if (gone.length > 0) return Math.min(...gone.map(({ position }) => position));
  return Math.max(0, ...held.map(({ position }) => position)) + 1;
}

/** What a discount the comp window holds is given on: the whole bill, a set-menu row, or a dish or
 * an extra. */
export type AskedTarget =
  { kind: "bill" } | { kind: "set_menu"; lineId: string } | { kind: "line"; lineId: string };

const WHOLE_BILL: AskedTarget = { kind: "bill" };

/**
 * What a discount on `target` replaces among `held`. `named` is the row `replaces` names when a
 * discount on `target` may name it (on a set menu, only one given on that set menu; on a dish, one
 * on that dish or on the whole bill), else the one given on its set menu (one discount per set
 * menu, spec 6.7). `rows` are the one `replaces` names and, on a set menu, every one given on it,
 * each with every row given together with it.
 */
export function replacedBy(
  held: Iterable<PendingDiscount>,
  replaces: string | undefined,
  target: AskedTarget,
): { named: PendingDiscount | undefined; rows: PendingDiscount[] } {
  const all = [...held];
  const onTarget = (row: PendingDiscount) =>
    target.kind === "set_menu" && row.setMenuLineId === target.lineId;
  const mayName = (row: PendingDiscount) =>
    target.kind === "bill" ||
    onTarget(row) ||
    (target.kind === "line" &&
      (row.lineId === target.lineId || (row.lineId === null && row.setMenuId === null)));
  const named = all.find((row) => row.id === replaces && mayName(row)) ?? all.find(onTarget);
  const groups = new Set(
    all
      .filter((row) => row.id === replaces || onTarget(row))
      .map(({ givenTogether }) => givenTogether),
  );
  return { named, rows: all.filter(({ givenTogether }) => groups.has(givenTogether)) };
}

/** `bill` without the discounts {@link replacedBy} names, and the position the new one takes. */
function withoutReplaced(
  bill: HeldBill,
  replaces: string | undefined,
  target: AskedTarget,
): { bill: HeldBill; position: number } {
  const gone = new Set(replacedBy(bill.held.values(), replaces, target).rows.map(({ id }) => id));
  const position = askedPosition(
    bill.input.discounts,
    bill.input.discounts.filter(({ id }) => gone.has(id)),
  );
  return { bill: gone.size === 0 ? bill : withoutRows(bill, gone), position };
}

/** `bill` without the held rows `gone` names. */
export function withoutRows(bill: HeldBill, gone: ReadonlySet<string>): HeldBill {
  return {
    ...bill,
    held: new Map([...bill.held].filter(([id]) => !gone.has(id))),
    input: { ...bill.input, discounts: bill.input.discounts.filter(({ id }) => !gone.has(id)) },
  };
}

/** The discounts held on `orderId`, as `figures` read them where given; an empty bill when it
 * holds none. */
async function heldOn(
  tx: Transaction,
  orderId: string,
  figures?: StoredOrderFigures,
): Promise<HeldBill> {
  const bill =
    figures?.discounts === undefined
      ? (await gatherHeldBills(tx, [orderId])).get(orderId)
      : figures.discounts.bill;
  if (bill !== undefined) return bill;
  return {
    input: {
      lines: (await readBillDiscountLines(tx, [orderId])).get(orderId) ?? [],
      discounts: [],
    },
    held: new Map(),
    names: new Map(),
  };
}

/** `bill` holding the discount `ask` asks on `target`, under the id {@link ASKED}, in place of the
 * ones it replaces. */
export function withAsked(bill: HeldBill, ask: AdjustmentAsk, target: AskedTarget): HeldBill {
  const { bill: standing, position } = withoutReplaced(bill, ask.replacesDiscountId, target);
  const amount = ask.action === "discount_amount" ? decimalToCents(ask.amount!) : null;
  const asked = {
    givenTogether: ASKED,
    action: ask.action,
    amount,
    reasonId: ask.reasonId,
  } as PendingDiscount;
  return {
    ...standing,
    held: new Map([...standing.held, [ASKED, asked]]),
    input: {
      ...standing.input,
      discounts: [
        ...standing.input.discounts,
        {
          id: ASKED,
          target,
          action: ask.action as Exclude<AdjustmentAsk["action"], "cancel">,
          percentBp: ask.action === "discount_percent" ? ask.percentBp! : null,
          amount,
          origin: "given",
          position,
        },
      ],
    },
  };
}

/** What the discounts held on a bill take off, for the comp window's limits (plan A1621 PR 7a). */
export interface HeldTakes {
  /** Every held discount's takings, in cents. */
  all: number;
  /** The takings of those given under `reasonId`, in cents. */
  reason: number;
  /** Whether the bill holds any discount. */
  holdsAny: boolean;
  /** The rows they leave line `lineId` at, each `total` in cents, where they move it; null where
   * none moves it. Throws when they move it and `quantity` thousandths is not the whole of it. */
  rowsLeft: (lineId: string, quantity: number) => { quantity: number; total: number }[] | null;
}

/** What `bill`'s discounts, worked out as `worked`, leave its lines at. */
export function linesLeft(bill: HeldBill, worked: WorkedBill): Pick<HeldTakes, "rowsLeft"> {
  const left = new Map<string, { quantity: number; total: number }[]>();
  for (const { lines } of worked.discounts) {
    for (const { lineId, rows } of lines) left.set(lineId, rows);
  }
  const lines = new Map(bill.input.lines.map((line) => [line.id, line]));
  return {
    rowsLeft: (lineId, quantity) => {
      const rows = left.get(lineId);
      if (rows === undefined) return null;
      if (lines.get(lineId)?.quantity !== quantity) {
        throw new Error(`asked for part of line ${lineId}, which a held discount moves`);
      }
      return rows.map((row) => ({ quantity: row.quantity, total: row.total }));
    },
  };
}

/** {@link HeldTakes} for an ask under `reasonId` on `orderId`, the discount it replaces left out. */
export async function readHeldTakes(
  tx: Transaction,
  orderId: string,
  reasonId: string,
  replaces: string | undefined,
  figures?: StoredOrderFigures,
): Promise<HeldTakes> {
  const held = await heldOn(tx, orderId, figures);
  const { bill } = withoutReplaced(held, replaces, WHOLE_BILL);
  if (bill.input.discounts.length === 0) {
    return {
      all: 0,
      reason: 0,
      holdsAny: false,
      rowsLeft: () => null,
    };
  }
  // `withoutReplaced` answers the bill it was given when it takes nothing out of it.
  const worked =
    bill === held && figures?.discounts !== undefined
      ? figures.discounts.worked
      : workOutHeldBill(bill);
  return {
    all: worked.takes,
    reason: worked.discounts
      .filter(({ id }) => bill.held.get(id)!.reasonId === reasonId)
      .reduce((sum, { takes }) => sum + takes, 0),
    holdsAny: true,
    ...linesLeft(bill, worked),
  };
}

/** A line a held discount moves in the working-out: what it takes off the line, and the
 * rows it leaves the line at. */
export interface AskedLine {
  lineId: string;
  reduction: Decimal;
  rows: PricedRow[];
}

/**
 * A discount on the whole bill, a set menu or a dish as the held discounts' working-out
 * (`workOutHeldBill`) gives it. Its {@link HeldTakes} figures are the other held discounts', worked
 * out with it among them; its `rowsLeft` counts it too.
 */
export interface AskedDiscount extends HeldTakes {
  /** The bill's shown total now. */
  now: Decimal;
  /** What it is given on, the discounts it replaces gone: on the whole bill, the shown total; on a
   * set menu, what the set menu and the dishes it covers cost once the discounts before it. */
  standing: Decimal;
  /** Whether it takes all of what it is given on: on the whole bill, leaves the bill at nothing. */
  takesAll: boolean;
  /** The shown total once it is held. */
  after: Decimal;
  /** What it takes itself, where it stands. */
  takes: Decimal;
  /** Whether the bill could not take an amount whole. */
  cutDown: boolean;
  lines: AskedLine[];
}

/** The lines `mine`, one of `worked`'s discounts, moves, each with what it takes off the line as
 * the discounts worked out before it left the line. */
export function linesMovedBy(
  bill: HeldBill,
  worked: WorkedBill,
  mine: WorkedBillDiscount,
): AskedLine[] {
  const left = new Map(bill.input.lines.map((line) => [line.id, line.lineTotal]));
  for (const discount of worked.discounts) {
    if (discount === mine) break;
    for (const { lineId, rows } of discount.lines) {
      left.set(
        lineId,
        rows.reduce((sum, { total }) => sum + total, 0),
      );
    }
  }
  return mine.lines.map(({ lineId, rows }) => ({
    lineId,
    reduction: centsToDecimal(left.get(lineId)! - rows.reduce((sum, { total }) => sum + total, 0)),
    rows: rows.map(({ quantity, unit }) => ({
      quantity: thousandthsToDecimal(quantity),
      unitGross: centsToDecimal(unit),
    })),
  }));
}

/** {@link AskedDiscount} for the discount `ask` asks on `target`, worked out where it would stand,
 * the discounts it replaces gone. */
export async function workOutAsked(
  tx: Transaction,
  ask: AdjustmentAsk,
  target: AskedTarget,
  figures?: StoredOrderFigures,
): Promise<AskedDiscount> {
  const read = figures ?? (await storedOrderFigures(tx, ask.orderId));
  const { total: now, discounts } = read;
  const lines = decimalToCents(now) + (discounts?.worked.takes ?? 0);
  const held = await heldOn(tx, ask.orderId, read);
  const bill = withAsked(held, ask, target);
  // Where the ask replaces nothing, the others are the bill as held, which `figures` worked out;
  // `replacedBy` can drop a set menu's discount the ask did not name, so count what went.
  const tookNothing = bill.input.discounts.length === held.input.discounts.length + 1;
  const others = figures !== undefined && tookNothing ? (discounts?.worked.takes ?? 0) : undefined;
  return heldAsAsked(bill, ASKED, lines, now, others);
}

/** What the set-menu discount `id`, which `bill` holds, is given on: what Free in its place takes. */
function setMenuStanding(bill: HeldBill, id: string): number {
  const free = {
    ...bill,
    input: {
      ...bill.input,
      discounts: bill.input.discounts.map((discount) =>
        discount.id === id
          ? { ...discount, action: "comp" as const, percentBp: null, amount: null }
          : discount,
      ),
    },
  };
  return workOutHeldBill(free).discounts.find((discount) => discount.id === id)!.takes;
}

/** What the discounts `bill` holds other than `id` take off it, in cents. */
function othersTake(bill: HeldBill, id: string): number {
  const others = withoutRows(bill, new Set([id]));
  return others.input.discounts.length === 0 ? 0 : workOutHeldBill(others).takes;
}

/** {@link AskedDiscount} for `id`, a discount on the whole bill or a set menu that `bill` holds,
 * where it stands among the others: `lines` is what the bill's lines come to before any held
 * discount, in cents, and `now` its shown total. */
export function heldAsAsked(
  bill: HeldBill,
  id: string,
  lines: number,
  now: Decimal,
  /** What the others take, where the caller has already worked them out. */
  others?: number,
): AskedDiscount {
  const worked = workOutHeldBill(bill);
  const mine = worked.discounts.find((discount) => discount.id === id)!;
  const { reasonId } = bill.held.get(id)!;
  const onSetMenu =
    bill.input.discounts.find((discount) => discount.id === id)!.target.kind === "set_menu";
  const standing = onSetMenu ? setMenuStanding(bill, id) : lines - (others ?? othersTake(bill, id));
  return {
    now,
    standing: centsToDecimal(standing),
    takesAll: onSetMenu ? mine.takes === standing : worked.takes === lines,
    after: centsToDecimal(lines - worked.takes),
    takes: centsToDecimal(mine.takes),
    cutDown: mine.holds === "cut_down",
    all: worked.takes - mine.takes,
    reason: worked.discounts
      .filter((other) => other.id !== id && bill.held.get(other.id)!.reasonId === reasonId)
      .reduce((sum, { takes }) => sum + takes, 0),
    holdsAny: true,
    ...linesLeft(bill, worked),
    lines: linesMovedBy(bill, worked, mine),
  };
}

/** Refuses `adjustment.exceeds_amount`, naming `standing` as available, an amount above what it
 * is given on (spec 6.3) or one the bill could not take whole with it held. The preview and the
 * save both judge an amount here, so they refuse alike. */
export function refuseExceedingAmount(asked: AskedDiscount, ask: AdjustmentAsk): void {
  if (ask.action !== "discount_amount") return;
  if (!asked.cutDown && compareDecimal(ask.amount!, asked.standing) <= 0) return;
  throw new AppError("adjustment.exceeds_amount", {
    requested: money(ask.amount!),
    available: money(asked.standing),
  });
}
