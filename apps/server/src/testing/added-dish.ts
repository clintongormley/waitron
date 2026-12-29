import { setDining } from "./takeaway-menu.js";
import { randomUUID } from "node:crypto";
import { readBillEditState } from "../bill-editing.js";
import { inTx, partyRevisionOf, seatedWith, send, type BillVenue } from "./bill-venue.js";

/** Adds one dish to the table's bill through the till's route; on hold, the kitchen is not asked to
 * make it. */
export async function addDish(
  venue: BillVenue,
  party: { partyId: string; tabId: string },
  menuItemId: string,
  release: "hold" | "fire" = "hold",
  quantity = "1",
): Promise<void> {
  const answer = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/parties/${party.partyId}/groups`,
    {
      billId: party.tabId,
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, party.tabId)),
      submissionId: randomUUID(),
      expectedPartyRevision: await partyRevisionOf(venue, party.tabId),
      groups: [{ lines: [{ menuItemId, quantity }], release }],
    },
  );
  if (answer.status !== 200) throw new Error(`addDish: ${JSON.stringify(answer.json)}`);
}

/** {@link seatedWith}, then `held` added on hold. */
export async function seatedWithOneHeld(venue: BillVenue, sent: string[], held: string) {
  const party = await seatedWith(venue, ...sent);
  await addDish(venue, party, venue.offerFor(held));
  return party;
}

export async function sentTakeawayBill(venue: BillVenue, name: string) {
  const party = await seatedWith(venue);
  await inTx(venue, (tx) => setDining(tx, party.tabId, "takeaway"));
  await addDish(venue, party, venue.offerFor(name), "fire");
  return party;
}
