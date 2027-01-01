import { VENUE_SERVICE } from "./modules.js";
import { createPrinter, updatePrinter } from "@waitron/printing";
import { seedDeviceProfiles, seedZone, seedActivityActor } from "@waitron/db/testing/seed.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { updateOrderLine, placeOrder } from "./testing/order-writer-fixture.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  devices,
  refunds,
  billPayments,
  incidents,
  kitchenStations,
  sales,
  ticketItems,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { addExtraList } from "./testing/working-order.test-support.js";
import { publishWorkingMenu } from "./testing/publish-menu.js";
import { createCategory, createProduct, setProductVariants, updateProduct } from "@waitron/menu";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { payments } from "@waitron/payments";
import { FakePaymentProvider } from "@waitron/payments/src/testing/fake-provider.js";
import type { CounterPaymentBasket } from "./bill-payment-types.js";
import { setRoutingCell, setStationToday, setZoneSalePolicyOverride } from "@waitron/venue-service";
import {
  billRefundFields,
  billShare,
  seedPendingCardPayment,
  takeBillPayment,
  takeReaderPaymentWithRecovery,
} from "./testing/bill-payment-fixture.js";
import { DEVICE_COOKIE } from "./device-session.js";
import type { Logger } from "./logger.js";
import { mountTillApi } from "./till-api.js";
import { enrolDeviceForTest } from "./testing/enrol.js";

import { placeGroups } from "./testing/group-submit-fixture.js";
import {
  OPERATOR,
  inTx,
  seatWithNoAllergies as seat,
  setupPartyVenue,
  type PartyVenue,
} from "./testing/party-venue.js";
import { offerProducts } from "./testing/zone-offers.js";
import { openGroupedCounterOrder } from "./testing/grouped-counter-order.js";
import { markCollected } from "./working-order-counter.js";
import { carveOffLines } from "./working-order-transfer.js";
import { parkOrder } from "./working-order-open.js";
import { fireLines, unsentDishLines } from "./working-order-kitchen-fire.js";
import { readOrderRevision } from "./working-order-context.js";
import { BASIC_ACTIONS } from "./testing/session-device.js";

// A pay-first order, or an open counter order in a zone that sends before payment, is sent to the
// kitchen when it is paid. A dish no rule or active default station can take does not refuse the
// payment: the money is taken and filed, that dish is not sent, and one `route.dish_not_sent` alert per sale names it and the order
// — or, if the database refuses that alert, a log line under that code does.

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

const noopLog: Logger = () => {};

let v: PartyVenue;
let app: Hono;
let session: string;
let operatorId: string;

async function enrolTill(makes?: string, receiptPrinterId?: string): Promise<string> {
  const [profile] = await seedDeviceProfiles(suite.db, {
    name: `Till ${randomUUID()}`,
    formFactor: "pos",
    capabilities: [...BASIC_ACTIONS, "take-cash"],
  });
  const dev = await enrolDeviceForTest(suite.db, v.cfg, {
    name: `Counter till ${randomUUID()}`,
    profileId: profile!.id,
  });
  if (makes || receiptPrinterId) {
    await inTx(v, (tx) =>
      tx
        .update(devices)
        .set({ madeHereStationIds: makes ? [makes] : [], receiptPrinterId })
        .where(eq(devices.id, dev.deviceId)),
    );
  }
  return `${DEVICE_COOKIE}=${dev.deviceId}.${dev.token}`;
}

beforeEach(async () => {
  v = await setupPartyVenue(suite.db);
  await inTx(v, async (tx) => tx.run(sql`update kitchen_stations set active = 0 where is_default`));
  app = new Hono();
  mountTillApi(
    app,
    {
      admission: testTradingAdmission(),
      db: suite.db,
      backend: v.backend,
      clock: v.clock,
      cfg: v.cfg,
      secureCookies: false,
      venueLocale: v.cfg.locale,
    },
    noopLog,
  );
  operatorId = await inTx(v, async (tx) => {
    const [person] = await seedPersons(tx, {
      displayName: "Cashier",
      pinHash: fixturePinHash("5555"),
      role: "staff",
    });
    return person!.id;
  });
  session = await signIn();
});

async function signIn(makes?: string, receiptPrinterId?: string): Promise<string> {
  const deviceCookie = await enrolTill(makes, receiptPrinterId);
  const login = await app.request("/api/session", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: deviceCookie },
    body: JSON.stringify({ personId: operatorId, pin: "5555" }),
  });
  expect(login.status).toBe(200);
  return `${login.headers.get("set-cookie")!.split(";")[0]!}; ${deviceCookie}`;
}

async function station(name: string): Promise<string> {
  const [row] = await inTx(v, (tx) =>
    tx
      .insert(kitchenStations)
      .values({ name: `${name} ${randomUUID()}` })
      .returning({ id: kitchenStations.id }),
  );
  return row!.id;
}

async function switchOff(stationId: string): Promise<void> {
  await inTx(v, (tx) =>
    tx.update(kitchenStations).set({ active: false }).where(eq(kitchenStations.id, stationId)),
  );
}

interface Dish {
  productId: string;
  /** The staff name; the customer-facing and kitchen names differ from it. */
  name: string;
  counterOffer: string;
  tablesOffer: string;
}

/** A new product with three different names, offered in both zones with no route of its own. */
async function dish(
  name: string,
  categoryId: string | null = null,
  pricingUnit: "each" | "weight" = "each",
): Promise<Dish> {
  return inTx(v, async (tx) => {
    const staffName = `${name} ${randomUUID().slice(0, 8)}`;
    const product = await createProduct(tx, {
      categoryId,
      name: staffName,
      customerName: { [v.cfg.locale]: `Customer ${name}` },
      kitchenName: `KITCHEN ${name}`,
      pricingUnit,
      unitPrice: "4.00",
    });
    const counter = await offerProducts(tx, {
      zone: "counter",
      productIds: [product.id],
    });
    const tables = await offerProducts(tx, {
      zone: "tables",
      productIds: [product.id],
    });
    return {
      productId: product.id,
      name: staffName,
      counterOffer: counter.offerFor(product.id),
      tablesOffer: tables.offerFor(product.id),
    };
  });
}

async function routeTo(productId: string, stationId: string, zoneId?: string): Promise<void> {
  await inTx(v, (tx) =>
    setRoutingCell(
      tx,
      { row: { kind: "product", productId }, zoneId: zoneId ?? null },
      { kind: "station", stationId },
    ),
  );
}

/** A dish whose only route's station is switched off. */
async function strandedDish(name: string, pricingUnit: "each" | "weight" = "each"): Promise<Dish> {
  const made = await dish(name, null, pricingUnit);
  const closed = await station("Closed grill");
  await routeTo(made.productId, closed);
  await switchOff(closed);
  return made;
}

async function routedDish(name: string): Promise<{ dish: Dish; stationId: string }> {
  const made = await dish(name);
  const stationId = await station("Grill");
  await routeTo(made.productId, stationId);
  return { dish: made, stationId };
}

async function park(id: string, dishes: Dish[], label = "Table 3"): Promise<void> {
  const res = await app.request("/api/working-orders", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: session },
    body: JSON.stringify({
      dining: "eat_in",
      id,
      lines: dishes.map((d) => ({ menuItemId: d.counterOffer, quantity: "1" })),
      label,
    }),
  });
  expect(res.status).toBe(200);
}

function readerPay(
  id: string,
  provider = new FakePaymentProvider(suite.db),
  log?: Logger,
  basket?: CounterPaymentBasket,
) {
  return takeReaderPaymentWithRecovery(
    {
      admission: testTradingAdmission(),
      db: suite.db,
      backend: v.backend,
      clock: v.clock,
      provider,
      log,
    },
    v.cfg,
    id,
    billShare("card", "4.00", { entry: "reader", submissionId: id }),
    v.operator,
    basket,
  );
}

async function payCash(
  deviceCookie: string,
  workingOrderId: string,
  walkUpLines: Dish[] = [],
): Promise<Response> {
  return app.request(`/api/working-orders/${workingOrderId}/payments`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: `${session}; ${deviceCookie}` },
    body: JSON.stringify({
      dining: "eat_in",
      submissionId: workingOrderId,
      kind: "share",
      shareOf: 1,
      method: "cash",
      tendered: "50.00",
      basket: {
        lines: walkUpLines.map((d) => ({ menuItemId: d.counterOffer, quantity: "1" })),
      },
    }),
  });
}

async function saleOf(workingOrderId: string): Promise<string> {
  const [row] = await inTx(v, (tx) =>
    tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, workingOrderId)),
  );
  return row!.id;
}

async function kitchenItems(workingOrderId: string) {
  return inTx(v, (tx) =>
    tx
      .select({ productId: workingOrderLines.productId, stationId: ticketItems.stationId })
      .from(ticketItems)
      .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
      .where(eq(workingOrderLines.workingOrderId, workingOrderId))
      .orderBy(workingOrderLines.lineNo),
  );
}

