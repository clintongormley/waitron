import { seedModuleSettings } from "../test/module-settings.js";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { request as httpsRequest } from "node:https";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import type { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { invoiceSeries, nodes, stampDeployment, taxpayer, withNodeTransaction } from "@waitron/db";
import { diskKey, loadKeyRing, makeMasterKey, sealNodeSigningKeyTx } from "@waitron/credentials";
import { generateNodeKeyPair } from "@waitron/membership";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedVenueSettings, seedBusinessDay } from "@waitron/db/testing/seed.js";
import { setNodeMode, writeMirrorLink } from "@waitron/node-db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { StartedServer, StartServerSeams } from "./boot.js";
import { boxHostRequests, type BoxHostRequests } from "./box-host-client.js";
import { diskKeyId, saveDiskRoot } from "./disk-root.js";
import {
  copyMigrationsRoot,
  TRADING_BOOT_KEY_ENV as KEY_ENV,
  tradingBootEnv,
} from "./testing/boot-trading-fixture.js";
import { serverFixture } from "./testing/server-fixture.js";
import { fakeMdnsSocket } from "./testing/fake-mdns-socket.js";
import { holdChartNamingMainBox } from "./testing/membership-doc-fixture.js";
import { writeTlsSet } from "./testing/box-tls.js";
import { writePendingAdoption, type PendingAdoption } from "./finish-adoption.js";
import { mintSelfSignedServerCert, reissueServerLeaf } from "./self-signed-cert.js";
import { CONNECTION_TEXT } from "./i18n/connection-bootstrap-page.js";
import { leafHostnamesFor } from "./box-name.js";
import { resetObserver } from "./testing/connection-reset.js";
import { mintMasterKey } from "./testing/master-key.js";
import { startSpareFollow } from "./spare-follow.js";
import { beginHandover } from "./handover-store.js";

vi.mock("./spare-follow.js", async (original) => {
  const actual = await original<typeof import("./spare-follow.js")>();
  return { ...actual, startSpareFollow: vi.fn(actual.startSpareFollow) };
});
const served = vi.hoisted(() => [] as { port: number; server: import("node:net").Server }[]);
const fetchWrap = vi.hoisted(() => ({
  wrap: <T>(fetch: T): T => fetch,
}));

vi.mock("@hono/node-server", async () => {
  const actual = await vi.importActual<typeof import("@hono/node-server")>("@hono/node-server");
  return {
    ...actual,
    serve: (
      options: Parameters<typeof actual.serve>[0],
      onListen: Parameters<typeof actual.serve>[1],
    ) => {
      const server = actual.serve(
        { ...options, fetch: fetchWrap.wrap(options.fetch), port: 0 },
        onListen,
      );
      served.push({ port: options.port ?? 0, server: server as import("node:net").Server });
      return server;
    },
  };
});

const { startServer } = serverFixture();
const reset = resetObserver();
fetchWrap.wrap = reset.wrap as typeof fetchWrap.wrap;

const migrations = migrationOptionsFor(manifestSets(), null);
const suite = useVenueDb({ migrations });

const NODE = "b8000000-0000-4000-8000-000000000002";
const ORIGIN = "b8000000-0000-4000-8000-000000000003";
const SERIES = "b8000000-0000-4000-8000-000000000004";
const MADE_UP = "b8000000-0000-4000-8000-0000000000ff";
// Never bound: the mock binds port 0 and keeps the configured number to tell the listeners apart.
const HTTP_PORT = 18443;
const LANDING_PORT = 18080;

let migrationsRoot: string;

beforeAll(async () => {
  migrationsRoot = await mkdtemp(join(tmpdir(), "waitron-surface-migrations-"));
  await copyMigrationsRoot(migrationsRoot);
});

afterAll(async () => {
  await rm(migrationsRoot, { recursive: true, force: true });
});

type Start = "mirror" | "mirror-zone-repair" | "latch" | "primary" | "primary-zone-repair";
type BootOptions = {
  landing?: boolean;
  fromBox?: { current: boolean };
  silentMain?: boolean;
  installedDisk?: {
    firstMaster: Uint8Array;
    master: Uint8Array;
    write: NonNullable<BoxHostRequests["diskMasterSlot"]>;
  };
};

const LATCH: PendingAdoption = {
  originNodeId: ORIGIN,
  standby: { nodeId: NODE, publicKey: "synthetic-public" },
  nodeName: "Spare",
  filingModule: "none",
  taxModule: "vat",
  reserved: { modules: { "fiscal-none": {} }, series: [], endorsement: {} as never },
};

