import { readProfilePrinterLists, readProfilesListingPrinter } from "@waitron/layouts";
import { seedPersons, setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { LiveEvents, changeSubscriber, mountLiveApi } from "./live-api.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  devices,
  deviceProfiles,
  kitchenStations,
  nowIso,
  printAgents,
  printJobs,
  printers,
  stationPrinterPairs,
  taxpayer,
  triggerRaised,
  withTransaction,
  installChangeFeed,
  subscribeToChanges,
  CORE_CHANGE_SOURCES,
} from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { insertA4Printer, setPrinterListsForTest } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { departments } from "@waitron/venue-service";
import {
  readPrinterHoldsForTest,
  holdPrinterForTest,
  seedDevice,
  seedDeviceProfiles,
  seedVenue,
  seedZone,
  attachStationPrinterForTest,
} from "@waitron/db/testing/seed.js";
import { hashPin, startManagementSession } from "@waitron/identity";
import { enqueuePrintJob, MAX_DELIVERY_ATTEMPTS, PRINTER_DELETED } from "@waitron/printing";
import { nodeId as brandNodeId } from "@waitron/shared";
import { mountPrintApi } from "./print-api.js";
import type { PrintApiDeps } from "./print-api-deps.js";
import { acceptPrintAgentJoinRequest } from "./join-requests.js";
import { createPairingMode } from "./pairing-mode.js";
import { sessionHolding } from "./testing/session-holding.js";
import { signedMembershipDoc } from "./testing/membership-doc-fixture.js";
import type { TradingContext } from "./trading-context.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import type { Logger } from "./logger.js";
import "./errors.js";

const noopLog: Logger = () => {};

let managerCookie: string;
let staffCookie: string;

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
});

let nifCounter = 0;
function nextNif(): string {
  nifCounter += 1;
  return `${String(76_000_000 + nifCounter).padStart(8, "0")}K`;
}

async function seedPrintVenue(): Promise<void> {
  // Through the table definition: `taxpayer.created_at` is a `$defaultFn` generator a raw insert never reaches.
  await suite.db
    .insert(taxpayer)
    .values({ id: 1, country: "ES", taxId: nextNif(), legalName: "Deli Test SL" });
  await seedVenue(suite.db, {
    name: "Counter",
    invoiceLocales: ["es-ES"],
  });
}

beforeAll(async () => {
  await seedPrintVenue();
  const { managerSid, staffSid } = await withTransaction(suite.db, async (tx) => {
    const [mgr] = await seedPersons(tx, {
      displayName: "The Manager",
      pinHash: hashPin("1234"),
      role: "manager",
    });
    const [stf] = await seedPersons(tx, {
      displayName: "The Clerk",
      pinHash: hashPin("1234"),
      role: "staff",
    });
    const managerSession = await startManagementSession(tx, {
      method: "password",
      personId: mgr!.id,
    });
    const staffSession = await startManagementSession(tx, {
      method: "password",
      personId: stf!.id,
    });
    return { managerSid: managerSession.token, staffSid: staffSession.token };
  });
  managerCookie = `${MANAGEMENT_COOKIE}=${managerSid}`;
  staffCookie = `${MANAGEMENT_COOKIE}=${staffSid}`;
});

/** Every join-request statement filters by `cfg.nodeId`, so the knock and the accept must name the
 * same node. */
const venueNodeId = brandNodeId(randomUUID());

function cfgOf(): TradingContext {
  return {
    nodeId: venueNodeId,
    locale: "es-ES",
    simplifiedInvoiceLimit: null,
  };
}

function mountApp(
  now?: () => Date,
  log: Logger = noopLog,
  readMembership: PrintApiDeps["readMembership"] = async () => null,
): Hono {
  const app = new Hono();
  const pairingMode = createPairingMode();
  pairingMode.open();
  mountPrintApi(
    app,
    {
      db: suite.db,
      cfg: cfgOf(),
      pairingMode,
      readMembership,
      readInvoiceDocument: () => Promise.reject(new Error("No invoice is read here")),
      layOutSaleReceipt: () => Promise.reject(new Error("No receipt is laid out here")),
      venueLocale: "es-ES",
      ...(now === undefined ? {} : { now }),
    },
    log,
  );
  return app;
}

async function send(
  app: Hono,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  opts: { body?: unknown; cookie?: string; bearer?: string } = {},
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (opts.cookie !== undefined) headers["cookie"] = opts.cookie;
  if (opts.bearer !== undefined) headers["authorization"] = `Bearer ${opts.bearer}`;
  return app.request(path, {
    method,
    headers,
    ...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }),
  });
}

/** Accepts through the verb; the accept route is `join-api.ts`'s. */
async function joinAndAccept(
  app: Hono,
  label: string,
): Promise<{ agentId: string; token: string }> {
  const knock = await send(app, "POST", "/print-api/agent/join", { body: { name: label } });
  expect(knock.status).toBe(201);
  const { token, verificationNumber } = (await knock.json()) as {
    token: string;
    verificationNumber: string;
  };
  const joinId = token.slice(0, token.indexOf("."));
  await withTransaction(suite.db, async (tx) => {
    const result = await acceptPrintAgentJoinRequest(tx, cfgOf(), joinId, {
      choice: verificationNumber,
    });
    expect(result.ok).toBe(true);
  });
  return { agentId: joinId, token };
}

