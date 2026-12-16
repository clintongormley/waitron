import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import {
  kitchenPrintJobLines,
  lineServiceCancellations,
  parties,
  ticketItems,
  workingOrderLines,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { setRoutingCell } from "@waitron/venue-service";
import { createStation } from "./kitchen.js";
import { readLineCancellations } from "./line-service-state.js";
import {
  billWith,
  inTx,
  provisionAdjustmentVenue,
  type AdjustmentVenue,
} from "./testing/adjustment-venue.js";
import {
  carveOffLines,
  splitLinesWithinOrder,
  splitUnitsWithinOrder,
} from "./working-order-transfer.js";
import { readOrderStateCounts } from "./order-state-counts.js";
import { markServed, unmarkServed } from "./working-order-serving.js";
import { createOpenOrder } from "./working-order-open.js";

const AT = "2026-10-17T09:00:00.000Z";
let venue: AdjustmentVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionAdjustmentVenue(db);
    await inTx(venue, async (tx) => {
      const station = await createStation(tx, { name: "Extra station" });
      await setRoutingCell(
        tx,
        { row: { kind: "product", productId: venue.olivesId }, zoneId: null },
        { kind: "station", stationId: station.id },
      );
    });
  },
});

async function fixture(
  quantity = 3,
  cancelled = 2,
  served = 0,
  stage: "hold" | "fire" | "preparing" | "ready" = "fire",
) {
  const order = await billWith(venue, [{ name: "Pizza", quantity: String(quantity), olives: 2 }], {
    release: stage === "hold" ? "hold" : "fire",
    shape: "grouped",
  });
  return inTx(venue, async (tx) => {
    const rows = await tx
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, order.billId))
      .orderBy(workingOrderLines.lineNo);
    const parent = rows[0]!;
    await tx.insert(lineServiceCancellations).values({
      lineId: parent.id,
      quantity: cancelled * 1000,
      cancelledAt: AT,
      wasStarted: true,
      actorId: venue.staffId,
    });
    for (const row of rows) {
      const perDish = row.parentLineId === null ? 1 : 2;
      await tx
        .update(workingOrderLines)
        .set({
          servedQuantity: served * perDish * 1000,
          servedAt: served > 0 && served === quantity - cancelled ? AT : null,
        })
        .where(eq(workingOrderLines.id, row.id));
      if (quantity === cancelled) {
        await tx.delete(ticketItems).where(eq(ticketItems.workingOrderLineId, row.id));
      } else {
        await tx
          .update(ticketItems)
          .set({
            quantity: (quantity - cancelled) * perDish * 1000,
            state: stage === "preparing" || stage === "ready" ? stage : "queued",
            preparingAt: stage === "preparing" || stage === "ready" ? AT : null,
            readyAt: stage === "ready" ? AT : null,
          })
          .where(eq(ticketItems.workingOrderLineId, row.id));
      }
    }
    return { ...order, parent, rows };
  });
}

async function emptyBill(partyId: string) {
  const id = randomUUID();
  await inTx(venue, (tx) =>
    createOpenOrder(tx, venue.cfg, id, [], null, { partyId, zoneId: venue.tables.zoneId }),
  );
  return id;
}

async function projection(billId: string) {
  return inTx(venue, async (tx) => {
    const rows = await tx
      .select({
        id: workingOrderLines.id,
        parentId: workingOrderLines.parentLineId,
        quantity: workingOrderLines.quantity,
        served: workingOrderLines.servedQuantity,
        servedAt: workingOrderLines.servedAt,
        total: workingOrderLines.lineTotal,
        ticket: ticketItems.quantity,
        state: ticketItems.state,
        firedAt: ticketItems.firedAt,
      })
      .from(workingOrderLines)
      .leftJoin(ticketItems, eq(ticketItems.workingOrderLineId, workingOrderLines.id))
      .where(eq(workingOrderLines.workingOrderId, billId))
      .orderBy(workingOrderLines.lineNo);
    const cancelled = await readLineCancellations(
      tx,
      rows.map((row) => row.id),
    );
    return rows.map((row) => ({ ...row, cancelled: cancelled.get(row.id) ?? 0 }));
  });
}