async function filedFor(workingOrderId: string): Promise<number> {
  const saleId = await saleOf(workingOrderId);
  const { rows } = await suite.db.execute<{ n: number }>(
    sql`select count(*) as n from verifactu_records where sale_id = ${saleId}`,
  );
  return Number(rows[0]!.n);
}

async function alertsFor(saleId: string) {
  return inTx(v, (tx) =>
    tx
      .select({
        code: incidents.code,
        source: incidents.source,
        deviceId: incidents.deviceId,
        params: incidents.params,
        severity: incidents.severity,
      })
      .from(incidents)
      .where(eq(incidents.saleId, saleId)),
  );
}

async function statusOf(workingOrderId: string): Promise<string> {
  const [row] = await inTx(v, (tx) =>
    tx
      .select({ status: workingOrders.status })
      .from(workingOrders)
      .where(eq(workingOrders.id, workingOrderId)),
  );
  return row!.status;
}

async function orderNumberOf(workingOrderId: string): Promise<number> {
  const [row] = await inTx(v, (tx) =>
    tx
      .select({ orderNumber: workingOrders.orderNumber })
      .from(workingOrders)
      .where(eq(workingOrders.id, workingOrderId)),
  );
  return row!.orderNumber;
}

function dishNotSent(workingOrderId: string, dishes: string, orderNumber: number, label: unknown) {
  return {
    code: "route.dish_not_sent",
    severity: "error",
    params: {
      dishes,
      workingOrderId,
      orderNumber,
      orderLabel: label,
    },
  };
}