async function createPrinter(app: Hono, agentId: string, name: string): Promise<string> {
  const res = await send(app, "POST", "/management-api/printers", {
    cookie: managerCookie,
    body: { name, transport: "network_tcp", agentId, host: "10.0.0.9" },
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

async function createUsbPrinter(app: Hono, localKey: string, name: string): Promise<string> {
  const res = await send(app, "POST", "/management-api/printers", {
    cookie: managerCookie,
    body: { name, transport: "usb", localKey },
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

async function enqueue(printerId: string, payload: Uint8Array): Promise<string> {
  return withTransaction(suite.db, async (tx) => {
    const { jobId } = await enqueuePrintJob(tx, printerId, payload, null);
    return jobId;
  });
}

async function seedStation(name: string): Promise<string> {
  // Through the table definition: `id` and `created_at` are `$defaultFn` generators a raw insert
  // never reaches.
  const [row] = await suite.db
    .insert(kitchenStations)
    .values({ name, isDefault: false, active: true })
    .returning({ id: kitchenStations.id });
  return row!.id;
}

/** Through the table definition, so the `flag` column's read mapping turns the stored 0/1 into a
 * boolean. */
async function agentActive(agentId: string): Promise<boolean> {
  const [row] = await suite.db
    .select({ active: printAgents.active })
    .from(printAgents)
    .where(eq(printAgents.id, agentId));
  return row!.active;
}

/** `joinAndAccept` mints only human-enrolled agents (`node_id` null), so a self-enrolled one is
 * inserted directly. `node_id` is unique, so each call needs a fresh one. */
async function seedNodeAgent(nodeId: string): Promise<string> {
  const [row] = await suite.db
    .insert(printAgents)
    .values({
      name: "Self-enrolled",
      nodeId,
      tokenHash: "x",
    })
    .returning({ id: printAgents.id });
  return row!.id;
}

describe("Print API — the agent lifecycle end to end", () => {
  it("enrol → claim (the status written inside the request) → report done", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app, "Kitchen");
    const printerId = await createPrinter(app, agentId, "Real kitchen");
    const jobId = await enqueue(printerId, new Uint8Array([0x41, 0x42]));

    const claim = await send(app, "POST", "/print-api/agent/jobs", { bearer: token });
    expect(claim.status).toBe(200);
    expect(((await claim.json()) as { jobs: { id: string }[] }).jobs.map((j) => j.id)).toEqual([
      jobId,
    ]);

    const seen = await suite.db.execute<{ status: string }>(
      sql`select status from print_jobs where id = ${jobId}`,
    );
    expect(seen.rows[0]!.status).toBe("printing");

    const report = await send(app, "POST", `/print-api/agent/jobs/${jobId}/result`, {
      bearer: token,
      body: { status: "done" },
    });
    expect(report.status).toBe(204);
    const done = await suite.db.execute<{ status: string; delivered_at: string | null }>(
      sql`select status, delivered_at from print_jobs where id = ${jobId}`,
    );
    expect(done.rows[0]!.status).toBe("done");
    expect(done.rows[0]!.delivered_at).not.toBeNull();
  });

  it("derived eligibility: a usb job is NOT claimed by a box that cannot see its key", async () => {
    const app = mountApp();
    const mine = await joinAndAccept(app, "Mine");
    const serial = `SN-${randomUUID()}`;
    const usbPrinter = await createUsbPrinter(app, serial, "Other USB");
    const jobId = await enqueue(usbPrinter, new Uint8Array([1]));

    const res = await send(app, "POST", "/print-api/agent/jobs", {
      bearer: mine.token,
      body: { visible: [], scanned: [] },
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { jobs: unknown[] }).jobs).toHaveLength(0);
    const untouched = await suite.db.execute<{ status: string }>(
      sql`select status from print_jobs where id = ${jobId}`,
    );
    expect(untouched.rows[0]!.status).toBe("queued");
  });

  it("persists the agent host and edits names", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app, "Name before edit");
    const pulled = await send(app, "POST", "/print-api/agent/jobs", {
      bearer: token,
      body: { visible: [], scanned: [], host: "kitchen.local" },
    });
    expect(pulled.status).toBe(200);
    const edited = await send(app, "PATCH", `/management-api/print-agents/${agentId}`, {
      cookie: managerCookie,
      body: { name: "Kitchen" },
    });
    expect(edited.status).toBe(204);
    const listed = await send(app, "GET", "/management-api/print-agents", {
      cookie: managerCookie,
    });
    expect(await listed.json()).toContainEqual(
      expect.objectContaining({ id: agentId, name: "Kitchen", host: "kitchen.local" }),
    );
  });

  it("expires a visible report before the open discovery list drops it", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app, "Inventory expiry");
    const localKey = randomUUID();
    const reported = performance.now();
    const time = vi.spyOn(performance, "now").mockReturnValue(reported);
    try {
      expect(
        (
          await send(app, "POST", "/management-api/printer-discovery/start", {
            cookie: managerCookie,
            body: {},
          })
        ).status,
      ).toBe(200);
      expect(
        (
          await send(app, "POST", "/print-api/agent/jobs", {
            bearer: token,
            body: { visible: [{ transport: "usb", localKey }], scanned: [] },
          })
        ).status,
      ).toBe(200);
      const read = async () => {
        const response = await send(app, "GET", "/management-api/discovered-printers", {
          cookie: managerCookie,
        });
        expect(response.status).toBe(200);
        return ((await response.json()) as { localKey?: string }[]).find(
          (row) => row.localKey === localKey,
        );
      };
      expect(await read()).toMatchObject({ seenNow: true });
      time.mockReturnValue(reported + 15_001);
      expect(await read()).toMatchObject({ seenNow: false });
    } finally {
      time.mockRestore();
    }
  });

  it("discovered-printers reads registered keys + agent names", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app, "Inventory");
    const registered = `SN-${randomUUID()}`;
    const unregistered = `SN-${randomUUID()}`;
    await send(app, "POST", "/print-api/agent/jobs", {
      bearer: token,
      body: {
        visible: [
          { transport: "usb", localKey: registered, make: "Epson" },
          { transport: "usb", localKey: unregistered },
        ],
        scanned: [],
      },
    });
    await createUsbPrinter(app, registered, "Registered");

    const res = await send(app, "GET", "/management-api/discovered-printers", {
      cookie: managerCookie,
    });
    expect(res.status).toBe(200);
    const rows = (await res.json()) as {
      agentId: string;
      agentName: string | null;
      localKey?: string;
      alreadyRegistered: boolean;
    }[];
    expect(rows.find((r) => r.localKey === registered)).toMatchObject({
      agentId,
      agentName: "Inventory",
      alreadyRegistered: true,
    });
    expect(rows.find((r) => r.localKey === unregistered)).toMatchObject({
      alreadyRegistered: false,
    });
  });

  it("a REVOKED agent fails the claim instantly (401)", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app, "Revocable");
    await createPrinter(app, agentId, "Revocable printer");
    expect((await send(app, "POST", "/print-api/agent/jobs", { bearer: token })).status).toBe(200);

    const revoke = await send(app, "POST", `/management-api/print-agents/${agentId}/revoke`, {
      cookie: managerCookie,
    });
    expect(revoke.status).toBe(204);
    const afterRevoke = await send(app, "POST", "/print-api/agent/jobs", { bearer: token });
    expect(afterRevoke.status).toBe(401);
  });

  it("the management routes require hardware.manage — 401 unauth, 403 staff, 200 manager (gate proven by deletion)", async () => {
    // A `staff`-role session holds no `hardware.manage`.
    const app = mountApp();

    const unauth = await send(app, "GET", "/management-api/printers");
    expect(unauth.status).toBe(401);
    expect((await unauth.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management_session.required" },
    });

    const staff = await send(app, "GET", "/management-api/print-agents", { cookie: staffCookie });
    expect(staff.status).toBe(403);
    expect((await staff.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "authorization.not_permitted" },
    });

    const manager = await send(app, "GET", "/management-api/print-agents", {
      cookie: managerCookie,
    });
    expect(manager.status).toBe(200);
  });

  it("the discovery routes require hardware.manage — 401 unauth, 403 staff, 2xx manager (gate proven by deletion)", async () => {
    const app = mountApp();
    const routes = [
      { method: "POST", path: "/management-api/printer-discovery/start" },
      { method: "POST", path: "/management-api/printer-discovery/renew" },
      { method: "POST", path: "/management-api/printer-discovery/probe" },
      { method: "GET", path: "/management-api/discovered-printers" },
    ] as const;

    const { token } = await joinAndAccept(app, "Discovery gate");
    const refusedRenew = await send(app, "POST", "/management-api/printer-discovery/renew", {
      cookie: staffCookie,
    });
    expect(refusedRenew.status).toBe(403);
    const pulled = await send(app, "POST", "/print-api/agent/jobs", { bearer: token });
    expect(pulled.status).toBe(200);
    expect(
      ((await pulled.json()) as { discoveryExpiresInMs: number | null }).discoveryExpiresInMs,
    ).toBeNull();

    for (const { method, path } of routes) {
      const body = path.endsWith("/probe") ? { host: "192.168.20.247", port: 9100 } : undefined;
      const unauth = await send(app, method, path, { body });
      expect(unauth.status).toBe(401);
      expect((await unauth.json()) as { error: { code: string } }).toMatchObject({
        error: { code: "management_session.required" },
      });

      const staff = await send(app, method, path, { cookie: staffCookie, body });
      expect(staff.status).toBe(403);
      expect((await staff.json()) as { error: { code: string } }).toMatchObject({
        error: { code: "authorization.not_permitted" },
      });

      const manager = await send(app, method, path, {
        cookie: managerCookie,
        body,
      });
      expect(manager.status).toBe(200);
    }
  });

  it("Bluetooth Pair requires hardware.manage — 401 unauth, 403 staff, 202 manager", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app, "Bluetooth");
    const address = "0A:1B:2C:3D:4E:5F";
    const pulled = await send(app, "POST", "/print-api/agent/jobs", {
      bearer: token,
      body: {
        scanned: [{ transport: "bluetooth", localKey: address }],
      },
    });
    expect(pulled.status).toBe(200);
    const path = `/management-api/print-agents/${agentId}/bluetooth/pair`;
    const body = { address, pin: "0000" };
    const unauth = await send(app, "POST", path, { body });
    expect(unauth.status).toBe(401);
    expect((await unauth.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management_session.required" },
    });
    const staff = await send(app, "POST", path, { cookie: staffCookie, body });
    expect(staff.status).toBe(403);
    expect((await staff.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "authorization.not_permitted" },
    });
    const manager = await send(app, "POST", path, { cookie: managerCookie, body });
    expect(manager.status).toBe(202);
    const result = (await manager.json()) as { command: { id: string } };
    expect(result).toMatchObject({ command: { address, state: "pending" } });
  });

  it("allow-again reactivates a revoked agent (hardware.manage)", async () => {
    const app = mountApp();
    const { agentId } = await joinAndAccept(app, "Reactivable");
    const revoke = await send(app, "POST", `/management-api/print-agents/${agentId}/revoke`, {
      cookie: managerCookie,
    });
    expect(revoke.status).toBe(204);
    expect(await agentActive(agentId)).toBe(false);

    const allow = await send(app, "POST", `/management-api/print-agents/${agentId}/allow`, {
      cookie: managerCookie,
    });
    expect(allow.status).toBe(204);
    expect(await agentActive(agentId)).toBe(true);
  });

  it("allow-again on an unknown id is agent.not_found (404)", async () => {
    const app = mountApp();
    const res = await send(app, "POST", `/management-api/print-agents/${randomUUID()}/allow`, {
      cookie: managerCookie,
    });
    expect(res.status).toBe(404);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "agent.not_found" },
    });
  });

  it("the agents list carries node provenance", async () => {
    const app = mountApp();
    const someNode = randomUUID();
    const id = await seedNodeAgent(someNode);
    const res = await send(app, "GET", "/management-api/print-agents", { cookie: managerCookie });
    expect(res.status).toBe(200);
    const rows = (await res.json()) as Array<{ id: string; nodeId: string | null }>;
    expect(rows.find((r) => r.id === id)?.nodeId).toBe(someNode);
  });

  it("uses the membership chart only to identify the serving spare and its address", async () => {
    const spareNode = randomUUID();
    const evictedNode = randomUUID();
    const revokedNode = randomUUID();
    const chart = (address: string) =>
      signedMembershipDoc(1, {
        signerNodeId: venueNodeId,
        nodes: [
          { nodeId: venueNodeId, contactUrl: "https://main.local", standing: "serving-primary" },
          { nodeId: spareNode, contactUrl: address, standing: "serving-secondary" },
          { nodeId: evictedNode, contactUrl: "https://old.local", standing: "evicted" },
        ],
        revoked: [revokedNode],
      });
    const readMembership = vi.fn(async () => chart(""));
    readMembership.mockResolvedValueOnce(chart("https://spare.local:8443/path"));
    const app = mountApp(undefined, noopLog, readMembership);
    const main = await seedNodeAgent(venueNodeId);
    const spare = await seedNodeAgent(spareNode);
    const evicted = await seedNodeAgent(evictedNode);
    const revoked = await seedNodeAgent(revokedNode);
    const { agentId: independent } = await joinAndAccept(app, "Independent agent");
    const path = "/management-api/print-agents";

    expect((await send(app, "GET", path, { cookie: staffCookie })).status).toBe(403);
    expect(readMembership).not.toHaveBeenCalled();
    const withAddress = await send(app, "GET", path, { cookie: managerCookie });
    expect(withAddress.status).toBe(200);
    expect(await withAddress.json()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: main, onThisBox: true, spare: null }),
        expect.objectContaining({
          id: spare,
          onThisBox: false,
          spare: { address: "spare.local:8443" },
        }),
        expect.objectContaining({ id: evicted, onThisBox: false, spare: null }),
        expect.objectContaining({ id: revoked, onThisBox: false, spare: null }),
        expect.objectContaining({ id: independent, onThisBox: false, spare: null }),
      ]),
    );
    expect(readMembership).toHaveBeenCalledTimes(1);

    const withoutAddress = await send(app, "GET", path, { cookie: managerCookie });
    expect(withoutAddress.status).toBe(200);
    expect(await withoutAddress.json()).toContainEqual(
      expect.objectContaining({ id: spare, onThisBox: false, spare: { address: null } }),
    );
    expect(readMembership).toHaveBeenCalledTimes(2);

    readMembership.mockRejectedValueOnce(new Error("Membership read failed"));
    const withoutChart = await send(app, "GET", path, { cookie: managerCookie });
    expect(withoutChart.status).toBe(200);
    expect(await withoutChart.json()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: main, onThisBox: true, spare: null }),
        expect.objectContaining({ id: spare, onThisBox: false, spare: null }),
      ]),
    );
  });
});

