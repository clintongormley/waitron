// First, so that it loads with the replaced module below.
import "./close-of-day.js";
import { reserveInvoiceDelivery } from "./invoice-delivery.js";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { FISCAL_SLOT } from "@waitron/fiscal-verifactu";
import { describe, expect, it, vi } from "vitest";
import {
  enqueueMail,
  invoiceDeliveries,
  printAgents,
  taxpayer,
  withTransaction,
} from "@waitron/db";
import { hashDeviceToken } from "@waitron/identity";
import { cardReaders } from "@waitron/payments";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedPerson, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import {
  seedWaitingRecords,
  refuseWithCase,
} from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { Alert } from "@waitron/module";
import {
  ephemeralServerFixture,
  withTradingBootServer,
} from "./testing/ephemeral-server-fixture.js";
import { setupVenue } from "./testing/venue-fixtures.js";
import { recordSyntheticInvoice } from "./testing/synthetic-invoice.js";
import { kitchenScreenDevice, profile } from "./testing/kitchen-screen-device.js";
import { waitingDish } from "./testing/waiting-dish.js";
import { seedCashWithTip } from "./testing/bill-payment-fixture.js";

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

const { beforeServerStarts, startServer, httpPort } = ephemeralServerFixture();

vi.mock("./management-api.js", async (original) => {
  const actual = await original<typeof import("./management-api.js")>();
  return {
    ...actual,
    mountManagementApi: (...args: Parameters<typeof actual.mountManagementApi>) => {
      const [app, deps] = args;
      app.post("/__test/invoice-deliveries", async (c) => {
        const row = await c.req.json<typeof invoiceDeliveries.$inferInsert>();
        await withTransaction(deps.db, (tx) => tx.insert(invoiceDeliveries).values(row));
        return c.body(null, 204);
      });
      return actual.mountManagementApi(...args);
    },
  };
});

const billThatFails = vi.hoisted(() => ({ id: "" }));
vi.mock("./till-sale.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("./till-sale.js")>();
  return {
    ...original,
    refuseBillPaymentInFlight: (...args: Parameters<typeof original.refuseBillPaymentInFlight>) =>
      args[1] === billThatFails.id
        ? Promise.reject(new TypeError("boom"))
        : original.refuseBillPaymentInFlight(...args),
  };
});

const migrations = migrationOptionsFor(manifestSets(), null);
const suite = useVenueDb({ migrations });
const instant = new Date("2026-10-12T10:00:00.000Z");

type Venue = Awaited<ReturnType<typeof setupVenue>>;

/** A synthetic full invoice in series `FB`, so its number is `FB/1`. */
async function fullInvoice(venue: Venue): Promise<string> {
  beforeServerStarts();
  await seedPerson(suite.db, { id: "staff-one" });
  await suite.db.update(taxpayer).set({ taxpayerDomicile: "Saved issuer address" });
  return (
    await recordSyntheticInvoice(suite.db, venue.cfg.nodeId, {
      seriesCode: "FB",
      operationDescription: FISCAL_SLOT.venueFields!.defaults!.operationDescription!,
    })
  ).saleId;
}

/** Starts the server on the suite's venue, runs `use` against its base URL, and stops it. */
async function withServer(venue: Venue, use: (base: string) => Promise<void>): Promise<void> {
  await withTradingBootServer(
    {
      db: suite.db,
      nodeId: venue.cfg.nodeId,
      scratchPrefix: "waitron-boot-alerts-",
      start: (env) => startServer(env, env),
      httpPort,
    },
    use,
  );
}

async function alertsIn(base: string, venue: Venue, area: string): Promise<Alert[]> {
  const response = await fetch(`${base}/management-api/alerts`, {
    headers: { cookie: venue.managerCookie },
  });
  expect(response.status).toBe(200);
  const body = (await response.json()) as { alerts: Alert[] };
  return body.alerts.filter((alert) => alert.area === area);
}

