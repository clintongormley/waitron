import { inArray } from "drizzle-orm";
import { lineServiceCancellations, type Transaction } from "@waitron/db";
import { requireBodyUuid } from "@waitron/server-kit";
import { AppError, centsToDecimal, decimalToCents, thousandthsToDecimal } from "@waitron/shared";
import { readRows } from "./adjustment-rows.js";
import { voidTargetOf } from "./adjustments-apply.js";
import { invalid } from "./bill-allocation.js";
import { billPaymentTotal, fundsOf, readHeld } from "./bill-payment-rows.js";
import { previewReopenedBill } from "./bill-reopen.js";
import { serviceCancellationFamilies, writeServiceCancellations } from "./line-service-cancel.js";
import { automaticFree } from "./cancellation-refund-value.js";
import { readFinishState } from "./finish-party-service.js";
import { hasBillSetMenuLines } from "./set-menu-bill.js";
import type { TradingContext } from "./trading-context.js";
import { withWriteUndone } from "./undone-write.js";
import { removeFromLine } from "./working-order-removal.js";

export async function previewFinish(
  tx: Transaction,
  cfg: TradingContext,
  args: Parameters<typeof readFinishState>[1],
  body: Record<string, unknown>,
  instant: Date,
) {
  const billId = requireBodyUuid(body.billId, "billId");
  const { remaining } = await readFinishState(tx, args);
  const dishes = remaining.filter(({ line }) => line.workingOrderId === billId);
  const revision = dishes[0]?.billRevision;
  if (
    revision === undefined ||
    revision !== body.expectedBillRevision ||
    !(await hasBillSetMenuLines(tx, billId))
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
  return previewReopenedBill(tx, billId, revision, args.operatorId, instant, async () => {
    // Finish cancels kept dishes first. Regrouping freezes wholly cancelled free
    // dishes at zero instead of restoring their ordinary price.
    const kept = [...pending.values()].filter(
      ({ line }) => line.setMenuRole === null && line.lineTotal === 0 && !line.servedQuantity,
    );
    if (kept.length) {
      const rows = kept.map(({ line }) => line);
      const priors = await tx
        .select()
        .from(lineServiceCancellations)
        .where(
          inArray(
            lineServiceCancellations.lineId,
            rows.map((row) => row.id),
          ),
        );
      const taken = kept.map(({ line, quantity }) => ({ dish: line, off: quantity }));
      await writeServiceCancellations(
        tx,
        serviceCancellationFamilies(rows, taken, priors),
        args.operatorId,
        false,
      );
    }
    const prices: Record<string, string | null> = {};
    const { held, advances } = await readHeld(tx, [billId]);
    let total = 0;
    const remove = async ({ line, quantity }: (typeof dishes)[number]) => {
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
      const meal = await billPaymentTotal(tx, billId, advances);
      const { received } = fundsOf(billId, meal, held);
      // Losing a menu discount can leave money owing even when a dish comes off.
      const balance = decimalToCents(received) - decimalToCents(meal);
      if (balance < total) throw new AppError("party.bill_outstanding", { partyId: args.partyId });
      return balance;
    };
    const trial = async (dish: (typeof dishes)[number]) => {
      try {
        const next = await withWriteUndone(tx, () => remove(dish));
        prices[dish.line.id] = centsToDecimal(next - total);
      } catch {
        prices[dish.line.id] = null;
      }
    };
    const apply = async (dish: (typeof dishes)[number]) => {
      const next = await remove(dish);
      prices[dish.line.id] = centsToDecimal(next - total);
      total = next;
    };
    // Remove automatic returns before regrouping can restore their ordinary price.
    for (const dish of selected) if (automaticFree(dish.line)) await apply(dish);
    if (selected.length)
      for (const dish of dishes) if (!automaticFree(dish.line)) await trial(dish);
    for (const dish of selected)
      if (!automaticFree(dish.line) && prices[dish.line.id] !== null) await apply(dish);
    for (const dish of pending.values()) if (prices[dish.line.id] !== null) await trial(dish);
    return { overpaid: centsToDecimal(total), prices };
  });
}
