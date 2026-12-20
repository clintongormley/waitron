import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { eq, sql, inArray } from "drizzle-orm";
import {
  CORE_MIGRATIONS,
  kitchenStations,
  parties,
  ticketItems,
  withTransaction,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  seedFiredLine,
  seedFiredOrder,
  seedKitchenStation,
  seedNodeAndSeries,
  seedOpenOrder,
  seedPartyAt,
  seedVenueWithSeries,
} from "../test/fixtures.js";
import type { SeededVenue } from "../test/fixtures.js";
import { computeOverdueOrders } from "./overdue-orders.js";
import type { OverdueOrder } from "./types.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS], timeoutMs: 60_000 });

let venue: SeededVenue;
let stationId: string;

beforeEach(async () => {
  venue = await seedVenueWithSeries(suite.db);
  stationId = await seedKitchenStation(suite.db, {
    name: "Kitchen",
  });
});

function run(): Promise<OverdueOrder[]> {
  return withTransaction(suite.db, async (tx) => {
    return computeOverdueOrders(tx);
  });
}

describe("computeOverdueOrders", () => {
  it("does not age made-here drinks but still reports an old kitchen item", async () => {
    const bar = await seedKitchenStation(suite.db, {
      name: "Bar",
      isDefault: false,
    });
    const { orderId } = await seedFiredOrder(
      suite.db,
      {
        deviceId: venue.deviceId,
        nodeId: venue.nodeId,
        stationId: bar,
      },
      { orderNumber: 1, ageMinutes: 20 },
    );
    await suite.db
      .update(ticketItems)
      .set({ madeHere: true })
      .where(
        inArray(
          ticketItems.workingOrderLineId,
          sql`(select id from working_order_lines where working_order_id = ${orderId})`,
        ),
      );
    await seedFiredLine(
      suite.db,
      { nodeId: venue.nodeId, stationId },
      {
        orderId,
        lineNo: 2,
        ageMinutes: 11,
      },
    );
    const rows = await run();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ orderId, stationName: "Kitchen", band: "overdue" });
    expect(rows[0]!.ageMinutes).toBeLessThan(15);
  });
  it("reads the line's station's own minutes", async () => {
    await suite.db
      .update(kitchenStations)
      .set({ warmAfterMinutes: 2, overdueAfterMinutes: 4, forgottenAfterMinutes: 6 })
      .where(eq(kitchenStations.id, stationId));
    const { orderId } = await seedFiredOrder(
      suite.db,
      {
        deviceId: venue.deviceId,
        nodeId: venue.nodeId,
        stationId,
      },
      { orderNumber: 1, ageMinutes: 5 },
    );
    const rows = await run();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ orderId, band: "overdue" });
  });
  it("returns only overdue/forgotten orders, worst-first, with the right station + age; drops fresh and served lines", async () => {
    // Default thresholds (5/10/15): 11 min -> overdue, 16 min -> forgotten, 2 min -> fresh (excluded).
    const overdue = await seedFiredOrder(
      suite.db,
      {
        deviceId: venue.deviceId,
        nodeId: venue.nodeId,
        stationId,
      },
      { orderNumber: 1, ageMinutes: 11 },
    );
    const forgotten = await seedFiredOrder(
      suite.db,
      {
        deviceId: venue.deviceId,
        nodeId: venue.nodeId,
        stationId,
      },
      { orderNumber: 2, ageMinutes: 16 },
    );
    await seedFiredOrder(
      suite.db,
      {
        deviceId: venue.deviceId,
        nodeId: venue.nodeId,
        stationId,
      },
      { orderNumber: 3, ageMinutes: 2 },
    );
    // A line old enough to be forgotten, but SERVED — drops off the clock entirely, so this whole
    // order (its only line served) must not appear.
    await seedFiredOrder(
      suite.db,
      {
        deviceId: venue.deviceId,
        nodeId: venue.nodeId,
        stationId,
      },
      { orderNumber: 4, ageMinutes: 20, served: true },
    );

    const rows = await run();

    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.orderId)).toEqual([forgotten.orderId, overdue.orderId]);
    expect(rows[0]).toMatchObject({
      orderId: forgotten.orderId,
      orderNumber: 2,
      stationName: "Kitchen",
      band: "forgotten",
    });
    expect(rows[0]!.ageMinutes).toBeGreaterThanOrEqual(16);
    expect(rows[1]).toMatchObject({
      orderId: overdue.orderId,
      orderNumber: 1,
      stationName: "Kitchen",
      band: "overdue",
    });
    expect(rows[1]!.ageMinutes).toBeGreaterThanOrEqual(11);
    expect(rows[1]!.ageMinutes).toBeLessThan(15);
  });

  it("reports the order's WORST unserved line, not its first — one order, two lines", async () => {
    const { orderId } = await seedFiredOrder(
      suite.db,
      {
        deviceId: venue.deviceId,
        nodeId: venue.nodeId,
        stationId,
      },
      { orderNumber: 1, ageMinutes: 2 }, // line 1: fresh
    );
    // A SECOND fired line on the SAME order, older and past forgotten — the order's band must reduce
    // to this worse line, not stay at the first (fresh) line.
    await seedFiredLine(
      suite.db,
      { nodeId: venue.nodeId, stationId },
      { orderId, lineNo: 2, ageMinutes: 16 },
    );

    const rows = await run();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ orderId, band: "forgotten" });
  });

  it("among TWO lines both at the order's worst band, reports the OLDER one (not merely one of them)", async () => {
    const { orderId } = await seedFiredOrder(
      suite.db,
      {
        deviceId: venue.deviceId,
        nodeId: venue.nodeId,
        stationId,
      },
      { orderNumber: 1, ageMinutes: 16 }, // line 1: forgotten
    );
    // A THIRD line — well past line 1's age, ALSO forgotten (the same band), so the "oldest of the
    // worst" reduction must strictly REPLACE line 1 with this one, not just keep whichever line the
    // reduce started from. This is the `line.ageMinutes > oldest.ageMinutes` branch of the reduction
    // (the tied-age test above exercises the opposite, equal-age branch).
    await seedFiredLine(
      suite.db,
      { nodeId: venue.nodeId, stationId },
      { orderId, lineNo: 2, ageMinutes: 25 },
    );

    const rows = await run();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ orderId, band: "forgotten" });
    expect(rows[0]!.ageMinutes).toBeGreaterThanOrEqual(25);
  });

  it("breaks a tied worst band (same age, different stations) by line_no, not by insertion/row-arrival order", async () => {
    // `isDefault: false` avoids colliding with the beforeEach station's own default.
    const barStationId = await seedKitchenStation(suite.db, {
      name: "Counter",
      isDefault: false,
    });
    const { orderId } = await seedOpenOrder(
      suite.db,
      { deviceId: venue.deviceId, nodeId: venue.nodeId },
      1,
    );
    // ONE shared instant for BOTH lines, as lines fired together can share; two `seedFiredLine`
    // calls each backdating from their own clock reading need not tie.
    const tiedQueuedAt = new Date(Date.now() - 11 * 60_000).toISOString();
    // Fire line_no 2 (station "Counter") FIRST and line_no 1 (station "Kitchen") SECOND — insertion order
    // is the OPPOSITE of line_no order. If the reduction ever fell back to insertion or scan order
    // instead of the query's own `queued_at, line_no` ORDER BY, this would report "Counter"; the
    // correct, line_no-ordered answer is "Kitchen" (line_no 1).
    await seedFiredLine(
      suite.db,
      { nodeId: venue.nodeId, stationId: barStationId },
      { orderId, lineNo: 2, ageMinutes: 11, queuedAt: tiedQueuedAt },
    );
    await seedFiredLine(
      suite.db,
      { nodeId: venue.nodeId, stationId },
      { orderId, lineNo: 1, ageMinutes: 11, queuedAt: tiedQueuedAt },
    );

    const rows = await run();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ orderId, band: "overdue", stationName: "Kitchen" });
  });

  it("excludes a COLLECTED order even if its worst line is forgotten (it ages until collected)", async () => {
    await seedFiredOrder(
      suite.db,
      {
        deviceId: venue.deviceId,
        nodeId: venue.nodeId,
        stationId,
      },
      { orderNumber: 1, ageMinutes: 20, status: "settled", collected: true },
    );
    expect(await run()).toEqual([]);
  });

  it("excludes an ABANDONED order even if its worst line is forgotten", async () => {
    await seedFiredOrder(
      suite.db,
      {
        deviceId: venue.deviceId,
        nodeId: venue.nodeId,
        stationId,
      },
      { orderNumber: 1, ageMinutes: 20, status: "abandoned" },
    );
    expect(await run()).toEqual([]);
  });

  it("carries the dining table's label when the order is delivered to a table", async () => {
    const seeded = await seedFiredOrder(
      suite.db,
      {
        deviceId: venue.deviceId,
        nodeId: venue.nodeId,
        stationId,
      },
      { orderNumber: 1, ageMinutes: 11, tableLabel: "12" },
    );
    const rows = await run();
    expect(rows).toEqual([expect.objectContaining({ orderId: seeded.orderId, tableLabel: "12" })]);
  });

  it("carries the order's own label with no delivery table, and the table's with one", async () => {
    const seed = {
      deviceId: venue.deviceId,
      nodeId: venue.nodeId,
      stationId,
    };
    // An order with no table, labelled.
    const check = await seedFiredOrder(suite.db, seed, { orderNumber: 1, ageMinutes: 11 });
    const tab = await seedFiredOrder(suite.db, seed, {
      orderNumber: 2,
      ageMinutes: 11,
      tableLabel: "12",
    });
    for (const [orderId, label] of [
      [check.orderId, "T1"],
      [tab.orderId, "Terrace"],
    ] as const) {
      await suite.db
        .update(workingOrders)
        .set({ label: "Former table", billName: label })
        .where(eq(workingOrders.id, orderId));
    }
    const rows = await run();
    expect(Object.fromEntries(rows.map((row) => [row.orderId, row.tableLabel]))).toEqual({
      [check.orderId]: "T1",
      [tab.orderId]: "12",
    });
  });

  it("names a party's bill after the party's active tables, in the order they joined (spec decision 9)", async () => {
    const seed = {
      deviceId: venue.deviceId,
      nodeId: venue.nodeId,
      stationId,
    };
    const { orderId } = await seedFiredOrder(suite.db, seed, { orderNumber: 1, ageMinutes: 11 });
    // Table 5 joined first: sorting by table id or by label would both put Table 4 first.
    await seedPartyAt(suite.db, { orderId }, [
      {
        id: `00000000-${randomUUID().slice(9)}`,
        label: "Table 4",
        joinedAt: "2026-09-28T20:02:00.000Z",
      },
      {
        id: `ffffffff-${randomUUID().slice(9)}`,
        label: "Table 5",
        joinedAt: "2026-09-28T20:00:00.000Z",
      },
      {
        label: "Table 3",
        joinedAt: "2026-09-28T20:01:00.000Z",
        leftAt: "2026-09-28T20:03:00.000Z",
      },
    ]);

    const rows = await run();

    expect(rows).toEqual([expect.objectContaining({ orderId, tableLabel: "Table 5, Table 4" })]);
  });

  it("drops the former place when the party holds no table", async () => {
    const seed = {
      deviceId: venue.deviceId,
      nodeId: venue.nodeId,
      stationId,
    };
    const { orderId } = await seedFiredOrder(suite.db, seed, { orderNumber: 1, ageMinutes: 11 });
    await seedPartyAt(suite.db, { orderId }, [
      {
        label: "Table 4",
        joinedAt: "2026-09-28T20:00:00.000Z",
        leftAt: "2026-09-28T20:30:00.000Z",
      },
    ]);
    await suite.db.update(workingOrders).set({ label: "Ana" }).where(eq(workingOrders.id, orderId));

    const rows = await run();

    expect(rows).toEqual([expect.objectContaining({ orderId, tableLabel: null })]);
  });

  it("names a bill left on a party combined away after the tables of the party it ended in, as the pass does", async () => {
    const seed = {
      deviceId: venue.deviceId,
      nodeId: venue.nodeId,
      stationId,
    };
    const { orderId } = await seedFiredOrder(suite.db, seed, { orderNumber: 1, ageMinutes: 11 });
    const moved = await seedPartyAt(suite.db, { orderId }, [
      {
        label: "Table 4",
        joinedAt: "2026-09-28T20:00:00.000Z",
        leftAt: "2026-09-28T20:45:00.000Z",
      },
    ]);
    await suite.db
      .update(workingOrders)
      .set({ label: "Ana", status: "settled", settledAt: "2026-09-28T20:40:00.000Z" })
      .where(eq(workingOrders.id, orderId));
    // Two merges in a row: a reader that follows only one finds the middle party, which holds no
    // table, and names the bill "Ana".
    const { orderId: middleBill } = await seedOpenOrder(suite.db, seed, 2);
    const middle = await seedPartyAt(suite.db, { orderId: middleBill }, [
      {
        label: "Table 6",
        joinedAt: "2026-09-28T20:10:00.000Z",
        leftAt: "2026-09-28T20:50:00.000Z",
      },
    ]);
    const { orderId: survivorBill } = await seedOpenOrder(suite.db, seed, 3);
    const survivor = await seedPartyAt(suite.db, { orderId: survivorBill }, [
      { label: "Table 7", joinedAt: "2026-09-28T20:20:00.000Z" },
      { label: "Table 8", joinedAt: "2026-09-28T20:21:00.000Z" },
    ]);
    const closed = { state: "closed" as const, closedAt: "2026-09-28T20:50:00.000Z" };
    await suite.db
      .update(parties)
      .set({ ...closed, mergedIntoPartyId: middle })
      .where(eq(parties.id, moved));
    await suite.db
      .update(parties)
      .set({ ...closed, mergedIntoPartyId: survivor })
      .where(eq(parties.id, middle));

    const rows = await run();

    expect(rows).toEqual([expect.objectContaining({ orderId, tableLabel: "Table 7, Table 8" })]);
  });

  it("a bare walk-up (no table) carries a null tableLabel", async () => {
    await seedFiredOrder(
      suite.db,
      {
        deviceId: venue.deviceId,
        nodeId: venue.nodeId,
        stationId,
      },
      { orderNumber: 1, ageMinutes: 11 },
    );
    const rows = await run();
    expect(rows[0]!.tableLabel).toBeNull();
  });

  it("another box's overdue order is listed", async () => {
    const nodeB = await seedNodeAndSeries(suite.db);
    const stationB = await seedKitchenStation(suite.db, {
      name: "Counter",
      isDefault: false,
    });
    const { orderId } = await seedFiredOrder(
      suite.db,
      {
        deviceId: venue.deviceId,
        nodeId: nodeB.nodeId,
        stationId: stationB,
      },
      { orderNumber: 1, ageMinutes: 20 },
    );
    expect(await run()).toEqual([expect.objectContaining({ orderId, stationName: "Counter" })]);
  });

  it("does not list a held dish, however long ago it was queued, but lists a fired one", async () => {
    const { orderId: heldOrder } = await seedOpenOrder(
      suite.db,
      { deviceId: venue.deviceId, nodeId: venue.nodeId },
      1,
    );
    await seedFiredLine(
      suite.db,
      { nodeId: venue.nodeId, stationId },
      { orderId: heldOrder, lineNo: 1, ageMinutes: 25, held: true },
    );
    const { orderId: firedOrder } = await seedFiredOrder(
      suite.db,
      { deviceId: venue.deviceId, nodeId: venue.nodeId, stationId },
      { orderNumber: 2, ageMinutes: 25 },
    );

    expect((await run()).map((r) => r.orderId)).toEqual([firedOrder]);
  });

  it("ages a pass-controlled dish from when it was requested, not when it was queued", async () => {
    const { orderId } = await seedOpenOrder(
      suite.db,
      { deviceId: venue.deviceId, nodeId: venue.nodeId },
      1,
    );
    await seedFiredLine(
      suite.db,
      { nodeId: venue.nodeId, stationId },
      { orderId, lineNo: 1, ageMinutes: 40, requestedAgeMinutes: 12 },
    );

    expect(await run()).toEqual([
      expect.objectContaining({ orderId, band: "overdue", ageMinutes: 12 }),
    ]);
  });

  it("keeps ageing a released pass-controlled dish from when it was requested", async () => {
    const { orderId } = await seedOpenOrder(
      suite.db,
      { deviceId: venue.deviceId, nodeId: venue.nodeId },
      1,
    );
    await seedFiredLine(
      suite.db,
      { nodeId: venue.nodeId, stationId },
      { orderId, lineNo: 1, ageMinutes: 2, requestedAgeMinutes: 12, released: true },
    );

    expect(await run()).toEqual([
      expect.objectContaining({ orderId, band: "overdue", ageMinutes: 12 }),
    ]);
  });

  it("returns [] when there are no ticket items at all", async () => {
    expect(await run()).toEqual([]);
  });

  it("breaks a tie (same band, same age) by order number ascending", async () => {
    // Two orders seeded with the SAME ageMinutes and default thresholds land at the identical
    // "overdue" band with (almost certainly) the identical floored age, so the primary band-rank and
    // secondary age tiebreaks both resolve to 0 and the sort falls through to order number.
    await seedFiredOrder(
      suite.db,
      {
        deviceId: venue.deviceId,
        nodeId: venue.nodeId,
        stationId,
      },
      { orderNumber: 5, ageMinutes: 11 },
    );
    await seedFiredOrder(
      suite.db,
      {
        deviceId: venue.deviceId,
        nodeId: venue.nodeId,
        stationId,
      },
      { orderNumber: 3, ageMinutes: 11 },
    );

    const rows = await run();
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.band === "overdue")).toBe(true);
    expect(rows.map((r) => r.orderNumber)).toEqual([3, 5]);
  });
});
