import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import { readBillEditState } from "../bill-editing.js";
import { inTx, send } from "./bill-venue.js";
import type { OrderVenue } from "./order-venue.js";
import * as fixture from "./split-after-print-fixture.js";

/** Pays for the House salad alone, on its own receipt of 12.00. */
export async function payForSaladAlone(
  venue: OrderVenue,
  { tabId, partyId }: { tabId: string; partyId: string },
): Promise<void> {
  const salad = (await fixture.dishesOf(venue, tabId)).find(({ name }) => name === "House salad")!;
  const path = `/api/working-orders/${tabId}/item-payments`;
  const paid = await send(venue.app, venue.cookie, "POST", path, {
    submissionId: randomUUID(),
    picks: [{ lineId: salad.id }],
    method: "cash",
    tendered: "12.00",
    applied: "12.00",
    tip: "0.00",
    partyId,
    expectedPartyRevision: fixture.revisionOf(venue, partyId),
    expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, tabId))],
  });
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
}