async function seedVenue(): Promise<void> {
  await suite.db
    .insert(taxpayer)
    .values({ id: 1, country: "ES", taxId: "90222222J", legalName: "Surface SL" });
  await seedVenueSettings(suite.db, {
    name: "Venue",
    invoiceLocales: ["en"],
  });
  await seedBusinessDay(suite.db, {});
}

/** Seeds the venue for `start` and boots it; `fromBox`, when given, decides who each request is
 * from in place of the connection's address. */
async function boot(
  start: Start,
  options: BootOptions,
): Promise<{ server: StartedServer; app: Hono; stateDir: string }> {
  await seedVenue();
  if (options.silentMain === true)
    await holdChartNamingMainBox(
      suite.db,
      { nodeId: ORIGIN, contactUrl: "https://box-b800.waitron.local" },
      { nodeId: NODE, contactUrl: "https://box-b801.waitron.local" },
    );
  const stateDir = await mkdtemp(join(tmpdir(), "waitron-surface-state-"));
  const own = mintSelfSignedServerCert({
    hostnames: ["waitron.local"],
    ipAddresses: [],
    now: new Date(),
  });
  await writeTlsSet(stateDir, own);
  const setupApp = join(stateDir, "setup");
  await mkdir(join(setupApp, "assets"), { recursive: true });
  await writeFile(join(setupApp, "index.html"), "<main>Handover fixture</main>");
  await writeFile(join(setupApp, "assets", "app.js"), "");
  await withNodeTransaction(suite.node, (tx) =>
    sealNodeSigningKeyTx(tx, loadKeyRing(KEY_ENV), NODE, generateNodeKeyPair().privateKey),
  );
  if (start === "latch") {
    await suite.db.insert(nodes).values({
      id: ORIGIN,
      name: "Main",
      filingModule: "none",
      taxModule: "vat",
    });
    await stampDeployment(suite.db, "preproduction");
    await setNodeMode({ venue: suite.db, node: suite.node }, NODE, "mirror", "adopt");
    await seedModuleSettings(suite.db, { "fiscal-verifactu": false });
    await writePendingAdoption(stateDir, LATCH);
  } else {
    await suite.db.insert(nodes).values({ id: NODE, name: "Node" });
    await suite.db.insert(invoiceSeries).values({ id: SERIES, nodeId: NODE, code: "A" });
    await stampDeployment(suite.db, "preproduction");
    await seedModuleSettings(suite.db, { "fiscal-none": false });
    if (start === "mirror" || start === "mirror-zone-repair") {
      await setNodeMode({ venue: suite.db, node: suite.node }, NODE, "mirror", "adopt");
      await writeMirrorLink(suite.node, NODE, {
        originUrl: "http://127.0.0.1:1/",
        boxHostname: "main-box.local",
        boxCaPem: own.caCertPem,
        originNodeId: ORIGIN,
      });
    }
    if (start.endsWith("zone-repair"))
      await suite.db.execute(
        sql`update settings set doc = json_set(doc, '$.timeZone', 'Invalid/Zone') where module = 'business_day'`,
      );
  }
  if (options.installedDisk) {
    await mintMasterKey(suite.db, { bytes: options.installedDisk.firstMaster });
    await saveDiskRoot(stateDir, options.installedDisk.master);
  }
  return { ...(await startOn(stateDir, options)), stateDir };
}

