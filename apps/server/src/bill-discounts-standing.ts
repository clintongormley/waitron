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
import { storedOrderFigures } from "./stored-order-lines.js";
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

/** `bill` without the discount `replaces` names and every row given together with it, and the
 * position the new discount takes. */
function withoutReplaced(
  bill: HeldBill,
  replaces: string | undefined,
): { bill: HeldBill; position: number } {
  const replaced = replaces === undefined ? undefined : bill.held.get(replaces);
  const gone = new Set(
    replaced === undefined
      ? []
      : [...bill.held.values()]
          .filter(({ givenTogether }) => givenTogether === replaced.givenTogether)
          .map(({ id }) => id),
  );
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

/** The discounts held on `orderId`; an empty bill when it holds none. */
async function heldOn(tx: Transaction, orderId: string): Promise<HeldBill> {
  const bill = (await gatherHeldBills(tx, [orderId])).get(orderId);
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

/** `bill` holding the whole-bill discount `ask` asks, under the id {@link ASKED}, in place of the
 * one it replaces. */
export function withAsked(bill: HeldBill, ask: AdjustmentAsk): HeldBill {
  const { bill: standing, position } = withoutReplaced(bill, ask.replacesDiscountId);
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
          target: { kind: "bill" },
          action: ask.action as "discount_percent" | "discount_amount",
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
function linesLeft(bill: HeldBill, worked: WorkedBill): Pick<HeldTakes, "rowsLeft"> {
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
): Promise<HeldTakes> {
  const { bill } = withoutReplaced(await heldOn(tx, orderId), replaces);
  if (bill.input.discounts.length === 0) {
    return {
      all: 0,
      reason: 0,
      holdsAny: false,
      rowsLeft: () => null,
    };
  }
  const worked = workOutHeldBill(bill);
  return {
    all: worked.takes,
    reason: worked.discounts
      .filter(({ id }) => bill.held.get(id)!.reasonId === reasonId)
      .reduce((sum, { takes }) => sum + takes, 0),
    holdsAny: true,
    ...linesLeft(bill, worked),
  };
}

/** A line a whole-bill discount moves in the working-out: what it takes off the line, and the
 * rows it leaves the line at. */
export interface AskedLine {
  lineId: string;
  reduction: Decimal;
  rows: PricedRow[];
}

/**
 * A whole-bill discount as the held discounts' working-out (`workOutHeldBill`) gives it. Its
 * {@link HeldTakes} figures are the other held discounts', worked out with it among them; its
 * `rowsLeft` counts it too.
 */
export interface AskedDiscount extends HeldTakes {
  /** The bill's shown total now. */
  now: Decimal;
  /** The shown total without the discount it replaces: the bill the discount is given on. */
  standing: Decimal;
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
function linesMovedBy(bill: HeldBill, worked: WorkedBill, mine: WorkedBillDiscount): AskedLine[] {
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

/** {@link AskedDiscount} for the whole-bill discount `ask` asks, worked out where it would stand,
 * the discount it replaces gone. */
export async function workOutAsked(tx: Transaction, ask: AdjustmentAsk): Promise<AskedDiscount> {
  const { total: now, discounts } = await storedOrderFigures(tx, ask.orderId);
  const lines = decimalToCents(now) + (discounts?.worked.takes ?? 0);
  const bill = withAsked(await heldOn(tx, ask.orderId), ask);
  return heldAsAsked(bill, ASKED, lines, now);
}

/** {@link AskedDiscount} for `id`, a whole-bill discount `bill` holds, where it stands among the
 * others: `lines` is what the bill's lines come to before any held discount, in cents, and `now`
 * its shown total. */
export function heldAsAsked(
  bill: HeldBill,
  id: string,
  lines: number,
  now: Decimal,
): AskedDiscount {
  const others = withoutRows(bill, new Set([id]));
  const standing = others.input.discounts.length === 0 ? 0 : workOutHeldBill(others).takes;
  const worked = workOutHeldBill(bill);
  const mine = worked.discounts.find((discount) => discount.id === id)!;
  const { reasonId } = bill.held.get(id)!;
  return {
    now,
    standing: centsToDecimal(lines - standing),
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

/** Refuses `adjustment.exceeds_amount`, naming `standing` as available, an amount above the bill
 * it is given on (spec 6.3) or one the bill could not take whole with it held. The preview and
 * the save both judge an amount here, so they refuse alike. */
export function refuseExceedingAmount(asked: AskedDiscount, ask: AdjustmentAsk): void {
  if (ask.action !== "discount_amount") return;
  if (!asked.cutDown && compareDecimal(ask.amount!, asked.standing) <= 0) return;
  throw new AppError("adjustment.exceeds_amount", {
    requested: money(ask.amount!),
    available: money(asked.standing),
  });
}
