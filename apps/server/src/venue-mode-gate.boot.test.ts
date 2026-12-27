// A till page opened while the box was a practice restaurant, sending to the real server as live.
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect, it, vi } from "vitest";
import { stampDeployment } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { emptyDrainResult } from "@waitron/fiscal";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { provisionBillVenue, type BillVenue } from "./testing/bill-venue.js";
import {
  ephemeralServerFixture,
  withTradingBootServer,
} from "./testing/ephemeral-server-fixture.js";
import { rowsIn } from "./testing/missing-ids.js";
import { synchronisedBoxHost } from "./testing/synchronised-box-host.js";
import { useTestProducer } from "./testing/test-producer.js";
import { TORTE } from "./testing/venue-dessert.js";
import { offerProducts, type ZoneOffers } from "./testing/zone-offers.js";

useTestProducer();

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

// `undici`'s `fetch` rejects, so no background dial reaches a real host.
vi.mock("undici", async (importOriginal) => ({
  ...(await importOriginal<typeof import("undici")>()),
  fetch: vi.fn(() => Promise.reject(new Error("undici fetch disabled in this suite"))),
}));

// The real drain would file this production venue's sales.
vi.mock("@waitron/module", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@waitron/module")>();
  return {
    ...actual,
    fiscalSlot: (...args: Parameters<typeof actual.fiscalSlot>) => ({
      ...actual.fiscalSlot(...args),
      drain: async () => emptyDrainResult(),
    }),
  };
});

const { startServer, httpPort, beforeServerStarts } = ephemeralServerFixture();
let venue: BillVenue;
let counter: ZoneOffers;
const suite = useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    counter = await offerProducts(db, { zone: "counter", orderStart: "counter" });
    await stampDeployment(db, "production");
  },
});

const TABLES = ["sales", "bill_payments", "verifactu_records", "working_orders"];
const held = () => TABLES.map((table) => rowsIn(suite.db, table).length);

it("takes no payment and no order from a page opened for practice, or naming no mode", async () => {
  const [{ id: productId }] = venue.db.all<{ id: string }>(
    sql`select id from products where name = ${TORTE}`,
  ) as [{ id: string }];
  const basket = {
    zoneId: counter.zoneId,
    lines: [{ menuItemId: counter.offerFor(productId), quantity: "1" }],
  };
  const payment = {
    submissionId: randomUUID(),
    ...{ kind: "share", shareOf: 1, method: "cash", tendered: "20.00", dining: "eat_in", basket },
  };
  const pay = `/api/working-orders/${randomUUID()}/payments`;
  const sent: [string, unknown][] = [
    [pay, payment],
    [pay, payment],
    ["/api/working-orders", { id: randomUUID(), dining: "eat_in", ...basket }],
  ];
  beforeServerStarts();
  await withTradingBootServer(
    {
      db: suite.db,
      nodeId: venue.cfg.nodeId,
      scratchPrefix: "waitron-venue-mode-",
      httpPort,
      // No saved mode: a production box counts as live.
      start: (env) =>
        startServer(
          {
            ...env,
            WAITRON_ENV: "production",
            WAITRON_MANAGEMENT_RP_ID: "dashboard.example.com",
            WAITRON_MANAGEMENT_ORIGIN: "https://dashboard.example.com",
          },
          {},
          { boxHost: synchronisedBoxHost() },
        ),
    },
    async (base) => {
      // The server tests' setup adds the person header to this known sign-in.
      const answers = async (mode: Record<string, string>) => {
        const got: [number, string | undefined][] = [];
        for (const [path, body] of sent) {
          const answer = await fetch(base + path, {
            method: "POST",
            headers: { "content-type": "application/json", cookie: venue.cookie, ...mode },
            body: JSON.stringify(body),
          });
          const { error } = (await answer.json()) as { error?: { code: string } };
          got.push([answer.status, error?.code]);
        }
        return got;
      };
      const before = held();
      const refused = sent.map(() => [409, "session.venue_changed"]);
      const practice = await answers({ "x-waitron-venue-mode": "prepare" });
      const unnamed = await answers({});
      expect({ practice, unnamed, held: held() }).toEqual({
        practice: refused,
        unnamed: refused,
        held: before,
      });

      const setup = await fetch(`${base}/api/till`);
      expect(await setup.json()).not.toMatchObject({ error: { code: "session.venue_changed" } });

      const live = await answers({ "x-waitron-venue-mode": "live" });
      expect(live).toEqual(sent.map(() => [200, undefined]));
      // One sale for the payment sent twice.
      expect(held().map((count, i) => count - before[i]!)).toEqual([1, 1, 1, 2]);
    },
  );
});
