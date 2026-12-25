import { diningTables, partyTables, type Transaction } from "@waitron/db";
import { AppError, hasCode } from "@waitron/shared";
import { and, eq, isNull } from "drizzle-orm";
import { readBillEditState } from "./bill-editing.js";
import { GuestPaymentRefusal } from "./guest-payment.js";
import { guestBillBalance } from "./guest-table.js";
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
  now: Date,
  language: string | undefined,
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
    if (hasCode(error, "set_menu.moves_with_set_menu")) {
      const { lineId, dishName } = error.params;
      const [table] = await tx
        .select({ zoneId: diningTables.zoneId })
        .from(partyTables)
        .innerJoin(diningTables, eq(diningTables.id, partyTables.tableId))
        .where(and(eq(partyTables.partyId, party.id), isNull(partyTables.leftAt)));
      const bill = { billId, number: null, name: null };
      const { courses } = await guestBillBalance(tx, bill, now, table!.zoneId, language);
      const dish = courses.flatMap((course) => course.dishes).find((d) => d.lineId === lineId);
      throw new AppError(error.code, { dishName: dish?.name ?? dishName });
    }
    if (["tab.transfer_modifier_line", "tab.transfer_quantity_invalid"].includes(error.code))
      throw new GuestPaymentRefusal(400, "request.invalid", { field: "table.what" });
    throw error;
  }
}
