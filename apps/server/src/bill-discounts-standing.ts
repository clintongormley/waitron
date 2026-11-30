import type { PendingDiscount } from "@waitron/adjustments";
import type { Transaction } from "@waitron/db";
import {
  AppError,
  centsToDecimal,
  decimalToCents,
  divideDecimal,
  multiplyDecimal,
  subtractDecimal,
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

const ASKED = "asked";

/** `bill` without the discount `replaces` names and every row given together with it. */
function withoutReplaced(bill: HeldBill, replaces: string | undefined): HeldBill {
  const replaced = replaces === undefined ? undefined : bill.held.get(replaces);
  if (replaced === undefined) return bill;
  const gone = new Set(
    [...bill.held.values()]
      .filter(({ givenTogether }) => givenTogether === replaced.givenTogether)
      .map(({ id }) => id),
  );
  return {
    ...bill,
    held: new Map([...bill.held].filter(([id]) => !gone.has(id))),
    input: { ...bill.input, discounts: bill.input.discounts.filter(({ id }) => !gone.has(id)) },
  };
}

/** The discounts held on `orderId` as they will stand once `ask` is given: the one it replaces
 * gone. An empty bill when it holds none. */
async function heldStanding(
  tx: Transaction,
  orderId: string,
  replaces: string | undefined,
): Promise<HeldBill> {
  const bill = (await gatherHeldBills(tx, [orderId])).get(orderId);
  if (bill !== undefined) return withoutReplaced(bill, replaces);
  return {
    input: {
      lines: (await readBillDiscountLines(tx, [orderId])).get(orderId) ?? [],
      discounts: [],
    },
    held: new Map(),
    names: new Map(),
  };
}

/** What the discounts held on a bill take off, for the comp window's limits (plan A1621 PR 7a). */
export interface HeldTakes {
  /** Every held discount's takings, in cents. */
  all: number;
  /** The takings of those given under `reasonId`, in cents. */
  reason: number;
  /** What they take off `quantity` thousandths of line `lineId`, its share of what they take off
   * the whole line. */
  offLine: (lineId: string, quantity: number) => Decimal;
}

/** {@link HeldTakes} for an ask under `reasonId` on `orderId`, the discount it replaces left out. */
export async function readHeldTakes(
  tx: Transaction,
  orderId: string,
  reasonId: string,
  replaces: string | undefined,
): Promise<HeldTakes> {
  const bill = await heldStanding(tx, orderId, replaces);
  if (bill.input.discounts.length === 0) {
    return { all: 0, reason: 0, offLine: () => centsToDecimal(0) };
  }
  const worked = workOutHeldBill(bill);
  const after = new Map<string, number>();
  for (const { lines } of worked.discounts) {
    for (const { lineId, rows } of lines) {
      after.set(
        lineId,
        rows.reduce((sum, { total }) => sum + total, 0),
      );
    }
  }
  const lines = new Map(bill.input.lines.map((line) => [line.id, line]));
  return {
    all: worked.takes,
    reason: worked.discounts
      .filter(({ id }) => bill.held.get(id)!.reasonId === reasonId)
      .reduce((sum, { takes }) => sum + takes, 0),
    offLine: (lineId, quantity) => {
      const line = lines.get(lineId);
      const left = after.get(lineId);
      if (line === undefined || left === undefined) return centsToDecimal(0);
      const off = centsToDecimal(line.lineTotal - left);
      if (quantity === line.quantity) return off;
      return divideDecimal(
        multiplyDecimal(off, thousandthsToDecimal(quantity)),
        thousandthsToDecimal(line.quantity),
        6,
      );
    },
  };
}

/**
 * The bill's shown total now and once the whole-bill discount `ask` asks is held, as the held
 * discounts' working-out (`workOutHeldBill`) gives both, the discount it replaces gone. An amount
 * the bill could not take whole is refused `adjustment.exceeds_amount`, as giving it is.
 */
export async function wholeBillTotals(
  tx: Transaction,
  ask: AdjustmentAsk,
): Promise<{ before: Decimal; after: Decimal }> {
  const { total: before, discounts } = await storedOrderFigures(tx, ask.orderId);
  const lines = centsToDecimal(decimalToCents(before) + (discounts?.worked.takes ?? 0));
  const bill = await heldStanding(tx, ask.orderId, ask.replacesDiscountId);
  const amount = ask.action === "discount_amount" ? decimalToCents(ask.amount!) : null;
  const position = Math.max(0, ...bill.input.discounts.map(({ position }) => position)) + 1;
  bill.input.discounts.push({
    id: ASKED,
    target: { kind: "bill" },
    action: ask.action as "discount_percent" | "discount_amount",
    percentBp: ask.action === "discount_percent" ? ask.percentBp! : null,
    amount,
    origin: "given",
    position,
  });
  bill.held.set(ASKED, { givenTogether: ASKED, action: ask.action, amount } as PendingDiscount);
  const worked = workOutHeldBill(bill);
  if (worked.discounts.find(({ id }) => id === ASKED)!.holds === "cut_down") {
    throw new AppError("adjustment.exceeds_amount", {
      requested: money(ask.amount!),
      available: money(before),
    });
  }
  return { before, after: subtractDecimal(lines, centsToDecimal(worked.takes)) };
}
