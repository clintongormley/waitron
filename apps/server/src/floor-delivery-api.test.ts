import { randomUUID } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { expect, it } from "vitest";
import {
  billPayments,
  devices,
  diningTables,
  floorResetTables,
  floorZones,
  OFF_FLOOR,
  persons,
  printJobs,
  sales,
  todaySet,
} from "@waitron/db";
import { seedDevice } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { loginWithPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { createPrinter } from "@waitron/printing";
import { kitchenNotices } from "@waitron/venue-service";
import { mountTillApi } from "./till-api.js";
import { readSettledTicket } from "./till-sale.js";
import {
  billRow,
  inTx,
  OPERATOR,
  pay,
  setupPartyVenue,
  type PartyVenue,
} from "./testing/party-venue.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { seedSessionDevice, sessionCookieForTest } from "./testing/session-device.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { createOpenOrder } from "./working-order-open.js";
import { handOverOrder } from "./working-order-counter.js";
import { decodeTicket } from "./testing/decode-ticket.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

async function setup(paid: boolean, takesOrders = true) {
  const venue = await setupPartyVenue(suite.db);
  const from = await venue.table("Terrace 4", venue.counter.zoneId);
  const to = await venue.table("Terrace 5", venue.counter.zoneId);
  const elsewhere = await venue.table("Dining room 1");
  const id = randomUUID();
  if (!paid) {
    await inTx(venue, (tx) =>
      tx
        .update(floorZones)
        .set({ paidWhen: "ticket_then_pay" })
        .where(eq(floorZones.id, venue.counter.zoneId)),
    );
  }
  await inTx(venue, (tx) =>
    createOpenOrder(
      tx,
      venue.cfg,
      id,
      [{ menuItemId: venue.counterItem("Burger"), quantity: "1" }],
      null,
      { deliveryTableId: from, zoneId: venue.counter.zoneId },
    ),
  );
  const deps = {
    ...venue,
    admission: testTradingAdmission(),
    secureCookies: false,
    venueLocale: "es-ES",
  };
  if (paid) await pay(venue, id, "12.00");
  else await placeOrder(deps, venue.cfg, id, OPERATOR);

  const [owner] = await suite.db
    .select({ id: persons.id })
    .from(persons)
    .where(eq(persons.email, "owner@example.test"));
  const deviceId = takesOrders
    ? await seedSessionDevice(suite.db)
    : (await seedDevice(suite.db, { capabilities: ["take-cash"] })).deviceId;
  const { token } = await inTx(venue, (tx) =>
    loginWithPin(tx, { deviceId, personId: owner!.id, pin: "1234" }),
  );
  const cookie = await sessionCookieForTest(suite.db, token);
  const headers = { cookie, "content-type": "application/json" };
  const app = new Hono();
  const logs: unknown[] = [];
  mountTillApi(app, deps, (level, event, fields) => {
    logs.push({ level, event, fields });
  });
  if (paid) {
    await inTx(venue, async (tx) => {
      const { id: receiptPrinterId } = await createPrinter(tx, {
        name: "Receipt printer",
        transport: "cloud_poll",
        pollId: `poll-${randomUUID()}`,
        hasCashDrawer: false,
      });
      await tx.update(devices).set({ receiptPrinterId }).where(eq(devices.id, deviceId));
    });
  }
  return {
    venue,
    from,
    to,
    elsewhere,
    id,
    floor: async () => {
      const read = await app.request("/api/tables/state", { headers });
      expect(read.status, JSON.stringify(logs)).toBe(200);
      return read.json();
    },
    move: async (source: string, targetId: string) => {
      const response = await app.request(`/api/tables/${source}/move-delivery`, {
        method: "POST",
        headers,
        body: JSON.stringify({ orderId: id, targetId }),
      });
      expect(response.status, JSON.stringify(logs)).toBeLessThan(500);
      return response;
    },
    reprint: async (saleId: string) => {
      const response = await app.request(`/api/sales/${id}/reprint`, {
        method: "POST",
        headers,
        body: "{}",
      });
      expect(response.status, JSON.stringify(logs)).toBe(200);
      const [copy] = await suite.db
        .select({ payload: printJobs.payload })
        .from(printJobs)
        .where(and(eq(printJobs.saleId, saleId), eq(printJobs.receiptCopy, true)))
        .orderBy(desc(sql`rowid`))
        .limit(1);
      return decodeTicket(copy!.payload);
    },
  };
}

function notices(id: string) {
  return suite.db
    .select({ kind: kitchenNotices.kind, movedTo: kitchenNotices.movedTo })
    .from(kitchenNotices)
    .where(eq(kitchenNotices.workingOrderId, id));
}

async function issued(venue: PartyVenue, id: string) {
  return {
    payments: await suite.db.select().from(billPayments).where(eq(billPayments.workingOrderId, id)),
    sales: await suite.db.select().from(sales).where(eq(sales.workingOrderId, id)),
    ticket: await inTx(venue, (tx) => readSettledTicket(venue.backend, tx, venue.cfg, id)),
  };
}

it.each([false, true])("moves the same delivery and tells the kitchen (paid: %s)", async (paid) => {
  const { venue, from, to, id, floor, move, reprint } = await setup(paid);
  const before = await billRow(venue, id);
  const receipt = paid ? await issued(venue, id) : null;
  const copy = receipt === null ? null : await reprint(receipt.sales[0]!.id);

  expect((await move(from, to)).status).toBe(200);

  expect(await billRow(venue, id)).toEqual({ ...before, deliveryTableId: to });
  expect(await floor()).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: from, pendingDeliveries: 0 }),
      expect.objectContaining({
        id: to,
        pendingDeliveries: 1,
        movableDeliveries: [
          { id, orderNumber: before.orderNumber, dish: { name: "Burger", count: 1 }, paid },
        ],
      }),
    ]),
  );
  expect(await notices(id)).toEqual([{ kind: "moved", movedTo: "Terrace 5" }]);
  if (receipt !== null) {
    expect(await issued(venue, id)).toEqual(receipt);
    expect(copy).toContain("Terrace 4");
    expect(await reprint(receipt.sales[0]!.id)).toBe(copy);
  }
});

