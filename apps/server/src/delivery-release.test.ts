import { testTradingAdmission } from "./testing/trading-admission.js";
import { abandonHeldOrder } from "./testing/order-writer-fixture.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  captureError,
  checkFailed,
  TRANSITION_REFUSAL,
  triggerRaised,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { releaseDeliveries } from "./delivery-release.js";
import { readOrderHeader } from "./kitchen-ticket-items.js";
import { listOrders } from "./orders-list.js";
import { readReceiptOrder } from "./receipt-order.js";
import { seedHandOverBeforePayment } from "./testing/bill-venue.js";
import {
  billRow,
  inTx,
  OPERATOR,
  pay,
  setupPartyVenue,
  type PartyVenue,
} from "./testing/party-venue.js";
import { handOverOrder } from "./working-order-counter.js";
import { createOpenOrder } from "./working-order-open.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

/**
 * A counter order of one Burger delivered to `tableId`, paid in cash; paying fires the dish. The
 * order takes the delivery table's zone, so the table must sit in a prepay zone.
 */
async function settledDelivery(v: PartyVenue, tableId: string): Promise<string> {
  const id = randomUUID();
  await inTx(v, (tx) =>
    createOpenOrder(tx, v.cfg, id, [{ menuItemId: v.counterItem("Burger"), quantity: "1" }], null, {
      deliveryTableId: tableId,
      zoneId: v.counter.zoneId,
    }),
  );
  await pay(v, id, "12.00");
  return id;
}

/** A table in the counter zone. */
function deliveryTable(v: PartyVenue, label: string): Promise<string> {
  return v.table(label, v.counter.zoneId);
}

