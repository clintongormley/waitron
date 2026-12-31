import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { billDepartures, workingOrders, type Transaction } from "@waitron/db";
import { readPartyBillIds } from "./bill-editing.js";
import { ALL_MODULES, enabledFloorAnnotators } from "./modules.js";
import { memberTables, partyFamily } from "./parties.js";

const seating = enabledFloorAnnotators(ALL_MODULES).find((a) => a.seating)?.seating;

export async function updatePartyBookings(tx: Transaction, partyId: string) {
  const family = await partyFamily(tx, partyId);
  const bills = await readPartyBillIds(tx, family);
  // A bill at Counter leaves its booking with the last party it belonged to.
  const departed = await tx
    .select({ id: billDepartures.billId })
    .from(billDepartures)
    .innerJoin(workingOrders, eq(workingOrders.id, billDepartures.billId))
    .where(
      and(
        inArray(billDepartures.partyId, family),
        isNull(workingOrders.partyId),
        sql`${billDepartures.number} = (select max(d.number) from bill_departures d where d.bill_id = ${billDepartures.billId})`,
      ),
    );
  await seating?.reseat(
    tx,
    [...bills, ...departed.map((b) => b.id)],
    await memberTables(tx, partyId),
  );
}