it("keeps the existing destination and kitchen notices when the source is stale or the target is in another zone", async () => {
  const { venue, from, to, elsewhere, id, move } = await setup(true);

  const stale = await move(to, from);
  expect(stale.status).toBe(409);
  await expect(stale.json()).resolves.toMatchObject({
    error: { code: "working_order.out_of_date" },
  });
  const crossZone = await move(from, elsewhere);
  expect(crossZone.status).toBe(409);
  await expect(crossZone.json()).resolves.toMatchObject({
    error: { code: "table.delivery_other_zone" },
  });

  expect((await billRow(venue, id)).deliveryTableId).toBe(from);
  expect(await notices(id)).toEqual([]);
});

it("shows the delivery count on a payment-only device without making its order selectable", async () => {
  const { from, floor } = await setup(false, false);
  const rows = (await floor()) as {
    id: string;
    pendingDeliveries: number;
    movableDeliveries?: unknown;
  }[];
  const delivery = rows.find((row) => row.id === from);
  expect(delivery?.pendingDeliveries).toBe(1);
  expect(delivery).not.toHaveProperty("movableDeliveries");
});

it("keeps the original table when a waiter already handed over the unpaid delivery", async () => {
  const { venue, from, to, id, floor, move } = await setup(false);
  await inTx(venue, (tx) => handOverOrder(tx, venue.cfg, id));

  const refused = await move(from, to);
  expect(refused.status).toBe(409);
  await expect(refused.json()).resolves.toMatchObject({
    error: { code: "working_order.out_of_date" },
  });
  expect(await floor()).toContainEqual(expect.objectContaining({ id: from, pendingDeliveries: 0 }));
  expect((await billRow(venue, id)).deliveryTableId).toBe(from);
  expect(await notices(id)).toEqual([]);
});

it.each([
  ["table.not_on_today_plan", OFF_FLOOR],
  ["table.taken_off", todaySet({ takenOff: true })],
  ["table.needs_clearing", { needsClearingSince: "2026-10-10T12:00:00.000Z" }],
] as const)(
  "keeps the delivery in place when its destination refuses %s",
  async (code, changes) => {
    const { venue, from, to, id, move } = await setup(false);
    await inTx(venue, (tx) => tx.update(diningTables).set(changes).where(eq(diningTables.id, to)));

    const refused = await move(from, to);
    expect(refused.status).toBe(409);
    await expect(refused.json()).resolves.toMatchObject({ error: { code } });
    expect((await billRow(venue, id)).deliveryTableId).toBe(from);
    expect(await notices(id)).toEqual([]);
  },
);

it("refuses a destination whose pending floor reset is waiting for it to be moved", async () => {
  const { venue, from, to, id, move } = await setup(false);
  const position = { x: 10, y: 10, width: 4, height: 4, shape: "rect", rotation: 0 } as const;
  await inTx(venue, async (tx) => {
    await tx.update(diningTables).set(todaySet(position)).where(eq(diningTables.id, to));
    await tx.insert(floorResetTables).values({
      ...position,
      x: 15,
      zoneId: venue.counter.zoneId,
      tableId: to,
      label: "Terrace 5",
      pending: true,
      readyToMove: true,
    });
  });

  const refused = await move(from, to);
  expect(refused.status).toBe(409);
  await expect(refused.json()).resolves.toMatchObject({ error: { code: "table.needs_moving" } });
  expect((await billRow(venue, id)).deliveryTableId).toBe(from);
  expect(await notices(id)).toEqual([]);
});
