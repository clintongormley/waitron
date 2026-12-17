import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  kitchenStations,
  parties,
  ticketItems,
  withTransaction,
  workingOrderLines,
} from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { setupSplitExtrasVenue, useSplitExtrasDb } from "./testing/split-extras-venue.js";
import { setStationsWaitForPass } from "./testing/pass-waiting.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import { moveDishesToStation } from "./testing/order-writer-fixture.js";
import { OPERATOR } from "./testing/party-venue.js";
import { createCourse } from "./kitchen.js";
import { readCurrentOrders } from "./order-group-reads.js";
import { readCourseLateness, readBillSignals, readPartySignals } from "./table-signals.js";
import type { FamilyBill } from "./parties.js";
import { listTablesWithState, type TableParty } from "./working-order-table-state.js";
import { markServed } from "./working-order-serving.js";
import "./errors.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
let db: Database;
beforeAll(() => {
  db = suite.db;
  useSplitExtrasDb(db);
});
afterEach(() => {
  vi.useRealTimers();
});

const AT = "2026-03-14T12:00:00.000Z";
const minutes = (n: number) => Date.parse(AT) + n * 60_000;
const iso = (n: number) => new Date(minutes(n)).toISOString();

type Venue = Awaited<ReturnType<typeof setupSplitExtrasVenue>>;

/** A burger fired at Grill (warm 5, overdue 15, forgotten 30) at AT; its ticket item and line. */
async function burgerAtGrill(waitsForPass: boolean) {
  const venue = await setupSplitExtrasVenue();
  return withTransaction(db, async (tx) => {
    await tx
      .update(kitchenStations)
      .set({ warmAfterMinutes: 5, overdueAfterMinutes: 15, forgottenAfterMinutes: 30 })
      .where(eq(kitchenStations.id, venue.stations.grill));
    await setStationsWaitForPass(tx, waitsForPass, [venue.stations.grill]);
    await placeGroups(tx, venue.cfg, venue.party.partyId, {
      operatorId: OPERATOR,
      groups: [
        {
          lines: [
            {
              menuItemId: venue.tables.offerFor(venue.products.burger),
              quantity: "1",
            },
          ],
          release: "fire",
        },
      ],
    });
    const [found] = await tx
      .select({ lineId: workingOrderLines.id, itemId: ticketItems.id })
      .from(workingOrderLines)
      .innerJoin(ticketItems, eq(ticketItems.workingOrderLineId, workingOrderLines.id))
      .where(
        and(
          eq(workingOrderLines.workingOrderId, venue.party.tabId),
          eq(workingOrderLines.productId, venue.products.burger),
        ),
      );
    return { venue, ...found! };
  });
}

async function longWait(tx: Transaction, venue: Venue, nowMs: number) {
  const party = {
    id: venue.party.partyId,
    unsentDrafts: [],
    reminder: null,
  } as unknown as TableParty;
  const bill = { workingOrderId: venue.party.tabId, status: "open" } as unknown as FamilyBill;
  const signals = await readPartySignals(
    tx,
    [party],
    new Map([[party.id, { bills: [bill], billRequestedAt: null, openedAt: AT }]]),
    nowMs,
  );
  return signals
    .get(party.id)!
    .filter((signal) => signal.kind === "long_wait" || signal.kind === "ready");
}

/** The stamps the pass's Fire writes (`pass-release.ts`), at `at`. */
async function releasedAt(tx: Transaction, itemId: string, at: string) {
  await tx.update(ticketItems).set({ firedAt: at, queuedAt: at }).where(eq(ticketItems.id, itemId));
}

async function floorRow(tx: Transaction, venue: Venue) {
  const rows = await listTablesWithState(tx);
  return rows.find((row) => row.id === venue.party.tableId)!;
}

