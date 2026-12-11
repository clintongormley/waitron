import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { departments, parties } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { expect, it, vi } from "vitest";
import { inTx, provisionBillVenue, seatedWith, send } from "./testing/bill-venue.js";
import { floorRow } from "./testing/party-venue.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

it("names the invalid warning deadline when Snooze cannot read it", async () => {
  const v = await provisionBillVenue(suite.db);
  const { partyId, tableId } = await seatedWith(v);
  const route = `/api/tables/${tableId}/warnings/no_order_yet/snooze`;

  for (const deadline of [
    {},
    { dueAt: null },
    { dueAt: 5 },
    { dueAt: "soon" },
    { dueAt: "2026-10-22" },
  ]) {
    expect(await send(v.app, v.cookie, "POST", route, { partyId, ...deadline })).toEqual({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "dueAt" } },
    });
  }
  expect(await send(v.app, v.cookie, "POST", route, [])).toEqual({
    status: 400,
    json: { code: "management.request_invalid", params: { field: "body" } },
  });
});

it.each([
  { kind: "no_order_yet", minute: 5 },
  { kind: "quiet_table", minute: 20 },
])(
  "snoozes $kind for five minutes without extending it on a stale or duplicate tap",
  async ({ kind, minute }) => {
    const v = await provisionBillVenue(suite.db);
    const { partyId, tableId } = await seatedWith(v);
    await inTx(v, (tx) =>
      tx
        .update(parties)
        .set({ openedAt: "2026-11-28T20:00:00.000Z" })
        .where(eq(parties.id, partyId)),
    );
    if (kind === "quiet_table") {
      await inTx(v, (tx) => tx.update(departments).set({ noOrderWarnMinutes: null }));
    }
    const at = (minute: number, seconds = "00.000") =>
      `2026-11-28T20:${String(minute).padStart(2, "0")}:${seconds}Z`;
    const dueAt = at(minute);
    const snooze = (shownPartyId: string, shownDueAt = dueAt) =>
      send(v.app, v.cookie, "POST", `/api/tables/${tableId}/warnings/${kind}/snooze`, {
        partyId: shownPartyId,
        dueAt: shownDueAt,
      });
    const warning = { kind, dueAt };
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.parse(at(minute + 2)));
    try {
      expect((await snooze(randomUUID())).status).toBe(204);
      expect((await floorRow(v, tableId)).signals).toContainEqual(warning);
      expect((await snooze(partyId, at(minute - 1))).status).toBe(204);
      expect((await floorRow(v, tableId)).signals).toContainEqual(warning);
      expect((await snooze(partyId)).status).toBe(204);
      now.mockReturnValue(Date.parse(at(minute + 6, "59.999")));
      expect((await snooze(partyId)).status).toBe(204);
      expect((await floorRow(v, tableId)).signals).not.toContainEqual(
        expect.objectContaining({ kind }),
      );
      now.mockReturnValue(Date.parse(at(minute + 7)));
      expect((await floorRow(v, tableId)).signals).toContainEqual({
        kind,
        dueAt: at(minute + 7),
      });
    } finally {
      now.mockRestore();
    }
  },
);

it("Checked clears the quiet warning, ignores another party's or a repeated tap, and refuses a deadline it cannot read", async () => {
  const v = await provisionBillVenue(suite.db);
  const { partyId, tableId } = await seatedWith(v);
  await inTx(v, async (tx) => {
    await tx
      .update(parties)
      .set({ openedAt: "2026-11-28T20:00:00.000Z" })
      .where(eq(parties.id, partyId));
    await tx.update(departments).set({ noOrderWarnMinutes: null });
  });
  const route = `/api/tables/${tableId}/warnings/quiet_table/checked`;
  const warning = { kind: "quiet_table", dueAt: "2026-11-28T20:20:00.000Z" };
  const now = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-28T20:25:00.000Z"));
  try {
    for (const deadline of [
      {},
      { dueAt: null },
      { dueAt: 5 },
      { dueAt: "soon" },
      { dueAt: "2026-10-22" },
    ]) {
      expect(await send(v.app, v.cookie, "POST", route, { partyId, ...deadline })).toEqual({
        status: 400,
        json: { code: "management.request_invalid", params: { field: "dueAt" } },
      });
    }
    for (const party of [{}, { partyId: 5 }, { partyId: "x" }]) {
      expect(await send(v.app, v.cookie, "POST", route, { ...party, ...warning })).toEqual({
        status: 400,
        json: { code: "management.request_invalid", params: { field: "partyId" } },
      });
    }
    expect(await send(v.app, v.cookie, "POST", route, [])).toEqual({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "body" } },
    });
    const checked = (shownPartyId: string) =>
      send(v.app, v.cookie, "POST", route, { partyId: shownPartyId, ...warning });
    expect((await floorRow(v, tableId)).signals).toContainEqual(warning);
    expect((await checked(randomUUID())).status).toBe(204);
    expect((await floorRow(v, tableId)).signals).toContainEqual(warning);
    expect((await checked(partyId)).status).toBe(204);
    const quiet = async () =>
      (await floorRow(v, tableId)).signals.find(({ kind }) => kind === "quiet_table");
    expect(await quiet()).toBeUndefined();
    now.mockReturnValue(Date.parse("2026-11-28T20:30:00.000Z"));
    expect((await checked(partyId)).status).toBe(204);
    expect(await quiet()).toBeUndefined();
    now.mockReturnValue(Date.parse("2026-11-28T20:44:59.999Z"));
    expect(await quiet()).toBeUndefined();
    now.mockReturnValue(Date.parse("2026-11-28T20:45:00.000Z"));
    expect(await quiet()).toEqual({ kind: "quiet_table", dueAt: "2026-11-28T20:45:00.000Z" });
  } finally {
    now.mockRestore();
  }
});