describe("moving portions of a partly served dish", () => {
  async function setup() {
    const order = await fixture(4, 1, 0);
    async function serve(at: string, quantity: string, command = markServed) {
      vi.setSystemTime(new Date(at));
      await inTx(venue, async (tx) => {
        const [party] = await tx.select().from(parties).where(eq(parties.id, order.partyId));
        await command(tx, venue.cfg, order.partyId, [{ lineId: order.parent.id, quantity }], {
          expectedPartyRevision: party!.revision,
          submissionId: randomUUID(),
          operatorId: venue.staffId,
        });
      });
    }
    async function move(at: string, portionState: "served" | "unserved") {
      vi.setSystemTime(new Date(at));
      await inTx(venue, (tx) =>
        splitLinesWithinOrder(
          tx,
          venue.cfg,
          order.billId,
          [{ lineNo: order.parent.lineNo, quantity: "1" }],
          { splitExtras: true, portionState },
        ),
      );
      return (await projection(order.billId)).map((row) => row.servedAt);
    }
    return { serve, move, billId: order.billId };
  }

  it("keeps the original serving time when moving one served dish and its extras", async () => {
    const { serve, move, billId } = await setup();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      await serve(AT, "1");
      const counts = await inTx(venue, (tx) => readOrderStateCounts(tx, [billId]));
      expect(counts.get(billId)).toMatchObject({ ordered: 3, waiting: 2 });
      expect(await move("2026-10-17T09:15:00.000Z", "served")).toEqual([null, null, AT, AT]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the latest Serve through Undo and moving the last unserved portion", async () => {
    const { serve, move } = await setup();
    const latest = "2026-10-17T09:10:00.000Z";
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      await serve(AT, "2");
      await serve(latest, "1");
      await serve("2026-10-17T09:12:00.000Z", "1", unmarkServed);
      expect(await move("2026-10-17T09:15:00.000Z", "served")).toEqual([
        null,
        null,
        latest,
        latest,
      ]);
      expect(await move("2026-10-17T09:20:00.000Z", "unserved")).toEqual([
        latest,
        latest,
        latest,
        latest,
        null,
        null,
      ]);
    } finally {
      vi.useRealTimers();
    }
  });
});

it.each([
  { state: "served", leftServed: 0, movedServed: 1000 },
  { state: "unserved", leftServed: 1000, movedServed: 0 },
] as const)(
  "splits a $state portion with its extras and leaves cancellations in place",
  async ({ state, leftServed, movedServed }) => {
    const order = await fixture(4, 1, 1);
    await inTx(venue, (tx) =>
      splitLinesWithinOrder(
        tx,
        venue.cfg,
        order.billId,
        [{ lineNo: order.parent.lineNo, quantity: "1" }],
        { splitExtras: true, portionState: state },
      ),
    );
    expect(
      (await projection(order.billId)).map(({ quantity, cancelled, served, ticket }) => ({
        quantity,
        cancelled,
        served,
        ticket,
      })),
    ).toEqual([
      { quantity: 3000, cancelled: 1000, served: leftServed, ticket: 2000 },
      { quantity: 6000, cancelled: 2000, served: 2 * leftServed, ticket: 4000 },
      { quantity: 1000, cancelled: 0, served: movedServed, ticket: 1000 },
      { quantity: 2000, cancelled: 0, served: 2 * movedServed, ticket: 2000 },
    ]);
  },
);

