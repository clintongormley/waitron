import { advancesLeftWaiting } from "./booking-advance-left.js";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { billDepartures, workingOrders, type Transaction } from "@waitron/db";
import { readPartyBillIds } from "./bill-editing.js";
import { ALL_MODULES, enabledFloorAnnotators } from "./modules.js";
import { memberTables, partyFamily } from "./parties.js";

export function counterBills(tx: Transaction, family: readonly string[]) {
  // A bill at Counter leaves its booking with the last party it belonged to.
  return tx
    .select({ id: billDepartures.billId, party: billDepartures.partyId })
    .from(billDepartures)
    .innerJoin(workingOrders, eq(workingOrders.id, billDepartures.billId))
    .where(
      and(
        inArray(billDepartures.partyId, family),
        isNull(workingOrders.partyId),
        sql`${billDepartures.number} = (select max(d.number) from bill_departures d where d.bill_id = ${billDepartures.billId})`,
      ),
    );
}
export async function updatePartyBookings(tx: Transaction, partyId: string) {
  const family = await partyFamily(tx, partyId);
  const bills = await readPartyBillIds(tx, family);
  const departed = await counterBills(tx, family);
  const seating = enabledFloorAnnotators(ALL_MODULES).find((a) => a.seating)?.seating;

  await seating?.reseat(
    tx,
    [...bills, ...departed.map((b) => b.id)],
    await memberTables(tx, partyId),
    async (ids) => (await advancesLeftWaiting(tx, ids)).size > 0,
  );
}
