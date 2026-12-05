import { randomUUID } from "node:crypto";
import { eq, inArray, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { tableMerges, todaySet, diningTables } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { kitchenNotices } from "@waitron/venue-service";
import { writeMerge } from "./floor-today-merges.js";
import { withMovedSlips, type MovedSlipsReach } from "./moved-slips.js";
import { inTx, order, seat, setupPartyVenue, type PartyVenue } from "./testing/party-venue.js";
import { mergeOf, plannedZone, todayRow } from "./testing/floor-today-venue.js";
import "./errors.js";

let v: PartyVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    v = await setupPartyVenue(db);
  },
});

const suffixed = (name: string) => `${name} ${randomUUID().slice(0, 6)}`;

/** The kitchen notices recorded against the bills, oldest first. */
async function noticesOn(billIds: string[]) {
  return inTx(v, (tx) =>
    tx
      .select({
        workingOrderId: kitchenNotices.workingOrderId,
        kind: kitchenNotices.kind,
        movedTo: kitchenNotices.movedTo,
      })
      .from(kitchenNotices)
      .where(inArray(kitchenNotices.workingOrderId, billIds))
      .orderBy(kitchenNotices.createdAt, sql`rowid`),
  );
}

const renameToday = (tx: Transaction, tableId: string, name: string) =>
  tx.update(diningTables).set(todaySet({ name })).where(eq(diningTables.id, tableId));

/** A party at Table A with a Burger sent to the kitchen. */
async function partyWithBurger() {
  const { table } = await plannedZone(v, [{ key: "a", label: "Table A", seats: 4 }]);
  const guests = await seat(v, table.a!);
  await order(v, guests.tabId, "Burger");
  return { tableId: table.a!, ...guests };
}

/** `reach` around a write that renames `tableId` for today. */
function renameUnder(reach: MovedSlipsReach | null, tableId: string, name: string) {
  return inTx(v, (tx) =>
    withMovedSlips(tx, v.cfg, reach, async () => {
      await renameToday(tx, tableId, name);
    }),
  );
}

describe("withMovedSlips", () => {
  it("a reach by party tells the kitchen once that the party's bill moved", async () => {
    const { tableId, partyId, tabId } = await partyWithBurger();
    const name = suffixed("Window");

    await renameUnder({ parties: [partyId] }, tableId, name);

    expect(await noticesOn([tabId])).toEqual([
      { workingOrderId: tabId, kind: "moved", movedTo: name },
    ]);
  });

  it("a reach by table finds the party through the table it holds", async () => {
    const { tableId, tabId } = await partyWithBurger();
    const name = suffixed("Window");

    await renameUnder({ tables: [tableId] }, tableId, name);

    expect(await noticesOn([tabId])).toEqual([
      { workingOrderId: tabId, kind: "moved", movedTo: name },
    ]);
  });

  it("no reach runs the write and tells the kitchen nothing", async () => {
    const { tableId, tabId } = await partyWithBurger();
    const name = suffixed("Window");

    await renameUnder(null, tableId, name);

    expect((await todayRow(v, tableId))!.name).toBe(name);
    expect(await noticesOn([tabId])).toEqual([]);
  });

  it("an inner call given the outer's slips leaves the telling to the outer, once", async () => {
    const { tableId, partyId, tabId } = await partyWithBurger();
    const name = suffixed("Window");

    const answer = await inTx(v, (tx) =>
      withMovedSlips(tx, v.cfg, { parties: [partyId] }, async (slips) => {
        return withMovedSlips(tx, v.cfg, { later: slips }, async (inner) => {
          expect(inner).toBe(slips);
          await renameToday(tx, tableId, name);
          return "inner's answer";
        });
      }),
    );

    expect(answer).toBe("inner's answer");
    expect(await noticesOn([tabId])).toEqual([
      { workingOrderId: tabId, kind: "moved", movedTo: name },
    ]);
  });

  describe("groupsOf", () => {
    /** A party at Counter 6 with a Burger sent, then free Table 9 pushed onto Counter 6. */
    async function groupWithParty() {
      const { table } = await plannedZone(v, [
        { key: "c6", label: "Counter 6", seats: 2, place: { x: 60, y: 0, width: 2, height: 2 } },
        { key: "t9", label: "Table 9", seats: 4, place: { x: 70, y: 0, width: 2, height: 2 } },
      ]);
      const guests = await seat(v, table.c6!);
      await order(v, guests.tabId, "Burger");
      await inTx(v, (tx) =>
        writeMerge(tx, {
          movingId: table.t9!,
          targetId: table.c6!,
          side: "right",
          seats: 6,
          free: false,
        }),
      );
      const merge = (await mergeOf(v, table.t9!))!;
      return { table, merge, ...guests };
    }

    const nameGroup = (tx: Transaction, joinId: string, name: string) =>
      tx.update(tableMerges).set({ name }).where(eq(tableMerges.id, joinId));

    it("reaches the party at another table of the group", async () => {
      const { table, merge, tabId } = await groupWithParty();
      const name = suffixed("Fiesta");

      await inTx(v, (tx) =>
        withMovedSlips(tx, v.cfg, { tables: [table.t9!], groupsOf: [table.t9!] }, () =>
          nameGroup(tx, merge.joinId, name),
        ),
      );

      expect(await noticesOn([tabId])).toEqual([
        { workingOrderId: tabId, kind: "moved", movedTo: name },
      ]);
    });

    it("reaches the parties in both groups through members without guests", async () => {
      const a = await groupWithParty();
      const b = await groupWithParty();
      const first = suffixed("First party");
      const second = suffixed("Second party");
      await inTx(v, (tx) =>
        withMovedSlips(
          tx,
          v.cfg,
          {
            tables: [a.table.t9!, b.table.t9!],
            groupsOf: [a.table.t9!, b.table.t9!],
          },
          async () => {
            await nameGroup(tx, a.merge.joinId, first);
            await nameGroup(tx, b.merge.joinId, second);
          },
        ),
      );
      expect(await noticesOn([a.tabId])).toEqual([
        { workingOrderId: a.tabId, kind: "moved", movedTo: first },
      ]);
      expect(await noticesOn([b.tabId])).toEqual([
        { workingOrderId: b.tabId, kind: "moved", movedTo: second },
      ]);
    });

    it("without it, a free table of the group reaches nobody", async () => {
      const { table, merge, tabId } = await groupWithParty();

      await inTx(v, (tx) =>
        withMovedSlips(tx, v.cfg, { tables: [table.t9!] }, () =>
          nameGroup(tx, merge.joinId, suffixed("Fiesta")),
        ),
      );

      expect(await noticesOn([tabId])).toEqual([]);
    });
  });
});
