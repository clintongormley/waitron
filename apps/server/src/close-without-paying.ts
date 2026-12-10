import type { Transaction } from "@waitron/db";
import {
  AppError,
  cancelRefundShare,
  centsToDecimal,
  decimal,
  decimalToCents,
  decimalToThousandths,
  thousandthsToDecimal,
  type Decimal,
  type SaleId,
} from "@waitron/shared";
import {
  filedSharesOf,
  isFree,
  isLastPaidDish,
  pairFiling,
  readBillFiling,
  shareHoldersIn,
} from "./cancellation-refund-value.js";
import { correctionTargetLines } from "./cancelled-lines.js";
import { unservedDishes, type UnservedBillDish } from "./meal-end.js";
import { handedOver, servedOrCharged } from "./served-dishes.js";
import "./errors.js";

/** An unserved dish coming off a bill with a receipt. */
export interface DishComingOff extends UnservedBillDish {
  /** What the bill falls by for it, its extras included: a set menu's price is on the menu's first
   * dish. The dishes' amounts sum to the correction's `gross`. */
  amount: Decimal;
  /** It comes off service only: its set menu had a dish served, so the menu stays whole. */
  chargeKept: boolean;
}

export interface ComingOffReceipt {
  /** In line order. */
  dishes: DishComingOff[];
  /** What to file against the receipt, as `previewCorrectionAmounts` takes it: cents by line of the
   * invoice a correction is filed against. Null when nothing is to be filed. */
  correction: { gross: Decimal; lineAmounts: Record<string, number> } | null;
}

/** What closing the bill without payment takes off its receipt `saleId`, the sale the bill issued. */
export async function comingOffReceipt(
  tx: Transaction,
  billId: string,
  saleId: SaleId,
): Promise<ComingOffReceipt> {
  const unserved = (await handedOver(tx, billId)) ? [] : await unservedDishes(tx, billId);
  if (unserved.length === 0) return { dishes: [], correction: null };
  const read = await readBillFiling(tx, billId, saleId);
  // A payment on account taken off has no line on the bill, so it would stop the rest pairing.
  const filing = { ...read, filed: read.filed.filter((row) => row.advanceRole !== "deduction") };
  const pairs = pairFiling(filing);
  const lines = new Map(filing.stored.map((line) => [line.id, line]));
  const menuOf = (lineId: string) => {
    const line = lines.get(lineId)!;
    return (line.parentLineId === null ? line : lines.get(line.parentLineId)!).setMenuLineId;
  };
  const staying = new Set((await servedOrCharged(tx, billId)).map(({ lineId }) => menuOf(lineId)));

  const dishes = unserved.map((dish) => {
    const menuId = menuOf(dish.lineId);
    return { ...dish, menuId, amount: 0, chargeKept: menuId !== null && staying.has(menuId) };
  });
  const leaving = dishes.filter((dish) => !dish.chargeKept);
  const off = new Map(
    leaving.map((dish) => [dish.lineId, decimalToThousandths(decimal(dish.quantity))]),
  );
  for (const { menuId } of leaving)
    if (menuId !== null) off.set(menuId, lines.get(menuId)!.quantity);
  const { paid } = await shareHoldersIn(tx, filing);
  // A dish cancelled earlier with its charge kept is still charged, so it is not counted as gone.
  const everything = isLastPaidDish(
    paid.map(({ line }) => ({ line, cancelled: 0 })),
    off,
  );
  const charged = (lineId: string) => everything || !isFree(lines.get(lineId)!);

  const taken = new Map<string, number>();
  const take = (dish: { amount: number }, rowId: string, cents: number) => {
    taken.set(rowId, (taken.get(rowId) ?? 0) + cents);
    dish.amount += cents;
  };
  const sharesOf = (lineId: string) => filedSharesOf(filing, pairs, lineId) ?? unusable();
  const firstOfMenu = new Map<string, (typeof dishes)[number]>();
  for (const dish of leaving) {
    const { lineId, menuId } = dish;
    if (menuId !== null && charged(menuId) && !firstOfMenu.has(menuId)) {
      firstOfMenu.set(menuId, dish);
      for (const { rowId, gross } of sharesOf(menuId)) take(dish, rowId, gross);
    }
    const first = menuId === null ? undefined : firstOfMenu.get(menuId);
    const { quantity } = lines.get(lineId)!;
    const before = thousandthsToDecimal(quantity - off.get(lineId)!);
    for (const { rowId, gross, setMenuPart } of sharesOf(lineId)) {
      if (first !== undefined) take(first, rowId, setMenuPart);
      if (!charged(lineId)) continue;
      const sold = {
        quantity: thousandthsToDecimal(quantity),
        gross: centsToDecimal(gross - setMenuPart),
      };
      take(dish, rowId, decimalToCents(cancelRefundShare(sold, before, dish.quantity)));
    }
  }
  if (everything) {
    // A free dish that was served may hold part of the price: it goes with the paid dishes.
    const paidIds = new Set(paid.map(({ line }) => line.id));
    const first = leaving.find(
      ({ lineId, menuId }) => paidIds.has(lineId) || (menuId !== null && paidIds.has(menuId)),
    )!;
    for (const row of filing.filed)
      take(first, row.id, (row.lineGross ?? unusable()) - (taken.get(row.id) ?? 0));
  }

  const { toLine } = await correctionTargetLines(tx, saleId);
  const lineAmounts: Record<string, number> = {};
  let total = 0;
  for (const [rowId, cents] of taken) {
    if (cents === 0) continue;
    lineAmounts[toLine(rowId) ?? unusable()] = cents;
    total += cents;
  }
  return {
    dishes: dishes.map(({ lineId, dishName, quantity, released, amount, chargeKept }) => ({
      lineId,
      dishName,
      quantity,
      released,
      amount: centsToDecimal(amount),
      chargeKept,
    })),
    correction: total === 0 ? null : { gross: centsToDecimal(total), lineAmounts },
  };
}

function unusable(): never {
  throw new AppError("sale.correction_history_unusable", {});
}