/** Starts the server on the venue already seeded and on `stateDir`, as a restart of the box does. */
async function startOn(
  stateDir: string,
  options: BootOptions,
): Promise<{ server: StartedServer; app: Hono }> {
  const setupApp = join(stateDir, "setup");
  const trading = tradingBootEnv(suite.db, stateDir, NODE, migrationsRoot);
  let app: Hono | undefined;
  const mdns = fakeMdnsSocket();
  const seams: StartServerSeams = {
    observeApp: (observed) => (app = observed),
    ...(options.installedDisk === undefined
      ? {}
      : {
          boxHostRequests: {
            ...boxHostRequests({ socketPath: join(stateDir, "unused-host.sock") }),
            diskMasterSlot: options.installedDisk.write,
          },
        }),
    ...(options.fromBox === undefined
      ? {}
      : {
          requestFromBox: () => options.fromBox!.current,
          requestProvenFromBox: () => options.fromBox!.current,
        }),
    mdnsSocket: () => mdns.socket,
    ...(options.silentMain === true
      ? {
          mainSilence: {
            intervalMs: 20,
            silentAfterMs: 100,
            ask: () => Promise.resolve("unreachable" as const),
          },
        }
      : {}),
  };
  served.splice(0);
  if (options.installedDisk) {
    const installedDisk = options.installedDisk;
    const follow = vi.mocked(startSpareFollow).getMockImplementation()!;
    vi.mocked(startSpareFollow).mockImplementationOnce((deps) => ({
      ...follow(deps),
      readDiskKeyId: async () => diskKeyId(installedDisk.master),
    }));
  }
  const server = await startServer(
    {
      ...trading,
      WAITRON_LOG_DIR: join(stateDir, "logs"),
      WAITRON_HTTP_HOST: "0.0.0.0",
      WAITRON_HTTP_PORT: String(HTTP_PORT),
      WAITRON_HTTP_LANDING_PORT: options.landing === true ? String(LANDING_PORT) : "0",
      WAITRON_SETUP_APP_DIR: setupApp,
      ...(options.installedDisk === undefined ? {} : { WAITRON_INSTALLATION_ORIGIN: "usb" }),
    },
    {},
    seams,
  );
  return { server, app: app! };
}

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);
const OWN_HOST = `127.0.0.1:${HTTP_PORT}`;
const OWN_ORIGIN = `https://${OWN_HOST}`;

/** Every method and concrete path the app's routes name, each param filled with a made-up value. */
function walkTargets(app: Hono): { method: string; path: string }[] {
  const targets = new Map<string, { method: string; path: string }>();
  const add = (method: string, path: string) => targets.set(`${method} ${path}`, { method, path });
  for (const route of app.routes) {
    if (route.path === "*" || route.path === "/*") continue;
    const path =
      route.path === "/help/:lang/:page"
        ? "/help/en/products"
        : route.path.replace(/:[^/{]+(\{[^}]*\})?/g, MADE_UP).replace(/\*$/, "x");
    const methods = route.method === "ALL" ? ["GET", "POST"] : [route.method];
    for (const method of methods) {
      add(method, path);
      add("OPTIONS", path);
    }
  }
  for (const path of ["/", "/devices", "/staff", "/handover/assets/app.js"]) add("GET", path);
  return [...targets.values()].sort((a, b) =>
    a.path === b.path ? a.method.localeCompare(b.method) : a.path.localeCompare(b.path),
  );
}

interface Answer {
  status: number;
  code?: string;
}

async function answerOf(
  app: Hono,
  method: string,
  path: string,
  headers: Record<string, string> | undefined = SAFE.has(method)
    ? undefined
    : { origin: OWN_ORIGIN, host: OWN_HOST },
): Promise<Answer> {
  const response = await app.request(`${OWN_ORIGIN}${path}`, { method, headers });
  const text = await response.text();
  if (method === "OPTIONS" && path === "/box-screen" && response.status === 200) {
    expect(text).toContain("This is the venue’s spare box");
    expect(text).toBe(await (await app.request(`${OWN_ORIGIN}/`)).text());
  }
  // Whether `/health` answers 200 or 503 depends on the start's passes, not on the gates.
  if (path === "/health" && response.status === 503 && method === "GET") return { status: 200 };
  let code: string | undefined;
  try {
    const body = JSON.parse(text) as { error?: string | { code?: string } };
    code = typeof body.error === "string" ? body.error : body.error?.code;
  } catch {
    code = undefined;
  }
  return code === undefined ? { status: response.status } : { status: response.status, code };
}

// D8 item 1 (docs/superpowers/plans/2026-11-04-a947-3b-spare-hosts-store.md): a mirror's open reads.
const OPEN_READS: Record<string, Answer> = {
  "/box-screen": { status: 404 },
  "/health": { status: 200 },
  "/help/en/products": { status: 200 },
  "/help/x": { status: 404 },
  "/legal": { status: 404 },
  "/legal/about": { status: 200 },
  "/legal/declaration": { status: 404 },
  "/legal/declaration.pdf": { status: 404 },
  "/legal/declaration.txt": { status: 404 },
  [`/legal/declaration/${MADE_UP}`]: { status: 404 },
  "/legal/x": { status: 404 },
  "/public/availability": { status: 503 },
  "/api/node": { status: 200 },
  "/api/node/main": { status: 200 },
  [`/api/node/handover/${MADE_UP}`]: { status: 404, code: "handover.operation_unknown" },
  "/": { status: 200 },
  "/devices": { status: 200 },
  "/staff": { status: 200 },
  "/x": { status: 200 },
  "/setup/trust": { status: 200 },
  "/setup/connection": { status: 200 },
  "/ca.crt": { status: 200 },
  "/setup-api/ca.crt": { status: 200 },
  "/handover/x": { status: 404 },
  "/handover/assets/app.js": { status: 200 },
};