describe("D65 a dish waiting for the pass ages on the floor", () => {
  it("marks a party waiting long from the station's limits while its dish waits for the pass", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    const { venue, itemId } = await burgerAtGrill(true);
    await withTransaction(db, async (tx) => {
      const [item] = await tx.select().from(ticketItems).where(eq(ticketItems.id, itemId));
      expect(item).toMatchObject({ requestedAt: AT, firedAt: null, passControlled: true });

      expect(await longWait(tx, venue, minutes(16))).toEqual([
        { kind: "long_wait", band: "overdue" },
      ]);
      expect(await longWait(tx, venue, minutes(4))).toEqual([]);
    });
  });

  it("keeps measuring a released dish from when it was asked for", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    const { venue, itemId } = await burgerAtGrill(true);
    await withTransaction(db, async (tx) => {
      await releasedAt(tx, itemId, iso(14));
      expect(await longWait(tx, venue, minutes(16))).toEqual([
        { kind: "long_wait", band: "overdue" },
      ]);
    });
  });

  it("measures a dish moved between stations that do not wait for the pass from its move, on both readers", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    const { venue, lineId } = await burgerAtGrill(false);
    vi.setSystemTime(new Date(minutes(14)));
    await withTransaction(db, (tx) =>
      moveDishesToStation(
        tx,
        venue.cfg,
        venue.party.tabId,
        { submissionId: randomUUID(), lineIds: [lineId], stationId: venue.stations.fryer },
        { deviceId: venue.cfg.origin.deviceId, personId: OPERATOR },
      ),
    );
    await withTransaction(db, async (tx) => {
      const [item] = await tx
        .select()
        .from(ticketItems)
        .where(eq(ticketItems.workingOrderLineId, lineId));
      expect(item).toMatchObject({
        stationId: venue.stations.fryer,
        requestedAt: AT,
        firedAt: AT,
        queuedAt: iso(14),
        passControlled: false,
      });
      expect(await longWait(tx, venue, minutes(16))).toEqual([]);
      vi.setSystemTime(new Date(minutes(16)));
      expect((await floorRow(tx, venue)).timingBand).toBe("fresh");
    });
  });

  it("gives no long wait for a dish waiting for the pass once it is served", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    const { venue, lineId } = await burgerAtGrill(true);
    await withTransaction(db, async (tx) => {
      const [party] = await tx
        .select({ revision: parties.revision })
        .from(parties)
        .where(eq(parties.id, venue.party.partyId));
      await markServed(tx, venue.cfg, venue.party.partyId, [{ lineId, quantity: "1" }], {
        operatorId: OPERATOR,
        submissionId: randomUUID(),
        expectedPartyRevision: party!.revision,
      });
      expect(await longWait(tx, venue, minutes(16))).toEqual([]);
    });
  });

  it("gives no long wait for a requested item made here", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    const { venue, itemId } = await burgerAtGrill(true);
    await withTransaction(db, async (tx) => {
      await tx.update(ticketItems).set({ madeHere: true }).where(eq(ticketItems.id, itemId));
      expect(await longWait(tx, venue, minutes(16))).toEqual([]);
    });
  });

  it("gives the floor read the same band as the party signals, waiting and released", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    const { venue, itemId } = await burgerAtGrill(true);
    await withTransaction(db, async (tx) => {
      vi.setSystemTime(new Date(minutes(16)));
      const waiting = await floorRow(tx, venue);
      expect(waiting.timingBand).toBe("overdue");
      expect(
        await readCourseLateness(tx, await readCurrentOrders(tx, venue.party.partyId), Date.now()),
      ).toMatchObject([{ band: waiting.timingBand, waitingSince: waiting.waitingSince }]);
      expect(waiting.signals.filter((signal) => signal.kind === "long_wait")).toEqual([
        { kind: "long_wait", band: "overdue" },
      ]);

      await releasedAt(tx, itemId, iso(14));
      const released = await floorRow(tx, venue);
      expect(released.timingBand).toBe("overdue");
      expect(
        await readCourseLateness(tx, await readCurrentOrders(tx, venue.party.partyId), Date.now()),
      ).toMatchObject([{ band: released.timingBand, waitingSince: released.waitingSince }]);
      expect(released.signals.filter((signal) => signal.kind === "long_wait")).toEqual([
        { kind: "long_wait", band: "overdue" },
      ]);
    });
  });

  it("gives the floor the wait and station of a dish in the worst band", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    vi.setSystemTime(new Date(minutes(2)));
    const { venue } = await burgerAtGrill(false);
    await withTransaction(db, async (tx) => {
      await tx
        .update(kitchenStations)
        .set({ warmAfterMinutes: 2, overdueAfterMinutes: 4, forgottenAfterMinutes: 7 })
        .where(eq(kitchenStations.id, venue.stations.fryer));
      for (const [fired, product] of [
        [12, venue.products.chips],
        [13, venue.products.onionRings],
      ] as const) {
        vi.setSystemTime(new Date(minutes(fired)));
        await placeGroups(tx, venue.cfg, venue.party.partyId, {
          operatorId: OPERATOR,
          groups: [
            {
              lines: [{ menuItemId: venue.tables.offerFor(product), quantity: "1" }],
              release: "fire",
            },
          ],
        });
      }
      vi.setSystemTime(new Date(minutes(16)));
      expect(await floorRow(tx, venue)).toMatchObject({
        timingBand: "overdue",
        waitingSince: iso(2),
        waitingStationName: "Grill",
      });
      vi.setSystemTime(new Date(minutes(20)));
      expect(await floorRow(tx, venue)).toMatchObject({
        timingBand: "forgotten",
        waitingSince: "2026-03-14T12:12:00.000Z",
        waitingStationName: "Fryer",
      });
    });
  });

  it("marks the counter's tab list waiting long for a bill whose dish waits for the pass", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    const { venue } = await burgerAtGrill(true);
    await withTransaction(db, async (tx) => {
      const signals = await readBillSignals(tx, [venue.party.tabId], minutes(16));
      expect(signals.get(venue.party.tabId)).toEqual([{ kind: "long_wait", band: "overdue" }]);
    });
  });
});

