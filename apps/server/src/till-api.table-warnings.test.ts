import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { parties } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { expect, it, vi } from "vitest";
import { inTx, provisionBillVenue, seatedWith, send } from "./testing/bill-venue.js";
import { floorRow } from "./testing/party-venue.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

it("snoozes the showing for five minutes without extending it on a stale or duplicate tap", async () => {
  const v = await provisionBillVenue(suite.db);
  const { partyId, tableId } = await seatedWith(v);
  await inTx(v, (tx) =>
    tx.update(parties).set({ openedAt: "2026-11-28T20:00:00.000Z" }).where(eq(parties.id, partyId)),
  );
  const dueAt = "2026-11-28T20:05:00.000Z";
  const snooze = (shownPartyId: string, shownDueAt = dueAt) =>
    send(v.app, v.cookie, "POST", `/api/tables/${tableId}/warnings/no_order_yet/snooze`, {
      partyId: shownPartyId,
      dueAt: shownDueAt,
    });
  const warning = { kind: "no_order_yet", dueAt };
  const now = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-28T20:07:00.000Z"));
  try {
    expect((await snooze(randomUUID())).status).toBe(204);
    expect((await floorRow(v, tableId)).signals).toContainEqual(warning);
    expect((await snooze(partyId, "2026-11-28T20:04:00.000Z")).status).toBe(204);
    expect((await floorRow(v, tableId)).signals).toContainEqual(warning);
    expect((await snooze(partyId)).status).toBe(204);
    now.mockReturnValue(Date.parse("2026-11-28T20:11:59.999Z"));
    expect((await snooze(partyId)).status).toBe(204);
    expect((await floorRow(v, tableId)).signals).not.toContainEqual(
      expect.objectContaining({ kind: "no_order_yet" }),
    );
    now.mockReturnValue(Date.parse("2026-11-28T20:12:00.000Z"));
    expect((await floorRow(v, tableId)).signals).toContainEqual({
      kind: "no_order_yet",
      dueAt: "2026-11-28T20:12:00.000Z",
    });
  } finally {
    now.mockRestore();
  }
});
