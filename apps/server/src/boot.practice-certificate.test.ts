import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { stampDeployment, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { latestInstall } from "@waitron/fiscal-verifactu/src/certificate-record.js";
import { markCertificateRefused } from "@waitron/fiscal-verifactu/src/certificate-refusal.js";
import { FISCAL_SLOT } from "@waitron/fiscal-verifactu/src/slot.js";
import { startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { setSingletonRole } from "@waitron/node-db";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import type { FakeAeat } from "@waitron/verifactu/testing";
import type { StartedServer } from "./boot.js";
import { loadBoxEnv } from "./box-env.js";
import {
  CERTIFICATE_CARD as CARD,
  aeatNetwork as network,
  expectOnlyTheSampleInvoice,
  firstCertificate,
  sendingRun,
  standInForAeat,
} from "./testing/aeat-stand-in.js";
import { provisionBillVenue, type BillVenue } from "./testing/bill-venue.js";
import {
  ephemeralServerFixture,
  withTradingBootServer,
} from "./testing/ephemeral-server-fixture.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { synchronisedBoxHost } from "./testing/synchronised-box-host.js";
import { TORTE } from "./testing/venue-dessert.js";
import { offerProducts, type ZoneOffers } from "./testing/zone-offers.js";
import { writeTradingEnv } from "./trading-config.js";

vi.mock("@hono/node-server", async () =>
  (await import("./testing/ephemeral-listener.js")).ephemeralHttpMock(),
);

vi.mock("@waitron/fiscal-verifactu/src/hour-release.js", () => ({
  readHourRelease: () => ({ instantMs: Date.parse("2026-10-15T00:00:00Z") }),
}));
vi.mock("undici", async (original) =>
  (await import("./testing/aeat-stand-in.js")).undiciWithoutNetwork(original),
);

/** Test submissions on, so the policy would let a box with no mode send. */
const SUBMISSIONS = { WAITRON_FISCAL_TEST_SUBMISSIONS: "enabled" };
const PREPARATION = { ...SUBMISSIONS, WAITRON_ONBOARDING_INTENT: "prepare" };

const { startServer, httpPort } = ephemeralServerFixture();
const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

let venue: BillVenue;
let counter: ZoneOffers;
let aeat: FakeAeat;
let manager: string;
let drain: MockInstance<typeof FISCAL_SLOT.drain>;
beforeEach(async () => {
  aeat = standInForAeat();
  drain = vi.spyOn(FISCAL_SLOT, "drain");
  venue = await provisionBillVenue(suite.db);
  counter = await offerProducts(suite.db, { zone: "counter", orderStart: "counter" });
  manager = await withTransaction(suite.db, async (tx) => {
    const session = await startManagementSession(tx, {
      method: "password",
      personId: venue.adminId,
    });
    await setFreshManagementSignIn(tx, session.token);
    return `${MANAGEMENT_COOKIE}=${session.token}`;
  });
});
afterEach(() => {
  network.aeat = undefined;
  drain.mockRestore();
});

/** Runs the box. `set` is what its environment adds; `spare` takes its identity and mode from the
 * settings file a spare writes, which names no mode, and from its database. */
function serving(
  how: { set: Record<string, string>; spare?: boolean },
  during: (server: StartedServer) => Promise<void>,
): Promise<void> {
  let server: StartedServer;
  return withTradingBootServer(
    {
      db: suite.db,
      nodeId: venue.cfg.nodeId,
      scratchPrefix: "waitron-boot-practice-certificate-",
      httpPort,
      start: async (base) => {
        let env: NodeJS.ProcessEnv = { ...base, ...how.set };
        if (how.spare) {
          const stateDir = base.WAITRON_STATE_DIR!;
          await writeTradingEnv(stateDir, {
            nodeId: venue.cfg.nodeId,
            environment: "preproduction",
          });
          env = await loadBoxEnv({ ...env, WAITRON_NODE_ID: "", WAITRON_ENV: "" }, stateDir);
          expect(env.WAITRON_NODE_ID).toBe(venue.cfg.nodeId);
          expect(env.WAITRON_ONBOARDING_INTENT).toBeUndefined();
        }
        server = await startServer(env, env, {
          boxHost: synchronisedBoxHost(),
          requestFromBox: () => false,
        });
        return server;
      },
    },
    () => during(server),
  );
}

async function ask(path: string, cookie: string, body?: unknown, method = "POST") {
  const response = await fetch(`http://127.0.0.1:${httpPort()}${path}`, {
    headers: { cookie, "content-type": "application/json" },
    ...(body === undefined ? {} : { method, body: JSON.stringify(body) }),
  });
  return { status: response.status, json: (await response.json()) as Record<string, unknown> };
}

const taxpayer = { legalName: "Cards SL", taxId: "61000002T" };

function check(certificate = firstCertificate(taxpayer.taxId)) {
  const { pfxBase64, passphrase } = certificate;
  return ask(`${CARD}/check`, manager, { ...taxpayer, pfxBase64, passphrase });
}

/** Checks a first certificate and saves it, as the dashboard's window does. */
async function install() {
  const certificate = firstCertificate(taxpayer.taxId);
  expect((await check(certificate)).json).toMatchObject({ reason: "valid" });
  const body = { ...taxpayer, expected: taxpayer, certificate };
  const saved = await ask("/management-api/venue-details/tax-details", manager, body, "PUT");
  expect(saved.status, JSON.stringify(saved.json)).toBe(200);
  const { installed } = (await ask(CARD, manager)).json;
  expect(installed).toMatchObject({ source: "dashboard", taxId: taxpayer.taxId });
}

/** The check's sample invoice is sent by the module's own `drain`: the only call so far. */
function expectOnlyTheSamplesDrain(): void {
  expect(drain.mock.calls).toEqual([
    [expect.objectContaining({ setupSample: expect.anything() }), expect.any(Date)],
  ]);
  drain.mockClear();
}

/** Sells once the sending job has run, then waits until it has run again. */
async function sellAndLetSendingRun(server: StartedServer): Promise<void> {
  const before = await sendingRun(server);
  const [torte] = suite.db.all<{ id: string }>(sql`select id from products where name = ${TORTE}`);
  const sold = await ask(`/api/working-orders/${randomUUID()}/payments`, venue.cookie, {
    submissionId: randomUUID(),
    kind: "share",
    shareOf: 1,
    method: "cash",
    tendered: "20.00",
    dining: "eat_in",
    basket: {
      zoneId: counter.zoneId,
      lines: [{ menuItemId: counter.offerFor(torte!.id), quantity: "1" }],
    },
  });
  expect(sold.status, JSON.stringify(sold.json)).toBe(200);
  await sendingRun(server, before);
}

const submissions = () =>
  suite.db.all<{ estado: string; intentos: number }>(
    sql`select estado, intentos from verifactu_submissions`,
  );
const NEVER_TRIED = [{ estado: "pendiente", intentos: 0 }];

describe("a practice sale is never sent to AEAT", () => {
  it("from a main box with no certificate", async () => {
    await serving({ set: PREPARATION }, async (server) => {
      await sellAndLetSendingRun(server);
      expect(drain).not.toHaveBeenCalled();
    });
    expect(network.asked).toEqual([]);
    expect(submissions()).toEqual(NEVER_TRIED);
  }, 90_000);

  it("from a main box whose certificate was checked and saved", async () => {
    await serving({ set: PREPARATION }, async (server) => {
      expect((await ask(CARD, manager)).json).toMatchObject({ filing: true, practice: true });
      await install();
      expectOnlyTheSamplesDrain();
      await sellAndLetSendingRun(server);
      expect(drain).not.toHaveBeenCalled();
    });
    expectOnlyTheSampleInvoice();
    expect(submissions()).toEqual(NEVER_TRIED);
  }, 90_000);

  it.each([
    ["no certificate", false],
    ["a certificate saved before its start", true],
  ])(
    "from a box started with the settings a spare has after taking over, in Preparation, with %s",
    async (_, saved) => {
      await stampDeployment(suite.db, "preproduction", "prepare");
      if (saved) {
        await serving({ set: PREPARATION }, async () => {
          await install();
        });
        expectOnlyTheSamplesDrain();
        expectOnlyTheSampleInvoice();
        network.asked = [];
      }
      await serving({ set: SUBMISSIONS, spare: true }, async (server) => {
        const card = (await ask(CARD, manager)).json;
        expect(card).toMatchObject({ filing: true, practice: true });
        expect(card.installed !== null).toBe(saved);
        await sellAndLetSendingRun(server);
        expect(drain).not.toHaveBeenCalled();
      });
      expect(network.asked).toEqual([]);
      expect(submissions()).toEqual(NEVER_TRIED);
    },
    90_000,
  );

  it("while the same sale and certificate on a box that files are sent", async () => {
    await serving({ set: SUBMISSIONS }, async (server) => {
      const card = (await ask(CARD, manager)).json;
      expect(card).toMatchObject({ filing: true });
      expect(card).not.toHaveProperty("practice");
      await install();
      await sellAndLetSendingRun(server);
      expect(drain).toHaveBeenCalled();
      await vi.waitFor(() => expect(aeat.stored()).toHaveLength(1), { timeout: 20_000 });
    });
    expect(network.asked.some(({ body }) => body.includes("RegFactuSistemaFacturacion"))).toBe(
      true,
    );
  }, 90_000);
});

it("refuses a certificate on a Demo box, one with no mode, and a Preparation box that is not the primary", async () => {
  const refused = async () => {
    const card = (await ask(CARD, manager)).json;
    expect(card).toMatchObject({ filing: false });
    expect(card).not.toHaveProperty("practice");
    expect((await check()).json).toEqual({
      error: { code: "fiscal.certificate_not_used", params: {} },
    });
  };
  await serving({ set: { ...SUBMISSIONS, WAITRON_ONBOARDING_INTENT: "demo" } }, refused);
  await serving({ set: {} }, refused);
  await stampDeployment(suite.db, "preproduction");
  await setSingletonRole(
    { venue: suite.db, node: suite.node },
    venue.cfg.nodeId,
    "secondary",
    "fenced",
  );
  await serving({ set: PREPARATION }, refused);
  expect(network.asked).toEqual([]);
}, 90_000);

it("a Valid answer on a box that files leaves the refusal that filing recorded", async () => {
  await serving({ set: SUBMISSIONS }, async () => {
    await install();
    const at = new Date("2026-12-28T09:00:00.000Z");
    await withTransaction(suite.db, async (tx) => {
      const held = (await latestInstall(tx, venue.cfg.nodeId))!;
      await markCertificateRefused(tx, held.fingerprint, at);
    });
    const marked = { filing: true, installed: { notAcceptedAt: at.toISOString() } };
    const card = (await ask(CARD, manager)).json;
    expect(card).toMatchObject(marked);
    const body = { expectedRevision: card.revision };
    expect((await ask(`${CARD}/validate`, manager, body)).json).toEqual({ reason: "valid" });
    expect((await ask(CARD, manager)).json).toMatchObject(marked);
  });
}, 90_000);