describe("the floor names the course of the late dish", () => {
  it("names the dish’s course when a newer Forgotten extra outranks it", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    const venue = await setupSplitExtrasVenue();
    await withTransaction(db, async (tx) => {
      for (const [station, limits] of [
        [venue.stations.grill, [5, 15, 30]],
        [venue.stations.fryer, [2, 4, 7]],
      ] as const)
        await tx
          .update(kitchenStations)
          .set({
            warmAfterMinutes: limits[0],
            overdueAfterMinutes: limits[1],
            forgottenAfterMinutes: limits[2],
          })
          .where(eq(kitchenStations.id, station));
      const mains = await createCourse(tx, { name: "Mains" });
      await placeGroups(tx, venue.cfg, venue.party.partyId, {
        operatorId: OPERATOR,
        groups: [
          {
            lines: [
              {
                menuItemId: venue.tables.offerFor(venue.products.burger),
                quantity: "1",
                courseId: mains.id,
                extras: [
                  {
                    listId: venue.lists.burger,
                    picks: [{ productId: venue.products.chips, quantity: 1 }],
                  },
                ],
              },
            ],
            release: "fire",
          },
        ],
      });
      await tx
        .update(ticketItems)
        .set({ queuedAt: iso(2) })
        .where(eq(ticketItems.stationId, venue.stations.fryer));
      const orders = await readCurrentOrders(tx, venue.party.partyId);
      expect(await readCourseLateness(tx, orders, minutes(20))).toMatchObject([
        { courseId: mains.id, band: "forgotten", waitingSince: iso(2) },
      ]);
      expect(await readCourseLateness(tx, orders, minutes(31))).toMatchObject([
        { courseId: mains.id, band: "forgotten", waitingSince: AT },
      ]);
      vi.setSystemTime(new Date(minutes(20)));
      expect(await floorRow(tx, venue)).toMatchObject({
        timingBand: "forgotten",
        waitingStationName: "Fryer",
        waitingCourseName: "Mains",
      });
      await tx
        .update(workingOrderLines)
        .set({ servedAt: iso(20) })
        .where(eq(workingOrderLines.productId, venue.products.chips));
      expect(await floorRow(tx, venue)).toMatchObject({
        timingBand: "overdue",
        waitingStationName: "Grill",
        waitingCourseName: "Mains",
      });
    });
  });

  it("names no course for a late dish sent without one", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    const { venue } = await burgerAtGrill(false);
    await withTransaction(db, async (tx) => {
      vi.setSystemTime(new Date(minutes(20)));
      const row = await floorRow(tx, venue);
      expect(row).toMatchObject({ timingBand: "overdue", waitingStationName: "Grill" });
      expect(row).not.toHaveProperty("waitingCourseName");
    });
  });
});
