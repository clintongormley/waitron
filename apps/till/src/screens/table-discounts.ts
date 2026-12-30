import type { PartyBill } from "../api/floor-api.js";
import type { BillBalance } from "../api/payments-api.js";
import { moneyMoves } from "../state/bill-state.js";
import { billDiscountsViews, type BillDiscountsView } from "../widgets/bill-discount-row.js";
import { takenOffViews } from "../widgets/taken-off-rows.js";

type Asked = Parameters<ReturnType<typeof billDiscountsViews>>;

/** The table's bill's discounts, with what was taken off it since it was reopened. */
export function tableDiscounts() {
  const discounts = billDiscountsViews();
  const withTakenOff = takenOffViews();
  return (
    bill: PartyBill | undefined,
    balance: BillBalance | null,
    { lines, discountRemoving }: { lines: Asked[1]; discountRemoving: Asked[2] },
    quoted: Asked[4],
  ): BillDiscountsView =>
    withTakenOff(
      discounts(bill?.discounts, lines, discountRemoving, false, quoted),
      bill?.takenOff,
      balance !== null && moneyMoves(balance),
    );
}
