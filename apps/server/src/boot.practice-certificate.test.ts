import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { stampDeployment, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { FISCAL_SLOT } from "@waitron/fiscal-verifactu/src/slot.js";
import { makeAuthority } from "@waitron/fiscal-verifactu/test/certificate-fixtures.js";
import { startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { setSingletonRole } from "@waitron/node-db";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { createFakeAeat, type FakeAeat } from "@waitron/verifactu/testing";
import { seedModuleSettings } from "../test/module-settings.js";
import type { StartedServer } from "./boot.js";
import { loadBoxEnv } from "./box-env.js";
import type { StartClockState } from "./start-clock-check.js";
import { provisionBillVenue, type BillVenue } from "./testing/bill-venue.js";
import { copyMigrationsRoot, tradingBootEnv } from "./testing/boot-trading-fixture.js";
import { ephemeralServerFixture } from "./testing/ephemeral-server-fixture.js";
import { freePorts } from "./testing/free-ports.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { synchronisedBoxHost } from "./testing/synchronised-box-host.js";
import { TORTE } from "./testing/venue-dessert.js";
import { offerProducts, type ZoneOffers } from "./testing/zone-offers.js";
import { writeTradingEnv } from "./trading-config.js";

vi.mock("@hono/node-server", async () =>
  (await import("./testing/ephemeral-listener.js")).ephemeralHttpMock(),
);

const TEST_SERVICE = "https://prewww10.aeat.es/wlpl/TIKE-CONT/ws/SistemaFacturacion/VerifactuSOAP";

/** Every request made through `undici`, and the stand-in that answers at AEAT's test address. */
const network = vi.hoisted(() => ({
  asked: [] as { address: string; body: string }[],
  aeat: undefined as typeof globalThis.fetch | undefined,
}));
vi.mock("undici", async (original) => {
  const actual = await original<typeof import("undici")>();
  return {
    ...actual,
    fetch: async (input: string | URL, init: RequestInit = {}) => {
      const address = String(input);
      network.asked.push({ address, body: String(init.body) });
      if (network.aeat === undefined || address !== TEST_SERVICE)
        throw new Error("no network here");
      const { method, headers, body } = init;
      const reply = await network.aeat(address, { method, headers, body });
      // `undici`'s own class, as the real transport returns: Hono replaces the global one with a
      // class whose `text` the filing client cannot wrap.
      return new actual.Response(await reply.text(), { status: reply.status });
    },
  };
});

const built = vi.hoisted(() => ({ start: undefined as StartClockState | undefined }));
vi.mock("./start-clock-check.js", async (original) => {
  const actual = await original<typeof import("./start-clock-check.js")>();
  return {
    ...actual,
    startClockState: (...args: Parameters<typeof actual.startClockState>) =>
      (built.start = actual.startClockState(...args)),
  };
});

const DAY_MS = 86_400_000;
const CARD = "/management-api/fiscal-certificate";
/** With test submissions on, only the mode keeps a box from sending. */
const SUBMISSIONS = { WAITRON_FISCAL_TEST_SUBMISSIONS: "enabled" };
const PREPARATION = { ...SUBMISSIONS, WAITRON_ONBOARDING_INTENT: "prepare" };

const authority = makeAuthority();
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
  network.asked = [];
  // An hour ahead, so a sale made during the test is never later than AEAT's clock.
  aeat = createFakeAeat({ serverNow: new Date(Date.now() + 3_600_000), tiempoEsperaInicial: 1 });
  network.aeat = aeat.fetch;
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
async function serving(
  how: { set: Record<string, string>; spare?: boolean },
  during: (server: StartedServer) => Promise<void>,
): Promise<void> {
  const scratch = await mkdtemp(join(tmpdir(), "waitron-boot-practice-certificate-"));
  let server: StartedServer | undefined;
  try {
    const migrationsRoot = join(scratch, "migrations");
    await copyMigrationsRoot(migrationsRoot);
    await seedModuleSettings(suite.db, { "fiscal-none": false });
    const [port] = await freePorts(1);
    let env: NodeJS.ProcessEnv = {
      ...tradingBootEnv(suite.db, scratch, venue.cfg.nodeId, migrationsRoot),
      WAITRON_HTTP_PORT: String(port),
      ...how.set,
    };
    if (how.spare) {
      await writeTradingEnv(scratch, { nodeId: venue.cfg.nodeId, environment: "preproduction" });
      env = await loadBoxEnv({ ...env, WAITRON_NODE_ID: "", WAITRON_ENV: "" }, scratch);
      expect(env.WAITRON_NODE_ID).toBe(venue.cfg.nodeId);
      expect(env.WAITRON_ONBOARDING_INTENT).toBeUndefined();
    }
    server = await startServer(env, env, {
      boxHost: synchronisedBoxHost(),
      requestFromBox: () => false,
    });
    await during(server);
  } finally {
    await server?.close();
    await rm(scratch, { recursive: true, force: true });
  }
}

async function ask(path: string, cookie: string, body?: unknown) {
  const response = await fetch(`http://127.0.0.1:${httpPort()}${path}`, {
    headers: { cookie, "content-type": "application/json" },
    ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
  });
  return { status: response.status, json: (await response.json()) as Record<string, unknown> };
}

function install() {
  const file = authority.issue({
    organizationIdentifier: "VATES-61000002T",
    organisation: "Cards SL",
    policies: ["0.4.0.194112.1.1"],
    notBefore: new Date(Date.now() - 30 * DAY_MS),
    notAfter: new Date(Date.now() + 300 * DAY_MS),
  });
  return ask(CARD, manager, {
    pfxBase64: file.pfx.toString("base64"),
    passphrase: file.passphrase,
    expectedRevision: null,
  });
}

/** Sells once the start's time is confirmed, then waits until the sending job has run after it. */
async function sellAndLetSendingRun(server: StartedServer): Promise<void> {
  const sending = () => server.health.readJobs!()["fiscal.drain"]!;
  const wait = { timeout: 20_000, interval: 50 };
  await vi.waitFor(() => {
    expect(built.start!.status).toBe("by_internet");
    expect(sending()).toMatchObject({ state: "waiting", lastRunAt: expect.any(String) });
  }, wait);
  const before = sending().lastRunAt;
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
  await vi.waitFor(() => {
    expect(sending().state).toBe("waiting");
    expect(sending().lastRunAt).not.toBe(before);
  }, wait);
}

const submissions = () =>
  suite.db.all<{ estado: string; intentos: number }>(
    sql`select estado, intentos from verifactu_submissions`,
  );
const NEVER_TRIED = [{ estado: "pendiente", intentos: 0 }];

function expectOnlyTheCheck(): void {
  expect(network.asked).toEqual([{ address: TEST_SERVICE, body: expect.any(String) }]);
  expect(network.asked[0]!.body).toContain("ConsultaFactuSistemaFacturacion");
  expect(network.asked[0]!.body).not.toContain("RegFactuSistemaFacturacion");
}

describe("a practice sale is never sent to AEAT", () => {
  it("from a main box with no certificate", async () => {
    await serving({ set: PREPARATION }, async (server) => {
      await sellAndLetSendingRun(server);
      expect(drain).not.toHaveBeenCalled();
    });
    expect(network.asked).toEqual([]);
    expect(submissions()).toEqual(NEVER_TRIED);
  }, 60_000);

  it("from a main box whose certificate was installed through the card", async () => {
    await serving({ set: PREPARATION }, async (server) => {
      expect((await ask(CARD, manager)).json).toMatchObject({ filing: true, practice: true });
      expect((await install()).json).toMatchObject({ outcome: "installed" });
      await sellAndLetSendingRun(server);
      expect(drain).not.toHaveBeenCalled();
    });
    expectOnlyTheCheck();
    expect(submissions()).toEqual(NEVER_TRIED);
  }, 60_000);

  it.each([
    ["no certificate", false],
    ["a certificate saved before its start", true],
  ])(
    "from a spare that took over and knows it is in Preparation, with %s",
    async (_, saved) => {
      await stampDeployment(suite.db, "preproduction", "prepare");
      if (saved) {
        await serving({ set: PREPARATION }, async () => {
          expect((await install()).json).toMatchObject({ outcome: "installed" });
        });
        expectOnlyTheCheck();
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
      expect((await install()).json).toMatchObject({ outcome: "installed" });
      await sellAndLetSendingRun(server);
      expect(drain).toHaveBeenCalled();
      await vi.waitFor(() => expect(aeat.stored()).toHaveLength(1), { timeout: 20_000 });
    });
    expect(network.asked.some(({ body }) => body.includes("RegFactuSistemaFacturacion"))).toBe(
      true,
    );
  }, 60_000);
});

it("refuses a certificate on a Demo box, one with no mode, and a Preparation box that is not the primary", async () => {
  const refused = async () => {
    const card = (await ask(CARD, manager)).json;
    expect(card).toMatchObject({ filing: false });
    expect(card).not.toHaveProperty("practice");
    expect((await install()).json).toEqual({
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