describe("financial splits with charged service cancellations", () => {
  it.each([
    { stage: "hold", state: "queued", fired: false },
    { stage: "fire", state: "queued", fired: true },
    { stage: "preparing", state: "preparing", fired: true },
    { stage: "ready", state: "ready", fired: true },
  ] as const)(
    "leaves one active dish and two extras on the $stage source when two cancelled dishes split off",
    async ({ stage, state, fired }) => {
      const order = await fixture(3, 2, 0, stage);
      const split = await inTx(venue, (tx) =>
        splitLinesWithinOrder(
          tx,
          venue.cfg,
          order.billId,
          [{ lineNo: order.parent.lineNo, quantity: "2" }],
          { splitExtras: true },
        ),
      );
      const targetId = split.get(order.parent.id)!.id;
      const rows = await projection(order.billId);
      expect(
        rows.map(({ quantity, cancelled, served, ticket }) => ({
          quantity,
          cancelled,
          served,
          ticket,
        })),
      ).toEqual([
        { quantity: 1000, cancelled: 0, served: 0, ticket: 1000 },
        { quantity: 2000, cancelled: 0, served: 0, ticket: 2000 },
        { quantity: 2000, cancelled: 2000, served: 0, ticket: null },
        { quantity: 4000, cancelled: 4000, served: 0, ticket: null },
      ]);
      expect(rows[2]!.id).toBe(targetId);
      expect(rows[3]!.parentId).toBe(targetId);
      expect(rows.map(({ total }) => total)).toEqual([900, 300, 1800, 600]);
      expect(rows.slice(0, 2).map((row) => row.state)).toEqual([state, state]);
      expect(rows.slice(0, 2).map((row) => row.firedAt !== null)).toEqual([fired, fired]);
      expect(
        await venue.db
          .select()
          .from(kitchenPrintJobLines)
          .where(
            inArray(
              kitchenPrintJobLines.workingOrderLineId,
              rows.slice(2).map((row) => row.id),
            ),
          ),
      ).toEqual([]);
    },
  );

  it("refuses a line the order does not hold, and an extra named on its own", async () => {
    const order = await fixture();
    const carve = (lineNo: number) =>
      inTx(venue, (tx) =>
        carveOffLines(tx, venue.cfg, order.billId, order.billId, [{ lineNo, quantity: "1" }], {
          splitExtras: true,
        }),
      );
    await expect(carve(99)).rejects.toMatchObject({
      code: "tab.line_not_found",
      params: { tabId: order.billId, lineNo: 99 },
    });
    const extra = order.rows.find((row) => row.parentLineId !== null)!;
    await expect(carve(extra.lineNo)).rejects.toMatchObject({
      code: "tab.transfer_modifier_line",
      params: { tabId: order.billId, lineNo: extra.lineNo },
    });
    expect((await projection(order.billId)).map(({ quantity }) => quantity)).toEqual([3000, 6000]);
  });

  it("cuts part of a line only within its order", async () => {
    const order = await fixture();
    const billId = await emptyBill(order.partyId);
    await expect(
      inTx(venue, (tx) =>
        carveOffLines(
          tx,
          venue.cfg,
          order.billId,
          billId,
          [{ lineNo: order.parent.lineNo, quantity: "2" }],
          { splitExtras: true },
        ),
      ),
    ).rejects.toThrow("a part of a line is cut only within its order");
    expect(await projection(billId)).toEqual([]);
    expect((await projection(order.billId)).map(({ quantity }) => quantity)).toEqual([3000, 6000]);
  });

  it("moves the cancelled financial portion to another bill without moving active kitchen work", async () => {
    const order = await fixture();
    const billId = await emptyBill(order.partyId);
    const moved = await inTx(venue, (tx) =>
      carveOffLines(
        tx,
        venue.cfg,
        order.billId,
        order.billId,
        [{ lineNo: order.parent.lineNo, quantity: "2" }],
        { splitExtras: true },
      ),
    );
    await inTx(venue, (tx) =>
      carveOffLines(
        tx,
        venue.cfg,
        order.billId,
        billId,
        [{ lineNo: [...moved.splitLines.values()][0]!.lineNo }],
        {},
      ),
    );
    expect(
      await inTx(venue, (tx) =>
        tx
          .select({ id: ticketItems.id })
          .from(ticketItems)
          .where(
            inArray(
              ticketItems.workingOrderLineId,
              [...moved.splitLines.values()].map(({ id }) => id),
            ),
          ),
      ),
    ).toEqual([]);
    const source = await projection(order.billId);
    const target = await projection(billId);
    expect(
      source.map(({ quantity, cancelled, ticket, total }) => ({
        quantity,
        cancelled,
        ticket,
        total,
      })),
    ).toEqual([
      { quantity: 1000, cancelled: 0, ticket: 1000, total: 900 },
      { quantity: 2000, cancelled: 0, ticket: 2000, total: 300 },
    ]);
    expect(
      target.map(({ quantity, cancelled, ticket, total }) => ({
        quantity,
        cancelled,
        ticket,
        total,
      })),
    ).toEqual([
      { quantity: 2000, cancelled: 2000, ticket: null, total: 1800 },
      { quantity: 4000, cancelled: 4000, ticket: null, total: 600 },
    ]);
  });

  it("preserves cancellation, physical serving and active tickets on a mixed moved portion", async () => {
    const order = await fixture(4, 1, 1);
    await inTx(venue, (tx) =>
      splitLinesWithinOrder(
        tx,
        venue.cfg,
        order.billId,
        [{ lineNo: order.parent.lineNo, quantity: "3" }],
        { splitExtras: true },
      ),
    );
    const rows = await projection(order.billId);
    expect(
      rows.map(({ quantity, cancelled, served, ticket }) => ({
        quantity,
        cancelled,
        served,
        ticket,
      })),
    ).toEqual([
      { quantity: 1000, cancelled: 0, served: 1000, ticket: 1000 },
      { quantity: 2000, cancelled: 0, served: 2000, ticket: 2000 },
      { quantity: 3000, cancelled: 1000, served: 0, ticket: 2000 },
      { quantity: 6000, cancelled: 2000, served: 0, ticket: 4000 },
    ]);
    expect(rows[0]!.servedAt).toEqual(expect.any(String));
    expect(rows[1]!.servedAt).toEqual(expect.any(String));
    expect(rows.slice(2).map((row) => row.servedAt)).toEqual([null, null]);
    expect(rows.map((row) => row.total)).toEqual([900, 300, 2700, 900]);
  });

  it("keeps identities and service state when the whole family moves", async () => {
    const order = await fixture();
    const billId = await emptyBill(order.partyId);
    await inTx(venue, (tx) =>
      carveOffLines(tx, venue.cfg, order.billId, billId, [{ lineNo: order.parent.lineNo }], {
        splitExtras: true,
      }),
    );
    expect(await projection(order.billId)).toEqual([]);
    const rows = await projection(billId);
    expect(rows.map((row) => row.id)).toEqual(order.rows.map((row) => row.id));
    expect(
      rows.map(({ quantity, cancelled, ticket, total }) => ({
        quantity,
        cancelled,
        ticket,
        total,
      })),
    ).toEqual([
      { quantity: 3000, cancelled: 2000, ticket: 1000, total: 2700 },
      { quantity: 6000, cancelled: 4000, ticket: 2000, total: 900 },
    ]);
  });

  it("keeps a completed active remainder while cancellation remains on the source", async () => {
    const order = await fixture(3, 2, 1);
    await inTx(venue, (tx) =>
      splitLinesWithinOrder(
        tx,
        venue.cfg,
        order.billId,
        [{ lineNo: order.parent.lineNo, quantity: "1" }],
        { splitExtras: true },
      ),
    );
    const rows = await projection(order.billId);
    expect(
      rows.map(({ quantity, cancelled, served, ticket, servedAt }) => ({
        quantity,
        cancelled,
        served,
        ticket,
        servedAt,
      })),
    ).toEqual([
      { quantity: 2000, cancelled: 1000, served: 1000, ticket: 1000, servedAt: AT },
      { quantity: 4000, cancelled: 2000, served: 2000, ticket: 2000, servedAt: AT },
      { quantity: 1000, cancelled: 1000, served: 0, ticket: null, servedAt: null },
      { quantity: 2000, cancelled: 2000, served: 0, ticket: null, servedAt: null },
    ]);
    expect(rows.map((row) => row.total)).toEqual([1800, 600, 900, 300]);
  });

  it("splits a family with no active kitchen work without recreating any ticket", async () => {
    const order = await fixture(3, 3);
    await inTx(venue, (tx) =>
      splitLinesWithinOrder(
        tx,
        venue.cfg,
        order.billId,
        [{ lineNo: order.parent.lineNo, quantity: "2" }],
        { splitExtras: true },
      ),
    );
    const rows = await projection(order.billId);
    expect(
      rows.map(({ quantity, cancelled, served, ticket, servedAt }) => ({
        quantity,
        cancelled,
        served,
        ticket,
        servedAt,
      })),
    ).toEqual([
      { quantity: 1000, cancelled: 1000, served: 0, ticket: null, servedAt: null },
      { quantity: 2000, cancelled: 2000, served: 0, ticket: null, servedAt: null },
      { quantity: 2000, cancelled: 2000, served: 0, ticket: null, servedAt: null },
      { quantity: 4000, cancelled: 4000, served: 0, ticket: null, servedAt: null },
    ]);
  });

  it("carries cancellation-first allocation through every repeated unit split", async () => {
    const { billId } = await billWith(venue, [{ name: "Burger", quantity: "5" }], {
      shape: "grouped",
    });
    const [parent] = await venue.db
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId));
    await inTx(venue, async (tx) => {
      await tx.insert(lineServiceCancellations).values({
        lineId: parent!.id,
        quantity: 2000,
        cancelledAt: AT,
        wasStarted: true,
        actorId: venue.staffId,
      });
      await tx
        .update(ticketItems)
        .set({ quantity: 3000 })
        .where(eq(ticketItems.workingOrderLineId, parent!.id));
      await splitUnitsWithinOrder(tx, venue.cfg, billId, parent!.lineNo);
    });
    const rows = await projection(billId);
    expect(
      rows.map(({ quantity, cancelled, ticket }) => ({ quantity, cancelled, ticket })),
    ).toEqual([
      { quantity: 1000, cancelled: 0, ticket: 1000 },
      { quantity: 1000, cancelled: 1000, ticket: null },
      { quantity: 1000, cancelled: 1000, ticket: null },
      { quantity: 1000, cancelled: 0, ticket: 1000 },
      { quantity: 1000, cancelled: 0, ticket: 1000 },
    ]);
    expect(rows.map((row) => row.total)).toEqual([1200, 1200, 1200, 1200, 1200]);
  });
});
