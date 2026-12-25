import type { Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { GuestPaymentRefusal } from "./guest-payment.js";
import { partyRevisionOfOrder } from "./parties.js";
import { moveItemsToNewBill } from "./pay-for-items.js";
import type { TradingAdmission } from "./trading-admission.js";
import type { TradingContext } from "./trading-context.js";

export type DishSelection = { kind: "dishes"; lines: { lineId: string; quantity: number }[] };

export async function moveGuestDishes(
  tx: Transaction,
  cfg: TradingContext,
  admission: TradingAdmission,
  billId: string,
  selection: DishSelection,
) {
  const party = await partyRevisionOfOrder(tx, billId);
  if (!party) throw new GuestPaymentRefusal(409, "bill.closed", { billId });
  try {
    const moved = await moveItemsToNewBill(
      tx,
      { ...cfg, origin: { source: "customer", deviceId: null } },
      billId,
      selection.lines.map(({ lineId, quantity }) => ({ lineId, quantity: String(quantity) })),
      {
        guest: true,
        operatorId: null,
        partyId: party.id,
        expectedPartyRevision: party.revision,
        admission,
        expectedEdits: [await readBillEditState(tx, billId)],
      },
      null,
      { holdSourceInvoice: true },
    );
    return moved.billId;
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    if (error.code === "bill.all_items_chosen") return billId;
    if (["tab.transfer_modifier_line", "tab.transfer_quantity_invalid"].includes(error.code))
      throw new GuestPaymentRefusal(400, "request.invalid", { field: "table.what" });
    throw error;
  }
}
