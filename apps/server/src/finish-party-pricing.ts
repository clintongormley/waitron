import type { Transaction } from "@waitron/db";
import { requireBodyUuid } from "@waitron/server-kit";
import { AppError, isAppError, centsToDecimal, thousandthsToDecimal } from "@waitron/shared";
import { readRows } from "./adjustment-rows.js";
import { voidTargetOf } from "./adjustments-apply.js";
import { invalid } from "./bill-allocation.js";
import type { TillSaleDeps } from "./working-order-context.js";
import { previewReopenedBill } from "./bill-reopen.js";
import {
  checkFreeItemPairing,
  pricedByFinishPreview,
  readFinishMoney,
  readFinishState,
} from "./finish-party-service.js";
import { reopenedBillMoney } from "./reopened-bill-money.js";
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
    const remove = async (dish: (typeof dishes)[number]) => {
      await takeOff(dish);
      return (await readFinishMoney(tx, deps, cfg, billId)).overpaid;
    };
    const trial = async (dish: (typeof dishes)[number]) => {
      try {
        const next = await withWriteUndone(tx, () => remove(dish));
        // Choosing one more dish may lower the total, but never leave money owing.
        const least = pending.has(dish.line.id) ? 0 : total;
        prices[dish.line.id] = next < least ? null : centsToDecimal(Math.max(next - total, 0));
      } catch (error) {
        if (
          !pending.has(dish.line.id) &&
          isAppError(error) &&
          (error.code === "bill.dish_holds_goodwill" || error.code === "advance.exceeds_bill")
        )
          throw error;
        prices[dish.line.id] = null;
      }
    };
    /** Prices the chosen dishes all off together, as cancelling them before paying would; false when
     * that would leave money owing. The cards add up to that total, none below 0.00. */
    const priceTogether = () =>
      withWriteUndone(tx, async () => {
        const backs: number[] = [];
        for (const dish of selected) {
          await takeOff(dish);
          backs.push(-(await reopenedBillMoney(tx, [billId])).get(billId)!.owed);
        }
        const all = selected.length ? (await readFinishMoney(tx, deps, cfg, billId)).overpaid : 0;
        if (all < 0) return false;
        for (const [i, dish] of selected.entries()) {
          const next = Math.max(total, Math.min(backs[i]!, all));
          prices[dish.line.id] = centsToDecimal(next - total);
          total = next;
        }
        for (const dish of pending.values()) await trial(dish);
        return true;
      });
    if (!(await priceTogether()))
      await withWriteUndone(tx, async () => {
        for (const dish of selected) {
          await trial(dish);
          if (prices[dish.line.id] !== null) total = await remove(dish);
        }
        for (const dish of pending.values()) await trial(dish);
      });
    return { overpaid: centsToDecimal(total), prices };
  });
}