describe("Station ↔ printer mapping routes (hardware.manage)", () => {
  it("attaches, lists both directions, is idempotent, and detaches a pair as a manager", async () => {
    const app = mountApp();
    const agent = await joinAndAccept(app, "Mapping agent");
    const printerId = await createPrinter(app, agent.agentId, "Mapping printer");
    const stationId = await seedStation(`Kitchen ${randomUUID()}`);
    const at = `/management-api/stations/${stationId}/printers/${printerId}`;
    const byStation = `/management-api/stations/${stationId}/printers`;
    const byPrinter = `/management-api/printers/${printerId}/stations`;

    expect((await send(app, "POST", at, { cookie: managerCookie })).status).toBe(204);

    const station = (await (
      await send(app, "GET", byStation, { cookie: managerCookie })
    ).json()) as { stationId: string; printerId: string }[];
    expect(station).toContainEqual({ stationId, printerId });
    const printer = (await (
      await send(app, "GET", byPrinter, { cookie: managerCookie })
    ).json()) as { stationId: string; printerId: string }[];
    expect(printer).toContainEqual({ stationId, printerId });

    expect((await send(app, "POST", at, { cookie: managerCookie })).status).toBe(204);
    expect(
      ((await (await send(app, "GET", byStation, { cookie: managerCookie })).json()) as unknown[])
        .length,
    ).toBe(1);

    expect((await send(app, "DELETE", at, { cookie: managerCookie })).status).toBe(204);
    expect(
      ((await (await send(app, "GET", byStation, { cookie: managerCookie })).json()) as unknown[])
        .length,
    ).toBe(0);
    expect(
      ((await (await send(app, "GET", byPrinter, { cookie: managerCookie })).json()) as unknown[])
        .length,
    ).toBe(0);
  });

  it("404s an unknown station/printer and 400s a malformed id (shared.invalid_id)", async () => {
    const app = mountApp();
    const agent = await joinAndAccept(app, "Miss agent");
    const printerId = await createPrinter(app, agent.agentId, "Miss printer");
    const stationId = await seedStation(`Counter ${randomUUID()}`);

    const noStation = await send(
      app,
      "POST",
      `/management-api/stations/${randomUUID()}/printers/${printerId}`,
      { cookie: managerCookie },
    );
    expect(noStation.status).toBe(404);
    expect(await noStation.json()).toMatchObject({ error: { code: "station.not_found" } });

    const noPrinter = await send(
      app,
      "POST",
      `/management-api/stations/${stationId}/printers/${randomUUID()}`,
      { cookie: managerCookie },
    );
    expect(noPrinter.status).toBe(404);
    expect(await noPrinter.json()).toMatchObject({ error: { code: "printer.not_found" } });

    const malformed = await send(
      app,
      "POST",
      `/management-api/stations/not-a-uuid/printers/${printerId}`,
      { cookie: managerCookie },
    );
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toMatchObject({ error: { code: "shared.invalid_id" } });
  });

  it("require hardware.manage — 401 unauth, 403 staff, 204 manager (gate proven by deletion via the shared `gated`)", async () => {
    const app = mountApp();
    const agent = await joinAndAccept(app, "Gate agent");
    const printerId = await createPrinter(app, agent.agentId, "Gate printer");
    const stationId = await seedStation(`Plancha ${randomUUID()}`);
    const at = `/management-api/stations/${stationId}/printers/${printerId}`;

    const unauth = await send(app, "GET", `/management-api/stations/${stationId}/printers`);
    expect(unauth.status).toBe(401);
    expect(await unauth.json()).toMatchObject({
      error: { code: "management_session.required" },
    });

    const staff = await send(app, "POST", at, { cookie: staffCookie });
    expect(staff.status).toBe(403);
    expect(await staff.json()).toMatchObject({
      error: { code: "authorization.not_permitted" },
    });

    const manager = await send(app, "POST", at, { cookie: managerCookie });
    expect(manager.status).toBe(204);
  });
});

