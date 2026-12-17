import { randomUUID } from "node:crypto";
import { ticketItemsWithBill } from "./testing/ticket-items-with-bill.js";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  kitchenStations,
  lineServiceCancellations,
  ticketItems,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { setRoutingCell } from "@waitron/venue-service";
import { createStation } from "./kitchen.js";
import { readBillSignals } from "./table-signals.js";
import { advanceTicketItem } from "./working-order-kitchen-service.js";
import { markServed, unmarkServed } from "./working-order-serving.js";
import { listTablesWithState } from "./working-order-table-state.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import {
  billWith,
  inTx,
  provisionAdjustmentVenue,
  type AdjustmentVenue,
} from "./testing/adjustment-venue.js";

let venue: AdjustmentVenue;
let extraStationId: string;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionAdjustmentVenue(db);
    extraStationId = await inTx(venue, async (tx) => {
      const station = await createStation(tx, { name: "Extra station" });
      await setRoutingCell(
        tx,
        { row: { kind: "product", productId: venue.olivesId }, zoneId: null },
        { kind: "station", stationId: station.id },
      );
      return station.id;
    });
  },
});

async function snapshot(billId: string) {
  return inTx(venue, async (tx) => ({
    orders: await tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    lines: await tx
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId))
      .orderBy(workingOrderLines.lineNo),
    items: await ticketItemsWithBill(tx)
      .where(eq(workingOrderLines.workingOrderId, billId))
      .orderBy(ticketItems.id),
  }));
}

async function signalsOf(order: { billId: string; partyId: string }) {
  return inTx(venue, async (tx) => {
    const bills = await readBillSignals(tx, [order.billId], Date.now());
    const tables = await listTablesWithState(tx);
    const table = tables.find((row) => row.party?.id === order.partyId)!;
    return {
      bill: bills.get(order.billId),
      table: table.signals.filter(
        (signal) => signal.kind === "ready" || signal.kind === "long_wait",
      ),
    };
  });
}

async function fixture({
  cancelled = 0,
  served = 0,
  weighed = false,
  extras = false,
  legacyQuantity = false,
  held = false,
  madeHere = false,
  state = "ready",
}: {
  cancelled?: number;
  served?: number;
  weighed?: boolean;
  extras?: boolean | "with-plain-dish";
  legacyQuantity?: boolean;
  held?: boolean;
  madeHere?: boolean;
  state?: "ready" | "preparing";
}) {
  const order = await billWith(
    venue,
    [
      {
        name: weighed ? "Ham" : "Pizza",
        quantity: weighed ? "0.350" : "3",
        ...(extras ? { olives: 2 } : {}),
      },
      ...(extras === "with-plain-dish" ? [{ name: "Pizza", quantity: "1" }] : []),
    ],
    { release: held ? "hold" : "fire", shape: "grouped" },
  );
  const at = new Date(Date.now() - 30 * 60_000).toISOString();
  await inTx(venue, async (tx) => {
    const lines = await tx
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, order.billId))
      .orderBy(workingOrderLines.lineNo);
    const parent = lines[0]!;
    if (cancelled > 0)
      await tx.insert(lineServiceCancellations).values({
        lineId: parent.id,
        quantity: cancelled,
        cancelledAt: at,
        wasStarted: true,
        actorId: venue.staffId,
      });
    for (const line of lines) {
      const ratio = line.parentLineId === parent.id ? 2 : Number(line.id === parent.id);
      await tx
        .update(workingOrderLines)
        .set({ servedQuantity: served * ratio, servedAt: null })
        .where(eq(workingOrderLines.id, line.id));
      await tx
        .update(ticketItems)
        .set({
          state,
          readyAt: state === "ready" ? at : null,
          queuedAt: at,
          quantity: legacyQuantity ? null : line.quantity - cancelled * ratio,
          madeHere,
        })
        .where(eq(ticketItems.workingOrderLineId, line.id));
    }
  });
  return { ...order, at };
}