describe("paying a pay-first order, or an open counter order in a zone that sends before payment, whose dish no kitchen station can take", () => {
  it("alerts for a switched-off station instead of using the next row's cell", async () => {
    const category = await inTx(v, (tx) =>
      createCategory(tx, { name: `Grills ${randomUUID().slice(0, 8)}` }),
    );
    const made = await dish("Steak", category.id);
    const closed = await station("Closed grill");
    const open = await station("Kitchen");
    await routeTo(made.productId, closed, v.counter.zoneId);
    await inTx(v, (tx) =>
      setRoutingCell(
        tx,
        { row: { kind: "category", categoryId: category.id }, zoneId: null },
        { kind: "station", stationId: open },
      ),
    );
    await switchOff(closed);
    const id = randomUUID();
    await park(id, [made]);

    const res = await payCash(await enrolTill(), id);

    expect(res.status).toBe(200);
    expect(await kitchenItems(id)).toEqual([]);
    expect(await filedFor(id)).toBe(1);
    expect(await alertsFor(await saleOf(id))).toEqual([
      expect.objectContaining(dishNotSent(id, made.name, await orderNumberOf(id), "Table 3")),
    ]);
  });

  it("takes a cash payment, files it, sends nothing for the dish and raises one alert naming it", async () => {
    const made = await strandedDish("Soup");
    const till = await enrolTill();
    const id = randomUUID();
    await park(id, [made]);

    const res = await payCash(till, id);

    expect(res.status).toBe(200);
    expect(await filedFor(id)).toBe(1);
    expect(await statusOf(id)).toBe("settled");
    expect(await kitchenItems(id)).toEqual([]);
    const saleId = await saleOf(id);
    const [sale] = await inTx(v, (tx) =>
      tx.select({ deviceId: sales.deviceId }).from(sales).where(eq(sales.id, saleId)),
    );
    const expected = dishNotSent(id, made.name, await orderNumberOf(id), "Table 3");
    // The alert names the device the sale was taken on.
    expect(sale!.deviceId).not.toBeNull();
    expect(await alertsFor(saleId)).toEqual([
      { ...expected, source: "device", deviceId: sale!.deviceId },
    ]);

    const replay = await payCash(till, id);
    expect(replay.status).toBe(200);
    expect(await filedFor(id)).toBe(1);
    expect(await kitchenItems(id)).toEqual([]);
    expect(await alertsFor(saleId)).toHaveLength(1);
  });

  it("names an unsent dish with its variant", async () => {
    const made = await strandedDish("Coffee");
    const variantId = await inTx(v, async (tx) => {
      const [large] = await setProductVariants(
        tx,
        made.productId,
        [
          {
            name: "Large",
            customerName: null,
            kitchenName: null,
            image: null,
            unitPrice: "4.00",
            available: true,
          },
        ],
        v.cfg.locale,
      );
      await offerProducts(tx, { zone: "counter", productIds: [made.productId] });
      return large!.id;
    });
    const id = randomUUID();
    await parkOrder({ db: suite.db }, v.cfg, {
      id,
      zoneId: v.counter.zoneId,
      lines: [{ menuItemId: made.counterOffer, variantId, quantity: "1" }],
      operatorId,
    });

    const res = await payCash(await enrolTill(), id);

    expect(res.status, await res.clone().text()).toBe(200);
    expect(await kitchenItems(id)).toEqual([]);
    expect((await alertsFor(await saleOf(id))).map((alert) => alert.params)).toEqual([
      expect.objectContaining({ dishes: `${made.name} (Large)` }),
    ]);
  });

  it("does the same for a dish with no route at all", async () => {
    const made = await dish("Mystery");
    const id = randomUUID();
    await park(id, [made]);

    const res = await payCash(await enrolTill(), id);

    expect(res.status).toBe(200);
    expect(await filedFor(id)).toBe(1);
    expect(await statusOf(id)).toBe("settled");
    expect(await kitchenItems(id)).toEqual([]);
    expect(await alertsFor(await saleOf(id))).toEqual([
      expect.objectContaining(dishNotSent(id, made.name, await orderNumberOf(id), "Table 3")),
    ]);
  });

  it("refuses a damaged order with no service context before money, filing, number, drawer or kitchen changes", async () => {
    const made = await dish("Unzoned soup");
    const id = randomUUID();
    await park(id, [made]);
    await inTx(v, async (tx) =>
      tx.run(
        sql`update working_orders set zone_id = null, department_id = null, service_mode = null where id = ${id}`,
      ),
    );
    const till = await enrolTill();
    const facts = () => ({
      sales: suite.db.all(sql`select * from sales order by id`),
      payments: suite.db.all(sql`select * from payments order by id`),
      billPayments: suite.db.all(sql`select * from bill_payments order by id`),
      fiscal: suite.db.all(sql`select * from verifactu_records order by id`),
      series: suite.db.all(sql`select * from invoice_series order by id`),
      numbers: suite.db.all(
        sql`select count(*) as count, max(order_number) as maximum from working_orders`,
      ),
      jobs: suite.db.all(sql`select * from print_jobs order by id`),
      drawers: suite.db.all(sql`select * from drawer_opens order by id`),
      orders: suite.db.all(sql`select * from working_orders order by id`),
      lines: suite.db.all(sql`select * from working_order_lines order by id`),
      kitchen: suite.db.all(sql`select * from ticket_items order by id`),
      incidents: suite.db.all(sql`select * from incidents order by id`),
    });
    const before = facts();
    const res = await payCash(till, id);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: {
        code: "sale.department_missing",
        params: {},
      },
    });
    expect(facts()).toEqual(before);
    expect(await suite.db.select().from(sales).where(eq(sales.workingOrderId, id))).toEqual([]);
    expect(await statusOf(id)).toBe("open");
    expect(await kitchenItems(id)).toEqual([]);
    const [line] = await inTx(v, (tx) =>
      tx
        .select({ sentAt: workingOrderLines.sentAt })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, id)),
    );
    expect(line!.sentAt).toBeNull();
  });

  it("does the same for a walk-up cash sale", async () => {
    const made = await strandedDish("Omelette");
    const id = randomUUID();

    const res = await payCash(await enrolTill(), id, [made]);

    expect(res.status).toBe(200);
    expect(await filedFor(id)).toBe(1);
    expect(await statusOf(id)).toBe("settled");
    expect(await kitchenItems(id)).toEqual([]);
    expect(await alertsFor(await saleOf(id))).toEqual([
      expect.objectContaining(dishNotSent(id, made.name, await orderNumberOf(id), null)),
    ]);
  });

  it("does the same for a counter order never sent in a zone that sends before payment, which then has nothing to hand over", async () => {
    const made = await strandedDish("Croquette");
    const zoneId = await inTx(v, async (tx) => {
      const [zone] = [await seedZone(tx, { name: `Counter ticket ${randomUUID()}` })];
      return (
        await offerProducts(tx, {
          zone: { zoneId: zone!.id },
          orderStart: "counter",
          productIds: [made.productId],
        })
      ).zoneId;
    });
    const id = randomUUID();
    await parkOrder({ db: suite.db }, v.cfg, {
      id,
      zoneId,
      lines: [{ menuItemId: made.counterOffer, quantity: "1" }],
      operatorId: OPERATOR,
    });

    const res = await payCash(await enrolTill(), id);

    expect(res.status).toBe(200);
    expect(await statusOf(id)).toBe("settled");
    expect(await kitchenItems(id)).toEqual([]);
    expect(await alertsFor(await saleOf(id))).toEqual([
      expect.objectContaining(dishNotSent(id, made.name, await orderNumberOf(id), null)),
    ]);
    await expect(markCollected({ db: suite.db }, v.cfg, id)).rejects.toMatchObject({
      code: "ticket.not_fired",
    });
  });

  it("sends the dishes a station can take and names only the others", async () => {
    const { dish: routed, stationId } = await routedDish("Salad");
    const stranded = await strandedDish("Paella");
    const missing = await dish("Cream soup");
    const id = randomUUID();
    await park(id, [stranded, routed, missing]);

    const res = await payCash(await enrolTill(), id);

    expect(res.status).toBe(200);
    expect(await kitchenItems(id)).toEqual([{ productId: routed.productId, stationId }]);
    expect(await alertsFor(await saleOf(id))).toEqual([
      expect.objectContaining(
        dishNotSent(id, `${stranded.name}, ${missing.name}`, await orderNumberOf(id), "Table 3"),
      ),
    ]);
  });

  it("raises a separate alert for each sale on one device", async () => {
    const made = await strandedDish("Cold soup");
    const till = await enrolTill();
    const first = randomUUID();
    const second = randomUUID();
    await park(first, [made], "One");
    await park(second, [made], "Two");

    expect((await payCash(till, first)).status).toBe(200);
    expect((await payCash(till, second)).status).toBe(200);

    const firstSale = await saleOf(first);
    const secondSale = await saleOf(second);
    const open = await inTx(v, (tx) =>
      tx
        .select({ saleId: incidents.saleId })
        .from(incidents)
        .where(
          sql`${incidents.code} = 'route.dish_not_sent' and ${incidents.saleId} in (${firstSale}, ${secondSale}) and ${incidents.acknowledgedAt} is null`,
        ),
    );
    expect(open.map((row) => row.saleId).sort()).toEqual([firstSale, secondSale].sort());
  });

  it("takes a bill payment that pays the order off, and raises the alert", async () => {
    const made = await strandedDish("Croquettes");
    const id = randomUUID();
    await parkOrder({ db: suite.db }, v.cfg, {
      id,
      lines: [{ menuItemId: made.counterOffer, quantity: "1" }],
      label: "Counter",
      zoneId: v.counter.zoneId,
    });

    await takeBillPayment(
      { admission: testTradingAdmission(), db: v.db, backend: v.backend, clock: v.clock },
      v.cfg,
      id,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "4.00",
        method: "cash",
        tendered: "4.00",
        applied: "4.00",
        tip: "0.00",
      },
      v.operator,
    );

    expect(await statusOf(id)).toBe("settled");
    expect(await filedFor(id)).toBe(1);
    expect(await kitchenItems(id)).toEqual([]);
    expect(await alertsFor(await saleOf(id))).toEqual([
      expect.objectContaining(dishNotSent(id, made.name, await orderNumberOf(id), "Counter")),
    ]);
  });

  it("takes a card-reader payment of a parked order, and raises the alert", async () => {
    const made = await strandedDish("Peppers");
    const id = randomUUID();
    await park(id, [made], "Terrace");

    const out = await readerPay(id);

    expect(out.outcome).toBe("received");
    expect(await statusOf(id)).toBe("settled");
    expect(await filedFor(id)).toBe(1);
    expect(await kitchenItems(id)).toEqual([]);
    expect(await alertsFor(await saleOf(id))).toEqual([
      expect.objectContaining(dishNotSent(id, made.name, await orderNumberOf(id), "Terrace")),
    ]);
  });

  it("recovers a card payment captured before its sale was filed, and raises the alert", async () => {
    const made = await strandedDish("Anchovies");
    const id = randomUUID();
    await park(id, [made], "Counter");
    const provider = new FakePaymentProvider(suite.db);
    provider.crashNextCollect("captured");
    await expect(readerPay(id, provider)).rejects.toThrow("process stopped");
    const out = await readerPay(id, provider);

    expect(out.outcome).toBe("received");
    expect(await statusOf(id)).toBe("settled");
    expect(await filedFor(id)).toBe(1);
    expect(await kitchenItems(id)).toEqual([]);
    expect(await alertsFor(await saleOf(id))).toEqual([
      expect.objectContaining(dishNotSent(id, made.name, await orderNumberOf(id), "Counter")),
    ]);
  });

  describe("when the alert cannot be written", () => {
    /**
     * Runs `pay` while a trigger runs `body` on every `route.dish_not_sent` incident. The default
     * refuses the insert with `raise(abort)`, which backs out that statement alone.
     */
    async function withAlertRefused<T>(
      pay: () => Promise<T>,
      body = "select raise(abort, 'alert refused')",
    ): Promise<T> {
      await suite.db.execute(
        sql.raw(`
          create trigger refuse_dish_not_sent before insert on incidents
          when new.code = 'route.dish_not_sent'
          begin ${body}; end
        `),
      );
      try {
        return await pay();
      } finally {
        await suite.db.execute(sql`drop trigger refuse_dish_not_sent`);
      }
    }

    async function expectSettledWithoutAlert(workingOrderId: string): Promise<void> {
      expect(await statusOf(workingOrderId)).toBe("settled");
      expect(await filedFor(workingOrderId)).toBe(1);
      expect(await kitchenItems(workingOrderId)).toEqual([]);
      expect(await alertsFor(await saleOf(workingOrderId))).toEqual([]);
    }

    async function filedTotal(): Promise<number> {
      const { rows } = await suite.db.execute<{ n: number }>(
        sql`select count(*) as n from verifactu_records`,
      );
      return Number(rows[0]!.n);
    }

    async function expectNothingSold(workingOrderId: string, filedBefore: number): Promise<void> {
      expect(await statusOf(workingOrderId)).toBe("open");
      const sold = await inTx(v, (tx) =>
        tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, workingOrderId)),
      );
      expect(sold).toEqual([]);
      expect(await filedTotal()).toBe(filedBefore);
      expect(await kitchenItems(workingOrderId)).toEqual([]);
    }

    async function paymentSaleIds(workingOrderId: string) {
      return inTx(v, (tx) =>
        tx
          .select({ state: payments.state, saleId: payments.saleId })
          .from(payments)
          .where(eq(payments.workingOrderId, workingOrderId)),
      );
    }

    it("still takes and files a cash payment", async () => {
      const made = await strandedDish("Refused cash");
      const till = await enrolTill();
      const id = randomUUID();
      await park(id, [made]);

      const res = await withAlertRefused(() => payCash(till, id));

      expect(res.status).toBe(200);
      await expectSettledWithoutAlert(id);
    });

    it("refuses a cash payment when writing the alert ends the transaction", async () => {
      const made = await strandedDish("Rolled back cash");
      const till = await enrolTill();
      const id = randomUUID();
      await park(id, [made]);
      const filedBefore = await filedTotal();

      const res = await withAlertRefused(
        () => payCash(till, id),
        "select raise(rollback, 'alert refused')",
      );

      expect(res.status).toBe(500);
      await expectNothingSold(id, filedBefore);
    });

    it("refuses a cash payment when the alert fails for a reason other than a refusal", async () => {
      const made = await strandedDish("Broken alert cash");
      const till = await enrolTill();
      const id = randomUUID();
      await park(id, [made]);
      const filedBefore = await filedTotal();

      // Naming a missing table fails when the trigger fires, and is not a refusal.
      const res = await withAlertRefused(
        () => payCash(till, id),
        "insert into no_such_table values (1)",
      );

      expect(res.status).toBe(500);
      await expectNothingSold(id, filedBefore);
    });

    it("still records a card-reader capture against its sale, and logs the failure", async () => {
      const made = await strandedDish("Refused card");
      const id = randomUUID();
      await park(id, [made]);
      const log = vi.fn<Logger>();

      const out = await withAlertRefused(() => readerPay(id, undefined, log));

      expect(out.outcome).toBe("received");
      await expectSettledWithoutAlert(id);
      expect(await paymentSaleIds(id)).toEqual([{ state: "captured", saleId: await saleOf(id) }]);
      expect(log).toHaveBeenCalledWith(
        "error",
        "route.dish_not_sent",
        expect.objectContaining({
          workingOrderId: id,
          saleId: await saleOf(id),
          productIds: [made.productId],
          error: expect.stringContaining("alert refused"),
        }),
      );
    });

    it("still recovers a card payment captured before its sale was filed", async () => {
      const made = await strandedDish("Refused recovery");
      const id = randomUUID();
      await park(id, [made], "Counter");
      const provider = new FakePaymentProvider(suite.db);
      provider.crashNextCollect("captured");
      await expect(readerPay(id, provider)).rejects.toThrow("process stopped");
      const out = await withAlertRefused(() => readerPay(id, provider));

      expect(out.outcome).toBe("received");
      await expectSettledWithoutAlert(id);
      expect(await paymentSaleIds(id)).toEqual([{ state: "captured", saleId: await saleOf(id) }]);
    });

    it("still takes a bill payment that pays the order off", async () => {
      const made = await strandedDish("Refused bill");
      const id = randomUUID();
      await parkOrder({ db: suite.db }, v.cfg, {
        id,
        lines: [{ menuItemId: made.counterOffer, quantity: "1" }],
        label: "Counter",
        zoneId: v.counter.zoneId,
      });

      await withAlertRefused(() =>
        takeBillPayment(
          { admission: testTradingAdmission(), db: v.db, backend: v.backend, clock: v.clock },
          v.cfg,
          id,
          {
            submissionId: randomUUID(),
            kind: "contribution",
            amount: "4.00",
            method: "cash",
            tendered: "4.00",
            applied: "4.00",
            tip: "0.00",
          },
          v.operator,
        ),
      );

      await expectSettledWithoutAlert(id);
    });
  });

  it("still refuses a table round with a dish no station can take", async () => {
    const stranded = await strandedDish("Octopus");
    const missing = await dish("Razor clams");
    const { partyId } = await seat(v, await v.table(`T-${randomUUID().slice(0, 8)}`));
    const round = (d: Dish) =>
      inTx(v, (tx) =>
        placeGroups(tx, v.cfg, partyId, {
          groups: [{ lines: [{ menuItemId: d.tablesOffer, quantity: "1" }], release: "fire" }],
          operatorId: OPERATOR,
        }),
      );

    await expect(round(stranded)).rejects.toMatchObject({
      code: "station.no_default",
      params: { dishes: stranded.name },
    });
    await expect(round(missing)).rejects.toMatchObject({
      code: "station.no_default",
      params: { dishes: missing.name },
    });
  });

  it("names every dish in a round that no station can take, once each, in line order", async () => {
    const razorClams = await dish("Razor clams");
    const { dish: routed } = await routedDish("Octopus");
    const clams = await strandedDish("Clams");
    const { partyId } = await seat(v, await v.table(`T-${randomUUID().slice(0, 8)}`));

    await expect(
      inTx(v, (tx) =>
        placeGroups(tx, v.cfg, partyId, {
          groups: [
            {
              lines: [razorClams, routed, clams, razorClams].map((d) => ({
                menuItemId: d.tablesOffer,
                quantity: "1",
              })),
              release: "fire",
            },
          ],
          operatorId: OPERATOR,
        }),
      ),
    ).rejects.toMatchObject({
      code: "station.no_default",
      params: { dishes: `${razorClams.name}, ${clams.name}` },
    });
  });

  it("names a menu dish no station can take beside a dish with no product, in line order", async () => {
    const coffee = await dish("Coffee");
    const { dish: routed } = await routedDish("Octopus");
    const stranded = await strandedDish("Razor clams");
    const chosen = await dish("Clams");
    const id = randomUUID();
    await parkOrder({ db: suite.db }, v.cfg, {
      id,
      zoneId: v.counter.zoneId,
      lines: [
        { menuItemId: coffee.counterOffer, quantity: "1" },
        { menuItemId: routed.counterOffer, quantity: "1" },
        { menuItemId: stranded.counterOffer, quantity: "1" },
        { menuItemId: chosen.counterOffer, quantity: "1", makeAt: await station("Bar") },
      ],
    });
    await inTx(v, (tx) =>
      tx.insert(workingOrderLines).values({
        workingOrderId: id,
        lineNo: 5,
        productId: null,
        name: "Soup",
        descriptions: { [v.cfg.locale]: "Soup" },
        quantity: 1000,
        unitPriceGross: 150,
        lineTotal: 150,
      }),
    );
    const refusal = { code: "station.no_default", params: { dishes: `${coffee.name}, Soup` } };

    await expect(
      inTx(v, async (tx) => fireLines(tx, v.cfg, id, await unsentDishLines(tx, id))),
    ).rejects.toMatchObject(refusal);
    await expect(
      inTx(v, async (tx) =>
        fireLines(tx, v.cfg, id, await unsentDishLines(tx, id), { unroutable: "skip" }),
      ),
    ).rejects.toMatchObject(refusal);
  });

  it("with an active default station, a table round sends a dish with no route and one whose route's station is off", async () => {
    const stranded = await strandedDish("Octopus");
    const missing = await dish("Razor clams");
    const { partyId } = await seat(v, await v.table(`T-${randomUUID().slice(0, 8)}`));
    const round = (d: Dish) =>
      inTx(v, (tx) =>
        placeGroups(tx, v.cfg, partyId, {
          groups: [{ lines: [{ menuItemId: d.tablesOffer, quantity: "1" }], release: "fire" }],
          operatorId: OPERATOR,
        }),
      );
    await expect(round(missing)).rejects.toMatchObject({
      code: "station.no_default",
      params: { dishes: missing.name },
    });

    await inTx(v, async (tx) =>
      tx.run(sql`update kitchen_stations set active = 1 where is_default`),
    );

    for (const sent of [await round(missing), await round(stranded)])
      expect(sent.groups[0]!.lineIds).toHaveLength(1);
  });

  it("stores a chosen station on a parked dish and refuses a switched-off station", async () => {
    const made = await dish("Chosen lager");
    const chosen = await station("Upstairs bar");
    const id = randomUUID();
    await parkOrder({ db: suite.db }, v.cfg, {
      id,
      lines: [{ menuItemId: made.counterOffer, quantity: "1", makeAt: chosen }],
      zoneId: v.counter.zoneId,
    });
    const [line] = await inTx(v, (tx) =>
      tx
        .select({ makeAt: workingOrderLines.makeAtStationId })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, id)),
    );
    expect(line?.makeAt).toBe(chosen);
    await switchOff(chosen);
    await expect(
      parkOrder({ db: suite.db }, v.cfg, {
        id: randomUUID(),
        lines: [{ menuItemId: made.counterOffer, quantity: "1", makeAt: chosen }],
        zoneId: v.counter.zoneId,
      }),
    ).rejects.toMatchObject({ code: "route.station_inactive" });
  });

  it("saves a retrieved order when its chosen station is the only edit", async () => {
    const made = await dish("Retrieved lager");
    const chosen = await station("Upstairs bar");
    const id = randomUUID();
    await park(id, [made]);
    const before = await app.request(`/api/working-orders/${id}`, { headers: { cookie: session } });
    expect(before.status).toBe(200);
    const order = (await before.json()) as {
      revision: number;
      lines: { menuItemId: string; quantity: string; workingOrderLineId: string }[];
    };
    const saved = await app.request(`/api/working-orders/${id}`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: session },
      body: JSON.stringify({
        dining: "eat_in",
        revision: order.revision,
        lines: order.lines.map((line) => ({
          menuItemId: line.menuItemId,
          quantity: line.quantity,
          workingOrderLineId: line.workingOrderLineId,
          makeAt: chosen,
        })),
      }),
    });
    expect(saved.status, await saved.clone().text()).toBe(200);
    const [stored] = await inTx(v, (tx) =>
      tx
        .select({ makeAt: workingOrderLines.makeAtStationId })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, id)),
    );
    expect(stored?.makeAt).toBe(chosen);
    const after = await app.request(`/api/working-orders/${id}`, { headers: { cookie: session } });
    const read = (await after.json()) as { lines: { makeAt: string | null }[] };
    expect(read.lines[0]?.makeAt).toBe(chosen);
    const copy = (await saved.json()) as { revision: number };
    const repeat = await app.request(`/api/working-orders/${id}`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: session },
      body: JSON.stringify({
        dining: "eat_in",
        revision: copy.revision,
        lines: order.lines.map((line) => ({
          menuItemId: line.menuItemId,
          quantity: line.quantity,
          workingOrderLineId: line.workingOrderLineId,
        })),
      }),
    });
    expect(repeat.status).toBe(200);
    const [kept] = await inTx(v, (tx) =>
      tx
        .select({ makeAt: workingOrderLines.makeAtStationId })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, id)),
    );
    expect(kept?.makeAt).toBe(chosen);
    const next = (await repeat.json()) as { revision: number };
    const cleared = await app.request(`/api/working-orders/${id}`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: session },
      body: JSON.stringify({
        dining: "eat_in",
        revision: next.revision,
        lines: order.lines.map((line) => ({
          menuItemId: line.menuItemId,
          quantity: line.quantity,
          workingOrderLineId: line.workingOrderLineId,
          makeAt: null,
        })),
      }),
    });
    expect(cleared.status).toBe(200);
    const [empty] = await inTx(v, (tx) =>
      tx
        .select({ makeAt: workingOrderLines.makeAtStationId })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, id)),
    );
    expect(empty?.makeAt).toBeNull();
  });

  it("keeps an unchanged chosen station after it is switched off, including with a note edit", async () => {
    const made = await dish("Later closed lager");
    const chosen = await station("Later closed bar");
    const id = randomUUID();
    const parked = await app.request("/api/working-orders", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: session },
      body: JSON.stringify({
        dining: "eat_in",
        id,
        lines: [{ menuItemId: made.counterOffer, quantity: "1", makeAt: chosen }],
      }),
    });
    expect(parked.status).toBe(200);
    const retrieved = await app.request(`/api/working-orders/${id}`, {
      headers: { cookie: session },
    });
    const order = (await retrieved.json()) as {
      revision: number;
      lines: { menuItemId: string; quantity: string; workingOrderLineId: string; makeAt: string }[];
    };
    expect(order.lines[0]?.makeAt).toBe(chosen);
    await switchOff(chosen);
    const bodyLine = {
      menuItemId: order.lines[0]!.menuItemId,
      quantity: order.lines[0]!.quantity,
      workingOrderLineId: order.lines[0]!.workingOrderLineId,
      makeAt: order.lines[0]!.makeAt,
    };
    const same = await app.request(`/api/working-orders/${id}`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: session },
      body: JSON.stringify({ dining: "eat_in", revision: order.revision, lines: [bodyLine] }),
    });
    expect(same.status, await same.clone().text()).toBe(200);
    const withNote = await app.request(`/api/working-orders/${id}`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: session },
      body: JSON.stringify({
        dining: "eat_in",
        revision: ((await same.json()) as { revision: number }).revision,
        lines: [{ ...bodyLine, note: "extra cold" }],
      }),
    });
    expect(withNote.status, await withNote.clone().text()).toBe(200);
    const [stored] = await inTx(v, (tx) =>
      tx
        .select({ makeAt: workingOrderLines.makeAtStationId, note: workingOrderLines.note })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, id)),
    );
    expect(stored).toMatchObject({ makeAt: chosen, note: "extra cold" });
  });

  it.each([
    { mode: "prepay", sends: true },
    { mode: "ticket_then_pay", sends: true },
    { mode: "table_tab", sends: false },
  ] as const)(
    "checks unsent dishes on pay for $mode only when payment sends them",
    async ({ mode, sends }) => {
      const made = await strandedDish(`Question ${mode}`);
      await inTx(v, (tx) =>
        offerProducts(tx, {
          zone: "counter",
          orderStart: mode === "table_tab" ? "table" : "counter",
          productIds: [made.productId],
        }),
      );
      const response = await app.request("/api/dead-ends/sale", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: session },
        body: JSON.stringify({
          step: "pay",
          zoneId: v.counter.zoneId,
          lines: [{ menuItemId: made.counterOffer, quantity: "1" }],
        }),
      });
      expect(response.status).toBe(200);
      const answer = (await response.json()) as {
        sends: boolean;
        deadEnds: { key: string; name: string; why: string }[];
      };
      expect(answer.sends).toBe(sends);
      if (sends) {
        expect(answer.deadEnds).toHaveLength(1);
        expect(answer.deadEnds).toMatchObject([{ key: "0", name: made.name, why: "switched_off" }]);
        expect(answer.deadEnds[0]).not.toHaveProperty("unitName");
      } else {
        expect(answer.deadEnds).toEqual([]);
      }
    },
  );

  it("checks preparation at the sending till, including a replacement and a chosen station", async () => {
    const { dish: drink, stationId: bar } = await routedDish("Lemonade");
    const kitchen = await station("Kitchen");
    const local = await signIn(bar);
    const ask = async (cookie: string, changes = {}) => {
      const response = await app.request("/api/dead-ends/sale", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          step: "pay",
          zoneId: v.counter.zoneId,
          lines: [{ menuItemId: drink.counterOffer, quantity: "1", ...changes }],
        }),
      });
      expect(response.status, await response.clone().text()).toBe(200);
      return response.json();
    };
    expect(await ask(session)).toMatchObject({ sends: true, needsPreparation: true });
    expect(await ask(local)).toMatchObject({ sends: true, needsPreparation: false });
    await inTx(v, async (tx) =>
      setStationToday(tx, bar, "closed", new Date(), await seedActivityActor(tx), kitchen),
    );
    expect(await ask(local)).toMatchObject({ needsPreparation: true, deadEnds: [] });
    expect(await ask(local, { makeAt: bar })).toMatchObject({ needsPreparation: false });
  });

  async function writeJson(method: "POST" | "PUT", url: string, body: unknown) {
    const response = await app.request(url, {
      method,
      headers: { "content-type": "application/json", cookie: session },
      body: JSON.stringify(body),
    });
    expect(response.status, await response.clone().text()).toBe(200);
    return response;
  }

  it("keeps the dish and its extra together after a custom item in the allergy check", async () => {
    const { dish: meal } = await routedDish("Soup");
    const { listId, productId } = await inTx(v, async (tx) => {
      const extra = await addExtraList(tx, meal.productId, "Cream");
      await updateProduct(tx, meal.productId, { allergens: { celery: {} } });
      await updateProduct(tx, extra.productId, { allergens: { milk: {} }, pricingUnit: "weight" });
      await publishWorkingMenu(tx, v.counter.menuId);
      return extra;
    });
    const response = await writeJson("POST", "/api/dead-ends/sale", {
      step: "place",
      zoneId: v.counter.zoneId,
      lines: [
        {
          custom: { name: "Special", unitPriceGross: "5.00", takeawayRateBp: null },
          quantity: "1",
        },
        {
          menuItemId: meal.counterOffer,
          quantity: "2",
          extras: [{ listId, picks: [{ productId, quantity: 1 }] }],
        },
      ],
    });
    const body = await response.json();
    expect(body.allergy.dishes[1]).not.toHaveProperty("unitName");
    expect(body).toMatchObject({
      allergy: {
        dishes: [
          { line: { lineIndex: 0 }, name: "Special", allergens: null },
          {
            line: { lineIndex: 1 },
            name: meal.name,
            allergens: { celery: {} },
            extras: [
              {
                name: "Cream staff",
                allergens: { milk: {} },
                quantity: "2.000",
                unitName: { es: "kg" },
              },
            ],
          },
        ],
      },
    });
  });

  const savedLines = (id: string) =>
    inTx(v, (tx) =>
      tx
        .select()
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, id))
        .orderBy(workingOrderLines.lineNo),
    );
  const partyFor = (orderId: string) =>
    inTx(v, (tx) => VENUE_SERVICE.readPartyAllergy(tx, { orderId }));
  async function savedAssignments(id: string) {
    return { ids: (await savedLines(id)).map((line) => line.id), snapshot: await partyFor(id) };
  }

  it("saves the guest on both portions of the chosen dish before Pay", async () => {
    const made = await strandedDish("Shared meal");
    const id = randomUUID();
    const guest = { who: "Window guest", allergens: { milk: {} }, note: "Separate pan" };
    await writeJson("POST", "/api/working-orders", {
      id,
      dining: "eat_in",
      lines: ["1", "2"].map((quantity) => ({ menuItemId: made.counterOffer, quantity })),
      allergy: {
        party: { answer: "allergies", guests: [guest] },
        ticks: [{ line: { kind: "submitted", groupIndex: 0, lineIndex: 1 }, guestIndex: 0 }],
      },
    });
    const { ids, snapshot } = await savedAssignments(id);
    expect(ids).toHaveLength(3);
    expect(snapshot.guests).toMatchObject([guest]);
    expect(snapshot.ticks.map((tick) => tick.workingLineId).sort()).toEqual(ids.slice(1).sort());
  });

  it("assigns the saved dish and both new portions when paying a retrieved order", async () => {
    const made = await strandedDish("Retrieved meal");
    const id = randomUUID();
    await park(id, [made]);
    const url = `/api/working-orders/${id}`;
    const order = await (await app.request(url, { headers: { cookie: session } })).json();
    const stored = order.lines[0].workingOrderLineId;
    await writeJson("PUT", url, {
      dining: "eat_in",
      revision: order.revision,
      lines: [
        { menuItemId: made.counterOffer, quantity: "1", workingOrderLineId: stored },
        { menuItemId: made.counterOffer, quantity: "2" },
      ],
      allergy: {
        party: {
          answer: "allergies",
          guests: [{ who: "Guest", allergens: { milk: {} }, note: "" }],
        },
        ticks: [
          { line: { kind: "working", id: stored }, guestIndex: 0 },
          { line: { kind: "submitted", groupIndex: 0, lineIndex: 1 }, guestIndex: 0 },
        ],
      },
    });
    const { ids, snapshot } = await savedAssignments(id);
    expect(ids).toHaveLength(3);
    expect(snapshot.ticks.map((tick) => tick.workingLineId).sort()).toEqual(ids.sort());
  });

  it("saves None on an unchanged retrieved basket as a new revision", async () => {
    const made = await strandedDish("Unchanged meal");
    const id = randomUUID();
    await park(id, [made], "Window");
    const url = `/api/working-orders/${id}`;
    const order = await (await app.request(url, { headers: { cookie: session } })).json();
    const saved = await writeJson("PUT", url, {
      dining: "eat_in",
      label: "Window",
      revision: order.revision,
      lines: [
        {
          menuItemId: made.counterOffer,
          quantity: "1",
          workingOrderLineId: order.lines[0].workingOrderLineId,
        },
      ],
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
    });
    expect(await saved.json()).toMatchObject({ revision: order.revision + 1 });
    const snapshot = await partyFor(id);
    expect(snapshot.answer).toBe("none");
  });

  it("offers the parked portion but omits the sent table portion at Counter Pay", async () => {
    const made = await strandedDish("Shared soup");
    const id = randomUUID();
    const item = { menuItemId: made.counterOffer, quantity: "1" };
    await writeJson("POST", "/api/working-orders", {
      id,
      dining: "eat_in",
      lines: [item, item],
      allergy: {
        party: { answer: "allergies", guests: [{ who: "May", allergens: { milk: {} }, note: "" }] },
        ticks: [],
      },
    });
    const [sent, parked] = await savedLines(id);
    await suite.db
      .update(workingOrderLines)
      .set({ sentAt: new Date().toISOString() })
      .where(eq(workingOrderLines.id, sent!.id));
    const response = await writeJson("POST", "/api/dead-ends/sale", {
      step: "pay",
      workingOrderId: id,
      lines: [sent!, parked!].map(({ id }) => ({ ...item, workingOrderLineId: id })),
    });
    expect(await response.json()).toMatchObject({
      allergy: { dishes: [{ line: { kind: "working", id: parked!.id }, offeredBefore: false }] },
    });
  });

  it("reloads None, accepts a changed answer on retry and refuses a later replacement", async () => {
    const made = await strandedDish("Replay meal");
    const id = randomUUID();
    const headers = { "content-type": "application/json", cookie: session };
    const lines = [{ menuItemId: made.counterOffer, quantity: "1" }];
    const none = { party: { answer: "none", guests: [] }, ticks: [] };
    const body = { id, lines, dining: "eat_in", allergy: none };
    const url = "/api/working-orders";
    await writeJson("POST", url, body);
    const [line] = await savedLines(id);
    const response = await writeJson("POST", "/api/dead-ends/sale", {
      step: "pay",
      workingOrderId: id,
      lines: [{ menuItemId: made.counterOffer, workingOrderLineId: line!.id, quantity: "1" }],
    });
    expect(await response.json()).toMatchObject({
      allergy: {
        snapshot: { answer: "none" },
        dishes: [{ name: made.name, line: { kind: "working", id: line!.id } }],
      },
    });

    const allergy = {
      party: { answer: "allergies", guests: [{ who: "May", allergens: { milk: {} }, note: "" }] },
      ticks: [{ line: { kind: "submitted", groupIndex: 0, lineIndex: 0 }, guestIndex: 0 }],
    };
    const save = (revision: number, patch: unknown) =>
      app.request(url + "/" + id, {
        method: "PUT",
        headers,
        body: JSON.stringify({ ...body, revision, allergy: patch }),
      });
    const retry = await save(0, allergy);
    expect(retry.status, await retry.clone().text()).toBe(200);
    const snapshot = await partyFor(id);
    expect(snapshot.ticks[0]?.guestId).toBe(snapshot.guests[0]!.id);
    const later = await save((await retry.json()).revision, none);
    expect(await later.json()).toMatchObject({
      error: { code: "allergy.invalid", params: { field: "party" } },
    });
  });

  it("asks a new sale that names no zone in the zone its new orders start in", async () => {
    const made = await strandedDish("Zoneless question", "weight");
    const response = await app.request("/api/dead-ends/sale", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: session },
      body: JSON.stringify({
        step: "pay",
        lines: [{ menuItemId: made.counterOffer, quantity: "1" }],
      }),
    });
    expect(response.status, await response.clone().text()).toBe(200);
    expect(await response.json()).toMatchObject({
      numbered: false,
      needsPreparation: true,
      allergy: {
        snapshot: null,
        dishes: [
          {
            name: made.name,
            unitName: { es: "kg" },
            quantity: "1",
            line: { kind: "submitted", groupIndex: 0, lineIndex: 0 },
          },
        ],
      },
      sends: true,
      deadEnds: [{ key: "0", name: made.name, unitName: { es: "kg" }, why: "switched_off" }],
    });
  });

  async function numberedTill() {
    const { id } = await inTx(v, (tx) =>
      createPrinter(tx, { name: "Counter", transport: "cloud_poll", pollId: randomUUID() }),
    );
    return { id, cookie: await signIn(undefined, id) };
  }

  it.each([true, false])(
    "offers a collection number with receipt printer active=%s",
    async (active) => {
      const { id, cookie } = await numberedTill();
      const { dish: drink } = await routedDish("Coffee");
      await inTx(v, async (tx) => {
        await setZoneSalePolicyOverride(tx, v.counter.zoneId, "collectionNumber", "numbered");
        if (!active) await updatePrinter(tx, id, { active: false });
      });
      const answer = await app.request("/api/dead-ends/sale", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          step: "pay",
          zoneId: v.counter.zoneId,
          lines: [{ menuItemId: drink.counterOffer, quantity: "1" }],
        }),
      });
      expect(answer.status).toBe(200);
      expect(await answer.json()).toMatchObject({ numbered: active });
    },
  );

  it("asks an existing sale in its stored zone when the request omits or conflicts on zone", async () => {
    const { cookie } = await numberedTill();
    const made = await dish("Table zone lager");
    await inTx(v, (tx) =>
      offerProducts(tx, {
        zone: "tables",
        orderStart: "counter",
        productIds: [made.productId],
      }),
    );
    await inTx(v, async (tx) => {
      await setZoneSalePolicyOverride(tx, v.tables.zoneId, "collectionNumber", "numbered");
      await setZoneSalePolicyOverride(tx, v.counter.zoneId, "collectionNumber", "none");
    });
    const tableStation = await station("Table bar");
    const counterStation = await station("Counter bar");
    await routeTo(made.productId, tableStation, v.tables.zoneId);
    await routeTo(made.productId, counterStation, v.counter.zoneId);
    await switchOff(tableStation);
    const id = randomUUID();
    await parkOrder({ db: suite.db }, v.cfg, {
      id,
      zoneId: v.tables.zoneId,
      lines: [{ menuItemId: made.tablesOffer, quantity: "1" }],
    });
    for (const suppliedZone of [undefined, v.counter.zoneId]) {
      const question = await app.request("/api/dead-ends/sale", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          step: "pay",
          workingOrderId: id,
          ...(suppliedZone === undefined ? {} : { zoneId: suppliedZone }),
          lines: [{ menuItemId: made.tablesOffer, quantity: "1" }],
        }),
      });
      expect(question.status, await question.clone().text()).toBe(200);
      expect(await question.json()).toMatchObject({
        numbered: true,
        sends: true,
        deadEnds: [{ key: "0", name: made.name, stationId: tableStation }],
      });
    }
    const paid = await payCash(await enrolTill(), id);
    expect(paid.status, await paid.clone().text()).toBe(200);
    expect(await kitchenItems(id)).toEqual([]);
    expect((await alertsFor(await saleOf(id))).map((alert) => alert.code)).toContain(
      "route.dish_not_sent",
    );
  });

  it("names an unsent order line and stores the answer with its revision", async () => {
    const made = await strandedDish("Order question");
    const chosen = await station("Fallback bar");
    const id = randomUUID();
    await park(id, [made]);
    const [line] = await inTx(v, (tx) =>
      tx
        .select({ id: workingOrderLines.id })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, id)),
    );
    const question = await app.request("/api/dead-ends/order", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: session },
      body: JSON.stringify({ workingOrderId: id }),
    });
    expect(question.status).toBe(200);
    const answer = (await question.json()) as {
      sends: boolean;
      revision: number;
      deadEnds: { key: string }[];
    };
    expect(answer).toMatchObject({ sends: true, deadEnds: [{ key: line!.id }] });
    const saved = await app.request(`/api/working-orders/${id}/make-at`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: session },
      body: JSON.stringify({ revision: answer.revision, lines: { [line!.id]: chosen } }),
    });
    expect(saved.status).toBe(200);
    const [stored] = await inTx(v, (tx) =>
      tx
        .select({ makeAt: workingOrderLines.makeAtStationId })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.id, line!.id)),
    );
    expect(stored?.makeAt).toBe(chosen);
    const stale = await app.request(`/api/working-orders/${id}/make-at`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: session },
      body: JSON.stringify({ revision: answer.revision, lines: { [line!.id]: null } }),
    });
    expect(stale.status).toBe(409);
    expect((await stale.json()).error.code).toBe("working_order.out_of_date");
  });

  /** Leaves card money on the bill unresolved; the check reads that it still is. */
  const unresolvedCard = {
    "a card is at the reader": async (id: string) => {
      const paymentId = await inTx(v, (tx) => seedPendingCardPayment(tx, id));
      return async () => {
        const [payment] = await inTx(v, (tx) =>
          tx.select().from(billPayments).where(eq(billPayments.id, paymentId)),
        );
        expect(payment?.state).toBe("pending");
      };
    },
    "a card refund waits": async (id: string) => {
      const personId = v.operator.personId;
      const [payment] = await inTx(v, (tx) =>
        tx
          .insert(billPayments)
          .values({
            workingOrderId: id,
            submissionId: randomUUID(),
            fingerprint: "f",
            kind: "contribution",
            method: "card",
            applied: 100,
            state: "received",
            receivedAt: new Date().toISOString(),
            requestedBy: personId,
            source: v.cfg.origin.source,
            deviceId: v.cfg.origin.deviceId,
          })
          .returning({ id: billPayments.id }),
      );
      await inTx(v, (tx) =>
        tx.insert(refunds).values({
          billPaymentId: payment!.id,
          ...billRefundFields(tx, v.cfg.nodeId, payment!.id),
          submissionId: randomUUID(),
          fingerprint: "f",
          appliedAmount: 100,
          reason: "r",
          authorizedBy: personId,
          requestedBy: personId,
          source: v.cfg.origin.source,
          deviceId: v.cfg.origin.deviceId,
          state: "pending",
        }),
      );
      return async () => {
        const [refund] = await inTx(v, (tx) =>
          tx
            .select({ state: refunds.state })
            .from(refunds)
            .where(eq(refunds.billPaymentId, payment!.id)),
        );
        expect(refund?.state).toBe("pending");
      };
    },
  };

  it.each(Object.keys(unresolvedCard) as (keyof typeof unresolvedCard)[])(
    "stores a dish's make-at station while %s for its order",
    async (state) => {
      const made = await strandedDish(`Paying question ${state}`);
      const chosen = await station("Paying bar");
      const id = randomUUID();
      await park(id, [made]);
      const stillUnresolved = await unresolvedCard[state](id);
      const [line] = await inTx(v, (tx) =>
        tx
          .select({ id: workingOrderLines.id })
          .from(workingOrderLines)
          .where(eq(workingOrderLines.workingOrderId, id)),
      );
      const revision = await inTx(v, (tx) => readOrderRevision(tx, id));
      const saved = await app.request(`/api/working-orders/${id}/make-at`, {
        method: "PUT",
        headers: { "content-type": "application/json", cookie: session },
        body: JSON.stringify({ revision, lines: { [line!.id]: chosen } }),
      });
      expect(saved.status, await saved.clone().text()).toBe(200);
      const [stored] = await inTx(v, (tx) =>
        tx
          .select({ makeAt: workingOrderLines.makeAtStationId })
          .from(workingOrderLines)
          .where(eq(workingOrderLines.id, line!.id)),
      );
      expect(stored?.makeAt).toBe(chosen);
      await stillUnresolved();
    },
  );

  it("copies the chosen station to both parts of a split dish", async () => {
    const made = await dish("Split lager");
    const chosen = await station("Split bar");
    const id = randomUUID();
    // Grouped, as a counter order written before portions holds it: the case splits part of a line.
    await inTx(v, (tx) =>
      openGroupedCounterOrder(
        tx,
        v.cfg,
        id,
        [{ menuItemId: made.counterOffer, quantity: "2", makeAt: chosen }],
        { zoneId: v.counter.zoneId },
      ),
    );
    await inTx(v, (tx) => carveOffLines(tx, v.cfg, id, id, [{ lineNo: 1, quantity: "1" }], {}));
    const rows = await inTx(v, (tx) =>
      tx
        .select({ makeAt: workingOrderLines.makeAtStationId })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, id)),
    );
    expect(rows.map((row) => row.makeAt)).toEqual([chosen, chosen]);
  });

  it("ignores a switched-off chosen station on a cash sale and lets the payment complete", async () => {
    const made = await dish("Cash lager");
    const closed = await station("Cash bar");
    await switchOff(closed);
    const id = randomUUID();
    const response = await app.request(`/api/working-orders/${id}/payments`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: `${session}; ${await enrolTill()}` },
      body: JSON.stringify({
        dining: "eat_in",
        submissionId: id,
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "50.00",
        basket: {
          zoneId: v.counter.zoneId,
          lines: [{ menuItemId: made.counterOffer, quantity: "1", makeAt: closed }],
        },
      }),
    });
    expect(response.status).toBe(200);
    const [stored] = await inTx(v, (tx) =>
      tx
        .select({ makeAt: workingOrderLines.makeAtStationId })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, id)),
    );
    expect(stored?.makeAt).toBeNull();
  });

  it("sends a cash sale to a chosen station that is closed but still switched on", async () => {
    const made = await dish("Chosen closed lager");
    const chosen = await station("Closed chosen bar");
    await routeTo(made.productId, chosen);
    await inTx(v, async (tx) =>
      setStationToday(tx, chosen, "closed", new Date(), await seedActivityActor(tx)),
    );
    const id = randomUUID();
    const paid = await app.request(`/api/working-orders/${id}/payments`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: `${session}; ${await enrolTill()}`,
      },
      body: JSON.stringify({
        dining: "eat_in",
        submissionId: id,
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "50.00",
        basket: {
          lines: [{ menuItemId: made.counterOffer, quantity: "1", makeAt: chosen }],
        },
      }),
    });
    expect(paid.status, await paid.clone().text()).toBe(200);
    const [line] = await inTx(v, (tx) =>
      tx
        .select({ makeAt: workingOrderLines.makeAtStationId })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, id)),
    );
    expect(line?.makeAt).toBe(chosen);
    expect(await kitchenItems(id)).toEqual([{ productId: made.productId, stationId: chosen }]);
  });

  it("ignores a switched-off chosen station on an integrated card payment", async () => {
    const made = await dish("Card lager");
    const closed = await station("Card bar");
    await switchOff(closed);
    const id = randomUUID();
    const out = await readerPay(id, undefined, undefined, {
      zoneId: v.counter.zoneId,
      lines: [{ menuItemId: made.counterOffer, quantity: "1", makeAt: closed }],
    });
    expect(out.outcome).toBe("received");
    const [stored] = await inTx(v, (tx) =>
      tx
        .select({ makeAt: workingOrderLines.makeAtStationId })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, id)),
    );
    expect(stored?.makeAt).toBeNull();
  });

  it("refuses to change an open order's dish after the kitchen has its ticket", async () => {
    const made = await dish("Sent lager");
    const chosen = await station("Sent bar");
    const id = randomUUID();
    await parkOrder({ db: suite.db }, v.cfg, {
      id,
      zoneId: v.counter.zoneId,
      lines: [{ menuItemId: made.counterOffer, quantity: "1", makeAt: chosen }],
    });
    await inTx(v, async (tx) => fireLines(tx, v.cfg, id, await unsentDishLines(tx, id)));
    const [line] = await inTx(v, (tx) =>
      tx
        .select({ id: workingOrderLines.id })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, id)),
    );
    const revision = await inTx(v, (tx) => readOrderRevision(tx, id));
    const response = await app.request(`/api/working-orders/${id}/make-at`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: session },
      body: JSON.stringify({ revision, lines: { [line!.id]: chosen } }),
    });
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("management.request_invalid");
  });

  it("refuses an order the body names that does not exist with 400", async () => {
    const response = await app.request("/api/dead-ends/order", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: session },
      body: JSON.stringify({ workingOrderId: randomUUID() }),
    });
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("working_order.not_found");
  });

  it.each(["prepay", "ticket_then_pay", "ticket_then_pay"] as const)(
    "asks about an open counter order on pay in %s",
    async (mode) => {
      const made = await strandedDish(`Order ${mode}`, "weight");
      await inTx(v, (tx) =>
        offerProducts(tx, {
          zone: "counter",
          orderStart: "counter",
          productIds: [made.productId],
        }),
      );
      const id = randomUUID();
      await parkOrder({ db: suite.db }, v.cfg, {
        id,
        zoneId: v.counter.zoneId,
        lines: [{ menuItemId: made.counterOffer, quantity: "1" }],
      });
      const [line] = await inTx(v, (tx) =>
        tx
          .select({ id: workingOrderLines.id })
          .from(workingOrderLines)
          .where(eq(workingOrderLines.workingOrderId, id)),
      );
      const response = await app.request("/api/dead-ends/order", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: session },
        body: JSON.stringify({ workingOrderId: id }),
      });
      expect(response.status).toBe(200);
      const answer = await response.json();
      expect(answer).toMatchObject({
        sends: true,
        deadEnds: [{ key: line!.id, unitName: { es: "kg" } }],
      });
    },
  );

  it("asks about an unscoped order on pay even when the retired venue mode says invoice first", async () => {
    const made = await strandedDish("Unscoped order");
    const id = randomUUID();
    await park(id, [made]);
    await inTx(v, async (tx) =>
      tx.run(
        sql`update working_orders set zone_id = null, department_id = null, service_mode = null where id = ${id}`,
      ),
    );
    Object.assign(v.cfg, { orderFlow: "invoice_first" });

    const response = await app.request("/api/dead-ends/order", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: session },
      body: JSON.stringify({ workingOrderId: id }),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      sends: true,
      deadEnds: [{ name: made.name }],
    });
  });

  it("checks an unscoped table bill on pay despite the retired invoice-first venue mode", async () => {
    const made = await strandedDish("Unscoped sale basket");
    const id = randomUUID();
    await park(id, [made]);
    const tableId = await v.table(`Unscoped-${randomUUID().slice(0, 8)}`);
    const { partyId } = await seat(v, tableId);
    await inTx(v, async (tx) => {
      await tx.run(sql`update working_orders set party_id = ${partyId} where id = ${id}`);
      await tx.run(
        sql`update working_orders set zone_id = null, department_id = null, service_mode = null where id = ${id}`,
      );
    });
    Object.assign(v.cfg, { orderFlow: "invoice_first" });

    const response = await app.request("/api/dead-ends/sale", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: session },
      body: JSON.stringify({
        step: "pay",
        workingOrderId: id,
        lines: [{ menuItemId: made.counterOffer, quantity: "1" }],
      }),
    });

    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("order.service_context_missing");
  });

  it("does not say a placed counter order sends when all its dishes already have tickets", async () => {
    const made = await dish("Placed lager");
    const chosen = await station("Placed bar");
    const id = randomUUID();
    await parkOrder({ db: suite.db }, v.cfg, {
      id,
      zoneId: v.counter.zoneId,
      lines: [{ menuItemId: made.counterOffer, quantity: "1", makeAt: chosen }],
    });
    await placeOrder(
      { admission: testTradingAdmission(), db: suite.db, backend: v.backend, clock: v.clock },
      v.cfg,
      id,
      OPERATOR,
    );
    const response = await app.request("/api/dead-ends/order", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: session },
      body: JSON.stringify({ workingOrderId: id }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ sends: false, deadEnds: [] });
  });

  it("does not say a placed sale basket sends when its stored dish already has a ticket", async () => {
    const made = await dish("Placed basket");
    const chosen = await station("Basket bar");
    const id = randomUUID();
    await parkOrder({ db: suite.db }, v.cfg, {
      id,
      zoneId: v.counter.zoneId,
      lines: [{ menuItemId: made.counterOffer, quantity: "1", makeAt: chosen }],
    });
    await placeOrder(
      { admission: testTradingAdmission(), db: suite.db, backend: v.backend, clock: v.clock },
      v.cfg,
      id,
      OPERATOR,
    );
    const [line] = await inTx(v, (tx) =>
      tx
        .select({ id: workingOrderLines.id })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, id)),
    );
    const response = await app.request("/api/dead-ends/sale", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: session },
      body: JSON.stringify({
        step: "pay",
        workingOrderId: id,
        zoneId: v.counter.zoneId,
        lines: [{ workingOrderLineId: line!.id, menuItemId: made.counterOffer, quantity: "1" }],
      }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      sends: false,
      needsPreparation: false,
      deadEnds: [],
    });
  });

  it("puts added units of a sent dish at the station named on the patch", async () => {
    const made = await dish("Extra lager");
    const original = await station("Original bar");
    const chosen = await station("Extra bar");
    await routeTo(made.productId, original);
    const id = randomUUID();
    await parkOrder({ db: suite.db }, v.cfg, {
      id,
      zoneId: v.counter.zoneId,
      lines: [{ menuItemId: made.counterOffer, quantity: "1" }],
    });
    await inTx(v, async (tx) => fireLines(tx, v.cfg, id, await unsentDishLines(tx, id)));
    await switchOff(original);
    const revision = await inTx(v, (tx) => readOrderRevision(tx, id));
    const ignored = await inTx(v, (tx) =>
      updateOrderLine(
        tx,
        v.cfg,
        id,
        1,
        { portionLineNos: [], makeAt: original },
        revision,
        OPERATOR,
      ),
    );
    expect(ignored).toBe(revision);
    await inTx(v, (tx) =>
      updateOrderLine(
        tx,
        v.cfg,
        id,
        1,
        { portionLineNos: [], quantity: "2", makeAt: chosen },
        revision,
        OPERATOR,
      ),
    );
    const rows = await inTx(v, (tx) =>
      tx
        .select({ makeAt: workingOrderLines.makeAtStationId, stationId: ticketItems.stationId })
        .from(workingOrderLines)
        .leftJoin(ticketItems, eq(ticketItems.workingOrderLineId, workingOrderLines.id))
        .where(eq(workingOrderLines.workingOrderId, id)),
    );
    expect(rows).toMatchObject([
      { makeAt: null, stationId: original },
      { makeAt: chosen, stationId: chosen },
    ]);
  });

  it("routes explicitly cleared added units by the rule instead of the sent dish's choice", async () => {
    const made = await dish("Cleared extra lager");
    const chosen = await station("Chosen bar");
    const byRule = await station("Rule bar");
    await routeTo(made.productId, byRule);
    const id = randomUUID();
    await parkOrder({ db: suite.db }, v.cfg, {
      id,
      zoneId: v.counter.zoneId,
      lines: [{ menuItemId: made.counterOffer, quantity: "1", makeAt: chosen }],
    });
    await inTx(v, async (tx) => fireLines(tx, v.cfg, id, await unsentDishLines(tx, id)));
    const revision = await inTx(v, (tx) => readOrderRevision(tx, id));
    await inTx(v, (tx) =>
      updateOrderLine(
        tx,
        v.cfg,
        id,
        1,
        { portionLineNos: [], quantity: "2", makeAt: null },
        revision,
        OPERATOR,
      ),
    );
    const rows = await inTx(v, (tx) =>
      tx
        .select({ makeAt: workingOrderLines.makeAtStationId, stationId: ticketItems.stationId })
        .from(workingOrderLines)
        .leftJoin(ticketItems, eq(ticketItems.workingOrderLineId, workingOrderLines.id))
        .where(eq(workingOrderLines.workingOrderId, id))
        .orderBy(workingOrderLines.lineNo),
    );
    expect(rows).toEqual([
      { makeAt: chosen, stationId: chosen },
      { makeAt: null, stationId: byRule },
    ]);
  });

  it("keeps the kitchen's station for added units when that sent dish's route closes", async () => {
    const made = await dish("Keep lager");
    const original = await station("Keep bar");
    await routeTo(made.productId, original);
    const id = randomUUID();
    await parkOrder({ db: suite.db }, v.cfg, {
      id,
      zoneId: v.counter.zoneId,
      lines: [{ menuItemId: made.counterOffer, quantity: "1" }],
    });
    await inTx(v, async (tx) => fireLines(tx, v.cfg, id, await unsentDishLines(tx, id)));
    await inTx(v, async (tx) =>
      setStationToday(tx, original, "closed", new Date(), await seedActivityActor(tx)),
    );
    const revision = await inTx(v, (tx) => readOrderRevision(tx, id));
    await inTx(v, (tx) =>
      updateOrderLine(tx, v.cfg, id, 1, { portionLineNos: [], quantity: "2" }, revision, OPERATOR),
    );
    const items = await kitchenItems(id);
    expect(items.map((item) => item.stationId)).toEqual([original, original]);
  });

  it("asks about a counter bill's unsent dish when it moves into table service", async () => {
    const made = await strandedDish("Moved lager");
    const id = randomUUID();
    await park(id, [made]);
    const question = async (toZoneId: string) => {
      const response = await app.request("/api/dead-ends/order", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: session },
        body: JSON.stringify({ workingOrderId: id, toZoneId }),
      });
      expect(response.status).toBe(200);
      return response.json();
    };
    expect(await question(v.tables.zoneId)).toMatchObject({
      sends: true,
      deadEnds: [{ name: made.name, why: "switched_off" }],
    });
    expect(await question(v.counter.zoneId)).toMatchObject({ sends: false, deadEnds: [] });
  });

  it("routes new units by the rules after a sent dish's stored choice is switched off", async () => {
    const made = await dish("Replaced lager");
    const original = await station("Old bar");
    const fallback = await station("New bar");
    await routeTo(made.productId, original);
    await inTx(v, async (tx) => {
      await tx
        .update(kitchenStations)
        .set({ isDefault: false })
        .where(sql`true`);
      await tx
        .update(kitchenStations)
        .set({ isDefault: true })
        .where(eq(kitchenStations.id, fallback));
    });
    const id = randomUUID();
    await parkOrder({ db: suite.db }, v.cfg, {
      id,
      zoneId: v.counter.zoneId,
      lines: [{ menuItemId: made.counterOffer, quantity: "1", makeAt: original }],
    });
    await inTx(v, async (tx) => fireLines(tx, v.cfg, id, await unsentDishLines(tx, id)));
    await switchOff(original);
    const revision = await inTx(v, (tx) => readOrderRevision(tx, id));
    await inTx(v, (tx) =>
      updateOrderLine(tx, v.cfg, id, 1, { portionLineNos: [], quantity: "2" }, revision, OPERATOR),
    );
    expect((await kitchenItems(id)).map((item) => item.stationId)).toEqual([original, fallback]);
  });
});
