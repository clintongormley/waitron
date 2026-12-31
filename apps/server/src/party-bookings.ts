import { advancesLeftWaiting } from "./booking-advance-left.js";
import { asc, inArray, isNull } from "drizzle-orm";
import {
  billDepartures,
  partyFamilies,
  partyTables,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { ALL_MODULES, enabledFloorAnnotators } from "./modules.js";
import { memberTables } from "./parties.js";

/** The party each bill's booking belongs to: the first the bill was with, merges followed, that
 * still holds a table or is `updating`. */
export async function bookingParties(
  tx: Transaction,
  updating?: string,
): Promise<Map<string, string>> {
  const holding = await tx
    .selectDistinct({ id: partyTables.partyId })
    .from(partyTables)
    .where(isNull(partyTables.leftAt));
  const roots = new Set(holding.map(({ id }) => id));
  if (updating !== undefined) roots.add(updating);
  const rootOf = new Map<string, string>();
  for (const [root, family] of await partyFamilies(tx, [...roots]))
    for (const id of family) rootOf.set(id, root);
  const members = [...rootOf.keys()];
  const departed = await tx
    .select({ bill: billDepartures.billId, party: billDepartures.partyId })
    .from(billDepartures)
    .where(inArray(billDepartures.partyId, members))
    .orderBy(asc(billDepartures.number));
  const present = await tx
    .select({ bill: workingOrders.id, party: workingOrders.partyId })
    .from(workingOrders)
    .where(inArray(workingOrders.partyId, members));
  const partyOf = new Map<string, string>();
  for (const { bill, party } of [...departed, ...present])
    if (!partyOf.has(bill)) partyOf.set(bill, rootOf.get(party!)!);
  return partyOf;
}

/** Puts the party's bookings at the tables it holds. Once it holds none they are completed, except
 * that one with a booking payment still waiting stays seated, at the tables of the next party its
 * bill was with that holds any. */
export async function updatePartyBookings(tx: Transaction, partyId: string): Promise<void> {
  const parties = await bookingParties(tx, partyId);
  const bills = [...parties.keys()].filter((bill) => parties.get(bill) === partyId);
  const tables = await memberTables(tx, partyId);
  const seating = enabledFloorAnnotators(ALL_MODULES).find((a) => a.seating)?.seating;
  await seating?.reseat(
    tx,
    bills,
    tables,
    async (ids) => (await advancesLeftWaiting(tx, ids)).size > 0,
  );
  if (tables.length > 0) return;
  const next = await bookingParties(tx);
  for (const id of new Set(bills.flatMap((bill) => next.get(bill) ?? [])))
    await updatePartyBookings(tx, id);
}
