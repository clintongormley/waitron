import type { FinishingTable } from "../state/bill-windows.js";
import type { PartyBill } from "../api/floor-api.js";
import { stillToPay } from "../state/bill-state.js";
import { compareDecimal, decimal } from "@waitron/shared";
/** {@link stillToPay}, or a closed bill a refund left owing: Finish table refuses over either. */
export function finishWaitsOn(bill: PartyBill): boolean {
  return (
    stillToPay(bill) ||
    (bill.status === "settled" &&
      !bill.leftUnpaid &&
      compareDecimal(decimal(bill.outstanding), decimal("0")) > 0)
  );
}

export function menuPricing({ composition, partyRevision, dishes, menuBills }: FinishingTable) {
  if (!menuBills?.length) return undefined;
  return async (order: string[]) => {
    const prices: Record<string, string | null> = {};
    const expectedRefunds: { billId: string; overpaid: string }[] = [];
    for (const billId of menuBills) {
      const rows = dishes.filter((dish) => dish.billId === billId);
      const selected = order.flatMap((id) => rows.filter((row) => row.lineId === id));
      const quote = await composition.api.previewFinish(composition.partyId, {
        expectedPartyRevision: partyRevision,
        expectedEdits: composition.expectedEdits,
        billId,
        expectedBillRevision: rows[0]!.billRevision,
        selected: selected.map(({ lineId, quantity }) => ({ lineId, quantity })),
      });
      Object.assign(prices, quote.prices);
      if (selected.length) expectedRefunds.push({ billId, overpaid: quote.overpaid });
    }
    return { prices, expectedRefunds };
  };
}
