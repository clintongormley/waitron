import { diningTables, parties, type Transaction } from "@waitron/db";
import { eq, inArray } from "drizzle-orm";
import { readBillEditState, readPartyBillIds } from "./bill-editing.js";
import { memberTables, partyFamily, partyRevision, seatTable } from "./parties.js";
import { finishTable } from "./party-close.js";
import { addTable } from "./table-actions.js";
import type { TradingContext } from "./trading-context.js";

export async function seatGuests(
  tx: Transaction,
  cfg: TradingContext,
  tableId: string,
  previous: { id: string; scannedAt: string } | undefined,
  guestCount: number,
  at: Date,
) {
  const tables = previous ? await memberTables(tx, previous.id) : [];
  if (previous) {
    const expectedEdits = [];
    for (const id of await readPartyBillIds(tx, await partyFamily(tx, previous.id))) {
      expectedEdits.push(await readBillEditState(tx, id));
    }
    await finishTable(tx, {
      partyId: previous.id,
      keepCallsAfter: previous.scannedAt,
      expectedPartyRevision: await partyRevision(tx, previous.id),
      operatorId: null,
      expectedEdits,
    });
    await tx
      .update(diningTables)
      .set({ needsClearingSince: null })
      .where(inArray(diningTables.id, tables));
  }
  const { partyId, tabId } = await seatTable(
    tx,
    { ...cfg, origin: { source: "customer", deviceId: null } },
    { tableId, guestCount, operatorId: null },
  );
  if (previous) {
    const seated = await memberTables(tx, partyId);
    for (const id of tables) if (!seated.includes(id)) await addTable(tx, partyId, id);
  }
  await tx.update(parties).set({ satDownAt: at.toISOString() }).where(eq(parties.id, partyId));
  return { partyId, billId: tabId };
}