const MIRROR_WRITES: Record<string, Answer> = {
  "/api/node/peer-status": { status: 400, code: "handover.request_invalid" },
  "/api/node/membership": { status: 200 },
  "/api/node/handover/offer": { status: 400, code: "handover.request_invalid" },
  [`/api/node/handover/${MADE_UP}/preparation`]: {
    status: 403,
    code: "node.operation_page_required",
  },
  [`/api/node/handover/${MADE_UP}/activate`]: { status: 403, code: "node.operation_page_required" },
  "/api/node/handover/emergency/declare": { status: 403, code: "node.operation_page_required" },
  "/api/node/handover/emergency/preview": { status: 403, code: "node.operation_page_required" },
  "/api/node/backup-settings": { status: 400, code: "spare.settings_invalid" },
  "/api/node/disk-root": { status: 400, code: "spare.settings_invalid" },
  "/api/node/enrol-self": { status: 403, code: "node.enrol_not_local" },
  "/api/node/handover/emergency/backup": { status: 403, code: "node.operation_page_required" },
  "/api/node/handover/emergency/drives": { status: 403, code: "node.operation_page_required" },
  "/api/node/handover/emergency/followed": { status: 403, code: "node.operation_page_required" },
  "/api/node/handover/emergency/passkey-challenge": {
    status: 403,
    code: "node.operation_page_required",
  },
  "/setup-api/connection/repair": { status: 403, code: "connection.refused" },
  "/setup-api/connection/continue": { status: 403, code: "connection.refused" },
};

const GATE_PASSES = (path: string) =>
  path === "/api/node" ||
  path === "/api/node/main" ||
  /^\/api\/node\/handover\/[^/]+$/.test(path) ||
  /^\/handover\/[^/]+$/.test(path);

function mirrorExpected(method: string, path: string): Answer {
  if (SAFE.has(method)) {
    if (method === "GET" && OPEN_READS[path] !== undefined) return OPEN_READS[path];
    // Only GET has a local handler. OPTIONS reaches the spare's ordinary Dashboard page.
    if (method === "OPTIONS" && path === "/box-screen") return { status: 200 };
    if (method === "OPTIONS" && GATE_PASSES(path)) return { status: 404 };
    return { status: 403, code: "node.spare" };
  }
  return MIRROR_WRITES[path] ?? { status: 403, code: "node.read_only" };
}

async function walk(app: Hono, expectedOf: (method: string, path: string) => Answer) {
  const actual: string[] = [];
  const expected: string[] = [];
  for (const { method, path } of walkTargets(app)) {
    actual.push(`${method} ${path} ${JSON.stringify(await answerOf(app, method, path))}`);
    expected.push(`${method} ${path} ${JSON.stringify(expectedOf(method, path))}`);
  }
  expect(actual).toEqual(expected);
}

const LATCH_ANSWERS: Record<string, Answer> = {
  "GET /health": { status: 200 },
  "GET /api/box/status": { status: 200 },
  "POST /api/node/peer-status": { status: 400, code: "handover.request_invalid" },
  "POST /api/node/membership": { status: 200 },
  "POST /setup-api/connection/repair": { status: 403, code: "connection.refused" },
  "POST /setup-api/connection/continue": { status: 403, code: "connection.refused" },
  "GET /help/en/products": { status: 200 },
  "GET /help/x": { status: 404 },
  "GET /legal/about": { status: 200 },
  "GET /public/availability": { status: 503 },
  "GET /setup/trust": { status: 200 },
  "GET /setup/connection": { status: 200 },
  "GET /ca.crt": { status: 200 },
  "GET /setup-api/ca.crt": { status: 200 },
};

async function listenerFor(port: number): Promise<AddressInfo> {
  const listener = served.find((entry) => entry.port === port);
  if (listener === undefined) throw new Error(`no listener was started for ${port}`);
  if (!listener.server.listening) await once(listener.server, "listening");
  return listener.server.address() as AddressInfo;
}