async function expectedSignals(
  count: number,
  state: "ready" | "preparing",
  oldestReadyAt: string | null = null,
  extras = false,
) {
  if (count === 0) return [];
  const stations = await inTx(venue, (tx) =>
    tx.select({ id: kitchenStations.id, name: kitchenStations.name }).from(kitchenStations),
  );
  const byStation = (extras ? [extraStationId, venue.stationId] : [venue.stationId]).map((id) => ({
    stationId: id,
    stationName: stations.find((station) => station.id === id)!.name,
    count,
    oldestReadyAt,
    readyWarningAfterMinutes: 3,
  }));
  byStation.sort((a, b) => a.stationName.localeCompare(b.stationName));
  return [
    ...(state === "ready" ? [{ kind: "ready", byStation }] : []),
    { kind: "long_wait", band: "forgotten" },
  ];
}

describe("the Floor’s station collection rows", () => {
  const rowsFor = async (order: { partyId: string; billId: string }) => {
    const { table } = await signalsOf(order);
    return table.find((signal) => signal.kind === "ready")?.byStation ?? [];
  };

  it("names the active quantity left and sends the exact amount after a cancellation and partial serve", async () => {
    const order = await fixture({ cancelled: 1000, served: 1000 });
    const { lines } = await snapshot(order.billId);
    const rows = await rowsFor(order);
    expect(rows.map((row) => row.stationId)).toEqual([venue.stationId]);
    expect(rows[0]?.collection).toEqual({
      dishes: [{ name: "Pizza", quantity: "1.000" }],
      items: [{ lineId: lines[0]!.id, quantity: "1.000" }],
      stationItems: [{ lineId: lines[0]!.id, quantity: "1.000" }],
    });
  });

  it("joins ready quantities across rounds only when the dish and its options match", async () => {
    const order = await billWith(venue, [{ name: "Pizza" }]);
    const pizza = { menuItemId: venue.item("Pizza"), quantity: "1" };
    await inTx(venue, (tx) =>
      placeGroups(tx, venue.cfg, order.partyId, {
        groups: [{ lines: [pizza, pizza], release: "fire" }],
        operatorId: venue.staffId,
        billId: order.billId,
      }),
    );
    const { lines, items: tickets } = await snapshot(order.billId);
    expect(tickets).toHaveLength(3);
    await inTx(venue, async (tx) => {
      await tx
        .update(workingOrderLines)
        .set({
          optionSnapshots: [
            {
              listName: { en: "Crust" },
              listCustomerName: null,
              listKitchenName: null,
              labelName: { en: "Crispy" },
              labelCustomerName: null,
              labelKitchenName: null,
            },
          ],
        })
        .where(eq(workingOrderLines.id, lines[1]!.id));
      for (const ticket of tickets) {
        await advanceTicketItem(tx, ticket.id, "preparing");
        await advanceTicketItem(tx, ticket.id, "ready");
      }
    });
    const [row] = await rowsFor(order);
    expect(row?.collection?.dishes).toEqual([
      { name: "Pizza", quantity: "2.000" },
      { name: "Pizza", quantity: "1.000" },
    ]);
    await inTx(venue, (tx) =>
      tx
        .update(workingOrderLines)
        .set({ soldInEach: false, countAsPortions: false, unitName: { en: "kg" } })
        .where(eq(workingOrderLines.id, lines[2]!.id)),
    );
    expect((await rowsFor(order))[0]?.collection?.dishes).toEqual([
      { name: "Pizza", quantity: "1.000" },
      { name: "Pizza", quantity: "1.000" },
      { name: "Pizza", quantity: "1.000", unitName: { en: "kg" } },
    ]);
    const readyLines = lines.map(({ id }) => ({ lineId: id, quantity: "1.000" }));
    expect(row?.collection?.stationItems).toHaveLength(readyLines.length);
    expect(row?.collection?.stationItems).toEqual(expect.arrayContaining(readyLines));
    expect(row?.collection?.items).toEqual(row?.collection?.stationItems);
  });

  it("collects and undoes every ready dish of the table from either station", async () => {
    const order = await fixture({
      extras: "with-plain-dish",
      cancelled: 1000,
      served: 1000,
    });
    const { lines } = await snapshot(order.billId);
    const expectedItems = [lines[0]!.id, lines[2]!.id].map((lineId) => ({
      lineId,
      quantity: "1.000",
    }));
    const rows = await rowsFor(order);
    expect(rows).toHaveLength(2);
    const extraRow = rows.find((row) => row.stationId === extraStationId)!;
    expect(extraRow.collection).toEqual({
      dishes: [{ name: "Olives", quantity: "2.000" }],
      items: expect.arrayContaining(expectedItems),
      stationItems: [expectedItems[0]],
    });
    const items = extraRow.collection!.items!;
    expect(items).toHaveLength(2);
    expect(rows.find((row) => row.stationId === venue.stationId)?.collection).toEqual({
      dishes: [{ name: "Pizza", quantity: "2.000" }],
      items,
      stationItems: expect.arrayContaining(expectedItems),
    });
    const tables = await inTx(venue, (tx) => listTablesWithState(tx));
    const revision = tables.find((table) => table.party?.id === order.partyId)!.party!.revision;
    const command = (revision: number) => ({
      expectedPartyRevision: revision,
      operatorId: venue.staffId,
      submissionId: randomUUID(),
    });
    const served = await inTx(venue, (tx) =>
      markServed(tx, venue.cfg, order.partyId, items, command(revision)),
    );
    expect(await rowsFor(order)).toEqual([]);
    await inTx(venue, (tx) =>
      unmarkServed(tx, venue.cfg, order.partyId, items, command(served.revision)),
    );
    expect(await rowsFor(order)).toEqual(rows);
  });

  it("collects the station’s whole dish while leaving an independent dish ready elsewhere", async () => {
    const order = await fixture({ extras: "with-plain-dish" });
    const { lines } = await snapshot(order.billId);
    const [main, extra, plain] = lines;
    const rows = await rowsFor(order);
    const items = rows.find((row) => row.stationId === extraStationId)?.collection?.stationItems;
    expect(items).toEqual([{ lineId: main!.id, quantity: "3.000" }]);
    const tables = await inTx(venue, (tx) => listTablesWithState(tx));
    const party = tables.find((table) => table.party?.id === order.partyId)!.party!;
    await inTx(venue, (tx) =>
      markServed(tx, venue.cfg, party.id, items!, {
        expectedPartyRevision: party.revision,
        operatorId: venue.staffId,
        submissionId: randomUUID(),
      }),
    );
    const served = new Map(
      (await snapshot(order.billId)).lines.map((line) => [line.id, line.servedQuantity]),
    );
    expect(served.get(main!.id)).toBe(3000);
    expect(served.get(extra!.id)).toBe(6000);
    expect(served.get(plain!.id)).toBe(0);
    expect((await rowsFor(order)).map((row) => row.stationId)).toEqual([venue.stationId]);
  });

  it("collects and restores two ready portions before the third becomes ready", async () => {
    const order = await billWith(venue, [{ name: "Pizza", quantity: "3" }]);
    const { items: tickets } = await snapshot(order.billId);
    expect(tickets).toHaveLength(3);
    const [first, second, third] = tickets;
    await inTx(venue, async (tx) => {
      for (const ticket of tickets) await advanceTicketItem(tx, ticket.id, "preparing");
      for (const ticket of [first!, second!]) await advanceTicketItem(tx, ticket.id, "ready");
    });
    const [row] = await rowsFor(order);
    const batch = row!.collection!.items!;
    expect(batch).toHaveLength(2);
    expect(batch).toEqual(
      expect.arrayContaining(
        [first!, second!].map((ticket) => ({
          lineId: ticket.workingOrderLineId,
          quantity: "1.000",
        })),
      ),
    );
    const tables = await inTx(venue, (tx) => listTablesWithState(tx));
    const revision = tables.find((table) => table.party?.id === order.partyId)!.party!.revision;
    const command = (expectedPartyRevision: number) => ({
      expectedPartyRevision,
      operatorId: venue.staffId,
      submissionId: randomUUID(),
    });
    const collect = (expectedRevision: number) =>
      inTx(venue, (tx) =>
        markServed(tx, venue.cfg, order.partyId, batch, command(expectedRevision)),
      );
    const served = await collect(revision);
    expect(await rowsFor(order)).toEqual([]);
    expect(
      (await snapshot(order.billId)).lines.find((line) => line.id === third!.workingOrderLineId)
        ?.servedQuantity,
    ).toBe(0);
    const undone = await inTx(venue, (tx) =>
      unmarkServed(tx, venue.cfg, order.partyId, batch, command(served.revision)),
    );
    expect(await rowsFor(order)).toEqual([row]);
    await collect(undone.revision);
    await inTx(venue, (tx) => advanceTicketItem(tx, third!.id, "ready"));
    expect((await rowsFor(order))[0]?.collection?.items).toEqual([
      { lineId: third!.workingOrderLineId, quantity: "1.000" },
    ]);
  });

  it.each([false, true])(
    "keeps the parent visible when an extra is held (plain dish %s)",
    async (plain) => {
      const order = await fixture({ extras: plain ? "with-plain-dish" : true });
      const { lines } = await snapshot(order.billId);
      const extra = lines[1]!;
      await inTx(venue, (tx) =>
        tx
          .update(ticketItems)
          .set({ state: "queued", readyAt: null, firedAt: null, requestedAt: null })
          .where(eq(ticketItems.workingOrderLineId, extra.id)),
      );
      const rows = await rowsFor(order);
      expect(rows.map((row) => row.stationId)).toEqual([venue.stationId]);
      expect(rows[0]?.collection).toEqual({
        dishes: plain
          ? [
              { name: "Pizza", quantity: "3.000" },
              { name: "Pizza", quantity: "1.000" },
            ]
          : [{ name: "Pizza", quantity: "3.000" }],
        items: plain ? [{ lineId: lines[2]!.id, quantity: "1.000" }] : null,
        stationItems: plain ? [{ lineId: lines[2]!.id, quantity: "1.000" }] : [],
      });
    },
  );
});