describe("releaseDeliveries", () => {
  it("moves an uncollected settled delivery without changing its revision or receipt label", async () => {
    const v = await setupPartyVenue(suite.db);
    const from = await deliveryTable(v, "Terrace 4");
    const to = await deliveryTable(v, "Terrace 5");
    const id = await settledDelivery(v, from);
    const before = await billRow(v, id);

    await inTx(v, async (tx) =>
      tx.run(sql`update working_orders set delivery_table_id = ${to} where id = ${id}`),
    );

    expect(await billRow(v, id)).toEqual({ ...before, deliveryTableId: to });
  });

  it.each([
    ["a delivery label change", false, sql`delivery_table_label = 'Changed'`],
    ["a bill name change", false, sql`bill_name = 'Changed'`],
    ["collection already recorded", true, null],
  ] as const)("refuses a settled delivery move with %s", async (_name, collected, change) => {
    const v = await setupPartyVenue(suite.db);
    const from = await deliveryTable(v, "Terrace 4");
    const to = await deliveryTable(v, "Terrace 5");
    const id = await settledDelivery(v, from);
    if (collected) await inTx(v, (tx) => handOverOrder(tx, v.cfg, id));
    const refusal = await captureError(() =>
      inTx(v, async (tx) =>
        tx.run(
          sql`update working_orders set delivery_table_id = ${to}${change === null ? sql`` : sql`, ${change}`} where id = ${id}`,
        ),
      ),
    );

    expect(triggerRaised(refusal, TRANSITION_REFUSAL)).toBe(true);
    expect((await billRow(v, id)).deliveryTableId).toBe(from);
  });

  it("lets go of the table on a settled, collected order and keeps its name", async () => {
    const v = await setupPartyVenue(suite.db);
    const t4 = await deliveryTable(v, "Terrace 4");
    const id = await settledDelivery(v, t4);
    await inTx(v, (tx) => handOverOrder(tx, v.cfg, id));

    await inTx(v, (tx) => releaseDeliveries(tx, t4, "Terrace 4"));

    const row = await billRow(v, id);
    expect(row.status).toBe("settled");
    expect(row.collectedAt).not.toBeNull();
    expect(row.deliveryTableId).toBeNull();
    expect(row.deliveryTableLabel).toBe("Terrace 4");
  });

  it("lets go of the table on a settled order never collected, and on an abandoned one", async () => {
    const v = await setupPartyVenue(suite.db);
    const t5 = await deliveryTable(v, "Terrace 5");
    const settled = await settledDelivery(v, t5);
    const abandoned = randomUUID();
    await inTx(v, (tx) =>
      createOpenOrder(
        tx,
        v.cfg,
        abandoned,
        [{ menuItemId: v.counterItem("Water"), quantity: "1" }],
        null,
        { deliveryTableId: t5, zoneId: v.counter.zoneId },
      ),
    );
    await abandonHeldOrder({ db: v.db }, v.cfg, abandoned);
    const elsewhere = await settledDelivery(v, await deliveryTable(v, "Terrace 6"));

    await inTx(v, (tx) => releaseDeliveries(tx, t5, "Terrace 5"));

    const never = await billRow(v, settled);
    expect(never).toMatchObject({
      status: "settled",
      collectedAt: null,
      deliveryTableId: null,
      deliveryTableLabel: "Terrace 5",
    });
    expect(await billRow(v, abandoned)).toMatchObject({
      status: "abandoned",
      deliveryTableId: null,
      deliveryTableLabel: "Terrace 5",
    });
    expect((await billRow(v, elsewhere)).deliveryTableLabel).toBeNull();
  });

  it.each([
    ["the name alone", "delivery_table_label = 'X'"],
    ["the link without a name", "delivery_table_id = null"],
    [
      "the release with another column",
      "delivery_table_id = null, delivery_table_label = 'X', order_number = 99",
    ],
    [
      "the handover stamp with the name",
      "collected_at = '2026-10-10T12:00:00.000Z', delivery_table_label = 'X'",
    ],
  ])("refuses %s on a settled order", async (_name, set) => {
    const v = await setupPartyVenue(suite.db);
    const id = await settledDelivery(v, await deliveryTable(v, `T-${randomUUID().slice(0, 8)}`));

    const refusal = await captureError(() =>
      withTransaction(v.db, (tx) =>
        tx.run(sql.raw(`update working_orders set ${set} where id = '${id}'`)),
      ),
    );

    expect(triggerRaised(refusal, TRANSITION_REFUSAL)).toBe(true);
    const row = await billRow(v, id);
    expect(row.deliveryTableId).not.toBeNull();
    expect(row.deliveryTableLabel).toBeNull();
  });
});

describe("a delivery's kept table name", () => {
  async function refusedBlank(v: PartyVenue, id: string, set: string): Promise<void> {
    const refusal = await captureError(() =>
      withTransaction(v.db, (tx) =>
        tx.run(sql.raw(`update working_orders set ${set} where id = '${id}'`)),
      ),
    );
    expect(checkFailed(refusal, "working_orders_delivery_table_label_ck")).toBe(true);
    const row = await billRow(v, id);
    expect(row.deliveryTableId).not.toBeNull();
    expect(row.deliveryTableLabel).toBeNull();
  }

  it.each(["", " "])(
    "refuses the release of a settled order with the blank name %j",
    async (name) => {
      const v = await setupPartyVenue(suite.db);
      const id = await settledDelivery(v, await deliveryTable(v, `T-${randomUUID().slice(0, 8)}`));
      await refusedBlank(v, id, `delivery_table_id = null, delivery_table_label = '${name}'`);
    },
  );

  it("refuses the release of an open order with an empty name", async () => {
    const v = await setupPartyVenue(suite.db);
    const table = await deliveryTable(v, `T-${randomUUID().slice(0, 8)}`);
    const id = randomUUID();
    await inTx(v, (tx) =>
      createOpenOrder(
        tx,
        v.cfg,
        id,
        [{ menuItemId: v.counterItem("Burger"), quantity: "1" }],
        null,
        {
          deliveryTableId: table,
          zoneId: v.counter.zoneId,
        },
      ),
    );
    await refusedBlank(v, id, "delivery_table_id = null, delivery_table_label = ''");
  });

  it("refuses settling a placed order while releasing it with an empty name", async () => {
    const v = await setupPartyVenue(suite.db);
    await inTx(v, async (tx) => {
      await tx.execute(
        sql`update floor_zones set paid_when = 'ticket_then_pay' where id = ${v.counter.zoneId}`,
      );
    });
    const table = await deliveryTable(v, `T-${randomUUID().slice(0, 8)}`);
    const id = randomUUID();
    await inTx(v, (tx) =>
      createOpenOrder(
        tx,
        v.cfg,
        id,
        [{ menuItemId: v.counterItem("Burger"), quantity: "1" }],
        null,
        {
          deliveryTableId: table,
          zoneId: v.counter.zoneId,
        },
      ),
    );
    const deps = { db: v.db, backend: v.backend, clock: v.clock };
    await placeOrder({ ...deps, admission: testTradingAdmission() }, v.cfg, id, OPERATOR);
    await refusedBlank(
      v,
      id,
      "status = 'settled', settled_at = '2026-10-10T12:00:00.000Z', delivery_table_id = null, delivery_table_label = ''",
    );
  });
});

