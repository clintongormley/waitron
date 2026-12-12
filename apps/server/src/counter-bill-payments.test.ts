import { departments, floorZones, printJobs } from "@waitron/db";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import {
  invoiceDeliveries,
  invoiceSeries,
  saleSettlements,
  sales,
  taxpayer,
  withTransaction,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { parkOrder } from "./working-order-open.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { readBillEditState } from "./bill-editing.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { mountTillApi } from "./till-api.js";
import { provisionBillVenue, send, tendersOfBill } from "./testing/bill-venue.js";
import { withoutRefundNeeds } from "./testing/refund-advice.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

describe("Counter payments through the bill window", () => {
  async function numberedOrder(quantity: string) {
    const venue = await provisionBillVenue(suite.db);
    await suite.db
      .update(floorZones)
      .set({ orderStart: "counter", paidWhen: "prepay", collectionNumber: "numbered" })
      .where(eq(floorZones.id, venue.zoneId));
    const id = randomUUID();
    await parkOrder({ db: suite.db }, venue.cfg, {
      id,
      lines: [{ menuItemId: venue.offerFor("Red wine bottle"), quantity }],
      zoneId: venue.zoneId,
      operatorId: venue.operatorId,
    });
    return { venue, id };
  }

  it("keeps the number ready when a till retries an item payment with printing enabled", async () => {
    const { venue, id } = await numberedOrder("2");
    const [line] = await suite.db
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, id));
    const body = {
      submissionId: randomUUID(),
      picks: [{ lineId: line!.id, quantity: "1" }],
      method: "cash",
      expectedEdits: [await withTransaction(venue.db, (tx) => readBillEditState(tx, id))],
      tendered: "30.00",
      applied: "30.00",
      tip: "0.00",
    };
    for (const noReceiptRequest of [true, false]) {
      const paid = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${id}/item-payments`,
        { ...body, noReceiptRequest },
      );
      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    }
    const slips = await suite.db
      .select({ due: printJobs.nextAttemptAt })
      .from(printJobs)
      .where(eq(printJobs.printoutKind, "collection_ticket"));
    expect(slips).toEqual([{ due: null }]);
  });

  it.each(["print", "no paper", "captured replay", "captured replay without paper"])(
    "finishes a partly paid numbered order at the reader (%s)",
    async (scenario) => {
      const noReceiptRequest =
        scenario === "no paper" || scenario === "captured replay without paper";
      const { venue, id } = await numberedOrder("1");
      const url = `/api/working-orders/${id}/payments`;
      const part = async (amount: string, reader: boolean) => ({
        submissionId: randomUUID(),
        ...(reader ? { kind: "share", shareOf: 1 } : { kind: "contribution", amount }),
        applied: amount,
        tip: "0.00",
        expectedEdit: await withTransaction(suite.db, (tx) => readBillEditState(tx, id)),
        ...(reader
          ? { method: "card", entry: "reader", noReceiptRequest }
          : { method: "cash", tendered: amount }),
      });
      expect(
        (await send(venue.app, venue.cookie, "POST", url, await part("10.00", false))).status,
      ).toBe(200);
      const last = await part("20.00", true);
      if (scenario.startsWith("captured replay")) {
        venue.card.crashNextCollect("captured");
        expect((await send(venue.app, venue.cookie, "POST", url, last)).status).toBe(500);
      }
      for (const body of [last, { ...last, noReceiptRequest: !noReceiptRequest }]) {
        const answer = await send(venue.app, venue.cookie, "POST", url, body);
        expect(answer.json).toMatchObject({ invoice: { total: "30.00" } });
      }
      const slips = await suite.db
        .select()
        .from(printJobs)
        .where(eq(printJobs.printoutKind, "collection_ticket"));
      expect(slips).toHaveLength(1);
      expect(slips[0]!.nextAttemptAt === null).toBe(noReceiptRequest);
    },
  );

  it.each([false, true])(
    "takes the first part and settles one EUR30 invoice (placed=%s)",
    async (placed) => {
      const venue = await provisionBillVenue(suite.db);
      const id = randomUUID();
      const deps = {
        db: suite.db,
        backend: venue.backend,
        clock: venue.clock,
        admission: testTradingAdmission(),
      };
      await parkOrder(deps, venue.cfg, {
        id,
        lines: [{ menuItemId: venue.offerFor("Red wine bottle"), quantity: "1" }],
        zoneId: venue.zoneId,
        operatorId: venue.operatorId,
      });
      if (placed) await placeOrder(deps, venue.cfg, id, venue.operatorId);
      const [before] = await suite.db.select().from(workingOrders).where(eq(workingOrders.id, id));
      const linesBefore = await suite.db
        .select()
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, id));
      const path = `/api/working-orders/${id}/payments`;
      const first = {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "10.00",
        method: "cash",
        tendered: "20.00",
        applied: "10.00",
        tip: "0.00",
        expectedEdit: await withTransaction(suite.db, (tx) => readBillEditState(tx, id)),
      };
      const preview = await send(venue.app, venue.cookie, "POST", `${path}/preview`, {
        kind: first.kind,
        amount: first.amount,
        method: first.method,
        tendered: first.tendered,
        expectedEdit: first.expectedEdit,
      });
      expect(preview).toMatchObject({
        status: 200,
        json: { kind: "allocated", applied: "10.00", tip: "0.00", change: "10.00" },
      });
      const partial = await send(venue.app, venue.cookie, "POST", path, first);
      expect(partial).toMatchObject({
        status: 200,
        json: {
          payment: { state: "received", applied: "10.00", tendered: "20.00", change: "10.00" },
          balance: { total: "30.00", received: "10.00", outstanding: "20.00" },
        },
      });
      expect(await suite.db.select().from(sales).where(eq(sales.workingOrderId, id))).toEqual([]);
      const replay = await send(venue.app, venue.cookie, "POST", path, first);
      expect(replay.json).toEqual(withoutRefundNeeds(partial.json));
      const last = await send(venue.app, venue.cookie, "POST", path, {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "20.00",
        method: "card",
        entry: "reader",
        applied: "20.00",
        tip: "0.00",
        expectedEdit: await withTransaction(suite.db, (tx) => readBillEditState(tx, id)),
      });
      expect(last).toMatchObject({
        status: 200,
        json: {
          payment: { state: "received", applied: "20.00" },
          balance: { total: "30.00", received: "30.00", outstanding: "0.00" },
          invoice: { total: "30.00" },
        },
      });
      expect(await suite.db.select().from(sales).where(eq(sales.workingOrderId, id))).toHaveLength(
        1,
      );
      expect(
        (await tendersOfBill(venue, id)).map(({ method, amount }) => ({ method, amount })),
      ).toEqual([
        { method: "cash", amount: 1000 },
        { method: "card", amount: 2000 },
      ]);
      if (placed) {
        const [after] = await suite.db.select().from(workingOrders).where(eq(workingOrders.id, id));
        expect(after).toMatchObject({
          orderNumber: before!.orderNumber,
          label: before!.label,
          collectedAt: before!.collectedAt,
        });
        const linesAfter = await suite.db
          .select()
          .from(workingOrderLines)
          .where(eq(workingOrderLines.workingOrderId, id));
        expect(linesAfter.map(({ sentAt }) => ({ sentAt }))).toEqual(
          linesBefore.map(({ sentAt }) => ({ sentAt })),
        );
      }
    },
  );
});

it("takes preview and a first part payment after a placed Counter bill is invoiced, holding it against the one sale", async () => {
  const venue = await provisionBillVenue(suite.db);
  const id = randomUUID();
  const deps = {
    db: suite.db,
    backend: venue.backend,
    clock: venue.clock,
    admission: testTradingAdmission(),
  };
  await parkOrder(deps, venue.cfg, {
    id,
    lines: [{ menuItemId: venue.offerFor("Red wine bottle"), quantity: "1" }],
    zoneId: venue.zoneId,
    operatorId: venue.operatorId,
  });
  await placeOrder(deps, venue.cfg, id, venue.operatorId);
  await issueOrderInvoice(deps, venue.cfg, id, venue.operatorId);
  const ask = {
    kind: "contribution",
    amount: "10.00",
    method: "cash",
    tendered: "10.00",
    expectedEdit: null,
  };
  const path = `/api/working-orders/${id}/payments`;
  const preview = await send(venue.app, venue.cookie, "POST", `${path}/preview`, ask);
  const taken = await send(venue.app, venue.cookie, "POST", path, {
    ...ask,
    submissionId: randomUUID(),
    applied: "10.00",
    tip: "0.00",
  });
  expect(preview).toMatchObject({ status: 200, json: { applied: "10.00" } });
  expect(taken).toMatchObject({ status: 200, json: { outcome: "received" } });
  expect(await suite.db.select().from(sales).where(eq(sales.workingOrderId, id))).toHaveLength(1);
  expect(
    await suite.db
      .select()
      .from(saleSettlements)
      .innerJoin(sales, eq(sales.id, saleSettlements.saleId))
      .where(eq(sales.workingOrderId, id)),
  ).toEqual([]);
});

it("says on the placed read whether a Counter order's invoice is issued", async () => {
  const venue = await provisionBillVenue(suite.db);
  const id = randomUUID();
  const deps = {
    db: suite.db,
    backend: venue.backend,
    clock: venue.clock,
    admission: testTradingAdmission(),
  };
  await parkOrder(deps, venue.cfg, {
    id,
    lines: [{ menuItemId: venue.offerFor("Red wine bottle"), quantity: "1" }],
    zoneId: venue.zoneId,
    operatorId: venue.operatorId,
  });
  await placeOrder(deps, venue.cfg, id, venue.operatorId);
  const read = async () => {
    const answer = await send(venue.app, venue.cookie, "GET", `/api/working-orders/${id}/placed`);
    expect(answer.status).toBe(200);
    return answer.json;
  };
  expect(await read()).not.toHaveProperty("invoiced");
  await issueOrderInvoice(deps, venue.cfg, id, venue.operatorId);
  expect(await read()).toMatchObject({ id, invoiced: true });
});

describe("Counter full invoice through the bill window", () => {
  it.each(["F1", "F2"] as const)(
    "issues one %s sale on the last part, with the emailed original an F1 chose before payment",
    async (invoiceType) => {
      const venue = await provisionBillVenue(suite.db);
      await suite.db
        .update(floorZones)
        .set({ orderStart: "counter", paidWhen: "prepay", collectionNumber: "numbered" })
        .where(eq(floorZones.id, venue.zoneId));
      await suite.db.update(taxpayer).set({ taxpayerDomicile: "8 Fiscal Street, Madrid" });
      // The till can print, so its receipt is not recorded as not delivered.
      suite.db.run(
        sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')`,
      );
      await suite.db
        .update(departments)
        .set({ operationDescription: "Restaurant", receiptText: { email: "dining@example.test" } });
      const app = new Hono();
      mountTillApi(
        app,
        {
          admission: testTradingAdmission(),
          db: suite.db,
          backend: venue.backend,
          clock: venue.clock,
          cfg: venue.cfg,
          secureCookies: false,
          venueLocale: "es-ES",
          pool: venue.pool,
          invoiceEmailAvailable: () => Promise.resolve(true),
        },
        () => {},
      );
      const id = randomUUID();
      const deps = {
        db: suite.db,
        backend: venue.backend,
        clock: venue.clock,
        admission: testTradingAdmission(),
      };
      await parkOrder(deps, venue.cfg, {
        id,
        lines: [{ menuItemId: venue.offerFor("Red wine bottle"), quantity: "1" }],
        zoneId: venue.zoneId,
        operatorId: venue.operatorId,
      });
      const [parked] = await suite.db.select().from(workingOrders).where(eq(workingOrders.id, id));
      const choice = await send(
        app,
        venue.cookie,
        "PUT",
        `/api/working-orders/${id}/invoice-choice`,
        {
          revision: parked!.revision,
          invoiceType,
          expectedEdit: null,
          ...(invoiceType === "F1"
            ? {
                recipient: {
                  taxId: "B12345674",
                  legalName: "North Coast Studio SL",
                  address: "2 Main Street, 28013 Madrid, Madrid",
                  countryCode: "ES",
                },
                delivery: { medium: "email", recipient: "billing@example.test" },
              }
            : { recipient: null }),
        },
      );
      expect(choice).toMatchObject({ status: 200 });
      const path = `/api/working-orders/${id}/payments`;
      const partial = await send(app, venue.cookie, "POST", path, {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "10.00",
        method: "cash",
        tendered: "10.00",
        applied: "10.00",
        tip: "0.00",
        expectedEdit: await withTransaction(suite.db, (tx) => readBillEditState(tx, id)),
      });
      expect(partial).toMatchObject({
        status: 200,
        json: { balance: { total: "30.00", received: "10.00", outstanding: "20.00" } },
      });
      expect(await suite.db.select().from(sales).where(eq(sales.workingOrderId, id))).toEqual([]);
      const last = await send(app, venue.cookie, "POST", path, {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "20.00",
        method: "cash",
        tendered: "20.00",
        applied: "20.00",
        tip: "0.00",
        expectedEdit: await withTransaction(suite.db, (tx) => readBillEditState(tx, id)),
      });
      expect(last).toMatchObject({
        status: 200,
        json: { balance: { outstanding: "0.00" }, invoice: { total: "30.00" } },
      });
      const slips = await suite.db
        .select({ due: printJobs.nextAttemptAt })
        .from(printJobs)
        .where(eq(printJobs.printoutKind, "collection_ticket"));
      expect(slips).toEqual([{ due: invoiceType === "F1" ? null : expect.any(String) }]);
      const sold = await suite.db
        .select({
          id: sales.id,
          counterpartyTaxId: sales.counterpartyTaxId,
          counterpartyLegalName: sales.counterpartyLegalName,
          purpose: invoiceSeries.purpose,
        })
        .from(sales)
        .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
        .where(eq(sales.workingOrderId, id));
      expect(sold).toEqual([
        invoiceType === "F1"
          ? {
              id: expect.any(String),
              counterpartyTaxId: "B12345674",
              counterpartyLegalName: "North Coast Studio SL",
              purpose: "full",
            }
          : {
              id: expect.any(String),
              counterpartyTaxId: null,
              counterpartyLegalName: null,
              purpose: "standard",
            },
      ]);
      const deliveries = await suite.db
        .select({
          medium: invoiceDeliveries.medium,
          requestKey: invoiceDeliveries.requestKey,
          status: invoiceDeliveries.status,
          recipient: invoiceDeliveries.recipient,
        })
        .from(invoiceDeliveries)
        .where(eq(invoiceDeliveries.saleId, sold[0]!.id));
      expect(deliveries).toEqual(
        invoiceType === "F1"
          ? [
              {
                medium: "email",
                requestKey: `issuance:${sold[0]!.id}`,
                status: "queued",
                recipient: "billing@example.test",
              },
            ]
          : [],
      );
    },
  );
});