function withCollection(signals: Awaited<ReturnType<typeof expectedSignals>>) {
  return signals.map((signal) =>
    "byStation" in signal
      ? {
          ...signal,
          byStation: signal.byStation!.map((row) => ({ ...row, collection: expect.any(Object) })),
        }
      : signal,
  );
}

describe("A773 no dispatch state — remaining kitchen signals", () => {
  it.each([
    { name: "live food", count: 3 },
    { name: "partly served food", served: 1000, count: 2 },
    { name: "partly cancelled food", cancelled: 1000, count: 2 },
    { name: "partly served and cancelled food", cancelled: 1000, served: 1000, count: 1 },
    { name: "fully served food without a completion stamp", served: 3000, count: 0 },
    { name: "fully cancelled food with a retained ticket", cancelled: 3000, count: 0 },
    { name: "served active remainder", cancelled: 1000, served: 2000, count: 0 },
    { name: "legacy quantity", legacyQuantity: true, served: 1000, count: 2 },
    { name: "fully served legacy quantity", legacyQuantity: true, served: 3000, count: 0 },
    { name: "weighed remaining food", weighed: true, cancelled: 100, served: 100, count: 1 },
    { name: "served weighed remainder", weighed: true, cancelled: 100, served: 250, count: 0 },
    { name: "held food", held: true, count: 0 },
    { name: "made-here food", madeHere: true, count: 0 },
  ])("counts only $name still in service", async ({ count, ...options }) => {
    const order = await fixture(options);
    const before = await snapshot(order.billId);
    const expected = await expectedSignals(count, "ready", order.at);

    expect(await signalsOf(order)).toEqual({ bill: expected, table: withCollection(expected) });
    expect(await snapshot(order.billId)).toEqual(before);
  });

  it.each([
    { name: "remaining", cancelled: 1000, served: 1000, count: 1 },
    { name: "finished", cancelled: 1000, served: 2000, count: 0 },
  ])("warns of waiting only for $name preparing food", async ({ count, ...options }) => {
    const order = await fixture({ ...options, state: "preparing" });
    const expected = await expectedSignals(count, "preparing");

    expect(await signalsOf(order)).toEqual({ bill: expected, table: withCollection(expected) });
  });

  it.each([
    { name: "remaining", cancelled: 1000, served: 1000, count: 1 },
    { name: "finished", cancelled: 1000, served: 2000, count: 0 },
  ])(
    "counts $name separately routed extras by their parent dishes",
    async ({ count, ...options }) => {
      const order = await fixture({ ...options, extras: true });
      const before = await snapshot(order.billId);
      const expected = await expectedSignals(count, "ready", order.at, true);

      expect(before.lines).toHaveLength(2);
      expect(before.items).toHaveLength(2);
      expect(before.items.map((item) => item.stationId).sort()).toEqual(
        [venue.stationId, extraStationId].sort(),
      );
      expect(await signalsOf(order)).toEqual({ bill: expected, table: withCollection(expected) });
      expect(await snapshot(order.billId)).toEqual(before);
    },
  );
});