it("the running server lists emails that have waited over an hour", async () => {
  const venue = await setupVenue(suite.db);
  beforeServerStarts();
  await seedPerson(suite.db, { id: "staff-one" });
  const queued = new Date(Date.now() - 2 * 3_600_000);
  await withTransaction(suite.db, (tx) =>
    enqueueMail(tx, {
      kind: "daily_report",
      dedupeKey: "report-one",
      personId: "staff-one",
      now: queued,
      notAfter: new Date(queued.getTime() + 24 * 3_600_000),
    }),
  );
  await withServer(venue, async (base) => {
    await vi.waitFor(
      async () =>
        expect(await alertsIn(base, venue, "box")).toContainEqual(
          expect.objectContaining({ code: "email.not_sending", since: queued.toISOString() }),
        ),
      { timeout: 10_000, interval: 100 },
    );
  });
});

it("the running server names a bill its day close could not close", async () => {
  const venue = await setupVenue(suite.db);
  beforeServerStarts();
  const { id: orderId } = await seedWorkingOrder(suite.db, {
    nodeId: venue.cfg.nodeId,
    trustedOpenedAt: instant.toISOString(),
  });
  await seedCashWithTip(suite.db, orderId, await seedPerson(suite.db, { id: "staff-one" }));
  billThatFails.id = orderId;
  await withServer(venue, (base) =>
    vi.waitFor(
      async () =>
        expect(await alertsIn(base, venue, "bills")).toContainEqual(
          expect.objectContaining({ key: `bill.day_close_stuck:${orderId}`, screen: "orders" }),
        ),
      { timeout: 10_000, interval: 100 },
    ),
  );
});

describe("the running server's undelivered invoice alert", () => {
  it("lists an original email still queued without a sender at startup", async () => {
    const venue = await setupVenue(suite.db);
    const saleId = await fullInvoice(venue);
    await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, saleId, {
        requestKey: "email-one",
        medium: "email",
        recipient: "customer@example.test",
        personId: "staff-one",
      }),
    );
    await withServer(venue, async (base) => {
      expect(await alertsIn(base, venue, "invoice_delivery")).toMatchObject([
        {
          key: `invoice_delivery.undelivered:${saleId}`,
          code: "invoice_delivery.failed",
          params: { invoice: "FB/1" },
        },
      ]);
    });
  });

  it("reports a full invoice whose original failed through the alerts API", async () => {
    const venue = await setupVenue(suite.db);
    const saleId = await fullInvoice(venue);
    beforeServerStarts();
    await suite.db.insert(invoiceDeliveries).values({
      saleId,
      requestKey: "email-one",
      medium: "email",
      designation: "original",
      status: "failed",
      generation: 1,
      recipient: "customer@example.test",
      personId: "staff-one",
      failureCode: "transport_failed",
      reportedAt: instant.toISOString(),
    });

    await withServer(venue, async (base) => {
      expect(await alertsIn(base, venue, "invoice_delivery")).toEqual([
        {
          key: `invoice_delivery.undelivered:${saleId}`,
          code: "invoice_delivery.failed",
          params: { invoice: "FB/1", orderId: saleId },
          severity: "error",
          since: instant.toISOString(),
          screen: "orders",
          kind: "ongoing",
          area: "invoice_delivery",
        },
      ]);
    });
  });

  it("names the hold of a test page requested through the route ahead of a waiting A4", async () => {
    const venue = await setupVenue(suite.db);
    const secret = "synthetic-agent-secret";
    const [agent] = await suite.db
      .insert(printAgents)
      .values({
        name: "Office agent",
        tokenHash: hashDeviceToken(secret),
      })
      .returning({ id: printAgents.id });
    const officeId = await insertA4Printer(suite.db, {
      name: "Back office",
      host: "192.0.2.20",
      resolutionDpi: 600,
      agentId: agent!.id,
    });
    const saleId = await fullInvoice(venue);

    await withServer(venue, async (base) => {
      const agentAuth = {
        authorization: `Bearer ${agent!.id}.${secret}`,
        "content-type": "application/json",
      };
      const requested = await fetch(`${base}/management-api/page-printers/${officeId}/test-page`, {
        method: "POST",
        headers: { cookie: venue.managerCookie },
      });
      expect(requested.status).toBe(202);
      const claimed = await fetch(`${base}/print-api/agent/page-jobs/claim`, {
        method: "POST",
        headers: agentAuth,
      });
      expect(claimed.status).toBe(200);
      const job = (await claimed.json()) as { id: string; generation: number; token: string };
      const renewed = await fetch(`${base}/print-api/agent/page-jobs/${job.id}/renew`, {
        method: "POST",
        headers: agentAuth,
        body: JSON.stringify({ generation: job.generation, token: job.token, hold: "paper_out" }),
      });
      expect(renewed.status).toBe(204);
      const due = new Date(Date.now() - 3 * 60_000).toISOString();
      const queued = await fetch(`${base}/__test/invoice-deliveries`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          saleId,
          requestKey: "a4-one",
          medium: "a4",
          designation: "original",
          status: "queued",
          generation: 1,
          printerId: officeId,
          personId: "staff-one",
          createdAt: due,
        }),
      });
      expect(queued.status).toBe(204);

      expect(await alertsIn(base, venue, "invoice_delivery")).toEqual([
        {
          key: `invoice_delivery.undelivered:${saleId}`,
          code: "invoice_delivery.queued_behind_hold",
          params: { invoice: "FB/1", orderId: saleId, printer: "Back office", hold: "paper_out" },
          severity: "error",
          since: due,
          screen: "orders",
          kind: "ongoing",
          area: "invoice_delivery",
        },
      ]);
    });
  });
});