describe("Receipt-printer and drawer config routes (hardware.manage)", () => {
  it("has no till list, and no per-till receipt printer or drawer route", async () => {
    const app = mountApp();
    const tillId = randomUUID();
    for (const [method, route, body] of [
      ["GET", "/management-api/tills", undefined],
      ["PATCH", `/management-api/tills/${tillId}/receipt-printer`, { printerId: null }],
      ["PATCH", `/management-api/tills/${tillId}/opens-drawer`, { opensDrawer: false }],
    ] as const) {
      const res = await send(app, method, route, { cookie: managerCookie, body });
      expect(res.status).toBe(404);
    }
  });

  it("GET /management-api/printer-profiles names each profile offering a printer on either list, once, ordered by profile name then printer id", async () => {
    const app = mountApp();
    const agent = await joinAndAccept(app, "Offers agent");
    const counter = await createPrinter(app, agent.agentId, "Counter");
    const portable = await createPrinter(app, agent.agentId, "Portable");
    const profileRows = await seedDeviceProfiles(suite.db, [
      { name: `Waiters ${randomUUID()}`, formFactor: "pos" },
      { name: `Bar ${randomUUID()}`, formFactor: "pos" },
      { name: `Kitchen ${randomUUID()}`, formFactor: "kds" },
    ]);
    const [waiters, bar] = profileRows;
    await setPrinterListsForTest(suite.db, bar!.id, {
      receipt: { ids: [counter], defaultId: null },
      payment_slip: { ids: [counter], defaultId: null },
    });
    await setPrinterListsForTest(suite.db, waiters!.id, {
      payment_slip: { ids: [portable, counter], defaultId: null },
    });

    const res = await send(app, "GET", "/management-api/printer-profiles", {
      cookie: managerCookie,
    });
    expect(res.status).toBe(200);
    const mine = new Set([counter, portable]);
    const offers = ((await res.json()) as { printerId: string }[]).filter((o) =>
      mine.has(o.printerId),
    );
    expect(offers).toEqual([
      {
        printerId: counter,
        pagePrinterId: null,
        profileId: bar!.id,
        profileName: bar!.name,
        roles: ["receipt", "payment_slip"],
        departmentId: null,
        departmentName: null,
      },
      ...[counter, portable].sort().map((printerId) => ({
        printerId,
        pagePrinterId: null,
        profileId: waiters!.id,
        profileName: waiters!.name,
        roles: ["payment_slip"],
        departmentId: null,
        departmentName: null,
      })),
    ]);
  });

  it("GET /management-api/printer-profiles lists a receipt printer and a page printer on an invoice list", async () => {
    const app = mountApp();
    const agent = await joinAndAccept(app, "Invoice offers agent");
    const counter = await createPrinter(app, agent.agentId, "Counter");
    const officeId = await insertA4Printer(suite.db, {
      name: "Office",
      host: `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
    });
    const [invoices] = await seedDeviceProfiles(suite.db, {
      name: `Invoices ${randomUUID()}`,
      formFactor: "pos",
    });
    await setPrinterListsForTest(suite.db, invoices!.id, {
      invoice: { ids: [officeId, counter], defaultId: null },
    });

    const res = await send(app, "GET", "/management-api/printer-profiles", {
      cookie: managerCookie,
    });
    expect(res.status).toBe(200);
    const offers = (await res.json()) as { printerId: string | null; profileId: string }[];
    const row = { profileId: invoices!.id, profileName: invoices!.name, roles: ["invoice"] };
    const noDepartment = { departmentId: null, departmentName: null };
    expect(offers.filter((o) => o.profileId === invoices!.id)).toEqual([
      { printerId: null, pagePrinterId: officeId, ...row, ...noDepartment },
      { printerId: counter, pagePrinterId: null, ...row, ...noDepartment },
    ]);
  });

  it("GET /management-api/printer-profiles requires hardware.manage — 401 unauth, 403 staff, 200 manager", async () => {
    const app = mountApp();
    const unauth = await send(app, "GET", "/management-api/printer-profiles");
    expect(unauth.status).toBe(401);
    const staff = await send(app, "GET", "/management-api/printer-profiles", {
      cookie: staffCookie,
    });
    expect(staff.status).toBe(403);
    expect(await staff.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
    const manager = await send(app, "GET", "/management-api/printer-profiles", {
      cookie: managerCookie,
    });
    expect(manager.status).toBe(200);
  });

  it("GET /management-api/printer-profiles gives each profile's roles for a printer once, with its department", async () => {
    const app = mountApp();
    const agent = await joinAndAccept(app, "Roles agent");
    const printer = await createPrinter(app, agent.agentId, "Terrace counter");
    const [terrace] = await suite.db
      .insert(departments)
      .values({ name: "Terrace", tradingName: "Terrace" })
      .returning({ id: departments.id });
    const zone = await seedZone(suite.db, { name: `Terrace zone ${randomUUID()}` });
    const [till, display] = await seedDeviceProfiles(suite.db, [
      { name: `Terrace till ${randomUUID()}`, formFactor: "pos" },
      { name: `Pass display ${randomUUID()}`, formFactor: "kds" },
    ]);
    await suite.db
      .update(deviceProfiles)
      .set({
        orderDepartmentId: terrace!.id,
        orderStartingZoneId: zone!.id,
      })
      .where(eq(deviceProfiles.id, till!.id));
    await setPrinterListsForTest(suite.db, till!.id, {
      cash_drawer: { ids: [printer], defaultId: null },
      receipt: { ids: [printer], defaultId: null },
    });
    await setPrinterListsForTest(suite.db, display!.id, {
      receipt: { ids: [printer], defaultId: null },
    });

    const res = await send(app, "GET", "/management-api/printer-profiles", {
      cookie: managerCookie,
    });
    expect(res.status).toBe(200);
    const offers = ((await res.json()) as { printerId: string | null }[]).filter(
      (o) => o.printerId === printer,
    );
    expect(offers).toEqual(
      [
        {
          printerId: printer,
          pagePrinterId: null,
          profileId: till!.id,
          profileName: till!.name,
          roles: ["receipt", "cash_drawer"],
          departmentId: terrace!.id,
          departmentName: "Terrace",
        },
        {
          printerId: printer,
          pagePrinterId: null,
          profileId: display!.id,
          profileName: display!.name,
          roles: ["receipt"],
          departmentId: null,
          departmentName: null,
        },
      ].sort((a, b) => a.profileName.localeCompare(b.profileName)),
    );
  });

  it("GET /management-api/printer-profiles leaves out a retired profile", async () => {
    const app = mountApp();
    const agent = await joinAndAccept(app, "Retired agent");
    const printer = await createPrinter(app, agent.agentId, "Old counter");
    const [live, retired] = await seedDeviceProfiles(suite.db, [
      { name: `Live ${randomUUID()}`, formFactor: "pos" },
      { name: `Retired ${randomUUID()}`, formFactor: "pos", retiredAt: nowIso() },
    ]);
    await setPrinterListsForTest(suite.db, live!.id, {
      receipt: { ids: [printer], defaultId: null },
    });
    await setPrinterListsForTest(suite.db, retired!.id, {
      receipt: { ids: [printer], defaultId: null },
    });

    const res = await send(app, "GET", "/management-api/printer-profiles", {
      cookie: managerCookie,
    });
    expect(res.status).toBe(200);
    const profileIds = ((await res.json()) as { printerId: string | null; profileId: string }[])
      .filter((o) => o.printerId === printer)
      .map((o) => o.profileId);
    expect(profileIds).toEqual([live!.id]);
  });

  it("GET /management-api/printer-stations names each station printing to each printer", async () => {
    const app = mountApp();
    const agent = await joinAndAccept(app, "Stations agent");
    const grill = await createPrinter(app, agent.agentId, "Grill printer");
    const bar = await createPrinter(app, agent.agentId, "Bar printer");
    const suffix = randomUUID();
    const zeta = await seedStation(`Zeta ${suffix}`);
    const alpha = await seedStation(`Alpha ${suffix}`);
    await attachStationPrinterForTest(suite.db, zeta, grill);
    await attachStationPrinterForTest(suite.db, alpha, grill);
    await attachStationPrinterForTest(suite.db, alpha, bar);

    const res = await send(app, "GET", "/management-api/printer-stations", {
      cookie: managerCookie,
    });
    expect(res.status).toBe(200);
    const mine = new Set([grill, bar]);
    const rows = ((await res.json()) as { printerId: string }[]).filter((r) =>
      mine.has(r.printerId),
    );
    expect(rows).toEqual([
      ...[grill, bar]
        .sort()
        .map((printerId) => ({ printerId, stationId: alpha, stationName: `Alpha ${suffix}` })),
      { printerId: grill, stationId: zeta, stationName: `Zeta ${suffix}` },
    ]);
  });

  it("GET /management-api/printer-stations leaves out a deleted station still holding a printer", async () => {
    const app = mountApp();
    const agent = await joinAndAccept(app, "Deleted station agent");
    const printer = await createPrinter(app, agent.agentId, "Pass printer");
    const live = await seedStation(`Live ${randomUUID()}`);
    const deleted = await seedStation(`Deleted ${randomUUID()}`);
    await attachStationPrinterForTest(suite.db, live, printer);
    await attachStationPrinterForTest(suite.db, deleted, printer);
    await suite.db
      .update(kitchenStations)
      .set({ active: false })
      .where(eq(kitchenStations.id, deleted));

    const res = await send(app, "GET", "/management-api/printer-stations", {
      cookie: managerCookie,
    });
    expect(res.status).toBe(200);
    const stationIds = ((await res.json()) as { printerId: string; stationId: string }[])
      .filter((r) => r.printerId === printer)
      .map((r) => r.stationId);
    expect(stationIds).toEqual([live]);
  });

  it("GET /management-api/printer-stations requires hardware.manage — 401 unauth, 403 staff, 200 manager", async () => {
    const app = mountApp();
    const unauth = await send(app, "GET", "/management-api/printer-stations");
    expect(unauth.status).toBe(401);
    expect(await unauth.json()).toMatchObject({ error: { code: "management_session.required" } });
    const staff = await send(app, "GET", "/management-api/printer-stations", {
      cookie: staffCookie,
    });
    expect(staff.status).toBe(403);
    expect(await staff.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
    const manager = await send(app, "GET", "/management-api/printer-stations", {
      cookie: managerCookie,
    });
    expect(manager.status).toBe(200);
  });
});

it("reports the newer failed attempt on an older document until another document prints", async () => {
  const app = mountApp();
  const { agentId, token } = await joinAndAccept(app, "Attempt reporter");
  const printerId = await createUsbPrinter(app, randomUUID(), "Attempt history");
  const old = await enqueue(printerId, new Uint8Array([1]));
  const newer = await enqueue(printerId, new Uint8Array([2]));
  const earlierSuccess = "2026-11-18T12:00:00.000Z";
  await suite.db
    .update(printJobs)
    .set({
      status: "printing",
      claimedBy: agentId,
      attempts: 1,
    })
    .where(eq(printJobs.id, old));
  await suite.db
    .update(printJobs)
    .set({
      status: "done",
      claimedBy: agentId,
      deliveredAt: earlierSuccess,
    })
    .where(eq(printJobs.id, newer));
  const result = await send(app, "POST", `/print-api/agent/jobs/${old}/result`, {
    bearer: token,
    body: { status: "failed", error: "print_job.stopped_answering" },
  });
  expect(result.status).toBe(204);

  const readPrinter = async () => {
    const response = await send(app, "GET", "/management-api/printers", { cookie: managerCookie });
    expect(response.status).toBe(200);
    const rows = (await response.json()) as { id: string; lastDeliveryFailureAt: string }[];
    return rows.find((row) => row.id === printerId)!;
  };
  const failed = await readPrinter();
  expect(failed).toMatchObject({
    lastDeliveryFailure: "print_job.stopped_answering",
    lastDeliveryFailureAt: expect.any(String),
    lastPrintAt: earlierSuccess,
  });
  const later = new Date(Date.parse(failed.lastDeliveryFailureAt) + 1).toISOString();
  await suite.db.insert(printJobs).values({
    printerId,
    payload: new Uint8Array([3]),
    kind: "drawer",
    status: "done",
    deliveredAt: later,
  });
  expect(await readPrinter()).toMatchObject({
    lastDeliveryFailure: "print_job.stopped_answering",
    lastPrintAt: earlierSuccess,
  });
  await suite.db.update(printJobs).set({ deliveredAt: later }).where(eq(printJobs.id, newer));
  expect(await readPrinter()).toMatchObject({
    lastDeliveryFailure: null,
    lastDeliveryFailureAt: null,
    lastPrintAt: later,
  });

  await suite.db
    .update(printJobs)
    .set({ deliveredAt: earlierSuccess })
    .where(eq(printJobs.id, newer));
  await suite.db
    .update(printJobs)
    .set({ status: "done", deliveredAt: failed.lastDeliveryFailureAt })
    .where(eq(printJobs.id, old));
  expect(await readPrinter()).toMatchObject({
    lastDeliveryFailure: null,
    lastDeliveryFailureAt: null,
    lastPrintAt: failed.lastDeliveryFailureAt,
  });
});

it("delivers enqueue and agent completion events with fresh printer aggregates", async () => {
  const app = mountApp();
  const bus = new LiveEvents();
  mountLiveApi(app, { db: suite.db, bus, resourceTypes: ["printers", "print_jobs"] }, noopLog);
  const { agentId, token } = await joinAndAccept(app, "Live agent");
  const printerId = await createPrinter(app, agentId, "Live printer");
  await installChangeFeed(suite.db, CORE_CHANGE_SOURCES);
  const unsubscribe = subscribeToChanges(changeSubscriber(bus, noopLog));
  const url = `/management-api/events?resources=${encodeURIComponent(JSON.stringify([{ type: "printers", id: printerId }]))}`;
  const response = await send(app, "GET", url, { cookie: managerCookie });
  const reader = response.body!.getReader();
  const changes: string[] = [];
  const reading = (async () => {
    for (;;) {
      const next = await reader.read();
      if (next.done) return;
      const text = new TextDecoder().decode(next.value);
      if (text.includes("event: change")) changes.push(text);
    }
  })();
  const printer = async (): Promise<{ pendingJobs: number; lastPrintAt: string | null }> => {
    const response = await send(app, "GET", "/management-api/printers", { cookie: managerCookie });
    const rows = (await response.json()) as {
      id: string;
      pendingJobs: number;
      lastPrintAt: string | null;
    }[];
    return rows.find((row) => row.id === printerId)!;
  };
  try {
    expect(await printer()).toMatchObject({ pendingJobs: 0, lastPrintAt: null });
    const jobId = await enqueue(printerId, new Uint8Array([65]));
    await vi.waitFor(() => expect(changes.length).toBeGreaterThan(0));
    expect(changes[0]).toContain(printerId);
    expect(changes[0]).not.toContain("payload");
    expect(await printer()).toMatchObject({ pendingJobs: 1, lastPrintAt: null });
    expect((await send(app, "POST", "/print-api/agent/jobs", { bearer: token })).status).toBe(200);
    await vi.waitFor(() => expect(changes.length).toBeGreaterThan(1));
    const count = changes.length;
    expect(
      (
        await send(app, "POST", `/print-api/agent/jobs/${jobId}/result`, {
          bearer: token,
          body: { status: "done" },
        })
      ).status,
    ).toBe(204);
    await vi.waitFor(() => expect(changes.length).toBeGreaterThan(count));
    expect(await printer()).toMatchObject({ pendingJobs: 0, lastPrintAt: expect.any(String) });
  } finally {
    await reader.cancel();
    await reading;
    unsubscribe();
    bus.close();
  }
});

describe("print job resend", () => {
  it("requires hardware.manage and copies the original bytes without changing its history", async () => {
    const app = mountApp();
    const printerId = await createUsbPrinter(app, randomUUID(), "Resend");
    const originalId = await enqueue(printerId, new Uint8Array([0, 255, 27, 64, 29, 86, 0]));
    await suite.db
      .update(printJobs)
      .set({ status: "done", deliveredAt: nowIso() })
      .where(eq(printJobs.id, originalId));
    const path = `/management-api/print-jobs/${originalId}/resend`;
    expect((await send(app, "POST", path)).status).toBe(401);
    const denied = await send(app, "POST", path, { cookie: staffCookie });
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({
      error: { code: "authorization.not_permitted", params: { permission: "hardware.manage" } },
    });
    const response = await send(app, "POST", path, { cookie: managerCookie });
    expect(response.status).toBe(202);
    const { jobId } = (await response.json()) as { jobId: string };
    expect(jobId).not.toBe(originalId);
    const rows = await suite.db.execute<{
      id: string;
      status: string;
      payload: string;
      attempts: number;
    }>(
      sql`select id, status, lower(hex(payload)) as payload, attempts from print_jobs where id in (${jobId}, ${originalId}) order by status`,
    );
    expect(rows.rows).toEqual([
      { id: originalId, status: "done", payload: "00ff1b401d5600", attempts: 0 },
      { id: jobId, status: "queued", payload: "00ff1b401d5600", attempts: 0 },
    ]);
    const listed = await send(app, "GET", "/management-api/print-jobs", { cookie: managerCookie });
    const jobs = (await listed.json()) as { id: string; canResend: boolean }[];
    expect(jobs.find((job) => job.id === originalId)?.canResend).toBe(true);
    expect(jobs.find((job) => job.id === jobId)?.canResend).toBe(false);
    const pending = await send(app, "POST", `/management-api/print-jobs/${jobId}/resend`, {
      cookie: managerCookie,
    });
    expect(pending.status).toBe(409);
    expect(await pending.json()).toMatchObject({ error: { code: "print_job.not_resendable" } });
    await suite.db.execute(sql`update print_jobs set kind = 'drawer' where id = ${originalId}`);
    const drawerResend = await send(app, "POST", path, { cookie: managerCookie });
    expect(drawerResend.status).toBe(409);
    expect(await drawerResend.json()).toMatchObject({
      error: { code: "print_job.not_resendable" },
    });
    const afterDrawer = await send(app, "GET", "/management-api/print-jobs", {
      cookie: managerCookie,
    });
    expect(
      ((await afterDrawer.json()) as { id: string; canResend: boolean }[]).find(
        (job) => job.id === originalId,
      ),
    ).toMatchObject({ canResend: false, printout: { kind: "cash_drawer" } });
    expect(
      (
        await send(app, "POST", `/management-api/print-jobs/${randomUUID()}/resend`, {
          cookie: managerCookie,
        })
      ).status,
    ).toBe(404);
  });

  it("requires hardware.manage and a well-formed printer when the resend names one", async () => {
    const app = mountApp();
    const printerId = await createUsbPrinter(app, randomUUID(), "Resend elsewhere");
    const originalId = await enqueue(printerId, new Uint8Array([27, 64]));
    await suite.db
      .update(printJobs)
      .set({ status: "done", deliveredAt: nowIso() })
      .where(eq(printJobs.id, originalId));
    const path = `/management-api/print-jobs/${originalId}/resend`;
    const body = { printerId: randomUUID() };
    const unauthenticated = await send(app, "POST", path, { body });
    expect(unauthenticated.status).toBe(401);
    expect(await unauthenticated.json()).toMatchObject({
      error: { code: "management_session.required" },
    });
    const denied = await send(app, "POST", path, { body, cookie: staffCookie });
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({
      error: { code: "authorization.not_permitted", params: { permission: "hardware.manage" } },
    });
    const malformed = await send(app, "POST", path, {
      body: { printerId: "not-a-uuid" },
      cookie: managerCookie,
    });
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "printerId" } },
    });
  });
});

describe("printer delete routes (hardware.manage)", () => {
  const NOW = new Date("2026-10-10T10:00:00.000Z");

  /** The rows a printer delete may change, and the history it must not add to. */
  async function printingRows(): Promise<Record<string, unknown[]>> {
    const out: Record<string, unknown[]> = {};
    for (const name of [
      "printers",
      "print_jobs",
      "invoice_deliveries",
      "devices",
      "device_profiles",
      "kitchen_stations",
      "drawer_opens",
      "receipt_reprints",
    ]) {
      out[name] = (
        await suite.db.execute(sql`select * from ${sql.identifier(name)} order by rowid`)
      ).rows;
    }
    return out;
  }

  /** A portable printer a station prints to, a profile defaults to, and a device chose and holds. */
  async function linkedPrinter(app: Hono) {
    const agent = await joinAndAccept(app, `Delete agent ${randomUUID()}`);
    const printerId = await createPrinter(app, agent.agentId, `Counter ${randomUUID()}`);
    const [printer] = await suite.db
      .update(printers)
      .set({ portable: true })
      .where(eq(printers.id, printerId))
      .returning({ name: printers.name });
    const stationName = `Grill ${randomUUID()}`;
    const stationId = await seedStation(stationName);
    await attachStationPrinterForTest(suite.db, stationId, printerId);
    const profileName = `Waiters ${randomUUID()}`;
    const [profile] = await seedDeviceProfiles(suite.db, {
      name: profileName,
      formFactor: "pos",
    });
    await setPrinterListsForTest(suite.db, profile!.id, {
      receipt: { ids: [printerId], defaultId: printerId },
    });
    const deviceLabel = `Handheld ${randomUUID()}`;
    const device = {
      id: (await seedDevice(suite.db, { label: deviceLabel, profileId: profile!.id })).deviceId,
    };
    await suite.db
      .update(devices)
      .set({ receiptPrinterId: printerId })
      .where(eq(devices.id, device.id));
    await holdPrinterForTest(suite.db, printerId, device!.id);
    const jobId = await enqueue(printerId, new Uint8Array([1]));
    const device_ = { id: device!.id, name: deviceLabel };
    const profile_ = { id: profile!.id, name: profileName };
    return {
      printerId,
      jobId,
      stationId,
      deviceId: device!.id,
      profileId: profile!.id,
      impact: (jobs: number) => ({
        target: { id: printerId, name: printer!.name },
        refusals: [],
        ends: [
          { key: "print_jobs", count: jobs, targets: [] },
          { key: "portable_holder", count: 1, targets: [device_] },
        ],
        removes: [
          { key: "device_receipt", count: 1, targets: [device_] },
          { key: "profile_receipt", count: 1, targets: [profile_] },
          { key: "profile_receipt_default", count: 1, targets: [profile_] },
          { key: "station_printers", count: 1, targets: [{ id: stationId, name: stationName }] },
        ],
      }),
    };
  }

  it("reads the impact, then deletes with the impact recomputed: work queued after the read is ended too", async () => {
    const app = mountApp(() => NOW);
    const p = await linkedPrinter(app);

    const read = await send(app, "GET", `/management-api/printers/${p.printerId}/delete-impact`, {
      cookie: managerCookie,
    });
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual(p.impact(1));

    const later = await enqueue(p.printerId, new Uint8Array([2]));
    const deleted = await send(app, "DELETE", `/management-api/printers/${p.printerId}`, {
      cookie: managerCookie,
    });
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toEqual(p.impact(2));

    const [row] = await suite.db
      .select({ active: printers.active, deletedAt: printers.deletedAt })
      .from(printers)
      .where(eq(printers.id, p.printerId));
    expect(row).toEqual({ active: false, deletedAt: NOW.toISOString() });
    for (const jobId of [p.jobId, later]) {
      const [job] = await suite.db
        .select({
          status: printJobs.status,
          attempts: printJobs.attempts,
          lastError: printJobs.lastError,
        })
        .from(printJobs)
        .where(eq(printJobs.id, jobId));
      expect(job).toEqual({
        status: "failed",
        attempts: MAX_DELIVERY_ATTEMPTS,
        lastError: PRINTER_DELETED,
      });
    }
    const [device] = await suite.db
      .select({ receipt: devices.receiptPrinterId })
      .from(devices)
      .where(eq(devices.id, p.deviceId));
    expect(device).toEqual({ receipt: null });
    expect(
      await suite.db
        .select({
          stationId: stationPrinterPairs.stationId,
          printerId: stationPrinterPairs.printerId,
        })
        .from(stationPrinterPairs)
        .where(eq(stationPrinterPairs.printerId, p.printerId)),
    ).toEqual([]);
    expect(
      await withTransaction(suite.db, (tx) => readProfilesListingPrinter(tx, p.printerId)),
    ).toEqual([]);
    expect(
      (await readPrinterHoldsForTest(suite.db)).filter((hold) => hold.printerId === p.printerId),
    ).toEqual([]);

    const before = await printingRows();
    for (const [method, path] of [
      ["GET", `/management-api/printers/${p.printerId}/delete-impact`],
      ["DELETE", `/management-api/printers/${p.printerId}`],
    ] as const) {
      const again = await send(app, method, path, { cookie: managerCookie });
      expect(again.status, method).toBe(404);
      expect(await again.json()).toMatchObject({
        error: { code: "printer.not_found", params: { id: p.printerId } },
      });
    }
    expect(await printingRows()).toEqual(before);
  });

  it("refuses unauthenticated, staff, malformed and unknown targets without writing", async () => {
    const app = mountApp(() => NOW);
    const p = await linkedPrinter(app);
    const before = await printingRows();

    for (const [method, path] of [
      ["GET", `/management-api/printers/${p.printerId}/delete-impact`],
      ["DELETE", `/management-api/printers/${p.printerId}`],
    ] as const) {
      const unauthenticated = await send(app, method, path);
      expect(unauthenticated.status, method).toBe(401);
      expect(await unauthenticated.json()).toMatchObject({
        error: { code: "management_session.required" },
      });
      const staff = await send(app, method, path, { cookie: staffCookie });
      expect(staff.status, method).toBe(403);
      expect(await staff.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
    }
    for (const [method, path] of [
      ["GET", "/management-api/printers/not-a-uuid/delete-impact"],
      ["DELETE", "/management-api/printers/not-a-uuid"],
    ] as const) {
      const malformed = await send(app, method, path, { cookie: managerCookie });
      expect(malformed.status, method).toBe(400);
      expect(await malformed.json()).toMatchObject({ error: { code: "shared.invalid_id" } });
    }
    const unknown = randomUUID();
    for (const [method, path] of [
      ["GET", `/management-api/printers/${unknown}/delete-impact`],
      ["DELETE", `/management-api/printers/${unknown}`],
    ] as const) {
      const missing = await send(app, method, path, { cookie: managerCookie });
      expect(missing.status, method).toBe(404);
      expect(await missing.json()).toMatchObject({
        error: { code: "printer.not_found", params: { id: unknown } },
      });
    }
    expect(await printingRows()).toEqual(before);
  });

  it("refuses the delete when the manager lost hardware.manage after reading the impact", async () => {
    const app = mountApp(() => NOW);
    const p = await linkedPrinter(app);
    const { personId, cookie } = await withTransaction(suite.db, async (tx) => {
      const [person] = await seedPersons(tx, {
        displayName: "Demoted",
        pinHash: hashPin("1234"),
        role: "manager",
      });
      const session = await startManagementSession(tx, {
        method: "password",
        personId: person!.id,
      });
      return { personId: person!.id, cookie: `${MANAGEMENT_COOKIE}=${session.token}` };
    });
    const read = await send(app, "GET", `/management-api/printers/${p.printerId}/delete-impact`, {
      cookie,
    });
    expect(read.status).toBe(200);
    await setBuiltInRoleForTest(suite.db, personId, "staff");
    const before = await printingRows();

    const deleted = await send(app, "DELETE", `/management-api/printers/${p.printerId}`, {
      cookie,
    });

    expect(deleted.status).toBe(403);
    expect(await deleted.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
    expect(await printingRows()).toEqual(before);
  });

  it("lets one of two concurrent deletes succeed and answers the other printer.not_found", async () => {
    const app = mountApp(() => NOW);
    const p = await linkedPrinter(app);

    const responses = await Promise.all(
      [0, 1].map(() =>
        send(app, "DELETE", `/management-api/printers/${p.printerId}`, { cookie: managerCookie }),
      ),
    );

    expect(responses.map((r) => r.status).sort()).toEqual([200, 404]);
    const refused = responses.find((r) => r.status === 404)!;
    expect(await refused.json()).toMatchObject({ error: { code: "printer.not_found" } });
    const succeeded = responses.find((r) => r.status === 200)!;
    expect(await succeeded.json()).toEqual(p.impact(1));
  });

  describe("every by-id route naming a deleted printer", () => {
    type Call = [string, "GET" | "POST" | "PUT" | "PATCH" | "DELETE", string, unknown?];

    async function deletedPrinterCalls(app: Hono) {
      const p = await linkedPrinter(app);
      const otherStation = await seedStation(`Fryer ${randomUUID()}`);
      await suite.db.update(printJobs).set({ status: "done" }).where(eq(printJobs.id, p.jobId));
      const deleted = await send(app, "DELETE", `/management-api/printers/${p.printerId}`, {
        cookie: managerCookie,
      });
      expect(deleted.status).toBe(200);
      const printer = `/management-api/printers/${p.printerId}`;
      const calls: Call[] = [
        ["empty edit", "PATCH", printer, {}],
        ["rename", "PATCH", printer, { name: "Brought back" }],
        ["connection", "PATCH", printer, { host: "10.0.0.10", port: 9100 }],
        ["paper", "PATCH", printer, { paperWidth: "58mm", resolution: "180dpi" }],
        ["drawer", "PATCH", printer, { hasCashDrawer: true }],
        ["portable unchanged", "PATCH", printer, { portable: true }],
        ["portable changed", "PATCH", printer, { portable: false }],
        [
          "station attach",
          "POST",
          `/management-api/stations/${otherStation}/printers/${p.printerId}`,
        ],
        [
          "station detach",
          "DELETE",
          `/management-api/stations/${p.stationId}/printers/${p.printerId}`,
        ],
        ["stations by printer", "GET", `/management-api/printers/${p.printerId}/stations`],
        ["every station", "POST", `/management-api/printers/${p.printerId}/stations`],
        ["test print", "POST", `${printer}/test-print`],
        ["test page", "POST", `${printer}/print-test-page`],
        [
          "sample receipt",
          "POST",
          `${printer}/sample-receipt`,
          { paperWidth: "80mm", resolution: "203dpi" },
        ],
        ["test drawer", "POST", `${printer}/test-drawer`],
        ["original resend", "POST", `/management-api/print-jobs/${p.jobId}/resend`],
      ];
      return { p, calls };
    }

    it("answers each with printer.not_found and writes no row, job or audit", async () => {
      const app = mountApp(() => NOW);
      const { p, calls } = await deletedPrinterCalls(app);
      const before = await printingRows();

      for (const [label, method, path, body] of calls) {
        const res = await send(app, method, path, {
          cookie: managerCookie,
          ...(body === undefined ? {} : { body }),
        });
        const text = await res.text();
        expect([label, res.status, text === "" ? null : JSON.parse(text)]).toEqual([
          label,
          label === "station list" ? 400 : 404,
          { error: { code: "printer.not_found", params: { id: p.printerId } } },
        ]);
      }
      expect(await printingRows()).toEqual(before);
    });

    it("still edits, lists and detaches a system-switched-off printer that is not deleted", async () => {
      const app = mountApp(() => NOW);
      const p = await linkedPrinter(app);
      const printer = `/management-api/printers/${p.printerId}`;
      await suite.db.update(printers).set({ active: false }).where(eq(printers.id, p.printerId));

      for (const [label, method, path, body, status] of [
        ["rename", "PATCH", printer, { name: `Renamed ${randomUUID()}` }, 204],
        ["portable", "PATCH", printer, { portable: false }, 204],
        [
          "stations by printer",
          "GET",
          `/management-api/printers/${p.printerId}/stations`,
          undefined,
          200,
        ],
        [
          "station detach",
          "DELETE",
          `/management-api/stations/${p.stationId}/printers/${p.printerId}`,
          undefined,
          204,
        ],
      ] as const) {
        const res = await send(app, method, path, {
          cookie: managerCookie,
          ...(body === undefined ? {} : { body }),
        });
        expect([label, res.status]).toEqual([label, status]);
      }
      const [row] = await suite.db
        .select({ active: printers.active, portable: printers.portable })
        .from(printers)
        .where(eq(printers.id, p.printerId));
      expect(row).toEqual({ active: false, portable: false });
      expect(
        await suite.db
          .select({
            stationId: stationPrinterPairs.stationId,
            printerId: stationPrinterPairs.printerId,
          })
          .from(stationPrinterPairs)
          .where(eq(stationPrinterPairs.printerId, p.printerId)),
      ).toEqual([]);
    });
  });
});

it("restores a receipt printer and appends its assignments only if every station is active", async () => {
  const app = mountApp();
  const localKey = randomUUID();
  const printerId = await createUsbPrinter(app, localKey, "Saved printer");
  const existing = await createUsbPrinter(app, randomUUID(), "Existing printer");
  const stationId = await seedStation("Active counter");
  const retiredId = await seedStation("Quiet counter");
  const [profile] = await seedDeviceProfiles(suite.db, [{ name: "Bar", formFactor: "pos" }]);
  await attachStationPrinterForTest(suite.db, stationId, existing);
  const [retired] = await suite.db
    .update(printers)
    .set({ active: false, deletedAt: nowIso() })
    .where(eq(printers.id, printerId))
    .returning();
  await suite.db
    .update(kitchenStations)
    .set({ active: false })
    .where(eq(kitchenStations.id, retiredId));
  const add = (stationIds: string[]) =>
    send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: {
        name: "Ignored name",
        transport: "usb",
        localKey,
        profileIds: [profile!.id],
        stationIds,
      },
    });
  const station = async () =>
    (await suite.db.select().from(kitchenStations).where(eq(kitchenStations.id, stationId)))[0]!;
  const lists = () => withTransaction(suite.db, (tx) => readProfilePrinterLists(tx, profile!.id));

  const refused = await add([stationId, retiredId]);
  expect(refused.status).toBe(404);
  expect(await refused.json()).toMatchObject({ error: { code: "station.not_found" } });
  expect(await suite.db.select().from(printers).where(eq(printers.id, printerId))).toEqual([
    retired,
  ]);
  expect((await station()).printerIds).toEqual([existing]);
  expect((await lists()).receiptPrinterIds).toEqual([]);
  expect((await lists()).paymentSlipPrinterIds).toEqual([]);

  const restored = await add([stationId, stationId]);
  expect(restored.status).toBe(201);
  expect(await restored.json()).toEqual({ id: printerId, outcome: "restored" });
  expect((await station()).printerIds).toEqual([printerId, existing].sort());
  expect((await lists()).receiptPrinterIds).toEqual([printerId]);
});

describe("Putting a printer on every station (hardware.manage and venue.configure)", () => {
  const everyStation = (printerId: string) => `/management-api/printers/${printerId}/stations`;

  async function stationRows() {
    return suite.db
      .select({
        id: kitchenStations.id,
        active: kitchenStations.active,
        printerIds: kitchenStations.printerIds,
      })
      .from(kitchenStations)
      .orderBy(kitchenStations.id);
  }

  async function printersOf(stationId: string): Promise<readonly string[]> {
    const rows = await stationRows();
    return rows.find(({ id }) => id === stationId)!.printerIds;
  }

  async function newPrinter(app: Hono, label: string): Promise<string> {
    const agent = await joinAndAccept(app, `${label} agent ${randomUUID()}`);
    return createPrinter(app, agent.agentId, `${label} ${randomUUID()}`);
  }

  it("adds the printer to each active station lacking it and keeps what each already prints to", async () => {
    const app = mountApp();
    const pass = await newPrinter(app, "Pass");
    const grillPrinter = await newPrinter(app, "Grill printer");
    const empty = await seedStation(`Empty ${randomUUID()}`);
    const withOther = await seedStation(`With other ${randomUUID()}`);
    const holding = await seedStation(`Holding ${randomUUID()}`);
    const deleted = await seedStation(`Deleted ${randomUUID()}`);
    await attachStationPrinterForTest(suite.db, withOther, grillPrinter);
    await attachStationPrinterForTest(suite.db, holding, pass);
    await attachStationPrinterForTest(suite.db, holding, grillPrinter);
    await attachStationPrinterForTest(suite.db, deleted, grillPrinter);
    await suite.db
      .update(kitchenStations)
      .set({ active: false })
      .where(eq(kitchenStations.id, deleted));
    const holdingBefore = await printersOf(holding);

    const res = await send(app, "POST", everyStation(pass), { cookie: managerCookie });

    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
    expect(await printersOf(empty)).toEqual([pass]);
    expect(await printersOf(withOther)).toEqual([pass, grillPrinter].sort());
    expect(await printersOf(holding)).toEqual(holdingBefore);
    expect(await printersOf(deleted)).toEqual([grillPrinter]);
    for (const station of await stationRows()) {
      if (station.active) expect(station.printerIds).toContain(pass);
      else expect(station.printerIds).not.toContain(pass);
    }
  });

  it("refuses an unknown printer and changes no station", async () => {
    const app = mountApp();
    await seedStation(`Unknown printer ${randomUUID()}`);
    const before = await stationRows();

    const res = await send(app, "POST", everyStation(randomUUID()), { cookie: managerCookie });

    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: "printer.not_found" } });
    expect(await stationRows()).toEqual(before);
  });

  it("refuses an office printer and changes no station", async () => {
    const printerId = await withTransaction(suite.db, insertA4Printer);
    await seedStation("Office printer");
    const before = await stationRows();

    const res = await send(mountApp(), "POST", everyStation(printerId), { cookie: managerCookie });

    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: "printer.not_found" } });
    expect(await stationRows()).toEqual(before);
  });

  it("refuses a deleted printer and changes no station", async () => {
    const app = mountApp();
    const printerId = await newPrinter(app, "Deleted");
    await seedStation(`Deleted printer ${randomUUID()}`);
    const removed = await send(app, "DELETE", `/management-api/printers/${printerId}`, {
      cookie: managerCookie,
    });
    expect(removed.status).toBe(200);
    const before = await stationRows();

    const res = await send(app, "POST", everyStation(printerId), { cookie: managerCookie });

    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: "printer.not_found" } });
    expect(await stationRows()).toEqual(before);
  });

  it("refuses a switched-off printer that is still listed and changes no station", async () => {
    const app = mountApp();
    const printerId = await newPrinter(app, "Switched off");
    await seedStation(`Switched off ${randomUUID()}`);
    await suite.db.update(printers).set({ active: false }).where(eq(printers.id, printerId));
    const before = await stationRows();

    const res = await send(app, "POST", everyStation(printerId), { cookie: managerCookie });

    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: "printer.not_found" } });
    expect(await stationRows()).toEqual(before);
  });

  it("refuses a malformed printer id", async () => {
    const res = await send(mountApp(), "POST", everyStation("not-a-uuid"), {
      cookie: managerCookie,
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: "shared.invalid_id" } });
  });

  it("refuses nobody signed in and a session without hardware.manage, changing no station", async () => {
    const app = mountApp();
    const printerId = await newPrinter(app, "Refused");
    await seedStation(`Refused ${randomUUID()}`);
    const before = await stationRows();

    const unauth = await send(app, "POST", everyStation(printerId));
    expect(unauth.status).toBe(401);
    expect(await unauth.json()).toMatchObject({
      error: { code: "management_session.required" },
    });

    const staff = await send(app, "POST", everyStation(printerId), { cookie: staffCookie });
    expect(staff.status).toBe(403);
    expect(await staff.json()).toMatchObject({
      error: { code: "authorization.not_permitted" },
    });
    expect(await stationRows()).toEqual(before);
  });

  it.each([["hardware.manage"], ["venue.configure"]])(
    "refuses a session holding only %s and changes no station",
    async (permission) => {
      const app = mountApp();
      const printerId = await newPrinter(app, "One permission");
      await seedStation(`One permission ${randomUUID()}`);
      const before = await stationRows();
      const { cookie } = await sessionHolding(suite.db, [permission]);

      const res = await send(app, "POST", everyStation(printerId), { cookie });

      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
      expect(await stationRows()).toEqual(before);
    },
  );

  it("serves a session holding exactly both permissions", async () => {
    const app = mountApp();
    const printerId = await newPrinter(app, "Both permissions");
    const station = await seedStation(`Both permissions ${randomUUID()}`);
    const { cookie } = await sessionHolding(suite.db, ["hardware.manage", "venue.configure"]);

    const res = await send(app, "POST", everyStation(printerId), { cookie });

    expect(res.status).toBe(204);
    expect(await printersOf(station)).toEqual([printerId]);
  });

  it("keeps no station's change when a later station's write fails", async () => {
    const log = vi.fn<Logger>();
    const app = mountApp(undefined, log);
    const printerId = await newPrinter(app, "Rollback");
    const first = await seedStation(`Rollback one ${randomUUID()}`);
    const second = await seedStation(`Rollback two ${randomUUID()}`);
    const before = await stationRows();
    // Refuses a write only while a different station already holds the printer being added.
    await suite.db.execute(sql`
      create temp trigger refuse_second_station before update of printer_ids on kitchen_stations
      when exists (
        select 1 from kitchen_stations as earlier, json_each(earlier.printer_ids) as held
        where earlier.id != new.id and held.value in (
          select value from json_each(new.printer_ids)
          except select value from json_each(old.printer_ids)
        )
      )
      begin select raise(abort, 'second station refused'); end
    `);
    try {
      const written: string[] = [];
      const refusal: unknown = await withTransaction(suite.db, async (tx) => {
        for (const id of [first, second]) {
          await tx
            .update(kitchenStations)
            .set({ printerIds: [printerId] })
            .where(eq(kitchenStations.id, id));
          written.push(id);
        }
      }).catch((error: unknown) => error);
      expect(triggerRaised(refusal, "second station refused")).toBe(true);
      expect(written).toEqual([first]);
      expect(await stationRows()).toEqual(before);

      const res = await send(app, "POST", everyStation(printerId), { cookie: managerCookie });

      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: { code: "server.internal" } });
      expect(log).toHaveBeenCalledWith(
        "error",
        "print.failed",
        expect.objectContaining({ errorCode: "unknown" }),
      );
      expect(await stationRows()).toEqual(before);
    } finally {
      await suite.db.execute(sql`drop trigger refuse_second_station`);
    }

    const retried = await send(app, "POST", everyStation(printerId), { cookie: managerCookie });
    expect(retried.status).toBe(204);
    expect(await printersOf(first)).toEqual([printerId]);
    expect(await printersOf(second)).toEqual([printerId]);
  });
});
