import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { eq, sql, inArray } from "drizzle-orm";
import { kitchenStations, ticketItems } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { computeOverdueOrders } from "@waitron/reporting";
import { createStation } from "./kitchen.js";
import { fireGroup } from "./order-group-release.js";
import { readCurrentOrders } from "./order-group-reads.js";
import { readCourseLateness, readBillSignals } from "./table-signals.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import {
  BEER,
  commandFor,
  floorRow,
  inTx,
  OPERATOR,
  order,
  seat,
  seatWithNoAllergies,
  setupPartyVenue,
} from "./testing/party-venue.js";
import { routeProductTo } from "./testing/zone-offers.js";
import { listStationQueue } from "./working-order-station-queue.js";
import { readScopedPassBoard } from "./pass-board.js";
import { passBand, queueBands, boardItems, EVERY } from "./testing/pass-board-probe.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
afterEach(() => vi.restoreAllMocks());

describe("each station's own minutes across consumers", () => {
  it.each([
    [1, "fresh", "fresh", "fresh", "fresh"],
    [2, "warm", "fresh", "overdue", "fresh"],
    [4, "overdue", "warm", "overdue", "overdue"],
    [6, "forgotten", "overdue", "forgotten", "overdue"],
    [7, "forgotten", "forgotten", "forgotten", "forgotten"],
  ] as const)(
    "classifies age %i by each station's own minutes, including an inactive station's work",
    async (age, kitchenBand, barBand, kitchenFloor, barFloor) => {
      const v = await setupPartyVenue(suite.db);
      const now = Date.now();
      vi.spyOn(Date, "now").mockReturnValue(now);
      const { kitchenId, barId } = await inTx(v, async (tx) => {
        const [kitchen] = await tx
          .select({ id: kitchenStations.id })
          .from(kitchenStations)
          .where(eq(kitchenStations.isDefault, true));
        await tx
          .update(kitchenStations)
          .set({ warmAfterMinutes: 2, overdueAfterMinutes: 4, forgottenAfterMinutes: 6 })
          .where(eq(kitchenStations.id, kitchen!.id));
        const bar = await createStation(tx, { name: "Bar" });
        await tx
          .update(kitchenStations)
          .set({ warmAfterMinutes: 3, overdueAfterMinutes: 5, forgottenAfterMinutes: 7 })
          .where(eq(kitchenStations.id, bar.id));
        await routeProductTo(tx, v.productId(BEER), bar.id);
        return { kitchenId: kitchen!.id, barId: bar.id };
      });
      const first = await v.table("Kitchen table");
      const second = await v.table("Bar table");
      const a = await seat(v, first);
      const b = await seat(v, second);
      await order(v, a.tabId, "Burger");
      await order(v, b.tabId, BEER);
      await inTx(v, async (tx) => {
        await tx.update(ticketItems).set({ queuedAt: new Date(now - age * 60_000).toISOString() });
        await tx
          .update(kitchenStations)
          .set({ active: false })
          .where(eq(kitchenStations.id, barId));
        for (const [stationId, billId, band, floorBand, thresholds] of [
          [
            kitchenId,
            a.tabId,
            kitchenBand,
            kitchenFloor,
            { warmAfterMinutes: 2, overdueAfterMinutes: 4, forgottenAfterMinutes: 6 },
          ],
          [
            barId,
            b.tabId,
            barBand,
            barFloor,
            { warmAfterMinutes: 3, overdueAfterMinutes: 5, forgottenAfterMinutes: 7 },
          ],
        ] as const) {
          const [queue] = await listStationQueue(tx, stationId);
          expect.soft(queue!.thresholds).toEqual(thresholds);
          expect.soft(queue!.items[0]).not.toHaveProperty("band");
          expect.soft(queueBands(queue!)[0]).toBe(band);
          const passItems = boardItems(await readScopedPassBoard(tx, EVERY)).filter(
            (item) => item.orderId === billId,
          );
          expect.soft(passItems.map((item) => passBand(item, Date.now()))).toEqual([band]);
          expect.soft(passItems[0]!.thresholds).toEqual(thresholds);
          expect.soft(passItems[0]).not.toHaveProperty("band");
          const signals = await readBillSignals(tx, [billId], now);
          expect
            .soft(signals.get(billId))
            .toEqual(floorBand === "fresh" ? [] : [{ kind: "long_wait", band: floorBand }]);
        }
        const overdue = await computeOverdueOrders(tx);
        expect.soft(overdue.map((row) => ({ id: row.orderId, band: row.band }))).toEqual(
          [
            [a.tabId, kitchenBand],
            [b.tabId, barBand],
          ]
            .filter(([, band]) => band === "overdue" || band === "forgotten")
            .map(([id, band]) => ({ id, band })),
        );
      });
      for (const [tableId, band] of [
        [first, kitchenFloor],
        [second, barFloor],
      ] as const) {
        const row = await floorRow(v, tableId);
        expect.soft(row.timingBand).toBe(band);
        expect.soft(row.signals).toEqual(band === "fresh" ? [] : [{ kind: "long_wait", band }]);
      }
    },
  );

  it("shows food on its way from five minutes only while the station's limit is later", async () => {
    const v = await setupPartyVenue(suite.db);
    const table = await v.table("Grill");
    const { partyId, tabId } = await seat(v, table);
    await order(v, tabId, "Burger");
    const now = Date.now();
    const waitingSince = new Date(now - 5 * 60_000).toISOString();
    await inTx(v, (tx) => tx.update(ticketItems).set({ queuedAt: waitingSince }));
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    expect.soft(await floorRow(v, table)).toMatchObject({
      timingBand: "overdue",
      waitingSince,
      signals: [{ kind: "long_wait", band: "overdue" }],
    });
    await inTx(v, (tx) => tx.update(kitchenStations).set({ warmAfterMinutes: 8 }));
    expect.soft(await floorRow(v, table)).toMatchObject({
      timingBand: "warm",
      waitingSince,
      signals: [{ kind: "long_wait", band: "warm" }],
    });
    const orders = await inTx(v, (tx) => readCurrentOrders(tx, partyId));
    expect(await inTx(v, (tx) => readCourseLateness(tx, orders, now))).toEqual([]);
    clock.mockReturnValue(now - 1);
    expect.soft(await floorRow(v, table)).toMatchObject({ timingBand: "fresh", signals: [] });
  });

  it("a change to a station's minutes reclassifies its live work in every reader", async () => {
    const v = await setupPartyVenue(suite.db);
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now);
    const tableId = await v.table("Own minutes");
    const { tabId } = await seat(v, tableId);
    const [station] = await inTx(v, (tx) =>
      tx
        .select({ id: kitchenStations.id })
        .from(kitchenStations)
        .where(eq(kitchenStations.isDefault, true)),
    );
    await order(v, tabId, "Burger");
    await inTx(v, (tx) =>
      tx.update(ticketItems).set({ queuedAt: new Date(now - 6 * 60_000).toISOString() }),
    );
    const reads = async () => {
      const readers = await inTx(v, async (tx) => ({
        queue: queueBands((await listStationQueue(tx, station!.id))[0]!)[0],
        pass: boardItems(await readScopedPassBoard(tx, EVERY))
          .filter((item) => item.orderId === tabId)
          .map((item) => passBand(item, Date.now())),
        signals: (await readBillSignals(tx, [tabId], now)).get(tabId),
        overdue: (await computeOverdueOrders(tx)).map((row) => ({
          id: row.orderId,
          band: row.band,
        })),
      }));
      return { ...readers, floor: (await floorRow(v, tableId)).timingBand };
    };
    expect(await reads()).toEqual({
      queue: "warm",
      pass: ["warm"],
      signals: [{ kind: "long_wait", band: "overdue" }],
      overdue: [],
      floor: "overdue",
    });
    await inTx(v, (tx) =>
      tx
        .update(kitchenStations)
        .set({ warmAfterMinutes: 2, overdueAfterMinutes: 4, forgottenAfterMinutes: 6 })
        .where(eq(kitchenStations.id, station!.id)),
    );
    expect(await reads()).toEqual({
      queue: "forgotten",
      pass: ["forgotten"],
      signals: [{ kind: "long_wait", band: "forgotten" }],
      overdue: [{ id: tabId, band: "forgotten" }],
      floor: "forgotten",
    });
  });

  it("ages a released held group's dish from its release on the kitchen's boards and the overdue report", async () => {
    const v = await setupPartyVenue(suite.db);
    const { partyId, tabId } = await seatWithNoAllergies(v, await v.table("Held"));
    const placed = await inTx(v, (tx) =>
      placeGroups(tx, v.cfg, partyId, {
        groups: [{ lines: [{ menuItemId: v.item("Burger"), quantity: "1" }], release: "hold" }],
        operatorId: OPERATOR,
      }),
    );
    const heldAt = new Date(Date.now() - 20 * 60_000).toISOString();
    await inTx(v, (tx) =>
      tx
        .update(ticketItems)
        .set({ queuedAt: heldAt })
        .where(
          inArray(
            ticketItems.workingOrderLineId,
            sql`(select id from working_order_lines where working_order_id = ${tabId})`,
          ),
        ),
    );
    const fire = { submissionId: randomUUID(), ...(await commandFor(v, partyId)) };
    await inTx(v, (tx) => fireGroup(tx, v.cfg, partyId, placed.groups[0]!.id, fire));

    await inTx(v, async (tx) => {
      const [kitchen] = await tx
        .select({ id: kitchenStations.id })
        .from(kitchenStations)
        .where(eq(kitchenStations.isDefault, true));
      const [card] = await listStationQueue(tx, kitchen!.id);
      expect(card!.queuedAt > heldAt).toBe(true);
      expect(queueBands(card!)).toEqual(["fresh"]);
      expect(
        boardItems(await readScopedPassBoard(tx, EVERY)).map((item) => passBand(item, Date.now())),
      ).toEqual(["fresh"]);
      expect(await computeOverdueOrders(tx)).toEqual([]);
    });
  });
});