async function landingAddress(): Promise<string> {
  return (await listenerFor(LANDING_PORT)).address;
}

const REPAIR_REQUEST =
  `POST /setup-api/connection/repair HTTP/1.1\r\nHost: ${OWN_HOST}\r\n` +
  `Origin: ${OWN_ORIGIN}\r\nContent-Length: 0\r\n\r\n`;

/** A repair over a kept connection from this machine to the real HTTPS listener. */
async function repairOverLoopback(port: number): Promise<number> {
  const request = httpsRequest({
    host: "127.0.0.1",
    port,
    method: "POST",
    path: "/setup-api/connection/repair",
    headers: { host: OWN_HOST, origin: OWN_ORIGIN, "content-length": "0" },
    rejectUnauthorized: false,
  });
  request.end();
  const [response] = (await once(request, "response")) as [import("node:http").IncomingMessage];
  response.resume();
  return response.statusCode!;
}

async function repair(app: Hono): Promise<Answer> {
  return answerOf(app, "POST", "/setup-api/connection/repair");
}

describe("a spare's network surface", () => {
  it("retries enrolment on restart after a disk refusal and retires only after verification", async () => {
    const master = makeMasterKey();
    const write = vi.fn<NonNullable<BoxHostRequests["diskMasterSlot"]>>();
    write.mockResolvedValueOnce({ available: false, reason: "refused", refusal: "busy" });
    write.mockResolvedValue({ available: true });
    const options = { installedDisk: { firstMaster: makeMasterKey(), master, write } };
    const { server, stateDir } = await boot("mirror", options);
    let restarted: StartedServer | undefined;
    try {
      await vi.waitFor(() =>
        expect(server.health.readJobs?.()["spare.disk_slot"]?.lastErrorCode).toBe("box_host.busy"),
      );
      const request = {
        boxId: NODE,
        masterKeyId: diskKeyId(master),
        diskKey: diskKey(master, NODE).toString("hex"),
        currentMasterKeyId: null,
      };
      expect(write.mock.calls).toEqual([[{ ...request, retire: false }]]);
      await server.close();

      restarted = (await startOn(stateDir, options)).server;
      await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(3));
      expect(restarted.health.readJobs!()).not.toHaveProperty("go_live.cleanup");
      expect(write.mock.calls.slice(1)).toEqual([
        [{ ...request, retire: false }],
        [{ ...request, retire: true }],
      ]);
    } finally {
      await restarted?.close();
      await server.close();
      await rm(stateDir, { recursive: true, force: true });
    }
  });

  it("starts the mirror follower and awaits its stop on shutdown", async () => {
    const { server, stateDir } = await boot("mirror", {});
    try {
      const started = vi.mocked(startSpareFollow).mock.results.at(-1);
      expect(started).toBeDefined();
      expect(vi.mocked(startSpareFollow).mock.calls.at(-1)![0].mirror).toBe(true);
      const stop = vi.spyOn(started!.value, "stop");
      await server.close();
      expect(stop).toHaveBeenCalledOnce();
    } finally {
      await server.close();
      await rm(stateDir, { recursive: true, force: true });
    }
  });

  it("a mirror serves the network only what D8 lists", async () => {
    const { server, app, stateDir } = await boot("mirror", { fromBox: { current: false } });
    try {
      await walk(app, mirrorExpected);
      expect(suite.node.all(sql`select * from node_handover_operations`)).toEqual([]);
      const settings = await app.request(`${OWN_ORIGIN}/api/node/backup-settings`, {
        method: "POST",
        headers: { origin: OWN_ORIGIN, host: OWN_HOST },
      });
      expect([settings.status, await settings.json()]).toEqual([
        400,
        { error: { code: "spare.settings_invalid", params: { reason: "envelope" } } },
      ]);
      expect(existsSync(join(stateDir, "backup.env"))).toBe(false);
      for (const path of ["/", "/devices", "/staff"])
        expect(await (await app.request(path)).text()).toContain("This is the venue’s spare box");
      expect(await (await app.request("/api/node")).json()).toMatchObject({
        acceptingSales: false,
      });
      expect(await (await app.request("/public/availability")).json()).toEqual({
        available: false,
      });
      expect(await (await app.request("/ca.crt")).text()).toBe(
        await readFile(join(stateDir, "tls", "ca.crt"), "utf8"),
      );
      expect(await (await app.request("/help/en/products")).text()).toContain("<h1>");
      for (const locale of ["en", "es"]) {
        const guide = await app.request(`/help/${locale}/servers`);
        expect(guide.status).toBe(200);
        expect(await guide.text()).toContain('id="emergency"');
      }
    } finally {
      await server.close();
      await rm(stateDir, { recursive: true, force: true });
    }
  }, 60_000);

  it("certificate, trust, help and legal pages stay open at the venue's name", async () => {
    const { server, app, stateDir } = await boot("mirror", {
      fromBox: { current: false },
      silentMain: true,
    });
    const atVenue = (path: string) =>
      app.request(`https://waitron.local${path}`, { headers: { host: "waitron.local" } });
    try {
      await vi.waitFor(async () => expect((await atVenue("/")).status).toBe(302), {
        timeout: 10_000,
      });
      for (const path of ["/ca.crt", "/setup/trust", "/help/en/products", "/legal/about"]) {
        const venue = await atVenue(path);
        const own = await app.request(`${OWN_ORIGIN}${path}`);
        expect([path, venue.status, venue.headers.get("content-type")]).toEqual([
          path,
          own.status,
          own.headers.get("content-type"),
        ]);
        expect([path, venue.status]).toEqual([path, 200]);
        expect(await venue.text()).toBe(await own.text());
      }
    } finally {
      await server.close();
      await rm(stateDir, { recursive: true, force: true });
    }
  }, 60_000);

  it("a mirror repairing its time zone serves the network no more than a full start", async () => {
    const { server, app, stateDir } = await boot("mirror-zone-repair", {
      fromBox: { current: false },
    });
    try {
      // The repair start's gate refuses these two before they reach the route a full start opens.
      const stricter = new Set([
        "OPTIONS /api/node",
        "OPTIONS /api/node/main",
        "GET /handover/assets/app.js",
      ]);
      await walk(app, (method, path) =>
        stricter.has(`${method} ${path}`)
          ? { status: 409, code: "venue.time_zone_not_ready" }
          : mirrorExpected(method, path),
      );
    } finally {
      await server.close();
      await rm(stateDir, { recursive: true, force: true });
    }
  }, 60_000);

  it("a mirror serves the network the handover page of its own destination operation", async () => {
    const { server, app, stateDir } = await boot("mirror", { fromBox: { current: false } });
    try {
      const operationId = "b8000000-0000-4000-8000-000000000005";
      await beginHandover(
        { node: suite.node, nodeId: NODE },
        {
          operationId,
          scenario: "controlled",
          venue: { country: "ES", taxId: "90222222J", environment: "preproduction" },
          sourceNodeId: ORIGIN,
          destinationNodeId: NODE,
          membership: { term: 1, digest: "0".repeat(64) },
        },
        "destination",
      );
      const page = await app.request(`/handover/${operationId}`, {
        headers: { accept: "text/html" },
      });
      expect(page.status).toBe(200);
      expect(await page.text()).toContain("Handover fixture");
    } finally {
      await server.close();
      await rm(stateDir, { recursive: true, force: true });
    }
  }, 60_000);

  it("a joining spare serves the network only what D8 item 7 lists", async () => {
    const { server, app, stateDir } = await boot("latch", { fromBox: { current: false } });
    try {
      await walk(app, (method, path) => LATCH_ANSWERS[`${method} ${path}`] ?? { status: 404 });
      for (const path of ["/", "/devices", "/api/node", "/management-api/menus"])
        expect((await app.request(path)).status).toBe(404);
      expect(await (await app.request("/api/box/status")).json()).toEqual({ adoption: "pending" });
    } finally {
      await server.close();
      await rm(stateDir, { recursive: true, force: true });
    }
  }, 60_000);

  it.each<[Start, string]>([
    ["mirror", "127.0.0.1"],
    ["mirror-zone-repair", "127.0.0.1"],
    ["latch", "127.0.0.1"],
    ["primary", "0.0.0.0"],
    ["primary-zone-repair", "0.0.0.0"],
  ])(
    "a spare's landing listener is on loopback only: the %s start binds %s",
    async (start, host) => {
      const { server, stateDir } = await boot(start, {
        landing: true,
        fromBox: { current: false },
      });
      try {
        expect(await landingAddress()).toBe(host);
      } finally {
        await server.close();
        await rm(stateDir, { recursive: true, force: true });
      }
    },
    60_000,
  );

  it.each<Start>(["mirror", "latch"])(
    "a spare's connection repair answers only the box itself: the %s start",
    async (start) => {
      const fromBox = { current: false };
      const { server, app, stateDir } = await boot(start, { fromBox });
      try {
        const before = await readFile(join(stateDir, "tls", "server.pem"));
        expect(await repair(app)).toEqual({ status: 403, code: "connection.refused" });
        expect(await readFile(join(stateDir, "tls", "server.pem"))).toEqual(before);
        fromBox.current = true;
        expect(await repair(app)).toEqual({ status: 200 });
      } finally {
        await server.close();
        await rm(stateDir, { recursive: true, force: true });
      }
    },
    60_000,
  );

  it.each<Start>(["mirror", "latch"])(
    "a spare refuses a connection repair whose client reset before it ran: the %s start",
    async (start) => {
      const { server, stateDir } = await boot(start, {});
      try {
        const { port } = await listenerFor(HTTP_PORT);
        const before = await readFile(join(stateDir, "tls", "server.pem"));
        const answer = await reset.sendThenReset(port, REPAIR_REQUEST, { tls: true });
        expect([answer.status, JSON.parse(answer.body)]).toEqual([
          403,
          { error: "connection.refused" },
        ]);
        expect(await readFile(join(stateDir, "tls", "server.pem"))).toEqual(before);
        expect(await repairOverLoopback(port)).toBe(200);
      } finally {
        await server.close();
        await rm(stateDir, { recursive: true, force: true });
      }
    },
    60_000,
  );

  it.each<Start>(["mirror", "latch"])(
    "a restart repairs the connection of a spare whose certificate lacks its address: the %s start",
    async (start) => {
      const fromBox = { current: false };
      const first = await boot(start, { fromBox });
      const { stateDir } = first;
      let running: StartedServer | undefined = first.server;
      const page = async (app: Hono) => {
        const html = await (await app.request("/setup/connection")).text();
        return {
          state: /data-connection-state="([^"]+)"/.exec(html)?.[1],
          status: /<p id="connection-status"[^>]*>([^<]*)<\/p>/.exec(html)?.[1],
        };
      };
      try {
        expect((await page(first.app)).state).toBe("healthy");
        const tls = join(stateDir, "tls");
        const leaf = reissueServerLeaf({
          caCertPem: await readFile(join(tls, "ca.crt"), "utf8"),
          caKeyPem: await readFile(join(tls, "ca.key"), "utf8"),
          hostnames: leafHostnamesFor(NODE),
          ipAddresses: [],
          now: new Date(),
        });
        await writeFile(join(tls, "server.pem"), leaf.serverCertPem + leaf.serverKeyPem);
        expect(await page(first.app)).toEqual({
          state: "repair-required",
          status: CONNECTION_TEXT.en.serverOnly,
        });
        await running.close();
        running = undefined;
        // In this fixture the joining start's latch is finished, as a real spare's never is yet.
        if (start === "latch") await writePendingAdoption(stateDir, LATCH);
        const again = await startOn(stateDir, { fromBox });
        running = again.server;
        expect(await page(again.app)).toEqual({ state: "healthy", status: "Certificate ready." });
      } finally {
        await running?.close();
        await rm(stateDir, { recursive: true, force: true });
      }
    },
    60_000,
  );

  it("a spare's enrol-self asks boot's from-this-box check", async () => {
    const fromBox = { current: false };
    const { server, app, stateDir } = await boot("mirror", { fromBox });
    try {
      const enrol = () => answerOf(app, "POST", "/api/node/enrol-self", { host: OWN_HOST });
      expect(await enrol()).toEqual({ status: 403, code: "node.enrol_not_local" });
      fromBox.current = true;
      expect(await answerOf(app, "POST", "/api/node/enrol-self")).toEqual({
        status: 403,
        code: "node.enrol_not_local",
      });
      expect(await enrol()).toEqual({ status: 400, code: "management.request_invalid" });
    } finally {
      await server.close();
      await rm(stateDir, { recursive: true, force: true });
    }
  }, 60_000);

  it("a main box's connection repair is served from another address, as before", async () => {
    const { server, app, stateDir } = await boot("primary", { fromBox: { current: false } });
    try {
      expect(await repair(app)).toEqual({ status: 200 });
    } finally {
      await server.close();
      await rm(stateDir, { recursive: true, force: true });
    }
  }, 60_000);
});
