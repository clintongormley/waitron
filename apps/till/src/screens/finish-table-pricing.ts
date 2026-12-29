import type { UnservedDish } from "../api/finish-table-types.js";
import type { FinishingTable } from "../state/bill-windows.js";
import type { PartyBill } from "../api/floor-api.js";
import type { CancellationRead } from "../api/line-cancel-types.js";
import { stillToPay } from "../state/bill-state.js";
import { cancelRefundShare, compareDecimal, decimal, type Decimal } from "@waitron/shared";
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
  return async (ids: string[]) => {
    const expectedRefunds: { billId: string; overpaid: string }[] = [];
    for (const billId of menuBills) {
      const rows = dishes.filter((dish) => dish.billId === billId);
      const selected = rows.filter((row) => ids.includes(row.lineId));
      if (!selected.length) continue;
      const quote = await composition.api.previewFinish(composition.partyId, {
        expectedPartyRevision: partyRevision,
        expectedEdits: composition.expectedEdits,
        billId,
        expectedBillRevision: rows[0]!.billRevision,
        selected: selected.map(({ lineId, quantity }) => ({ lineId, quantity })),
      });
      expectedRefunds.push({ billId, overpaid: quote.overpaid });
    }
    return { expectedRefunds };
  };
}

export function dishRefund(
  { refundValue, context }: CancellationRead,
  dish: UnservedDish,
): Decimal {
  const value = refundValue!;
  if (compareDecimal(decimal(value.quantity), decimal("0")) <= 0) return decimal("0");
  const { cancelledQuantity } = context.components.find((row) => row.lineId === dish.lineId)!;
  return cancelRefundShare(value, cancelledQuantity, dish.quantity);
}