describe("an order whose delivery table was let go", () => {
  it("is still listed at the table, not as a counter order", async () => {
    const v = await setupPartyVenue(suite.db);
    const t4 = await deliveryTable(v, "Terrace 4");
    const id = await settledDelivery(v, t4);
    await inTx(v, (tx) => handOverOrder(tx, v.cfg, id));

    await inTx(v, (tx) => releaseDeliveries(tx, t4, "Terrace 4"));

    const page = await inTx(v, (tx) =>
      listOrders(tx, { status: "all", dates: "any", credited: false, limit: 50, scope: "all" }),
    );
    expect(page.rows.find((order) => order.id === id)).toMatchObject({
      tables: ["Terrace 4"],
      counter: false,
    });
  });

  it("drops a released table from live orders and kitchen paper while keeping the receipt label", async () => {
    const v = await setupPartyVenue(suite.db);
    await inTx(v, async (tx) => {
      await tx.execute(sql`
        update floor_zones set paid_when = 'ticket_then_pay'
        where id = ${v.counter.zoneId}`);
    });
    const t7 = await deliveryTable(v, "Terrace 7");
    const id = randomUUID();
    await inTx(v, (tx) =>
      createOpenOrder(
        tx,
        v.cfg,
        id,
        [{ menuItemId: v.counterItem("Burger"), quantity: "1" }],
        null,
        {
          deliveryTableId: t7,
          zoneId: v.counter.zoneId,
        },
      ),
    );
    const deps = { db: v.db, backend: v.backend, clock: v.clock };
    await placeOrder({ ...deps, admission: testTradingAdmission() }, v.cfg, id, OPERATOR);
    await seedHandOverBeforePayment(v, id);
    await inTx(v, (tx) => releaseDeliveries(tx, t7, "Terrace 7"));

    expect(await inTx(v, async (tx) => (await readOrderHeader(tx, id)).tableLabel)).toBeNull();
    expect((await inTx(v, (tx) => readReceiptOrder(tx, id))).orderLabel).toBe("Terrace 7");
    const filter = {
      status: "waiting_for_payment",
      dates: "any",
      credited: false,
      limit: 50,
      scope: "all",
    } as const;
    expect(
      (await inTx(v, (tx) => listOrders(tx, filter))).rows.find((row) => row.id === id),
    ).toMatchObject({
      tables: [],
      counter: true,
      label: null,
    });
    expect(
      (await inTx(v, (tx) => listOrders(tx, { ...filter, search: "Terrace 7" }))).rows.map(
        (row) => row.id,
      ),
    ).not.toContain(id);

    await pay(v, id, "12.00");

    expect(await billRow(v, id)).toMatchObject({
      status: "settled",
      deliveryTableId: null,
      label: "Terrace 7",
    });
  });
});
