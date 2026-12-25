import type { Transaction } from "@waitron/db";
import { requireBodyUuid } from "@waitron/server-kit";
import {
  AppError,
  isAppError,
  centsToDecimal,
  decimalToCents,
  thousandthsToDecimal,
} from "@waitron/shared";
import { readRows } from "./adjustment-rows.js";
import { voidTargetOf } from "./adjustments-apply.js";
import { invalid } from "./bill-allocation.js";
import { readBillFigures } from "./bill-payment-rows.js";
import { reopenedMoneyAt } from "./reopened-bill-money.js";
import { readBillAdvances } from "./bill-advances.js";
import { changeSinceLastClose } from "./bill-reopen-change.js";
import type { TillSaleDeps } from "./working-order-context.js";
import { previewReopenedBill } from "./bill-reopen.js";
import { refuseGoodwillGivenAway } from "./bill-reopen-goodwill.js";
import {
  checkFreeItemPairing,
  pricedByFinishPreview,
  readFinishState,
} from "./finish-party-service.js";
import { holdReceiptDiscountsAgain } from "./split-after-print-discounts.js";
import type { TradingContext } from "./trading-context.js";
import { withWriteUndone } from "./undone-write.js";
import { removeFromLine } from "./working-order-removal.js";

export async function previewFinish(
  tx: Transaction,
  cfg: TradingContext,
  args: Parameters<typeof readFinishState>[1],
  body: Record<string, unknown>,
  deps: TillSaleDeps,
) {
  const billId = requireBodyUuid(body.billId, "billId");
  const { remaining } = await readFinishState(tx, args);
  const dishes = remaining.filter(({ line }) => line.workingOrderId === billId);
  const revision = dishes[0]?.billRevision;
  if (
    revision === undefined ||
    revision !== body.expectedBillRevision ||
    !(await pricedByFinishPreview(tx, billId))
  )
    throw new AppError("party.out_of_date", {
      partyId: args.partyId,
      revision: args.expectedPartyRevision,
    });
  const pending = new Map(dishes.map((d) => [d.line.id, d]));
  if (!Array.isArray(body.selected)) throw invalid("selected");
  const selected = body.selected.map((item: unknown) => {
    if (!item || typeof item !== "object" || !("lineId" in item) || !("quantity" in item))
      throw invalid("selected");
    const dish = pending.get(requireBodyUuid(item.lineId, "lineId"));
    if (!dish || item.quantity !== thousandthsToDecimal(dish.quantity)) throw invalid("selected");
    pending.delete(dish.line.id);
    return dish;
  });
  if (selected.length)
    await checkFreeItemPairing(
      tx,
      dishes.map(({ line, quantity }) => ({
        billId,
        lineId: line.id,
        quantity: thousandthsToDecimal(quantity),
      })),
      new Set(selected.map(({ line }) => line.id)),
    );
  const instant = deps.clock.now().instant;
  return previewReopenedBill(tx, billId, revision, args.operatorId, instant, async () => {
    await holdReceiptDiscountsAgain(tx, billId);
    const prices: Record<string, string | null> = {};
    const advances = await readBillAdvances(tx, [billId]);
    let total = 0;
    const takeOff = async ({ line, quantity }: (typeof dishes)[number]) => {
      const row = (await readRows(tx, billId)).find((r) => r.id === line.id)!;
      await removeFromLine(
        tx,
        cfg,
        billId,
        voidTargetOf(row),
        quantity === row.quantity ? null : quantity,
        args.operatorId,
        undefined,
        false,
        "VOID",
        { kitchenTold: true },
      );
    };
    const moneyBack = async () => {
      const { due } = await readBillFigures(tx, billId, advances);
      // A previous refund through a tender is missing from the original payments.
      return { due, back: -(await reopenedMoneyAt(tx, billId, due))!.owed };
    };
    const remove = async (dish: (typeof dishes)[number]) => {
      await takeOff(dish);
      const { due, back } = await moneyBack();
      if (decimalToCents(due) < 0)
        await changeSinceLastClose(tx, deps, cfg, billId, { asked: false });
      await refuseGoodwillGivenAway(tx, deps, cfg, billId);
      return back;
    };
    const trial = async (dish: (typeof dishes)[number]) => {
      try {
        const next = await withWriteUndone(tx, () => remove(dish));
        prices[dish.line.id] = next < total ? null : centsToDecimal(next - total);
      } catch (error) {
        if (
          !pending.has(dish.line.id) &&
          isAppError(error) &&
          (error.code === "bill.overpaid" || error.code === "advance.exceeds_bill")
        )
          throw error;
        prices[dish.line.id] = null;
      }
    };
    /** Prices every dish, answering the chosen ones that came off, in the order they did. */
    const price = (retry: boolean) =>
      withWriteUndone(tx, async () => {
        total = 0;
        const taken: typeof selected = [];
        for (let left = selected, tried = Infinity; left.length < tried;) {
          tried = left.length;
          for (const dish of left) {
            await trial(dish);
            if (prices[dish.line.id] === null) continue;
            total = await remove(dish);
            taken.push(dish);
          }
          // A dish with no amount at its turn can gain one once the dishes chosen after it are off.
          left = retry ? left.filter((dish) => !taken.includes(dish)) : [];
        }
        for (const dish of pending.values()) await trial(dish);
        return taken;
      });
    const taken = await price(true);
    const asked = selected.filter((dish) => taken.includes(dish));
    if (asked.some((dish, i) => dish !== taken[i])) {
      // Finish takes the dishes off in the order asked, which can come to another total or be refused.
      const agrees = await withWriteUndone(tx, async () => {
        for (const dish of asked) await takeOff(dish);
        await refuseGoodwillGivenAway(tx, deps, cfg, billId);
        return (await moneyBack()).back === total;
      }).catch((error: unknown) => {
        if (isAppError(error) && error.code === "bill.dish_holds_goodwill") return false;
        throw error;
      });
      if (!agrees) await price(false);
    }
    return { overpaid: centsToDecimal(total), prices };
  });
}