describe("the running server's fiscal alerts on a box that never sends records", () => {
  it("leaves out the delayed alert and keeps the open case's", async () => {
    const venue = await setupVenue(suite.db);
    beforeServerStarts();
    const [issuer] = await suite.db.select({ taxId: taxpayer.taxId }).from(taxpayer);
    const { recordIds } = await seedWaitingRecords(suite.db, {
      count: 2,
      identity: { nodeId: venue.cfg.nodeId, taxId: issuer!.taxId },
      environment: "preproduction",
    });
    await refuseWithCase(suite.db, recordIds[1]!);

    await withServer(venue, async (base) => {
      expect((await alertsIn(base, venue, "fiscal")).map((alert) => alert.code)).toEqual([
        "fiscal.filing_cases_open",
      ]);
    });
  });
});

describe("the running server's dark pass screen alert", () => {
  it("reports a pass screen unseen for ten minutes with a dish waiting", async () => {
    const venue = await setupVenue(suite.db);
    const tenMinutesAgo = new Date(Date.now() - 10 * 60_000).toISOString();
    beforeServerStarts();
    await waitingDish(suite.db, venue, venue.defaultStationId, tenMinutesAgo, new Date());
    const pass = await kitchenScreenDevice(
      suite.db,
      {
        deviceProfileId: await profile(suite.db, "kds"),
        label: "Pass",
        tokenHash: "hash",
        lastSeenAt: tenMinutesAgo,
      },
      { kind: "pass", stationIds: null, zoneIds: null },
    );

    await withServer(venue, async (base) => {
      expect(await alertsIn(base, venue, "kitchen")).toEqual([
        {
          key: `station.no_output:${venue.defaultStationId}`,
          code: "station.no_output",
          params: { station: expect.stringMatching(/\S/) },
          severity: "error",
          since: tenMinutesAgo,
          screen: "prep-stations",
          kind: "ongoing",
          area: "kitchen",
        },
        {
          key: `kitchen_screen.pass_dark:${pass}`,
          code: "kitchen_screen.pass_dark",
          params: { device: "Pass" },
          severity: "warning",
          since: tenMinutesAgo,
          screen: "devices",
          kind: "ongoing",
          area: "kitchen",
        },
      ]);
    });
  });
});

describe("the running server's card-reader alert with card payments on", () => {
  it("reports a reader whose provider could not read its status", async () => {
    const venue = await setupVenue(suite.db);
    beforeServerStarts();
    const [reader] = await suite.db
      .insert(cardReaders)
      .values({ provider: "stripe", providerRef: "tmr_synthetic", name: "Terrace" })
      .returning({ id: cardReaders.id });

    await withServer(venue, async (base) => {
      expect(await alertsIn(base, venue, "card_reader")).toEqual([
        expect.objectContaining({
          key: "alert.source_unavailable:card_reader",
          code: "alert.source_unavailable",
        }),
        expect.objectContaining({
          key: `reader.status_unavailable:${reader!.id}`,
          code: "reader.status_unavailable",
          params: { reader: "Terrace" },
        }),
      ]);
    });
  });
});
