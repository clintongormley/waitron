import { refuseGoodwillGivenAway } from "./bill-reopen-goodwill.js";
import type { Transaction } from "@waitron/db";
import { requireBodyUuid } from "@waitron/server-kit";
import { AppError, centsToDecimal, thousandthsToDecimal } from "@waitron/shared";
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
import { holdReceiptDiscountsAgain } from "./split-after-print-discounts.js";
import type { TradingContext } from "./trading-context.js";
import { regroupTogether, removeFromLine } from "./working-order-removal.js";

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
  for (const item of body.selected) {
    if (!item || typeof item !== "object" || !("lineId" in item) || !("quantity" in item))
      throw invalid("selected");
    const dish = pending.get(requireBodyUuid(item.lineId, "lineId"));
    if (!dish || item.quantity !== thousandthsToDecimal(dish.quantity)) throw invalid("selected");
    pending.delete(dish.line.id);
  }
  const selected = dishes.filter(({ line }) => !pending.has(line.id));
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
    const together = await regroupTogether(
      tx,
      billId,
      selected.map(({ line }) => line.id),
    );
    for (const dish of selected) {
      const { line, quantity } = dish;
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
        {
          allowBelowAdvances: true,
          kitchenTold: true,
          menuRegroup: together ? { last: dish === selected.at(-1) } : undefined,
        },
      );
    }
    const overpaid = await readFinishMoney(tx, billId);
    await refuseGoodwillGivenAway(tx, deps, cfg, billId);
    return { overpaid: centsToDecimal(overpaid) };
  });
}
