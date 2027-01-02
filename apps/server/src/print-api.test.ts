import * as invoicePrint from "./invoice-print.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { removeBuiltInPermissionForTest, seedPersons } from "@waitron/identity/test/person-rows.js";
import { readSettings, BUSINESS_DAY_SETTINGS } from "@waitron/db";
import {
  holdPrinterForTest,
  seedVenueSettings,
  attachStationPrinterForTest,
} from "@waitron/db/testing/seed.js";
import { receiptLabelsFor } from "@waitron/country-packs";
import { readReceiptLanguage } from "@waitron/menu";
import { randomBytes, randomUUID } from "node:crypto";
import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  CORE_CHANGE_SOURCES,
  CORE_MIGRATIONS,
  type Database,
  deviceProfiles,
  devices,
  joinRequests,
  installChangeFeed,
  invoiceDeliveries,
  subscribeToChanges,
  nowIso,
  printAgents,
  printJobs,
  printers,
  roles,
  departments,
  taxpayer,
  EQUIPMENT_NOT_NEEDED,
  setEquipmentNotNeeded,
  withTransaction,
} from "@waitron/db";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  seedCashSale,
  seedDevice,
  seedDeviceProfiles,
  seedPerson,
  seedVenue,
} from "@waitron/db/testing/seed.js";
import {
  hashSessionToken,
  persons,
  resolveManagementSession,
  startManagementSession,
} from "@waitron/identity";
import {
  emptyPrinterLists,
  readProfilePrinterLists,
  setProfilePrinterLists,
} from "@waitron/layouts";
import { MAX_DELIVERY_ATTEMPTS, enqueueA4PrintJob, enqueuePrintJob, esc } from "@waitron/printing";
import {
  BLUETOOTH_UNAVAILABLE_REASONS,
  PIN_WITHHELD,
  createAgent,
  FakeSink,
  type BluetoothCommand,
  type NetworkProbe,
} from "@waitron/print-agent";
import { nodeId as brandNodeId, type SupportedLocale } from "@waitron/shared";
import { fakeHost } from "@waitron/print-agent/testing/fake-host.js";
import { printingAlertSource } from "./alert-sources.js";
import { JOBS_WAITING_MS } from "./print-job-trouble.js";
import { stationPrintersDown } from "./station-outputs-down.js";
import { createStation } from "./kitchen.js";
import type { Logger } from "./logger.js";
import { createHandoverGate, type HandoverGate } from "./handover-gate.js";
import { LiveEvents, changeSubscriber } from "./live-api.js";
import { mountPrintApi } from "./print-api.js";
import { configureDemoPrinter, deliverDemoPrinterJobs } from "./demo-printer.js";
import { formatTestPage } from "./test-page.js";
import { formatSampleReceipt } from "./sample-receipt.js";
import { formatPrinterTestPage } from "./printer-test-page.js";
import { readPrintedVenue } from "./receipt-print.js";
import { opensDrawer, printedCommands, printedLines } from "./testing/decode-ticket.js";
import { acceptPrintAgentJoinRequest, PENDING_CAP } from "./join-requests.js";
import { createPairingMode, PAIRING_HOLD_MS, type PairingMode } from "./pairing-mode.js";
import { mountJoinApi } from "./join-api.js";
import { signedMembershipDoc } from "./testing/membership-doc-fixture.js";
import type { TradingContext } from "./trading-context.js";
import {
  ENROL_RATE_MAX,
  ENROL_RATE_WINDOW_MS,
  createEnrolRateLimiter,
  type EnrolRateLimiter,
} from "./enrol-rate-limit.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import "./errors.js";

// Each case has its own venue rows so a pull cannot pick up another case's waiting work.
const noopLog: Logger = () => {};
/** A setting to draw opaque job payloads at; the agent and queue never read them. */
const WIDE = { paperWidth: "80mm", resolution: "180dpi" } as const;

const MEMBERSHIP = signedMembershipDoc(3, {
  signerNodeId: "box",
  nodes: [
    { nodeId: "box", contactUrl: "https://box.deli.test", standing: "serving-primary" },
    { nodeId: "cloud", contactUrl: "https://cloud.deli.test", standing: "serving-secondary" },
  ],
});
const EXPECTED_SERVERS = [
  { nodeId: "box", url: "https://box.deli.test", standing: "serving-primary" },
  { nodeId: "cloud", url: "https://cloud.deli.test", standing: "serving-secondary" },
];

let cfg: TradingContext;
let managerCookie: string;
let managerId: string;
let staffCookie: string;

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  timeoutMs: 60_000,
});

async function seedPrintRouteFixture(db: Database) {
  await seedVenue(db, {
    name: "Main bar",
    invoiceLocales: ["es-ES"],
  });
  // Knock and accept must share this one cfg: every join-request statement filters by node.
  cfg = {
    nodeId: brandNodeId(randomUUID()),
    locale: "es-ES",
    simplifiedInvoiceLimit: null,
  };
  const { managerSid, staffSid, personId } = await withTransaction(db, async (tx) => {
    const [mgr] = await seedPersons(tx, {
      displayName: "The Manager",
      pinHash: fixturePinHash("1234"),
      role: "manager",
    });
    const [stf] = await seedPersons(tx, {
      displayName: "The Clerk",
      pinHash: fixturePinHash("1234"),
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
    return { managerSid: managerSession.token, staffSid: staffSession.token, personId: mgr!.id };
  });
  managerId = personId;
  managerCookie = `${MANAGEMENT_COOKIE}=${managerSid}`;
  staffCookie = `${MANAGEMENT_COOKIE}=${staffSid}`;
}

beforeEach(() => seedPrintRouteFixture(suite.db));

async function signInManager(): Promise<void> {
  const session = await withTransaction(suite.db, (tx) =>
    startManagementSession(tx, { method: "password", personId: managerId }),
  );
  managerCookie = `${MANAGEMENT_COOKIE}=${session.token}`;
}

/** Holds both clocks `ms` past their initial readings. */
function holdClocks(): (ms: number) => void {
  const wall = Date.now();
  const steady = Math.floor(performance.now());
  return (ms) => {
    vi.spyOn(Date, "now").mockReturnValue(wall + ms);
    vi.spyOn(performance, "now").mockReturnValue(steady + ms);
  };
}

function mountApp(
  opts: {
    bus?: LiveEvents;
    gate?: HandoverGate;
    stopping?: AbortSignal;
    pairingOpen?: boolean;
    pairingMode?: PairingMode;
    enrolRateLimiter?: EnrolRateLimiter;
    venueLocale?: SupportedLocale;
    listIpv4?: () => string[];
    log?: Logger;
    now?: () => Date;
    receiptQrText?: { caption: string; legend: string };
    practiceMode?: boolean;
  } = {},
): Hono {
  const app = new Hono();
  if (opts.gate) app.use("*", opts.gate.middleware);
  const pairingMode = opts.pairingMode ?? createPairingMode();
  if (opts.pairingOpen ?? true) pairingMode.open();
  mountPrintApi(
    app,
    {
      db: suite.db,
      bus: opts.bus,
      stopping: opts.stopping,
      cfg: { ...cfg, practiceMode: opts.practiceMode },
      practicePrinter: opts.practiceMode,
      pairingMode,
      readMembership: async () => MEMBERSHIP,
      readInvoiceDocument: () => Promise.reject(new Error("No invoice is read here")),
      layOutSaleReceipt: () => Promise.reject(new Error("No receipt is laid out here")),
      enrolRateLimiter: opts.enrolRateLimiter,
      venueLocale: opts.venueLocale ?? "es-ES",
      listIpv4: opts.listIpv4,
      ...(opts.now === undefined ? {} : { now: opts.now }),
      ...(opts.receiptQrText === undefined ? {} : { receiptQrText: opts.receiptQrText }),
    },
    opts.log ?? noopLog,
  );
  return app;
}

async function send(
  app: Hono,
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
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
  label = "Line kitchen agent",
): Promise<{ agentId: string; token: string }> {
  const { token, verificationNumber, joinId } = await knock(app, label);
  await withTransaction(suite.db, async (tx) => {
    const result = await acceptPrintAgentJoinRequest(tx, cfg, joinId, {
      choice: verificationNumber,
    });
    expect(result.ok).toBe(true);
  });
  return { agentId: joinId, token };
}

async function knock(
  app: Hono,
  name = "Line kitchen agent",
): Promise<{ token: string; verificationNumber: string; joinId: string }> {
  const res = await send(app, "POST", "/print-api/agent/join", { body: { name } });
  expect(res.status).toBe(201);
  const { token, verificationNumber } = (await res.json()) as {
    token: string;
    verificationNumber: string;
  };
  return { token, verificationNumber, joinId: token.slice(0, token.indexOf(".")) };
}

/** The create route ignores `agentId`; no agent binding is stored. */
async function createPrinterVia(
  app: Hono,
  agentId: string,
  name = "Kitchen printer",
): Promise<string> {
  const res = await send(app, "POST", "/management-api/printers", {
    cookie: managerCookie,
    body: { name, transport: "network_tcp", agentId, host: "10.0.0.9" },
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

async function registerBluetooth(app: Hono, mac: string): Promise<string> {
  const created = await send(app, "POST", "/management-api/printers", {
    cookie: managerCookie,
    body: { name: `BT ${mac}`, transport: "bluetooth", localKey: mac },
  });
  expect(created.status).toBe(201);
  return ((await created.json()) as { id: string }).id;
}

async function deleteBluetooth(app: Hono, id: string) {
  const response = await send(app, "DELETE", `/management-api/printers/${id}`, {
    cookie: managerCookie,
  });
  expect(response.status).toBe(200);
  return (await response.json()) as {
    bluetoothUnpair: {
      commands: { agentId: string; command: { id: string } }[];
      warnings: { agentName: string | null }[];
    };
  };
}

async function createUsbPrinter(app: Hono, localKey: string, name = "USB"): Promise<string> {
  const res = await send(app, "POST", "/management-api/printers", {
    cookie: managerCookie,
    body: { name, transport: "usb", localKey },
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

async function createNetworkPrinter(
  app: Hono,
  host: string,
  port: number,
  name = "Network",
): Promise<string> {
  const res = await send(app, "POST", "/management-api/printers", {
    cookie: managerCookie,
    body: { name, transport: "network_tcp", host, port },
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

it("clears the printer choice on Add and restore even if deleted again before the next read", async () => {
  const app = mountApp();
  for (const attempt of ["add", "restore"]) {
    await withTransaction(suite.db, (tx) => setEquipmentNotNeeded(tx, "printers", true, null));
    const id = await createUsbPrinter(app, "counter");
    expect(
      (await send(app, "DELETE", `/management-api/printers/${id}`, { cookie: managerCookie }))
        .status,
    ).toBe(200);
    expect((await readSettings(suite.db, EQUIPMENT_NOT_NEEDED)).doc.printers, attempt).toBe(false);
  }
});

it("adds a receipt printer to both selected profile lists and preserves the existing default", async () => {
  const [till, kitchen] = await seedDeviceProfiles(suite.db, [
    { name: "Counter", formFactor: "pos" },
    { name: "Kitchen", formFactor: "kds" },
  ]);
  const app = mountApp();
  const original = await createUsbPrinter(app, "existing-receipt");
  await withTransaction(suite.db, (tx) =>
    setProfilePrinterLists(tx, till!.id, {
      ...emptyPrinterLists(),
      receiptPrinterIds: [original],
      receiptPrinterDefaultId: original,
    }),
  );
  const lists = () => withTransaction(suite.db, (tx) => readProfilePrinterLists(tx, till!.id));
  const add = (profileIds: unknown, cookie = managerCookie) =>
    send(app, "POST", "/management-api/printers", {
      cookie,
      body: { name: "New receipt printer", transport: "usb", localKey: "new-receipt", profileIds },
    });

  const refused = await add([till!.id, kitchen!.id]);
  expect(refused.status).toBe(400);
  expect(await refused.json()).toMatchObject({
    error: { code: "management.request_invalid", params: { field: "profileIds" } },
  });
  expect((await lists()).receiptPrinterIds).toEqual([original]);
  expect((await add([till!.id], staffCookie)).status).toBe(403);
  const malformed = await add(null);
  expect(malformed.status).toBe(400);
  expect(await malformed.json()).toMatchObject({
    error: { code: "management.request_invalid", params: { field: "profileIds" } },
  });

  const registered = await add([till!.id, till!.id]);
  expect(registered.status).toBe(201);
  const { id: receipt, outcome } = (await registered.json()) as { id: string; outcome: string };
  expect(outcome).toBe("created");
  expect(await lists()).toEqual({
    ...emptyPrinterLists(),
    receiptPrinterIds: [original, receipt],
    paymentSlipPrinterIds: [receipt],
    receiptPrinterDefaultId: original,
  });
});

it("requires venue.configure to add a receipt printer with profiles", async () => {
  const [profile] = await seedDeviceProfiles(suite.db, [{ name: "Bar", formFactor: "pos" }]);
  await withTransaction(suite.db, (tx) =>
    removeBuiltInPermissionForTest(tx, "manager", "venue.configure"),
  );
  const app = mountApp();
  const response = await send(app, "POST", "/management-api/printers", {
    cookie: managerCookie,
    body: { name: "Assigned", transport: "usb", localKey: "assigned", profileIds: [profile!.id] },
  });
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({
    error: { code: "authorization.not_permitted", params: { permission: "venue.configure" } },
  });
  expect(await suite.db.select().from(printers).where(eq(printers.localKey, "assigned"))).toEqual(
    [],
  );
  await createUsbPrinter(app, "unassigned");
});

interface PullJob {
  id: string;
  printerId: string;
  transport: string;
  host: string | null;
  port: number | null;
  localKey: string | null;
  payload: string;
}
interface PullReply {
  nodeId: string;
  servers: { nodeId: string; url: string; standing: string }[];
  jobs: PullJob[];
  discoveryExpiresInMs: number | null;
  networkProbes?: NetworkProbe[];
  bluetoothCommands?: BluetoothCommand[];
}

async function pull(
  app: Hono,
  token: string,
  inventory: {
    visible?: unknown;
    scanned?: unknown;
    pairedBluetooth?: unknown;
    bluetoothOutcomes?: unknown;
  } & Record<string, unknown> = {},
): Promise<PullReply> {
  const res = await send(app, "POST", "/print-api/agent/jobs", { bearer: token, body: inventory });
  expect(res.status).toBe(200);
  return (await res.json()) as PullReply;
}

async function enqueue(printerId: string, payload: Uint8Array): Promise<string> {
  return withTransaction(suite.db, async (tx) => {
    const { jobId } = await enqueuePrintJob(tx, printerId, payload, null);
    return jobId;
  });
}

async function jobRow(jobId: string): Promise<{
  status: string;
  attempts: number;
  last_error: string | null;
  delivered_at: string | null;
}> {
  const { rows } = await suite.db.execute<{
    status: string;
    attempts: number;
    last_error: string | null;
    delivered_at: string | null;
  }>(sql`select status, attempts, last_error, delivered_at from print_jobs where id = ${jobId}`);
  return rows[0]!;
}

describe("POST /print-api/agent/join (the knock)", () => {
  it("window shut → 403 device.pairing_closed with no join_requests row created", async () => {
    const app = mountApp({ pairingOpen: false });
    const name = `kitchen-${randomUUID()}`;
    const res = await send(app, "POST", "/print-api/agent/join", { body: { name } });
    expect(res.status).toBe(403);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "device.pairing_closed" },
    });
    const rows = await withTransaction(suite.db, async (tx) => {
      return tx.select().from(joinRequests).where(eq(joinRequests.label, name));
    });
    expect(rows).toHaveLength(0);
  });

  it("window open → 201 { token, verificationNumber }, a pending join_requests row, no print_agents row", async () => {
    const app = mountApp({ pairingOpen: true });
    const name = `kitchen-${randomUUID()}`;
    const res = await send(app, "POST", "/print-api/agent/join", { body: { name } });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { token: string; verificationNumber: string };
    expect(body.verificationNumber).toMatch(/^\d{2}$/);
    expect(body.token).toMatch(/^[0-9a-f-]{36}\.[A-Za-z0-9_-]+$/);
    const joinId = body.token.slice(0, body.token.indexOf("."));
    const [pending] = await withTransaction(suite.db, async (tx) => {
      return tx
        .select({ kind: joinRequests.kind })
        .from(joinRequests)
        .where(eq(joinRequests.id, joinId));
    });
    expect(pending).toMatchObject({ kind: "print_agent" });
    const agents = await withTransaction(suite.db, async (tx) => {
      return tx.select().from(printAgents).where(eq(printAgents.name, name));
    });
    expect(agents).toHaveLength(0);
  });

  it("the knock screens the body (a missing name → 400)", async () => {
    const app = mountApp({ pairingOpen: true });
    const res = await send(app, "POST", "/print-api/agent/join", { body: {} });
    expect(res.status).toBe(400);
    expect(
      (await res.json()) as { error: { code: string; params: { field: string } } },
    ).toMatchObject({ error: { code: "management.request_invalid", params: { field: "name" } } });
  });

  it("rate-limits the knock: the (cap+1)th attempt is 429 device.join_rate_limited BEFORE the DB, then the window resets", async () => {
    let fakeNow = 1_000;
    const limiter = createEnrolRateLimiter({ now: () => fakeNow });
    const app = mountApp({ pairingOpen: true, enrolRateLimiter: limiter });
    for (let i = 0; i < ENROL_RATE_MAX; i++) limiter.check();
    const limited = await send(app, "POST", "/print-api/agent/join", { body: { name: "x" } });
    expect(limited.status).toBe(429);
    expect((await limited.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "device.join_rate_limited" },
    });
    fakeNow += ENROL_RATE_WINDOW_MS + 1;
    const after = await send(app, "POST", "/print-api/agent/join", { body: { name: "x" } });
    expect(after.status).toBe(201);
  });
});

describe("remote print agent pairing retries", () => {
  it("discards a closed window’s request and allows a marked retry with its fresh number", async () => {
    const mode = createPairingMode({ now: () => 0 });
    const app = mountApp({ pairingOpen: false, pairingMode: mode });
    mountJoinApi(app, { db: suite.db, cfg, pairingMode: mode, deviceAddress: "" }, noopLog);
    const firstHold = mode.open();
    const first = await knock(app, "Kitchen");
    const released = await send(
      app,
      "DELETE",
      `/management-api/pairing-mode/holds/${firstHold.holdId}`,
      { cookie: managerCookie },
    );
    expect(released.status).toBe(204);
    mode.open();
    const accept = (id: string, choice: string) =>
      send(app, "POST", `/management-api/print-agent-join-requests/${id}/accept`, {
        cookie: managerCookie,
        body: { choice },
      });
    expect((await accept(first.joinId, first.verificationNumber)).status).toBe(404);
    const poll = (bearer: string) => send(app, "GET", "/print-api/agent/join/status", { bearer });
    expect(await (await poll(first.token)).json()).toEqual({ status: "not_approved" });

    const denied = await knock(app, "Kitchen");
    expect(
      (
        await send(app, "POST", `/management-api/join-requests/${denied.joinId}/deny`, {
          cookie: managerCookie,
          body: {},
        })
      ).status,
    ).toBe(204);
    expect(await (await poll(denied.token)).json()).toEqual({
      status: "not_approved",
      denied: true,
    });
    expect(await (await poll(`${denied.joinId}.wrong`)).json()).toEqual({ status: "not_approved" });

    const retried = await send(app, "POST", "/print-api/agent/join", {
      body: { name: "Kitchen", previouslyDenied: true },
    });
    expect(retried.status).toBe(201);
    const { token, verificationNumber } = (await retried.json()) as {
      token: string;
      verificationNumber: string;
    };
    const retryId = token.split(".")[0]!;
    const other = await knock(app, "Kitchen");
    const rows = await send(app, "GET", "/management-api/join-requests?kind=print_agent", {
      cookie: managerCookie,
    });
    expect(await rows.json()).toMatchObject([
      { id: other.joinId },
      { id: retryId, previouslyDenied: true },
    ]);
    expect((await accept(retryId, verificationNumber)).status).toBe(204);
    expect(await (await poll(token)).json()).toEqual({ status: "approved" });
  });

  it("refuses admission if the pairing window reopens before the write", async () => {
    const mode = createPairingMode({ now: () => 0 });
    const app = mountApp({ pairingOpen: false, pairingMode: mode });
    const first = mode.open();
    const write = suite.db.withWriteLock.bind(suite.db);
    const waiting = vi.spyOn(suite.db, "withWriteLock").mockImplementationOnce((body) => {
      mode.release(first.holdId);
      mode.open();
      return write(body);
    });
    try {
      const response = await send(app, "POST", "/print-api/agent/join", {
        body: { name: "Kitchen" },
      });
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ error: { code: "device.pairing_closed" } });
      expect(await suite.db.select().from(joinRequests)).toEqual([]);
    } finally {
      waiting.mockRestore();
    }
  });

  it("refuses an earlier window’s Deny and clears stale requests before counting the cap", async () => {
    let elapsed = 0;
    const start = Date.now();
    const mode = createPairingMode({ now: () => Date.now(), steady: () => elapsed });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(start);
    try {
      const app = mountApp({ pairingOpen: false, pairingMode: mode });
      mountJoinApi(app, { db: suite.db, cfg, pairingMode: mode, deviceAddress: "" }, noopLog);
      mode.open();
      const first = await knock(app);
      for (let i = 1; i < PENDING_CAP; i++) await knock(app, `Agent ${i}`);
      expect(await suite.db.select().from(joinRequests)).toHaveLength(PENDING_CAP);

      elapsed = PAIRING_HOLD_MS + 1_000;
      vi.setSystemTime(start + elapsed);
      mode.open();
      const stale = await send(app, "POST", `/management-api/join-requests/${first.joinId}/deny`, {
        cookie: managerCookie,
        body: {},
      });
      expect(stale.status).toBe(404);
      expect(await stale.json()).toMatchObject({ error: { code: "join_request.not_found" } });
      const current = await knock(app, "Current agent");
      const rows = await send(app, "GET", "/management-api/join-requests?kind=print_agent", {
        cookie: managerCookie,
      });
      expect(await rows.json()).toMatchObject([{ id: current.joinId }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not remember a denial that rolled back before the window closed", async () => {
    const mode = createPairingMode();
    const app = mountApp({ pairingOpen: false, pairingMode: mode });
    mountJoinApi(app, { db: suite.db, cfg, pairingMode: mode, deviceAddress: "" }, noopLog);
    const hold = mode.open();
    const request = await knock(app);
    const write = suite.db.withWriteLock.bind(suite.db);
    const failure = vi.spyOn(suite.db, "withWriteLock").mockImplementationOnce((body) =>
      write(async () => {
        await body();
        throw new Error("The denial could not be saved");
      }),
    );
    try {
      const response = await send(
        app,
        "POST",
        `/management-api/join-requests/${request.joinId}/deny`,
        {
          cookie: managerCookie,
          body: {},
        },
      );
      expect(response.status).toBe(500);
    } finally {
      failure.mockRestore();
    }

    const poll = () => send(app, "GET", "/print-api/agent/join/status", { bearer: request.token });
    expect(await (await poll()).json()).toEqual({ status: "pending" });
    mode.release(hold.holdId);
    expect(await (await poll()).json()).toEqual({ status: "not_approved" });
  });

  it("identifies a revoked approval only to its matching token", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app);
    const revoke = await send(app, "POST", `/management-api/print-agents/${agentId}/revoke`, {
      cookie: managerCookie,
    });
    expect(revoke.status).toBe(204);
    const poll = (bearer: string) => send(app, "GET", "/print-api/agent/join/status", { bearer });
    expect(await (await poll(token)).json()).toEqual({ status: "not_approved", revoked: true });
    expect(await (await poll(`${agentId}.wrong`)).json()).toEqual({ status: "not_approved" });
  });
});

describe("GET /print-api/agent/join/status", () => {
  it("pending before accept; approved after; not_approved with a garbage token", async () => {
    const app = mountApp({ pairingOpen: true });
    const { token, verificationNumber, joinId } = await knock(app);

    const pending = await send(app, "GET", "/print-api/agent/join/status", { bearer: token });
    expect(pending.status).toBe(200);
    expect((await pending.json()) as { status: string }).toEqual({ status: "pending" });

    await withTransaction(suite.db, async (tx) => {
      const r = await acceptPrintAgentJoinRequest(tx, cfg, joinId, { choice: verificationNumber });
      expect(r.ok).toBe(true);
    });
    const approved = await send(app, "GET", "/print-api/agent/join/status", { bearer: token });
    expect((await approved.json()) as { status: string }).toEqual({ status: "approved" });

    const bad = await send(app, "GET", "/print-api/agent/join/status", { bearer: "nope.nope" });
    expect(bad.status).toBe(200);
    expect((await bad.json()) as { status: string }).toEqual({ status: "not_approved" });
  });
});

describe("the deleted enrol/codes routes are gone", () => {
  it("POST /print-api/agent/enrol → 404; POST /management-api/print-agents/codes → 404", async () => {
    const app = mountApp({ pairingOpen: true });
    const enrol = await send(app, "POST", "/print-api/agent/enrol", { body: { code: "x" } });
    expect(enrol.status).toBe(404);
    const codes = await send(app, "POST", "/management-api/print-agents/codes", {
      cookie: managerCookie,
      body: { label: "x" },
    });
    expect(codes.status).toBe(404);
  });
});

describe("remote agents with an aged print queue", () => {
  it("keeps one USB write open through a missed renewal while the bar prints", async () => {
    const app = mountApp();
    app.get("/api/node", (c) =>
      c.json({ nodeId: cfg.nodeId, term: 1, acceptingSales: true, environment: "preproduction" }),
    );
    const { token } = await joinAndAccept(app, "Kitchen");
    const other = await joinAndAccept(app, "Other");
    const kitchen = await createUsbPrinter(app, "SN-1");
    const bar = await createNetworkPrinter(app, "10.0.0.8", 9100, "Bar");
    const visible = [{ transport: "usb" as const, localKey: "SN-1", name: "Kitchen" }];
    const start = Date.now();
    vi.setSystemTime(start);
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const first = await enqueue(kitchen, new Uint8Array([1]));
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const waits: (() => void)[] = [];
    let writes = 0;
    let reports = 0;
    let renewals = 0;
    const agent = createAgent({
      host: fakeHost({
        token,
        config: { serverUrl: "http://box.test", name: "Kitchen" },
        visibleDevices: async () => visible,
        sleep: (ms) =>
          new Promise<void>((resolve) => {
            if (ms === 20_000) waits.push(resolve);
          }),
        fetch: async (url, init) => {
          if (String(url).endsWith(first + "/renew") && ++renewals === 2)
            return new Response(null, { status: 503 });
          if (String(url).endsWith(first + "/result")) reports++;
          return app.request(String(url), init);
        },
        transport: {
          send: async () => {
            writes++;
            await gate;
          },
        },
      }),
    });
    const sending = agent.runOnce();
    try {
      await vi.waitFor(() => expect(writes).toBe(1));
      const ticket = await enqueue(bar, new Uint8Array([2]));
      expect((await pull(app, other.token, { visible })).jobs).toMatchObject([{ id: ticket }]);
      expect(
        (
          await send(app, "POST", `/print-api/agent/jobs/${ticket}/result`, {
            bearer: other.token,
            body: { status: "done" },
          })
        ).status,
      ).toBe(204);
      for (let seconds = 20; seconds <= 140; seconds += 20) {
        vi.setSystemTime(start + seconds * 1000);
        const wake = waits.shift();
        if (wake) {
          wake();
          await vi.waitFor(() => expect(waits).toHaveLength(1));
        }
        if (seconds === 80) expect((await pull(app, other.token, { visible })).jobs).toEqual([]);
      }
      expect(renewals).toBe(7);
      const alerts = await withTransaction(suite.db, (tx) =>
        printingAlertSource("serving-box").read({ tx, now: new Date() }),
      );
      expect(alerts.map((a) => a.key)).toContain(`printer.jobs_waiting:${kitchen}`);
    } finally {
      release();
      await sending;
    }
    expect((await jobRow(first)).status).toBe("done");
    expect([writes, reports]).toEqual([1, 1]);
  });

  it("reports the bar ticket while USB is still writing past its lease, then opens the drawer once", async () => {
    const app = mountApp({ bus: new LiveEvents() });
    app.get("/api/node", (c) =>
      c.json({ nodeId: cfg.nodeId, term: 1, acceptingSales: true, environment: "preproduction" }),
    );
    const { token } = await joinAndAccept(app, "Both printers");
    const kitchen = await createUsbPrinter(app, "SN-1");
    const bar = await createNetworkPrinter(app, "10.0.0.8", 9100, "Bar");
    const first = await enqueue(kitchen, new Uint8Array([1]));
    const drawer = await withTransaction(suite.db, (tx) =>
      enqueuePrintJob(tx, kitchen, esc().kick().bytes(), null, { kind: "drawer" }),
    );
    const ticket = await enqueue(bar, new Uint8Array([2]));
    const sink = new FakeSink();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let pulls = 0;
    let reports = 0;
    const agent = createAgent({
      host: fakeHost({
        token,
        config: { serverUrl: "http://box.test", name: "Both printers" },
        sleep: () => new Promise<void>(() => {}),
        visibleDevices: async () => [{ transport: "usb", localKey: "SN-1", name: "Kitchen" }],
        fetch: async (url, init) => {
          if (new URL(String(url)).pathname.endsWith("/agent/jobs") && ++pulls === 2) {
            await withTransaction(suite.db, (tx) =>
              tx
                .update(printJobs)
                .set({ claimedAt: new Date(Date.now() - 61_000).toISOString() })
                .where(eq(printJobs.id, first)),
            );
          }
          if (String(url).endsWith(first + "/result") && ++reports === 1)
            return new Response(null, { status: 503 });
          return app.request(String(url), init);
        },
        transport: {
          send: async (target, payload) => {
            await sink.send(target, payload);
            if (payload[0] === 1) await gate;
          },
        },
      }),
    });
    const loop = agent.start();
    try {
      await vi.waitFor(async () => expect((await jobRow(ticket)).status).toBe("done"), {
        timeout: 3000,
      });
      expect(pulls).toBeGreaterThanOrEqual(2);
      expect(sink.written.map((entry) => [...entry.bytes])).toEqual([[1], [2]]);
      expect((await jobRow(drawer.jobId)).status).toBe("queued");
      release();
      await vi.waitFor(async () => expect((await jobRow(drawer.jobId)).status).toBe("done"), {
        timeout: 5000,
      });
      expect((await jobRow(first)).status).toBe("done");
      expect(reports).toBe(2);
    } finally {
      release();
      agent.stop();
      await loop;
    }
    expect(sink.written.map((entry) => [...entry.bytes])).toEqual([
      [1],
      [2],
      [...esc().kick().bytes()],
    ]);
  });

  it.each(["document", "drawer"] as const)(
    "hands the unsent %s to only one of two agents",
    async (kind) => {
      const app = mountApp();
      app.get("/api/node", (c) =>
        c.json({ nodeId: cfg.nodeId, term: 1, acceptingSales: true, environment: "preproduction" }),
      );
      const a = await joinAndAccept(app, "Agent A");
      const b = await joinAndAccept(app, "Agent B");
      const printerId = await createPrinterVia(app, a.agentId);
      const first = await enqueue(printerId, new Uint8Array([1]));
      const tail = await withTransaction(suite.db, async (tx) => {
        const queued = await enqueuePrintJob(tx, printerId, new Uint8Array([2]), null, {
          kind: kind,
        });
        await tx
          .update(printJobs)
          .set({ createdAt: new Date(Date.now() - 2_000).toISOString() })
          .where(eq(printJobs.id, first));
        await tx
          .update(printJobs)
          .set({ createdAt: new Date(Date.now() - 1_000).toISOString() })
          .where(eq(printJobs.id, queued.jobId));
        return queued.jobId;
      });
      const sink = new FakeSink();
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let entered!: () => void;
      const sending = new Promise<void>((resolve) => {
        entered = resolve;
      });
      const fetch: typeof globalThis.fetch = async (url, init) => app.request(String(url), init);
      const serverUrl = "http://box.test";
      const firstAgent = createAgent({
        host: fakeHost({
          token: a.token,
          fetch,
          config: { serverUrl, name: "Agent A" },
          transport: {
            send: async (target, payload) => {
              await sink.send(target, payload);
              if (payload[0] === 1) {
                entered();
                await gate;
              }
            },
          },
        }),
      });
      const secondAgent = createAgent({
        host: fakeHost({
          token: b.token,
          fetch,
          config: { serverUrl, name: "Agent B" },
          transport: sink,
        }),
      });
      const running = firstAgent.runOnce();
      try {
        await sending;
        await withTransaction(suite.db, (tx) =>
          tx
            .update(printJobs)
            .set({ claimedAt: "2026-01-01T00:00:00.000Z" })
            .where(eq(printJobs.id, tail)),
        );
        await secondAgent.runOnce();
        expect((await jobRow(tail)).status).toBe("queued");
      } finally {
        release();
        await running;
      }
      await firstAgent.runOnce();
      await secondAgent.runOnce();
      expect(sink.written.map((entry) => [...entry.bytes])).toEqual([[1], [2]]);
      expect((await jobRow(first)).status).toBe("done");
      expect((await jobRow(tail)).status).toBe("done");
    },
  );
  it.each([
    { kind: "document" as const, expected: [[7], [7]], status: "done" },
    { kind: "drawer" as const, expected: [[7]], status: "failed" },
  ])("a lost $kind report preserves its recovery policy", async ({ kind, expected, status }) => {
    const app = mountApp();
    app.get("/api/node", (c) =>
      c.json({ nodeId: cfg.nodeId, term: 1, acceptingSales: true, environment: "preproduction" }),
    );
    const a = await joinAndAccept(app, "Agent A");
    const b = await joinAndAccept(app, "Agent B");
    const printerId = await createPrinterVia(app, a.agentId);
    const job = await withTransaction(suite.db, (tx) =>
      enqueuePrintJob(tx, printerId, new Uint8Array([7]), null, { kind: kind }),
    );
    const sink = new FakeSink();
    const serverUrl = "http://box.test";
    const fetchA: typeof globalThis.fetch = async (url, init) => {
      if (String(url).endsWith("/result"))
        return Promise.resolve(new Response(null, { status: 503 }));
      return app.request(String(url), init);
    };
    const firstAgent = createAgent({
      host: fakeHost({
        token: a.token,
        fetch: fetchA,
        config: { serverUrl, name: "Agent A" },
        transport: sink,
      }),
    });
    await firstAgent.runOnce();
    expect(sink.written.map((entry) => [...entry.bytes])).toEqual([[7]]);
    await withTransaction(suite.db, (tx) =>
      tx
        .update(printJobs)
        .set({ claimedAt: "2026-01-01T00:00:00.000Z" })
        .where(eq(printJobs.id, job.jobId)),
    );
    const fetchB: typeof globalThis.fetch = async (url, init) => app.request(String(url), init);
    const secondAgent = createAgent({
      host: fakeHost({
        token: b.token,
        fetch: fetchB,
        config: { serverUrl, name: "Agent B" },
        transport: sink,
      }),
    });
    await secondAgent.runOnce();
    await secondAgent.runOnce();
    expect(sink.written.map((entry) => [...entry.bytes])).toEqual(expected);
    expect((await jobRow(job.jobId)).status).toBe(status);
    if (kind === "drawer") {
      const listed = await send(app, "GET", "/management-api/print-jobs", {
        cookie: managerCookie,
      });
      expect(listed.status).toBe(200);
      const rows = (await listed.json()).jobs as {
        id: string;
        status: string;
        canResend: boolean;
      }[];
      expect(rows.find((row) => row.id === job.jobId)).toMatchObject({
        status: "failed",
        attempts: 0,
        kind: "drawer",
        lastError: "print_job.drawer_outcome_unknown",
        canResend: false,
      });
    }
  });
  it.each(["lost report", "uncertain write"] as const)(
    "does not repeat the actual drawer pulse after a %s",
    async (mode) => {
      const app = mountApp();
      app.get("/api/node", (c) =>
        c.json({ nodeId: cfg.nodeId, term: 1, acceptingSales: true, environment: "preproduction" }),
      );
      const a = await joinAndAccept(app, "Agent A");
      const b = await joinAndAccept(app, "Agent B");
      const printerId = await createPrinterVia(app, a.agentId);
      const pulse = await withTransaction(suite.db, (tx) =>
        enqueuePrintJob(tx, printerId, esc().kick().bytes(), null, { kind: "drawer" }),
      );
      const sink = new FakeSink();
      const serverUrl = "http://box.test";
      const fetchA: typeof globalThis.fetch = async (url, init) => {
        if (mode === "lost report" && String(url).endsWith("/result"))
          return new Response(null, { status: 503 });
        return app.request(String(url), init);
      };
      const first = createAgent({
        host: fakeHost({
          token: a.token,
          fetch: fetchA,
          config: { serverUrl, name: "Agent A" },
          transport: {
            send: async (target, bytes) => {
              await sink.send(target, bytes);
              if (mode === "uncertain write") throw new Error("connection reset after pulse");
            },
          },
        }),
      });
      await first.runOnce();
      await suite.db
        .update(printJobs)
        .set({ claimedAt: "2026-01-01T00:00:00.000Z" })
        .where(eq(printJobs.id, pulse.jobId));
      const fetchB: typeof globalThis.fetch = async (url, init) => app.request(String(url), init);
      const second = createAgent({
        host: fakeHost({
          token: b.token,
          fetch: fetchB,
          config: { serverUrl, name: "Agent B" },
          transport: sink,
        }),
      });
      await second.runOnce();
      await first.runOnce();
      expect(sink.written.map((entry) => [...entry.bytes])).toEqual([[27, 112, 0, 25, 250]]);
      expect(await jobRow(pulse.jobId)).toMatchObject(
        mode === "lost report"
          ? { status: "failed", attempts: 0, last_error: "print_job.drawer_outcome_unknown" }
          : { status: "failed", attempts: 1, last_error: "print_job.delivery_failed" },
      );
    },
  );

  it("preserves failed-ticket order on one printer while another printer proceeds", async () => {
    const app = mountApp();
    app.get("/api/node", (c) =>
      c.json({ nodeId: cfg.nodeId, term: 1, acceptingSales: true, environment: "preproduction" }),
    );
    const a = await joinAndAccept(app, "Agent A");
    const b = await joinAndAccept(app, "Agent B");
    const printerId = await createPrinterVia(app, a.agentId);
    const first = await enqueue(printerId, new Uint8Array([1]));
    const tail = await enqueue(printerId, new Uint8Array([2]));
    await suite.db
      .update(printJobs)
      .set({ createdAt: "2026-01-01T00:00:00.000Z" })
      .where(eq(printJobs.id, first));
    await suite.db
      .update(printJobs)
      .set({ createdAt: "2026-01-01T00:00:01.000Z" })
      .where(eq(printJobs.id, tail));
    const fetch: typeof globalThis.fetch = async (url, init) => app.request(String(url), init);
    const serverUrl = "http://box.test";
    const failed = createAgent({
      host: fakeHost({
        token: a.token,
        fetch,
        config: { serverUrl, name: "Agent A" },
        transport: {
          send: async () => {
            throw new Error("paper out");
          },
        },
      }),
    });
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    await failed.runOnce();
    expect(await jobRow(first)).toMatchObject({
      status: "failed",
      attempts: 1,
      last_error: "print_job.delivery_failed",
    });
    const created = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: { name: "Other", transport: "network_tcp", host: "10.0.0.10" },
    });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    const other = await enqueue(id, new Uint8Array([9]));
    await suite.db
      .update(printJobs)
      .set({ createdAt: "2026-01-01T00:00:02.000Z" })
      .where(eq(printJobs.id, other));
    const sink = new FakeSink();
    const recovered = createAgent({
      host: fakeHost({
        token: b.token,
        fetch,
        config: { serverUrl, name: "Agent B" },
        transport: sink,
      }),
    });
    await recovered.runOnce();
    vi.setSystemTime(Date.now() + 5_000);
    await recovered.runOnce();
    await recovered.runOnce();
    expect(sink.written.map((entry) => [...entry.bytes])).toEqual([[9], [1], [2]]);
    expect(await jobRow(first)).toMatchObject({ status: "done", attempts: 1 });
    expect((await jobRow(tail)).status).toBe("done");
    expect((await jobRow(other)).status).toBe("done");
  });

  it("bounds failed drawer history without pretending five sends failed", async () => {
    const app = mountApp();
    const a = await joinAndAccept(app);
    const printerId = await createPrinterVia(app, a.agentId);
    const ids: string[] = [];
    await withTransaction(suite.db, async (tx) => {
      for (let i = 0; i < 101; i += 1) {
        const job = await enqueuePrintJob(tx, printerId, new Uint8Array([7]), null, {
          kind: "drawer",
        });
        ids.push(job.jobId);
        await tx
          .update(printJobs)
          .set({
            status: "failed",
            attempts: 1,
            lastError: "uncertain write",
            createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(),
          })
          .where(eq(printJobs.id, job.jobId));
      }
    });
    const reply = await send(app, "GET", "/management-api/print-jobs", { cookie: managerCookie });
    expect(reply.status).toBe(200);
    const rows = (await reply.json()).jobs as {
      id: string;
      attempts: number;
      canResend: boolean;
    }[];
    expect(rows.map((row) => row.id)).toEqual(ids.slice(1).reverse());
    expect(rows.map((row) => row.attempts)).toEqual(Array.from({ length: 100 }, () => 1));
  });
});

describe("POST /print-api/agent/jobs — the pull carries nodeId + servers", () => {
  it("echoes this node's id and the venue's routable servers (primary first) alongside the jobs", async () => {
    const app = mountApp({ pairingOpen: true });
    const { agentId, token } = await joinAndAccept(app);
    await createPrinterVia(app, agentId);
    const res = await send(app, "POST", "/print-api/agent/jobs", { bearer: token });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      nodeId: string;
      servers: { nodeId: string; url: string; standing: string }[];
      jobs: unknown[];
    };
    expect(body.nodeId).toBe(cfg.nodeId);
    expect(body.servers).toEqual(EXPECTED_SERVERS);
  });
});

describe("mountPrintApi — agent claim + report", () => {
  it("claims this agent's queued jobs (payload as base64), marking them printing (committed)", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app);
    const printerId = await createPrinterVia(app, agentId);
    const payload = esc(WIDE).line("Table 4").cut().bytes();
    const jobId = await enqueue(printerId, payload);

    const res = await send(app, "POST", "/print-api/agent/jobs", { bearer: token });
    expect(res.status).toBe(200);
    const { jobs } = (await res.json()) as {
      jobs: {
        id: string;
        printerId: string;
        transport: string;
        host: string | null;
        port: number | null;
        localKey: string | null;
        payload: string;
      }[];
    };
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      id: jobId,
      printerId,
      transport: "network_tcp",
      host: "10.0.0.9",
      port: 9100,
      localKey: null,
    });
    expect(Buffer.from(jobs[0]!.payload, "base64").equals(Buffer.from(payload))).toBe(true);
    // The claim committed within the request.
    expect((await jobRow(jobId)).status).toBe("printing");
    const again = await send(app, "POST", "/print-api/agent/jobs", { bearer: token });
    expect(((await again.json()) as { jobs: unknown[] }).jobs).toHaveLength(0);
  });

  it("does NOT claim a usb job whose key the pulling box cannot see (derived eligibility)", async () => {
    // The visible key is the isolation between boxes: a network_tcp printer is claimable by any box,
    // so a cross-agent claim of one is expected.
    const app = mountApp();
    const mine = await joinAndAccept(app, "Mine");
    const serial = `SN-${randomUUID()}`;
    const usbPrinter = await createUsbPrinter(app, serial, "Other USB");
    const jobId = await enqueue(usbPrinter, new Uint8Array([1]));

    const res = await pull(app, mine.token, { visible: [], scanned: [] });
    expect(res.jobs).toHaveLength(0);
    expect((await jobRow(jobId)).status).toBe("queued");
  });

  it("stores a catch-all for an unknown result and logs its diagnostic", async () => {
    const log = vi.fn<Logger>();
    const app = mountApp({ log });
    const { agentId, token } = await joinAndAccept(app);
    const printerId = await createPrinterVia(app, agentId);
    const doneJob = await enqueue(printerId, new Uint8Array([1]));
    const failJob = await enqueue(printerId, new Uint8Array([2]));
    await send(app, "POST", "/print-api/agent/jobs", { bearer: token });

    const doneRes = await send(app, "POST", `/print-api/agent/jobs/${doneJob}/result`, {
      bearer: token,
      body: { status: "done" },
    });
    expect(doneRes.status).toBe(204);
    const done = await jobRow(doneJob);
    expect(done.status).toBe("done");
    expect(done.delivered_at).not.toBeNull();
    expect((await pull(app, token)).jobs.map((job) => job.id)).toEqual([failJob]);

    const failRes = await send(app, "POST", `/print-api/agent/jobs/${failJob}/result`, {
      bearer: token,
      body: { status: "failed", error: "printer offline" },
    });
    expect(failRes.status).toBe(204);
    const failed = await jobRow(failJob);
    expect(failed.status).toBe("failed");
    expect(failed.attempts).toBe(1);
    expect(failed.last_error).toBe("print_job.delivery_failed");
    expect(log).toHaveBeenCalledWith("warn", "print_job.delivery_failed", {
      jobId: failJob,
      agentId,
      reason: "print_job.delivery_failed",
      diagnostic: "printer offline",
    });
  });

  it("stores the catch-all when a failed report has no error and an unusable diagnostic", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app);
    const printerId = await createPrinterVia(app, agentId);
    const jobId = await enqueue(printerId, new Uint8Array([1]));
    await send(app, "POST", "/print-api/agent/jobs", { bearer: token });
    const res = await send(app, "POST", `/print-api/agent/jobs/${jobId}/result`, {
      bearer: token,
      body: { status: "failed", diagnostic: null },
    });
    expect(res.status).toBe(204);
    const row = await jobRow(jobId);
    expect(row.status).toBe("failed");
    expect(row.last_error).toBe("print_job.delivery_failed");
  });

  it("a report for another agent's job is an idempotent no-op (204, the job is NOT mutated)", async () => {
    // The other agent claims the job first, so only the `claimed_by` predicate, not the
    // `status = 'printing'` one, can stop this report.
    const log = vi.fn<Logger>();
    const app = mountApp({ log });
    const mine = await joinAndAccept(app, "Mine");
    const other = await joinAndAccept(app, "Other");
    const otherPrinter = await createPrinterVia(app, other.agentId, "Other printer");
    const jobId = await enqueue(otherPrinter, new Uint8Array([1]));
    await send(app, "POST", "/print-api/agent/jobs", { bearer: other.token });

    const res = await send(app, "POST", `/print-api/agent/jobs/${jobId}/result`, {
      bearer: mine.token,
      body: { status: "done" },
    });
    expect(res.status).toBe(204);
    expect((await jobRow(jobId)).status).toBe("printing");
    const failed = await send(app, "POST", `/print-api/agent/jobs/${jobId}/result`, {
      bearer: mine.token,
      body: { status: "failed", error: "foreign printer detail" },
    });
    expect(failed.status).toBe(204);
    expect((await jobRow(jobId)).status).toBe("printing");
    expect(log).not.toHaveBeenCalled();
  });

  it("a duplicated failed report is idempotent — attempts is bumped ONCE (the status='printing' guard)", async () => {
    // A retried report must not burn the attempt cap faster than deliveries warrant.
    const log = vi.fn<Logger>();
    const app = mountApp({ log });
    const { agentId, token } = await joinAndAccept(app);
    const printerId = await createPrinterVia(app, agentId);
    const jobId = await enqueue(printerId, new Uint8Array([1]));
    await send(app, "POST", "/print-api/agent/jobs", { bearer: token });

    const first = await send(app, "POST", `/print-api/agent/jobs/${jobId}/result`, {
      bearer: token,
      body: {
        status: "failed",
        error: "print_job.could_not_connect",
        diagnostic: "could not reach printer",
      },
    });
    expect(first.status).toBe(204);
    const second = await send(app, "POST", `/print-api/agent/jobs/${jobId}/result`, {
      bearer: token,
      body: { status: "failed", error: "offline again" },
    });
    expect(second.status).toBe(204);
    const row = await jobRow(jobId);
    expect(row.status).toBe("failed");
    expect(row.attempts).toBe(1);
    expect(row.last_error).toBe("print_job.could_not_connect");
    expect(log.mock.calls.map(([, , fields]) => fields?.diagnostic)).toEqual([
      "could not reach printer",
    ]);
  });

  it("report screens the status (a bad/absent status → 400) and the job id shape (non-uuid → 400)", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app);
    const goodId = randomUUID();
    const badStatus = await send(app, "POST", `/print-api/agent/jobs/${goodId}/result`, {
      bearer: token,
      body: { status: "printing" },
    });
    expect(badStatus.status).toBe(400);
    expect(
      (await badStatus.json()) as { error: { code: string; params: { field: string } } },
    ).toMatchObject({ error: { code: "management.request_invalid", params: { field: "status" } } });

    const badId = await send(app, "POST", "/print-api/agent/jobs/not-a-uuid/result", {
      bearer: token,
      body: { status: "done" },
    });
    expect(badId.status).toBe(400);
    expect((await badId.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "shared.invalid_id" },
    });
  });

  it("a report for an unknown (well-formed) job id is an idempotent 204", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app);
    await createPrinterVia(app, agentId);
    const res = await send(app, "POST", `/print-api/agent/jobs/${randomUUID()}/result`, {
      bearer: token,
      body: { status: "done" },
    });
    expect(res.status).toBe(204);
  });

  it("the agent routes refuse a missing / malformed Bearer with 401 agent.unauthorized", async () => {
    const app = mountApp();
    const noAuth = await send(app, "POST", "/print-api/agent/jobs");
    expect(noAuth.status).toBe(401);
    expect((await noAuth.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "agent.unauthorized" },
    });
    const garbage = await send(app, "POST", "/print-api/agent/jobs", { bearer: "not.a.token" });
    expect(garbage.status).toBe(401);
    const badSecret = await send(app, "POST", `/print-api/agent/jobs/${randomUUID()}/result`, {
      bearer: `${randomUUID()}.deadbeef`,
      body: { status: "done" },
    });
    expect(badSecret.status).toBe(401);
  });

  it("a REVOKED agent fails the claim AND the report with 401 until Add allows the same identity", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app);
    const printerId = await createPrinterVia(app, agentId);
    const jobId = await enqueue(printerId, new Uint8Array([1]));
    expect((await send(app, "POST", "/print-api/agent/jobs", { bearer: token })).status).toBe(200);

    const queuedId = await enqueue(printerId, new Uint8Array([2]));
    const revoke = await send(app, "POST", `/management-api/print-agents/${agentId}/revoke`, {
      cookie: managerCookie,
    });
    expect(revoke.status).toBe(204);

    const claim = await send(app, "POST", "/print-api/agent/jobs", { bearer: token });
    expect(claim.status).toBe(401);
    const report = await send(app, "POST", `/print-api/agent/jobs/${jobId}/result`, {
      bearer: token,
      body: { status: "done" },
    });
    expect(report.status).toBe(401);
    expect((await jobRow(queuedId)).status).toBe("queued");
    expect(
      (
        await send(app, "POST", `/management-api/print-agents/${agentId}/allow`, {
          cookie: managerCookie,
        })
      ).status,
    ).toBe(204);
    expect(
      (
        await send(app, "POST", `/print-api/agent/jobs/${jobId}/result`, {
          bearer: token,
          body: { status: "done" },
        })
      ).status,
    ).toBe(204);
    expect((await jobRow(jobId)).status).toBe("done");
    expect((await pull(app, token)).jobs.map((job) => job.id)).toEqual([queuedId]);
  });
});

describe("POST /print-api/agent/jobs — inventory pull + discovery window", () => {
  it.each(["usb", "bluetooth"] as const)(
    "offers later tickets after a visible %s printer stops connecting",
    async (transport) => {
      const app = mountApp();
      const { token } = await joinAndAccept(app);
      const localKey = transport === "usb" ? randomUUID() : "5A:4A:45:9B:FB:BA";
      const source =
        transport === "usb"
          ? await createUsbPrinter(app, localKey)
          : await registerBluetooth(app, localKey);
      await pull(app, token, { visible: [{ transport, localKey }], scanned: [] });
      await createNetworkPrinter(app, "10.123.41.56", transport === "usb" ? 9100 : 9101);
      const ticket = (table: string) =>
        withTransaction(suite.db, (tx) =>
          enqueuePrintJob(tx, source, esc(WIDE).line(table).cut().bytes(), null, {
            reprintDocument: { version: 1, builder: "kitchen_ticket" },
          }),
        );
      const { jobId: first } = await ticket("Table 1");
      const { jobId: next } = await ticket("Table 2");
      await withTransaction(suite.db, async (tx) => {
        await tx
          .update(printJobs)
          .set({
            attempts: 6,
            lastDeliveryFailure: "print_job.could_not_connect",
            lastDeliveryFailureAt: new Date().toISOString(),
          })
          .where(eq(printJobs.id, first));
      });
      const listing = await send(app, "GET", "/management-api/print-jobs", {
        cookie: managerCookie,
      });
      const queue = await listing.json();
      expect(queue.jobs.find((j: { id: string }) => j.id === next)).toMatchObject({
        stuck: true,
        waitReason: "print_job.could_not_connect",
      });
      expect(queue.moveOffers).toContainEqual(
        expect.objectContaining({
          sourcePrinterId: source,
          jobIds: expect.arrayContaining([first, next]),
        }),
      );
    },
  );

  it("carries the inventory and claims by visible key (usb)", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app);
    // Unique per test: the suite shares one location, and `local_key` is unique per location.
    const serial = `SN-${randomUUID()}`;
    const printerId = await createUsbPrinter(app, serial, "Kitchen USB printer");
    const payload = esc(WIDE).line("Table 4").cut().bytes();
    const jobId = await enqueue(printerId, payload);

    const blind = await pull(app, token, { visible: [], scanned: [] });
    expect(blind.jobs).toHaveLength(0);
    expect((await jobRow(jobId)).status).toBe("queued");

    const seen = await pull(app, token, {
      visible: [{ transport: "usb", localKey: serial }],
      scanned: [],
    });
    expect(seen.jobs).toHaveLength(1);
    expect(seen.jobs[0]).toMatchObject({
      id: jobId,
      printerId,
      transport: "usb",
      localKey: serial,
      host: null,
    });
    expect(Buffer.from(seen.jobs[0]!.payload, "base64").equals(Buffer.from(payload))).toBe(true);
    expect((await jobRow(jobId)).status).toBe("printing");
  });

  it("passes an explicitly requested address to agents even outside their local subnet", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app);
    const response = await send(app, "POST", "/management-api/printer-discovery/probe", {
      cookie: managerCookie,
      body: { host: "192.168.20.247", port: 9100 },
    });
    expect(response.status).toBe(200);
    const target = (await response.json()) as { host: string; port: number; expiresAt: number };
    expect(target).toEqual({
      host: "192.168.20.247",
      port: 9100,
      requestedAt: expect.any(Number),
      expiresAt: expect.any(Number),
    });
    const reply = await pull(app, token);
    expect(reply).toMatchObject({
      networkProbes: [{ host: target.host, port: target.port, expiresInMs: expect.any(Number) }],
    });
    const probe = reply.networkProbes?.[0];
    expect(probe?.expiresInMs).toBeGreaterThan(0);
    expect(probe?.expiresInMs).toBeLessThanOrEqual(30_000);
  });

  it("returns the remaining discovery duration after a discovery window is opened", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app);
    expect((await pull(app, token)).discoveryExpiresInMs).toBeNull();

    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    const wall = Date.now();
    let steady = 1_000;
    vi.spyOn(Date, "now").mockReturnValue(wall);
    vi.spyOn(performance, "now").mockImplementation(() => steady);
    const start = await send(app, "POST", "/management-api/printer-discovery/start", {
      cookie: managerCookie,
    });
    expect(start.status).toBe(200);
    expect(await start.json()).toEqual({ discoveryUntil: wall + 180_000 });

    steady += 180_000 - 1234;
    expect((await pull(app, token)).discoveryExpiresInMs).toBe(1234);
  });

  it("times the discovery window on the steady clock while answering a wall-clock end", async () => {
    const day = 86_400_000;
    const base = Date.now();
    let wall = base;
    let steady = 1_000;
    const app = mountApp();
    const { token } = await joinAndAccept(app);
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    vi.spyOn(Date, "now").mockImplementation(() => wall);
    vi.spyOn(performance, "now").mockImplementation(() => steady);
    const start = await send(app, "POST", "/management-api/printer-discovery/start", {
      cookie: managerCookie,
    });
    expect(await start.json()).toEqual({ discoveryUntil: base + 180_000 });
    for (const stepped of [base - 400 * day, base + 400 * day]) {
      wall = stepped;
      expect((await pull(app, token)).discoveryExpiresInMs).toBe(180_000);
    }
    steady += 179_999;
    expect((await pull(app, token)).discoveryExpiresInMs).toBe(1);
    steady += 1;
    expect((await pull(app, token)).discoveryExpiresInMs).toBeNull();
  });

  it("never hands out more than three minutes when a fractional steady clock reads the same twice", async () => {
    // 91037.4 + 180000 - 91037.4 is a hair over 180000 in floating point.
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    vi.spyOn(performance, "now").mockReturnValue(91_037.4);
    const app = mountApp();
    const { token } = await joinAndAccept(app);
    await send(app, "POST", "/management-api/printer-discovery/start", { cookie: managerCookie });
    expect((await pull(app, token)).discoveryExpiresInMs).toBe(180_000);
  });

  it("hands out whole milliseconds left, rounded up, from a fractional steady clock", async () => {
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    const steady = vi.spyOn(performance, "now").mockReturnValue(1_000.5);
    const app = mountApp();
    const { token } = await joinAndAccept(app);
    await send(app, "POST", "/management-api/printer-discovery/start", { cookie: managerCookie });
    steady.mockReturnValue(1_000.75);
    // 179_999.75 left.
    expect((await pull(app, token)).discoveryExpiresInMs).toBe(180_000);
  });

  /** A session of its own, so ageing it cannot expire the shared manager cookie. */
  async function ownManagerSession(
    minutesIdle: number,
  ): Promise<{ cookie: string; token: string }> {
    const token = await withTransaction(suite.db, async (tx) => {
      const [mgr] = await seedPersons(tx, {
        displayName: `Renewing Manager ${randomUUID()}`,
        pinHash: fixturePinHash("1234"),
        role: "manager",
      });
      return (await startManagementSession(tx, { method: "password", personId: mgr!.id })).token;
    });
    const seenAt = new Date(Date.now() - minutesIdle * 60_000).toISOString();
    await suite.db.execute(sql`
      update dashboard_sessions set last_seen_at = ${seenAt}
      where token_hash = ${hashSessionToken(token)}`);
    return { cookie: `${MANAGEMENT_COOKIE}=${token}`, token };
  }

  it("renews the discovery window without extending the dashboard session, while opening it does", async () => {
    const app = mountApp();
    const { token: agentToken } = await joinAndAccept(app);
    const { cookie, token } = await ownManagerSession(10);
    const session = () =>
      withTransaction(suite.db, (tx) => resolveManagementSession(tx, token, { touch: false }));
    const before = await session();

    const renewed = await send(app, "POST", "/management-api/printer-discovery/renew", { cookie });
    expect(renewed.status).toBe(200);
    const { discoveryUntil } = (await renewed.json()) as { discoveryUntil: number };
    expect(discoveryUntil).toBeGreaterThan(Date.now());
    expect((await pull(app, agentToken)).discoveryExpiresInMs).toBeGreaterThan(0);
    expect((await session()).expiresAt).toBe(before.expiresAt);

    const started = await send(app, "POST", "/management-api/printer-discovery/start", { cookie });
    expect(started.status).toBe(200);
    expect(Date.parse((await session()).expiresAt)).toBeGreaterThan(Date.parse(before.expiresAt));
  });

  it("refuses to renew the discovery window once the dashboard session has expired, leaving it shut", async () => {
    const app = mountApp();
    const { token: agentToken } = await joinAndAccept(app);
    const { cookie } = await ownManagerSession(60);

    const renewed = await send(app, "POST", "/management-api/printer-discovery/renew", { cookie });
    expect(renewed.status).toBe(401);
    expect(((await renewed.json()) as { error: { code: string } }).error.code).toBe(
      "management_session.expired",
    );
    expect((await pull(app, agentToken)).discoveryExpiresInMs).toBeNull();
  });

  it("GET /management-api/discovered-printers lists reported devices, marking registered ones", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app, "Inventory agent");
    const registeredSerial = `SN-${randomUUID()}`;
    const unregisteredSerial = `SN-${randomUUID()}`;
    await pull(app, token, {
      visible: [
        { transport: "usb", localKey: registeredSerial, make: "Epson", model: "TM-T20" },
        { transport: "usb", localKey: unregisteredSerial, make: "Star" },
      ],
      scanned: [],
    });
    const registeredId = await createUsbPrinter(app, registeredSerial, "Registered USB");

    const res = await send(app, "GET", "/management-api/discovered-printers", {
      cookie: managerCookie,
    });
    expect(res.status).toBe(200);
    const rows = (await res.json()) as {
      agentId: string;
      agentName: string | null;
      transport: string;
      localKey?: string;
      make?: string;
      alreadyRegistered: boolean;
      printerId: string | null;
      lastSeenAt: string;
    }[];
    const one = rows.find((r) => r.localKey === registeredSerial)!;
    const two = rows.find((r) => r.localKey === unregisteredSerial)!;
    expect(one).toMatchObject({
      agentId,
      agentName: "Inventory agent",
      transport: "usb",
      make: "Epson",
      alreadyRegistered: true,
      printerId: registeredId,
    });
    expect(two).toMatchObject({
      agentId,
      agentName: "Inventory agent",
      transport: "usb",
      alreadyRegistered: false,
      printerId: null,
    });
    expect(one.lastSeenAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("GET /management-api/discovered-printers marks a scanned network printer registered by host+port", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app, "Inventory agent");
    const [a, b] = randomUUID().split("-")[0]!.match(/../g)!;
    const host = `10.9.${parseInt(a!, 16) % 250}.${parseInt(b!, 16) % 250}`;
    const printerId = await createNetworkPrinter(app, host, 9100, "Counter");
    const before = Date.now();
    await pull(app, token, {
      visible: [],
      scanned: [
        { transport: "network_tcp", host, port: 9100, name: "Epson" },
        { transport: "network_tcp", host, port: 9101 },
      ],
    });

    const res = await send(app, "GET", "/management-api/discovered-printers", {
      cookie: managerCookie,
    });
    expect(res.status).toBe(200);
    const rows = (await res.json()) as {
      host?: string;
      port?: number;
      alreadyRegistered: boolean;
      printerId: string | null;
      lastSeenAt: string;
    }[];
    const matched = rows.find((r) => r.host === host && r.port === 9100)!;
    expect(matched).toMatchObject({ alreadyRegistered: true, printerId });
    expect(Date.parse(matched.lastSeenAt)).toBeGreaterThanOrEqual(before);
    expect(rows.find((r) => r.host === host && r.port === 9101)).toMatchObject({
      alreadyRegistered: false,
      printerId: null,
    });
  });

  it("GET /management-api/discovered-printers matches a registered printer whose port is null on 9100", async () => {
    // Otherwise a working printer with a cleared port reappears as unregistered.
    const app = mountApp();
    const { token } = await joinAndAccept(app, "Inventory agent");
    const host = "10.9.250.1";
    const printerId = await createNetworkPrinter(app, host, 9100, "Counter");
    const cleared = await send(app, "PATCH", `/management-api/printers/${printerId}`, {
      cookie: managerCookie,
      body: { port: null },
    });
    expect(cleared.status).toBe(204);
    await pull(app, token, {
      visible: [],
      scanned: [{ transport: "network_tcp", host, port: 9100 }],
    });
    const res = await send(app, "GET", "/management-api/discovered-printers", {
      cookie: managerCookie,
    });
    expect(res.status).toBe(200);
    const rows = (await res.json()) as { host?: string; printerId: string | null }[];
    expect(rows.find((r) => r.host === host)).toMatchObject({ printerId });
  });

  it("GET /management-api/discovered-printers marks a scanned office printer only when the agent sent exactly true", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app, "Inventory agent");
    const host = "10.9.251.1";
    await pull(app, token, {
      visible: [],
      scanned: [
        { transport: "network_tcp", host, port: 631, pagePrinter: true },
        { transport: "network_tcp", host, port: 632, pagePrinter: false },
        { transport: "network_tcp", host, port: 633, pagePrinter: "true" },
        { transport: "network_tcp", host, port: 634, pagePrinter: 1 },
        { transport: "network_tcp", host, port: 9100 },
      ],
    });
    const res = await send(app, "GET", "/management-api/discovered-printers", {
      cookie: managerCookie,
    });
    expect(res.status).toBe(200);
    const rows = (await res.json()) as Record<string, unknown>[];
    const byPort = new Map(rows.map((r) => [r.port, r]));
    expect(byPort.get(631)).toMatchObject({ pagePrinter: true });
    for (const port of [632, 633, 634, 9100]) {
      expect(byPort.get(port)).toBeDefined();
      expect(byPort.get(port)).not.toHaveProperty("pagePrinter");
    }
  });

  it("GET /management-api/discovered-printers marks every agent's entry for an address one agent saw as an office printer", async () => {
    const app = mountApp();
    const first = await joinAndAccept(app, "Kitchen agent");
    const second = await joinAndAccept(app, "Bar agent");
    const host = "10.9.252.1";
    await pull(app, first.token, {
      visible: [],
      scanned: [
        { transport: "network_tcp", host, port: 9100, pagePrinter: true },
        { transport: "network_tcp", host: "10.9.252.2", port: 9100 },
      ],
    });
    await pull(app, second.token, {
      visible: [],
      scanned: [
        { transport: "network_tcp", host, port: 9100 },
        { transport: "network_tcp", host, port: 9101 },
        { transport: "network_tcp", host: "10.9.252.2", port: 9100 },
      ],
    });
    const res = await send(app, "GET", "/management-api/discovered-printers", {
      cookie: managerCookie,
    });
    expect(res.status).toBe(200);
    const rows = (await res.json()) as Record<string, unknown>[];
    const at = (agentId: string, h: string, port: number) =>
      rows.find((r) => r.agentId === agentId && r.host === h && r.port === port);
    expect(at(first.agentId, host, 9100)).toMatchObject({ pagePrinter: true });
    // Marked although the second agent reported no mark of its own.
    expect(at(second.agentId, host, 9100)).toMatchObject({ pagePrinter: true });
    expect(at(second.agentId, host, 9101)).not.toHaveProperty("pagePrinter");
    expect(at(first.agentId, "10.9.252.2", 9100)).not.toHaveProperty("pagePrinter");
    expect(at(second.agentId, "10.9.252.2", 9100)).not.toHaveProperty("pagePrinter");
  });

  it("POST /management-api/printers with a duplicate local_key → 409 printer.already_registered", async () => {
    const app = mountApp();
    await joinAndAccept(app);
    const serial = `SN-DUP-${randomUUID()}`;
    await createUsbPrinter(app, serial, "First");
    const dup = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: { name: "Second", transport: "usb", localKey: serial },
    });
    expect(dup.status).toBe(409);
    expect(
      (await dup.json()) as { error: { code: string; params: { localKey: string } } },
    ).toMatchObject({
      error: { code: "printer.already_registered", params: { localKey: serial } },
    });
  });

  it("create requires localKey for usb (400) and ignores agentId/usbPath", async () => {
    const app = mountApp();
    const { agentId } = await joinAndAccept(app);
    const missing = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: { name: "Bad usb", transport: "usb", agentId, usbPath: "/dev/usb/lp0" },
    });
    expect(missing.status).toBe(400);
    expect((await missing.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "printer.invalid_config" },
    });
    const ok = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: {
        name: "Good usb",
        transport: "usb",
        localKey: `SN-OK-${randomUUID()}`,
        agentId,
        usbPath: "/dev/usb/lp0",
      },
    });
    expect(ok.status).toBe(201);
  });
});

describe("mountPrintApi — management: agents", () => {
  it("stores reported setup metadata, preserves omitted values and clears an explicit null URL", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app);
    for (const body of [{ setupUrl: "http://192.168.10.40:9310/", setupPort: 9210 }, {}]) {
      expect(
        (await send(app, "POST", "/print-api/agent/jobs", { bearer: token, body })).status,
      ).toBe(200);
      const rows = await (
        await send(app, "GET", "/management-api/print-agents", { cookie: managerCookie })
      ).json();
      expect(rows).toContainEqual(
        expect.objectContaining({ id: agentId, setupUrl: "http://192.168.10.40:9310" }),
      );
      expect(
        await suite.db
          .select({ port: printAgents.setupPort })
          .from(printAgents)
          .where(eq(printAgents.id, agentId)),
      ).toEqual([{ port: 9210 }]);
    }
    expect(
      (
        await send(app, "POST", "/print-api/agent/jobs", {
          bearer: token,
          body: { setupUrl: null },
        })
      ).status,
    ).toBe(200);
    const rows = await (
      await send(app, "GET", "/management-api/print-agents", { cookie: managerCookie })
    ).json();
    expect(rows).toContainEqual(expect.objectContaining({ id: agentId, setupUrl: null }));
  });

  it("says an agent is on this box only when it was enrolled under this box's node id", async () => {
    const app = mountApp();
    const { agentId } = await joinAndAccept(app);
    try {
      for (const [nodeId, expected] of [
        [cfg.nodeId, true],
        [randomUUID(), false],
        [null, false],
      ] as const) {
        await suite.db.update(printAgents).set({ nodeId }).where(eq(printAgents.id, agentId));
        const rows = await (
          await send(app, "GET", "/management-api/print-agents", { cookie: managerCookie })
        ).json();
        expect(rows).toContainEqual(
          expect.objectContaining({ id: agentId, nodeId, onThisBox: expected }),
        );
      }
    } finally {
      await suite.db.update(printAgents).set({ nodeId: null }).where(eq(printAgents.id, agentId));
    }
  });

  it("says an agent answers until five minutes after it was last heard from", async () => {
    const app = mountApp();
    const { agentId } = await joinAndAccept(app);
    const now = Date.now();
    vi.useFakeTimers({ toFake: ["Date"], now });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    for (const [quietMs, answering] of [
      [0, true],
      [300_000, true],
      [300_001, false],
      [null, false],
    ] as const) {
      const lastSeenAt = quietMs === null ? null : new Date(now - quietMs).toISOString();
      await suite.db.update(printAgents).set({ lastSeenAt }).where(eq(printAgents.id, agentId));
      const rows = await (
        await send(app, "GET", "/management-api/print-agents", { cookie: managerCookie })
      ).json();
      expect(rows).toContainEqual(expect.objectContaining({ id: agentId, lastSeenAt, answering }));
    }
  });

  describe("Bluetooth state an agent reports", () => {
    afterEach(() => {
      vi.useRealTimers();
    });
    async function listedBluetooth(app: Hono, agentId: string): Promise<unknown> {
      const rows = (await (
        await send(app, "GET", "/management-api/print-agents", { cookie: managerCookie })
      ).json()) as { id: string; bluetooth?: unknown }[];
      const row = rows.find((r) => r.id === agentId);
      expect(row).toBeDefined();
      expect(row).toHaveProperty("bluetooth");
      return row!.bluetooth;
    }

    it("lists null before any report, then each reported value", async () => {
      const app = mountApp();
      const { agentId, token } = await joinAndAccept(app);
      expect(await listedBluetooth(app, agentId)).toBeNull();
      await pull(app, token, { bluetooth: { available: true } });
      expect(await listedBluetooth(app, agentId)).toBe("available");
      for (const reason of BLUETOOTH_UNAVAILABLE_REASONS) {
        await pull(app, token, { bluetooth: { available: false, reason } });
        expect(await listedBluetooth(app, agentId)).toBe(reason);
      }
    });

    it("keeps the last value when a pull leaves the field out", async () => {
      const app = mountApp();
      const { agentId, token } = await joinAndAccept(app);
      await pull(app, token, { bluetooth: { available: false, reason: "no_controller" } });
      await pull(app, token, {});
      expect(await listedBluetooth(app, agentId)).toBe("no_controller");
    });

    it.each([
      ["a reason this server does not know", { available: false, reason: "on_fire" }],
      ["no reason", { available: false }],
      ["a string", "available"],
      ["null", null],
      ["an available flag that is not a boolean", { available: "yes" }],
    ])("ignores %s and still answers the pull", async (_label, bluetooth) => {
      const app = mountApp();
      const { agentId, token } = await joinAndAccept(app);
      await pull(app, token, { bluetooth: { available: true } });
      await pull(app, token, { bluetooth });
      expect(await listedBluetooth(app, agentId)).toBe("available");
    });

    it("lists null once the last report is more than a minute old", async () => {
      const app = mountApp();
      const { agentId, token } = await joinAndAccept(app);
      vi.useFakeTimers({ toFake: ["performance"] });
      await pull(app, token, { bluetooth: { available: true } });
      vi.advanceTimersByTime(60_000);
      expect(await listedBluetooth(app, agentId)).toBe("available");
      vi.advanceTimersByTime(1);
      expect(await listedBluetooth(app, agentId)).toBeNull();
    });

    it("tells the dashboard's agents list when the value changes, not when it repeats", async () => {
      const bus = new LiveEvents();
      const changes: unknown[] = [];
      bus.subscribe((event) => {
        changes.push(event);
      });
      const app = mountApp({ bus });
      const { token } = await joinAndAccept(app);
      const event = { kind: "change", change: { resources: [{ type: "print_agents" }] } };
      await pull(app, token, { bluetooth: { available: true } });
      expect(changes).toEqual([event]);
      await pull(app, token, { bluetooth: { available: true } });
      await pull(app, token, {});
      await pull(app, token, { bluetooth: { available: false, reason: "on_fire" } });
      expect(changes).toEqual([event]);
      await pull(app, token, { bluetooth: { available: false, reason: "dbus_unreachable" } });
      expect(changes).toEqual([event, event]);
    });

    it("tells the dashboard when a repeat follows a report it had stopped listing", async () => {
      const bus = new LiveEvents();
      const changes: unknown[] = [];
      bus.subscribe((event) => {
        changes.push(event);
      });
      const app = mountApp({ bus });
      const { agentId, token } = await joinAndAccept(app);
      vi.useFakeTimers({ toFake: ["performance"] });
      await pull(app, token, { bluetooth: { available: true } });
      vi.advanceTimersByTime(60_000);
      await pull(app, token, { bluetooth: { available: true } });
      expect(changes).toHaveLength(1);
      vi.advanceTimersByTime(60_001);
      expect(await listedBluetooth(app, agentId)).toBeNull();
      await pull(app, token, { bluetooth: { available: true } });
      expect(changes).toHaveLength(2);
      expect(await listedBluetooth(app, agentId)).toBe("available");
    });

    it("tells the dashboard once when a report expires with no newer one", async () => {
      const bus = new LiveEvents();
      const changes: unknown[] = [];
      bus.subscribe((event) => {
        changes.push(event);
      });
      const app = mountApp({ bus });
      const { agentId, token } = await joinAndAccept(app);
      vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });
      await pull(app, token, { bluetooth: { available: false, reason: "no_controller" } });
      expect(changes).toHaveLength(1);
      vi.advanceTimersByTime(60_000);
      expect(changes).toHaveLength(1);
      vi.advanceTimersByTime(1);
      expect(changes).toHaveLength(2);
      expect(await listedBluetooth(app, agentId)).toBeNull();
      vi.advanceTimersByTime(10 * 60_000);
      expect(changes).toHaveLength(2);
    });

    it("sends no expiry while newer reports keep arriving", async () => {
      const bus = new LiveEvents();
      const changes: unknown[] = [];
      bus.subscribe((event) => {
        changes.push(event);
      });
      const app = mountApp({ bus });
      const { agentId, token } = await joinAndAccept(app);
      vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });
      await pull(app, token, { bluetooth: { available: true } });
      vi.advanceTimersByTime(50_000);
      await pull(app, token, { bluetooth: { available: true } });
      vi.advanceTimersByTime(50_000);
      expect(changes).toHaveLength(1);
      expect(await listedBluetooth(app, agentId)).toBe("available");
      vi.advanceTimersByTime(10_001);
      expect(changes).toHaveLength(2);
    });

    it("forgets a revoked agent's report, so allowing it again lists null until a new report", async () => {
      const app = mountApp();
      const { agentId, token } = await joinAndAccept(app);
      await pull(app, token, { bluetooth: { available: false, reason: "no_controller" } });
      const revoke = await send(app, "POST", `/management-api/print-agents/${agentId}/revoke`, {
        cookie: managerCookie,
      });
      expect(revoke.status).toBe(204);
      expect(await listedBluetooth(app, agentId)).toBeNull();
      const allow = await send(app, "POST", `/management-api/print-agents/${agentId}/allow`, {
        cookie: managerCookie,
      });
      expect(allow.status).toBe(204);
      expect(await listedBluetooth(app, agentId)).toBeNull();
      await pull(app, token, { bluetooth: { available: true } });
      expect(await listedBluetooth(app, agentId)).toBe("available");
    });
  });

  it("uses this node's advertised LAN address only for its own agent and actual listener port", async () => {
    const app = mountApp({ listIpv4: () => ["192.168.10.40", "10.0.0.40"] });
    const { agentId, token } = await joinAndAccept(app);
    expect(
      (
        await send(app, "POST", "/print-api/agent/jobs", {
          bearer: token,
          body: { setupUrl: null, setupPort: 9210 },
        })
      ).status,
    ).toBe(200);
    try {
      for (const [nodeId, expected] of [
        [null, null],
        [randomUUID(), null],
        [cfg.nodeId, "http://192.168.10.40:9210"],
      ] as const) {
        await suite.db.update(printAgents).set({ nodeId }).where(eq(printAgents.id, agentId));
        const rows = await (
          await send(app, "GET", "/management-api/print-agents", { cookie: managerCookie })
        ).json();
        expect(rows).toContainEqual(expect.objectContaining({ id: agentId, setupUrl: expected }));
      }
      expect(
        (
          await send(app, "POST", "/print-api/agent/jobs", {
            bearer: token,
            body: { setupUrl: "https://agent.example.test" },
          })
        ).status,
      ).toBe(200);
      const explicit = await (
        await send(app, "GET", "/management-api/print-agents", { cookie: managerCookie })
      ).json();
      expect(explicit).toContainEqual(
        expect.objectContaining({ id: agentId, setupUrl: "https://agent.example.test" }),
      );
      expect(
        (
          await send(app, "POST", "/print-api/agent/jobs", {
            bearer: token,
            body: { setupUrl: null },
          })
        ).status,
      ).toBe(200);
      for (const other of [mountApp(), mountApp({ listIpv4: () => [] })]) {
        const rows = await (
          await send(other, "GET", "/management-api/print-agents", { cookie: managerCookie })
        ).json();
        expect(rows).toContainEqual(expect.objectContaining({ id: agentId, setupUrl: null }));
      }
      await suite.db
        .update(printAgents)
        .set({ setupPort: null })
        .where(eq(printAgents.id, agentId));
      const rows = await (
        await send(app, "GET", "/management-api/print-agents", { cookie: managerCookie })
      ).json();
      expect(rows).toContainEqual(expect.objectContaining({ id: agentId, setupUrl: null }));
    } finally {
      await suite.db.update(printAgents).set({ nodeId: null }).where(eq(printAgents.id, agentId));
    }
  });

  it("refuses malformed setup metadata before changing the authenticated agent", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app);
    for (const [field, values] of [
      [
        "setupUrl",
        [
          42,
          "",
          "not a URL",
          "javascript:alert(1)",
          "http://user:secret@agent.test",
          "http://:secret@agent.test",
          "http://agent.test/path",
          "http://agent.test/?q=x",
          "http://agent.test/#fragment",
          "http://localhost:9110",
          "http://127.2.3.4:9110",
          "http://[::1]:9110",
          "http://[::]:9110",
          "http://0.0.0.0:9110",
        ],
      ],
      ["setupPort", [null, "9110", 0, -1, 65536, 9110.5]],
    ] as const) {
      for (const value of values) {
        const response = await send(app, "POST", "/print-api/agent/jobs", {
          bearer: token,
          body: { [field]: value },
        });
        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({
          error: { code: "management.request_invalid", params: { field } },
        });
      }
    }
    expect(
      await suite.db
        .select({ setupUrl: printAgents.setupUrl, setupPort: printAgents.setupPort })
        .from(printAgents)
        .where(eq(printAgents.id, agentId)),
    ).toEqual([{ setupUrl: null, setupPort: null }]);
  });

  it("does not rewrite unchanged setup metadata on each poll", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app);
    const body = { setupUrl: "https://agent.test", setupPort: 9110 };
    expect((await send(app, "POST", "/print-api/agent/jobs", { bearer: token, body })).status).toBe(
      200,
    );
    await suite.db
      .execute(sql`create trigger reject_unchanged_agent_setup before update of setup_url, setup_port on print_agents
      when old.setup_url is new.setup_url and old.setup_port is new.setup_port
      begin select raise(abort, 'unchanged setup metadata'); end`);
    try {
      expect(
        (await send(app, "POST", "/print-api/agent/jobs", { bearer: token, body })).status,
      ).toBe(200);
    } finally {
      await suite.db.execute(sql`drop trigger reject_unchanged_agent_setup`);
    }
  });

  it("persists the authenticated agent hostname and edits only its display name", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app, "Original");
    const response = await send(app, "POST", "/print-api/agent/jobs", {
      bearer: token,
      body: { visible: [], scanned: [], host: "kitchen-box.local" },
    });
    expect(response.status).toBe(200);
    const edited = await send(app, "PATCH", `/management-api/print-agents/${agentId}`, {
      cookie: managerCookie,
      body: { name: "Kitchen" },
    });
    expect(edited.status).toBe(204);
    const listed = await send(app, "GET", "/management-api/print-agents", {
      cookie: managerCookie,
    });
    expect(await listed.json()).toContainEqual(
      expect.objectContaining({
        id: agentId,
        name: "Kitchen",
        host: "kitchen-box.local",
      }),
    );
    await pull(app, token);
    const again = await send(app, "GET", "/management-api/print-agents", { cookie: managerCookie });
    expect(await again.json()).toContainEqual(
      expect.objectContaining({ id: agentId, host: "kitchen-box.local" }),
    );
  });

  it("normalizes reported hostnames and treats blank reports as not reported", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app);
    for (const [host, expected] of [
      [" kitchen-box.local ", "kitchen-box.local"],
      ["   ", null],
      ["", null],
    ] as const) {
      const response = await send(app, "POST", "/print-api/agent/jobs", {
        bearer: token,
        body: { host },
      });
      expect(response.status).toBe(200);
      const listed = await send(app, "GET", "/management-api/print-agents", {
        cookie: managerCookie,
      });
      expect(await listed.json()).toContainEqual(
        expect.objectContaining({ id: agentId, host: expected }),
      );
    }
  });

  it("rejects unknown agents and invalid names when editing", async () => {
    const app = mountApp();
    const unknown = await send(app, "PATCH", `/management-api/print-agents/${randomUUID()}`, {
      cookie: managerCookie,
      body: { name: "Kitchen" },
    });
    expect(unknown.status).toBe(404);
    const { agentId } = await joinAndAccept(app);
    for (const name of ["", 42, null]) {
      const response = await send(app, "PATCH", `/management-api/print-agents/${agentId}`, {
        cookie: managerCookie,
        body: { name },
      });
      expect(response.status).toBe(400);
    }
  });

  it("lists this taxpayer's agents (newest first) without the token hash", async () => {
    const app = mountApp();
    const { agentId } = await joinAndAccept(app, "Listed agent");
    const res = await send(app, "GET", "/management-api/print-agents", { cookie: managerCookie });
    expect(res.status).toBe(200);
    const rows = (await res.json()) as Record<string, unknown>[];
    const mine = rows.find((r) => r.id === agentId)!;
    expect(mine).toMatchObject({ name: "Listed agent", active: true });
    expect(mine).not.toHaveProperty("tokenHash");
    expect(mine).not.toHaveProperty("token_hash");
  });

  it("revoke of an unknown / malformed agent id → 404 / 400", async () => {
    const app = mountApp();
    const unknown = randomUUID();
    const res = await send(app, "POST", `/management-api/print-agents/${unknown}/revoke`, {
      cookie: managerCookie,
    });
    expect(res.status).toBe(404);
    expect((await res.json()) as { error: { code: string; params: { id: string } } }).toMatchObject(
      { error: { code: "agent.not_found", params: { id: unknown } } },
    );

    const malformed = await send(app, "POST", "/management-api/print-agents/not-a-uuid/revoke", {
      cookie: managerCookie,
    });
    expect(malformed.status).toBe(400);
  });
});

describe("mountPrintApi — management: printers CRUD", () => {
  it("answers 404 on the retired watcher routes and lists printers with no watcherId", async () => {
    const app = mountApp();
    const { agentId } = await joinAndAccept(app);
    const printerId = await createPrinterVia(app, agentId, "Pass");
    const office = await withTransaction(suite.db, insertA4Printer);
    const watcherId = randomUUID();
    for (const [path, body] of [
      [`/management-api/printers/${printerId}/watcher`, { watcherId }],
      [`/management-api/watchers/${watcherId}/printers`, { printerIds: [printerId] }],
    ] as const) {
      expect((await send(app, "PUT", path, { cookie: managerCookie, body })).status, path).toBe(
        404,
      );
    }
    const rows = (await (
      await send(app, "GET", "/management-api/printers", { cookie: managerCookie })
    ).json()) as Record<string, unknown>[];
    expect(rows.find((row) => row.id === printerId)).toBeDefined();
    for (const row of rows) expect(row).not.toHaveProperty("watcherId");
    expect(rows.find((row) => row.id === printerId)).not.toHaveProperty("ticketScope");
    expect(rows.some((row) => row.id === office)).toBe(false);
  });
  it("stores a printer's pick-up roles and keeps them on unrelated edits", async () => {
    const app = mountApp();
    const { agentId } = await joinAndAccept(app);
    const printerId = await createPrinterVia(app, agentId, "Portable");
    const listed = async () => {
      const res = await send(app, "GET", "/management-api/printers", { cookie: managerCookie });
      expect(res.status).toBe(200);
      return ((await res.json()) as { id: string; pickupRoles: string[] }[]).find(
        (p) => p.id === printerId,
      )!;
    };
    expect((await listed()).pickupRoles).toEqual(["receipt", "payment_slip"]);
    expect(
      (
        await send(app, "PATCH", `/management-api/printers/${printerId}`, {
          cookie: managerCookie,
          body: { pickupRoles: ["payment_slip"] },
        })
      ).status,
    ).toBe(204);
    expect((await listed()).pickupRoles).toEqual(["payment_slip"]);
    expect(
      (
        await send(app, "PATCH", `/management-api/printers/${printerId}`, {
          cookie: managerCookie,
          body: { name: "Renamed" },
        })
      ).status,
    ).toBe(204);
    expect((await listed()).pickupRoles).toEqual(["payment_slip"]);
  });

  it("refuses malformed pick-up sets without changing the stored setting", async () => {
    const app = mountApp();
    const { agentId } = await joinAndAccept(app);
    const printerId = await createPrinterVia(app, agentId, "Portable");
    for (const pickupRoles of [
      null,
      "receipt",
      ["cash_drawer"],
      [null],
      [["receipt"]],
      {},
      ["receipt", 1],
    ]) {
      const res = await send(app, "PATCH", `/management-api/printers/${printerId}`, {
        cookie: managerCookie,
        body: { pickupRoles },
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "pickupRoles" } },
      });
    }
    const [stored] = await suite.db
      .select({
        picksUpReceipts: printers.picksUpReceipts,
        picksUpPaymentSlips: printers.picksUpPaymentSlips,
      })
      .from(printers)
      .where(eq(printers.id, printerId));
    expect(stored).toEqual({ picksUpReceipts: true, picksUpPaymentSlips: true });
  });

  it("creates a printer with a custom pick-up set and treats repeated roles as one choice", async () => {
    const app = mountApp();
    const created = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: {
        name: "Slip only",
        transport: "network_tcp",
        host: "10.0.0.64",
        pickupRoles: ["payment_slip", "payment_slip"],
      },
    });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    const [stored] = await suite.db
      .select({
        picksUpReceipts: printers.picksUpReceipts,
        picksUpPaymentSlips: printers.picksUpPaymentSlips,
      })
      .from(printers)
      .where(eq(printers.id, id));
    expect(stored).toEqual({ picksUpReceipts: false, picksUpPaymentSlips: true });
    const invalid = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: { name: "Invalid", transport: "network_tcp", host: "10.0.0.65", pickupRoles: null },
    });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "pickupRoles" } },
    });
  });

  it("creates, lists and updates a printer without public on/off controls", async () => {
    const app = mountApp();
    const { agentId } = await joinAndAccept(app);
    const printerId = await createPrinterVia(app, agentId, "Kitchen printer");

    const list = await send(app, "GET", "/management-api/printers", { cookie: managerCookie });
    expect(list.status).toBe(200);
    const rows = (await list.json()) as {
      id: string;
      name: string;
      active: boolean;
      host: string;
    }[];
    const mine = rows.find((r) => r.id === printerId)!;
    expect(mine).toMatchObject({ name: "Kitchen printer", host: "10.0.0.9", active: true });

    const patch = await send(app, "PATCH", `/management-api/printers/${printerId}`, {
      cookie: managerCookie,
      body: { name: "Kitchen printer 2", host: "10.0.0.20", ticketScope: "order" },
    });
    expect(patch.status).toBe(204);
    const afterPatch = await send(app, "GET", "/management-api/printers", {
      cookie: managerCookie,
    });
    const patched = (
      (await afterPatch.json()) as {
        id: string;
        name: string;
        host: string;
      }[]
    ).find((r) => r.id === printerId)!;
    expect(patched).toMatchObject({ name: "Kitchen printer 2", host: "10.0.0.20" });
    expect(patched).not.toHaveProperty("ticketScope");

    const deactivate = await send(app, "POST", `/management-api/printers/${printerId}/deactivate`, {
      cookie: managerCookie,
    });
    expect(deactivate.status).toBe(404);
    const activation = await send(app, "PATCH", `/management-api/printers/${printerId}`, {
      cookie: managerCookie,
      body: { active: false },
    });
    expect(activation.status).toBe(400);
    expect(await activation.json()).toMatchObject({
      error: {
        code: "management.request_invalid",
        params: { field: "active" },
      },
    });
  });

  it("creates each transport's shape (usb keyed on local_key, cloud_poll with poll_id, tcp with explicit port)", async () => {
    const app = mountApp();
    const { agentId } = await joinAndAccept(app);
    const usb = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: { name: "USB", transport: "usb", localKey: `SN-${randomUUID()}` },
    });
    expect(usb.status).toBe(201);
    const cloud = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: { name: "Cloud", transport: "cloud_poll", pollId: "poll-1" },
    });
    expect(cloud.status).toBe(201);
    const tcp = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: { name: "TCP", transport: "network_tcp", agentId, host: "10.0.0.5", port: 9200 },
    });
    expect(tcp.status).toBe(201);
    const rows = (await (
      await send(app, "GET", "/management-api/printers", { cookie: managerCookie })
    ).json()) as { name: string; port: number | null }[];
    expect(rows.find((r) => r.name === "TCP")!.port).toBe(9200);
  });

  it("update writes every editable field and clears nullable ones with explicit null", async () => {
    const app = mountApp();
    const { agentId } = await joinAndAccept(app);
    const printerId = await createPrinterVia(app, agentId, "Full patch");
    const res = await send(app, "PATCH", `/management-api/printers/${printerId}`, {
      cookie: managerCookie,
      body: {
        transport: "network_tcp",
        port: 9300,
        localKey: null,
        pollId: null,
        ticketScope: "order",
      },
    });
    expect(res.status).toBe(204);
    const rows = (await (
      await send(app, "GET", "/management-api/printers", { cookie: managerCookie })
    ).json()) as { id: string; port: number; localKey: string | null }[];
    const row = rows.find((r) => r.id === printerId)!;
    expect(row).toMatchObject({ port: 9300, localKey: null });
    expect(row).not.toHaveProperty("ticketScope");
  });

  it("update rejects a non-boolean active → 400", async () => {
    const app = mountApp();
    const { agentId } = await joinAndAccept(app);
    const printerId = await createPrinterVia(app, agentId);
    const res = await send(app, "PATCH", `/management-api/printers/${printerId}`, {
      cookie: managerCookie,
      body: { active: "yes" },
    });
    expect(res.status).toBe(400);
    expect(
      (await res.json()) as { error: { code: string; params: { field: string } } },
    ).toMatchObject({ error: { code: "management.request_invalid", params: { field: "active" } } });
  });

  it("null / empty bodies on the management write routes degrade to a clean 400 / no-op, never a 500", async () => {
    const app = mountApp();
    const { agentId } = await joinAndAccept(app);
    const printerId = await createPrinterVia(app, agentId);
    expect(
      (await send(app, "POST", "/management-api/printers", { cookie: managerCookie, body: null }))
        .status,
    ).toBe(400);
    const patch = await send(app, "PATCH", `/management-api/printers/${printerId}`, {
      cookie: managerCookie,
      body: null,
    });
    expect(patch.status).toBe(204);
    const emptyCreate = await app.request("/management-api/printers", {
      method: "POST",
      headers: { cookie: managerCookie },
    });
    expect(emptyCreate.status).toBe(400);
  });

  it("create with a transport short of its required fields → 400 printer.invalid_config", async () => {
    const app = mountApp();
    await joinAndAccept(app);
    const res = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: { name: "Bad usb", transport: "usb" },
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "printer.invalid_config" },
    });
  });

  it("edit leaving a transport short of its required fields → 400 printer.invalid_config", async () => {
    const app = mountApp();
    const { agentId } = await joinAndAccept(app);
    const printerId = await createPrinterVia(app, agentId);
    const res = await send(app, "PATCH", `/management-api/printers/${printerId}`, {
      cookie: managerCookie,
      body: { host: null },
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "printer.invalid_config" },
    });
  });

  it("create screens the body (missing name → 400; bad transport → 400; non-integer port → 400)", async () => {
    const app = mountApp();
    const noName = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: { transport: "network_tcp", host: "10.0.0.1" },
    });
    expect(noName.status).toBe(400);
    expect(
      (await noName.json()) as { error: { code: string; params: { field: string } } },
    ).toMatchObject({ error: { code: "management.request_invalid", params: { field: "name" } } });

    const badTransport = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: { name: "X", transport: "carrier_pigeon" },
    });
    expect(badTransport.status).toBe(400);
    expect(
      (await badTransport.json()) as { error: { code: string; params: { field: string } } },
    ).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "transport" } },
    });

    const badPort = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: {
        name: "X",
        transport: "network_tcp",
        host: "10.0.0.1",
        port: "high",
      },
    });
    expect(badPort.status).toBe(400);
    expect(
      (await badPort.json()) as { error: { code: string; params: { field: string } } },
    ).toMatchObject({ error: { code: "management.request_invalid", params: { field: "port" } } });
  });

  it("update of an unknown printer → 404; a non-uuid id → 400", async () => {
    const app = mountApp();
    const unknown = randomUUID();
    const res = await send(app, "PATCH", `/management-api/printers/${unknown}`, {
      cookie: managerCookie,
      body: { name: "X" },
    });
    expect(res.status).toBe(404);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "printer.not_found" },
    });
    const malformed = await send(app, "PATCH", "/management-api/printers/not-a-uuid", {
      cookie: managerCookie,
      body: { name: "X" },
    });
    expect(malformed.status).toBe(400);
  });

  it("update re-keys a usb printer's local_key", async () => {
    const app = mountApp();
    await joinAndAccept(app);
    const firstSerial = `SN-${randomUUID()}`;
    const secondSerial = `SN-${randomUUID()}`;
    const printerId = await createUsbPrinter(app, firstSerial, "Movable USB");
    const res = await send(app, "PATCH", `/management-api/printers/${printerId}`, {
      cookie: managerCookie,
      body: { localKey: secondSerial },
    });
    expect(res.status).toBe(204);
    const rows = (await (
      await send(app, "GET", "/management-api/printers", { cookie: managerCookie })
    ).json()) as { id: string; localKey: string }[];
    expect(rows.find((r) => r.id === printerId)).toMatchObject({ localKey: secondSerial });
  });

  it("stores, lists and patches the two layout settings, and rejects an unknown value", async () => {
    const app = mountApp();
    const created = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: {
        name: "Narrow",
        transport: "network_tcp",
        host: "10.0.0.31",
        paperWidth: "58mm",
      },
    });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    const defaulted = await createNetworkPrinter(app, "10.0.0.32", 9100, "Defaulted");
    const patched = await send(app, "PATCH", `/management-api/printers/${id}`, {
      cookie: managerCookie,
      body: { resolution: "203dpi" },
    });
    expect(patched.status).toBe(204);
    const listed = (await (
      await send(app, "GET", "/management-api/printers", { cookie: managerCookie })
    ).json()) as {
      id: string;
      paperWidth: string;
      resolution: string;
    }[];
    expect(listed.find((p) => p.id === id)).toMatchObject({
      paperWidth: "58mm",
      resolution: "203dpi",
    });
    expect(listed.find((p) => p.id === defaulted)).toMatchObject({
      paperWidth: "80mm",
      resolution: "180dpi",
    });
    for (const row of listed) {
      expect(row).not.toHaveProperty("characterSet");
      expect(row).not.toHaveProperty("characterTable");
    }
    for (const [method, path, body, field] of [
      [
        "POST",
        "/management-api/printers",
        { name: "Bad width", transport: "network_tcp", host: "10.0.0.33", paperWidth: "70mm" },
        "paperWidth",
      ],
      ["PATCH", `/management-api/printers/${id}`, { resolution: "300dpi" }, "resolution"],
    ] as const) {
      const res = await send(app, method, path, { cookie: managerCookie, body });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field } },
      });
    }
  });
});

describe("portable printers", () => {
  type Listed = { id: string; portable: boolean; holder: unknown };

  // The suite shares one database, and a later case routes the demo printer onto every profile.
  const seeded: { deviceId: string; profileId: string }[] = [];
  afterEach(async () => {
    for (const { deviceId, profileId } of seeded.splice(0)) {
      await suite.db
        .update(printers)
        .set({ heldByDeviceId: null, heldAt: null })
        .where(eq(printers.heldByDeviceId, deviceId));
      await suite.db.delete(devices).where(eq(devices.id, deviceId));
      await suite.db.delete(deviceProfiles).where(eq(deviceProfiles.id, profileId));
    }
  });

  async function seedHolder(label?: string): Promise<string> {
    const device = await seedDevice(suite.db, label ? { label } : {});
    seeded.push(device);
    return device.deviceId;
  }

  async function listed(app: Hono, id: string): Promise<Listed> {
    const response = await send(app, "GET", "/management-api/printers", { cookie: managerCookie });
    return ((await response.json()) as Listed[]).find((row) => row.id === id)!;
  }

  async function addPrinter(app: Hono, body: Record<string, unknown>): Promise<string> {
    const created = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: { name: "Handheld", transport: "network_tcp", host: "10.0.0.61", ...body },
    });
    expect(created.status).toBe(201);
    return ((await created.json()) as { id: string }).id;
  }

  it("lists a portable without choosing it and defaults to the first fixed printer", async () => {
    const [bar] = await seedDeviceProfiles(suite.db, [{ name: "Bar", formFactor: "pos" }]);
    const app = mountApp();
    const profileIds = [bar!.id];
    const lists = () => withTransaction(suite.db, (tx) => readProfilePrinterLists(tx, bar!.id));
    const portable = await addPrinter(app, { portable: true, profileIds });
    expect(await lists()).toEqual({
      ...emptyPrinterLists(),
      receiptPrinterIds: [portable],
      paymentSlipPrinterIds: [portable],
    });
    const fixed = await addPrinter(app, { name: "Counter", host: "10.0.0.62", profileIds });
    expect(await lists()).toMatchObject({
      receiptPrinterDefaultId: fixed,
      paymentSlipPrinterDefaultId: fixed,
    });
  });

  it("creates a printer fixed unless asked, and portable when asked", async () => {
    const app = mountApp();
    const fixed = await addPrinter(app, {});
    const portable = await addPrinter(app, { host: "10.0.0.62", portable: true });
    expect(await listed(app, fixed)).toMatchObject({ portable: false, holder: null });
    expect(await listed(app, portable)).toMatchObject({ portable: true, holder: null });
  });

  it("returns a specific refusal when Add supplies both portable and drawer", async () => {
    const res = await send(mountApp(), "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: {
        name: "Handheld",
        transport: "network_tcp",
        host: "10.0.0.67",
        portable: true,
        hasCashDrawer: true,
      },
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: "printer.portable_with_drawer" } });
  });

  it.each([
    { saved: { hasCashDrawer: true }, patch: { portable: true }, portable: false, drawer: true },
    { saved: { portable: true }, patch: { hasCashDrawer: true }, portable: true, drawer: false },
  ])(
    "rejects a partial update that conflicts with the saved settings ($saved)",
    async ({ saved, patch, portable, drawer }) => {
      const app = mountApp();
      const id = await addPrinter(app, saved);
      const res = await send(app, "PATCH", `/management-api/printers/${id}`, {
        cookie: managerCookie,
        body: patch,
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: { code: "printer.portable_with_drawer" } });
      expect(await listed(app, id)).toMatchObject({ portable, hasCashDrawer: drawer });
    },
  );

  it("names the device holding a portable printer and who is signed in on it", async () => {
    const app = mountApp();
    const id = await addPrinter(app, { host: "10.0.0.63", portable: true });
    const deviceId = await seedHolder("Ann's handheld");
    await holdPrinterForTest(suite.db, id, deviceId);
    expect((await listed(app, id)).holder).toEqual({
      deviceId,
      deviceName: "Ann's handheld",
      personName: null,
    });
  });

  it("marking a printer portable puts every device that chose it for receipts back on Use default", async () => {
    const app = mountApp();
    const id = await addPrinter(app, { host: "10.0.0.64", hasCashDrawer: true });
    const deviceId = await seedHolder();
    await suite.db
      .update(devices)
      .set({ receiptPrinterId: id, cashDrawerPrinterId: id })
      .where(eq(devices.id, deviceId));
    const patched = await send(app, "PATCH", `/management-api/printers/${id}`, {
      cookie: managerCookie,
      body: { portable: true, hasCashDrawer: false },
    });
    expect(patched.status).toBe(204);
    expect(await listed(app, id)).toMatchObject({ portable: true, hasCashDrawer: false });
    const [device] = await suite.db
      .select({ receipt: devices.receiptPrinterId, drawer: devices.cashDrawerPrinterId })
      .from(devices)
      .where(eq(devices.id, deviceId));
    expect(device).toEqual({ receipt: null, drawer: id });
  });

  it("marking a portable printer fixed lets go of its holder", async () => {
    const app = mountApp();
    const id = await addPrinter(app, { host: "10.0.0.65", portable: true });
    const deviceId = await seedHolder();
    await holdPrinterForTest(suite.db, id, deviceId);
    const patched = await send(app, "PATCH", `/management-api/printers/${id}`, {
      cookie: managerCookie,
      body: { portable: false, hasCashDrawer: true },
    });
    expect(patched.status).toBe(204);
    expect(await listed(app, id)).toMatchObject({
      portable: false,
      hasCashDrawer: true,
      holder: null,
    });
  });

  it("refuses a portable flag that is not true or false", async () => {
    const app = mountApp();
    const id = await addPrinter(app, { host: "10.0.0.66" });
    const res = await send(app, "PATCH", `/management-api/printers/${id}`, {
      cookie: managerCookie,
      body: { portable: "yes" },
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "portable" } },
    });
  });
});

describe("printer cash-drawer calibration", () => {
  it("retains the last delivering agent when a restarted API has no discovery results", async () => {
    const app = mountApp();
    const first = await joinAndAccept(app, "First delivery agent");
    const last = await joinAndAccept(app, "Last delivery agent");
    const id = await createNetworkPrinter(app, "10.0.0.85", 9100, "Delivery history");
    const otherId = await createNetworkPrinter(app, "10.0.0.86", 9100, "Other delivery history");
    await suite.db.insert(printJobs).values([
      {
        printerId: otherId,
        payload: new Uint8Array([1]),
        status: "done",
        claimedBy: first.agentId,
        deliveredAt: "2026-09-26T09:00:00.000Z",
      },
      {
        printerId: id,
        payload: new Uint8Array([1]),
        status: "done",
        claimedBy: first.agentId,
        deliveredAt: "2026-09-26T10:00:00.000Z",
      },
      {
        printerId: id,
        payload: new Uint8Array([2]),
        status: "done",
        claimedBy: last.agentId,
        deliveredAt: "2026-09-26T11:00:00.000Z",
      },
      {
        printerId: id,
        payload: new Uint8Array([3]),
        status: "failed",
        claimedBy: first.agentId,
      },
    ]);
    const restarted = mountApp();
    const rows = (await (
      await send(restarted, "GET", "/management-api/printers", { cookie: managerCookie })
    ).json()) as Record<string, unknown>[];
    expect(rows.find((row) => row.id === id)).toMatchObject({
      lastPrintAgentId: last.agentId,
      lastPrintAt: "2026-09-26T11:00:00.000Z",
    });
    expect(rows.find((row) => row.id === otherId)).toMatchObject({
      lastPrintAgentId: first.agentId,
      lastPrintAt: "2026-09-26T09:00:00.000Z",
    });
  });
  it("stores attachment on the printer and refuses non-boolean choices", async () => {
    const app = mountApp();
    const id = await createNetworkPrinter(app, "10.0.0.81", 9100, "Drawer calibration");
    const read = async () => {
      const response = await send(app, "GET", "/management-api/printers", {
        cookie: managerCookie,
      });
      return ((await response.json()) as { id: string; hasCashDrawer: boolean }[]).find(
        (row) => row.id === id,
      );
    };
    expect(await read()).toMatchObject({ hasCashDrawer: false });
    expect(
      (
        await send(app, "PATCH", `/management-api/printers/${id}`, {
          cookie: managerCookie,
          body: { hasCashDrawer: true },
        })
      ).status,
    ).toBe(204);
    expect(await read()).toMatchObject({ hasCashDrawer: true });
    for (const value of [null, "yes", 1, []]) {
      const response = await send(app, "PATCH", `/management-api/printers/${id}`, {
        cookie: managerCookie,
        body: { hasCashDrawer: value },
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "management.request_invalid", params: { field: "hasCashDrawer" } },
      });
    }
    expect(await read()).toMatchObject({ hasCashDrawer: true });
  });

  it("with hardware.manage alone audits the unassigned printer test and queues only a non-resendable drawer pulse", async () => {
    const app = mountApp();
    const id = await createNetworkPrinter(app, "10.0.0.82", 9100, "Unassigned drawer");
    await suite.db
      .update(roles)
      .set({ permissions: ["hardware.manage"] })
      .where(eq(roles.builtInKey, "manager"));
    const response = await send(app, "POST", `/management-api/printers/${id}/test-drawer`, {
      cookie: managerCookie,
    });
    expect(response.status).toBe(202);
    const { jobId } = (await response.json()) as { jobId: string };
    const [job] = await suite.db.select().from(printJobs).where(eq(printJobs.id, jobId));
    expect(job).toMatchObject({ printerId: id, kind: "drawer", status: "queued" });
    expect([...job!.payload!]).toEqual([0x1b, 0x70, 0, 25, 250]);
    const audit = await suite.db.execute<{
      person_id: string;
      device_id: string | null;
      reason: string;
    }>(sql`
      select person_id, device_id, reason from drawer_opens where printer_id = ${id}`);
    const [manager] = await suite.db
      .select({ id: persons.id })
      .from(persons)
      .where(eq(persons.displayName, "The Manager"));
    expect(audit.rows).toEqual([
      { person_id: manager!.id, device_id: null, reason: "calibration" },
    ]);
    await suite.db
      .update(printJobs)
      .set({ createdAt: "2020-01-01T00:00:00.000Z" })
      .where(eq(printJobs.id, jobId));
    const agent = await joinAndAccept(app);
    expect((await pull(app, agent.token)).jobs).toEqual([]);
    expect(await jobRow(jobId)).toMatchObject({
      status: "failed",
      attempts: 0,
      last_error: "print_job.drawer_expired",
    });
    const afterExpiry = await suite.db.execute(
      sql`select person_id, device_id, reason from drawer_opens where printer_id = ${id}`,
    );
    expect(afterExpiry.rows).toEqual(audit.rows);
    const expiredResend = await send(app, "POST", `/management-api/print-jobs/${jobId}/resend`, {
      cookie: managerCookie,
    });
    expect(expiredResend.status).toBe(409);
    expect(await expiredResend.json()).toMatchObject({
      error: { code: "print_job.not_resendable" },
    });
    await suite.db.update(printJobs).set({ status: "done" }).where(eq(printJobs.id, jobId));
    const resend = await send(app, "POST", `/management-api/print-jobs/${jobId}/resend`, {
      cookie: managerCookie,
    });
    expect(resend.status).toBe(409);
    expect(await resend.json()).toMatchObject({ error: { code: "print_job.not_resendable" } });
  });

  it("refuses unauthenticated, unpermitted, missing and inactive printer tests without queuing a pulse", async () => {
    const app = mountApp();
    const id = await createNetworkPrinter(app, "10.0.0.83", 9100, "Disabled drawer");
    for (const [cookie, status, code] of [
      [undefined, 401, "management_session.required"],
      [staffCookie, 403, "authorization.not_permitted"],
    ] as const) {
      const response = await send(app, "POST", `/management-api/printers/${id}/test-drawer`, {
        cookie,
      });
      expect(response.status).toBe(status);
      expect(await response.json()).toMatchObject({ error: { code } });
    }
    await suite.db.update(printers).set({ active: false }).where(eq(printers.id, id));
    for (const printerId of [id, randomUUID()]) {
      const response = await send(
        app,
        "POST",
        `/management-api/printers/${printerId}/test-drawer`,
        { cookie: managerCookie },
      );
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ error: { code: "printer.not_found" } });
    }
    expect(await suite.db.select().from(printJobs).where(eq(printJobs.printerId, id))).toEqual([]);
  });
});

describe("mountPrintApi — management: test-print", () => {
  it("A965 sample language reads the saved receipt language for every thermal sample", async () => {
    const app = mountApp({ venueLocale: "en-GB" });
    const printerId = await createNetworkPrinter(app, "10.0.0.47", 9100, "Sample language");
    for (const locale of ["es-ES", "ca-ES"]) {
      await seedVenueSettings(suite.db, { invoiceLocales: [locale] });
      const response = await send(
        app,
        "POST",
        `/management-api/printers/${printerId}/sample-receipt`,
        {
          cookie: managerCookie,
          body: { paperWidth: "58mm", resolution: "203dpi" },
        },
      );
      expect(response.status).toBe(202);
      const { jobId } = (await response.json()) as { jobId: string };
      const [job] = await suite.db.select().from(printJobs).where(eq(printJobs.id, jobId));
      expect(job).toMatchObject({ printoutKind: "sample_receipt" });
      const text = printedLines(job!.payload).join("\n");
      const labels = receiptLabelsFor(locale);
      expect(text).toContain(labels.sampleIssuerName);
      expect(text).toContain(labels.cash);
      expect(text).toContain(labels.practice);
      for (const command of printedCommands(job!.payload))
        if (command.widthDots !== undefined) expect(command.widthDots).toBe(384);
    }
  });

  it.each([
    { personLocale: "en-GB", browserLocale: "es", venueLocale: "es-ES", expected: "en-GB" },
    { personLocale: "es-ES", browserLocale: "en", venueLocale: "en-GB", expected: "es-ES" },
    {
      personLocale: null,
      browserLocale: "en-US,en;q=0.9",
      venueLocale: "es-ES",
      expected: "en-GB",
    },
    {
      personLocale: null,
      browserLocale: "es-MX,es;q=0.9",
      venueLocale: "en-GB",
      expected: "es-ES",
    },
  ] as const)(
    "prints instructions in the user's language: $expected ($personLocale / $browserLocale)",
    async ({ personLocale, browserLocale, venueLocale, expected }) => {
      const app = mountApp({ venueLocale });
      const printerId = await createNetworkPrinter(app, "10.0.0.42", 9100, "Language test");
      const token = managerCookie.split("=")[1]!;
      const setLocale = (locale: string | null) =>
        suite.db.execute(sql`
      update persons set locale = ${locale}
      where id = (
        select person_id from dashboard_sessions where token_hash = ${hashSessionToken(token)}
      )`);
      await setLocale(personLocale);
      try {
        const res = await app.request(`/management-api/printers/${printerId}/test-print`, {
          method: "POST",
          headers: { cookie: managerCookie, "accept-language": browserLocale },
        });
        expect(res.status).toBe(202);
        const body = (await res.json()) as { jobId: string };
        const { jobId } = body;
        expect(body).toEqual({ jobId });
        const [job] = await suite.db
          .select({ payload: printJobs.payload })
          .from(printJobs)
          .where(eq(printJobs.id, jobId));
        expect([...new Uint8Array(job!.payload!)]).toEqual([
          ...formatTestPage({ locale: expected }),
        ]);
      } finally {
        await setLocale(null);
      }
    },
  );

  it("enqueues a known test payload for the printer and returns { jobId } (202)", async () => {
    const app = mountApp();
    const { agentId } = await joinAndAccept(app);
    const printerId = await createPrinterVia(app, agentId);
    const res = await send(app, "POST", `/management-api/printers/${printerId}/test-print`, {
      cookie: managerCookie,
    });
    expect(res.status).toBe(202);
    const { jobId } = (await res.json()) as { jobId: string };
    expect(jobId).toMatch(/^[0-9a-f-]{36}$/);
    const row = await jobRow(jobId);
    expect(row.status).toBe("queued");
    const jobs = (
      await (await send(app, "GET", "/management-api/print-jobs", { cookie: managerCookie })).json()
    ).jobs as { id: string; printerId: string }[];
    expect(jobs.find((j) => j.id === jobId)).toMatchObject({
      printerId,
      printout: { kind: "width_test" },
    });
  });

  it("prints a sample receipt with the unsaved layout settings", async () => {
    const app = mountApp();
    const printerId = await createNetworkPrinter(app, "10.0.0.43", 9100, "Sample receipt");
    const settings = { paperWidth: "58mm" as const, resolution: "203dpi" as const };
    const res = await send(app, "POST", `/management-api/printers/${printerId}/sample-receipt`, {
      cookie: managerCookie,
      body: settings,
    });
    expect(res.status).toBe(202);
    const { jobId } = (await res.json()) as { jobId: string };
    const [job] = await suite.db
      .select({ payload: printJobs.payload })
      .from(printJobs)
      .where(eq(printJobs.id, jobId));
    expect([...new Uint8Array(job!.payload!)]).toEqual([
      ...formatSampleReceipt(settings, undefined, "es-ES"),
    ]);
  });

  it("prints the sample receipt's QR with the venue fiscal backend's words around it", async () => {
    const words = { caption: "CAP-X", legend: "LEG-Y" };
    const app = mountApp({ receiptQrText: words });
    const printerId = await createNetworkPrinter(app, "10.0.0.44", 9100, "Sample with QR");
    const settings = { paperWidth: "80mm" as const, resolution: "203dpi" as const };
    const res = await send(app, "POST", `/management-api/printers/${printerId}/sample-receipt`, {
      cookie: managerCookie,
      body: settings,
    });
    expect(res.status).toBe(202);
    const { jobId } = (await res.json()) as { jobId: string };
    const [job] = await suite.db
      .select({ payload: printJobs.payload })
      .from(printJobs)
      .where(eq(printJobs.id, jobId));
    const payload = new Uint8Array(job!.payload!);
    expect([...payload]).toEqual([...formatSampleReceipt(settings, words, "es-ES")]);
    expect(printedLines(payload).map((line) => line.trim())).toContain("LEG-Y");
  });

  it("rejects an invalid sample-receipt resolution", async () => {
    const app = mountApp();
    const printerId = await createNetworkPrinter(app, "10.0.0.44", 9100, "Bad sample");
    const res = await send(app, "POST", `/management-api/printers/${printerId}/sample-receipt`, {
      cookie: managerCookie,
      body: { paperWidth: "80mm", resolution: "300dpi" },
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "resolution" } },
    });
  });

  it("has no character-table finder any more", async () => {
    const app = mountApp();
    const printerId = await createNetworkPrinter(app, "10.0.0.45", 9100, "Table finder");
    const res = await send(
      app,
      "POST",
      `/management-api/printers/${printerId}/character-table-test`,
      {
        cookie: managerCookie,
        body: { startTable: 5 },
      },
    );
    expect(res.status).toBe(404);
    expect(
      await suite.db.select().from(printJobs).where(eq(printJobs.printerId, printerId)),
    ).toEqual([]);
  });

  it("test-print for an unknown printer id → 404 printer.not_found; a non-uuid id → 400", async () => {
    const app = mountApp();
    const unknown = randomUUID();
    const res = await send(app, "POST", `/management-api/printers/${unknown}/test-print`, {
      cookie: managerCookie,
    });
    expect(res.status).toBe(404);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "printer.not_found" },
    });
    const malformed = await send(app, "POST", "/management-api/printers/not-a-uuid/test-print", {
      cookie: managerCookie,
    });
    expect(malformed.status).toBe(400);
  });

  it.each(["es-ES", "en-GB"] as const)(
    "falls back to the venue language when user and browser have no preference (%s)",
    async (venueLocale) => {
      const app = mountApp({ venueLocale });
      const printerId = await createNetworkPrinter(app, "10.0.0.41", 9100, `Test ${venueLocale}`);
      const res = await send(app, "POST", `/management-api/printers/${printerId}/test-print`, {
        cookie: managerCookie,
      });
      expect(res.status).toBe(202);
      const { jobId } = (await res.json()) as { jobId: string };
      const [job] = await suite.db
        .select({ payload: printJobs.payload })
        .from(printJobs)
        .where(eq(printJobs.id, jobId));
      expect([...new Uint8Array(job!.payload!)]).toEqual([
        ...formatTestPage({ locale: venueLocale }),
      ]);
    },
  );
});

describe("mountPrintApi — management: print-test-page", () => {
  // 13:05 UTC is 14:05 in the Canaries and 15:05 in Madrid, so the hour shows which zone was used.
  const NOW = new Date("2026-10-01T13:05:00.000Z");

  async function withVenueTimeZone<T>(timeZone: string, fn: () => Promise<T>): Promise<T> {
    const [before] = await readSettings(suite.db, BUSINESS_DAY_SETTINGS).then(({ doc }) => [doc]);
    await suite.db.run(
      sql`update settings set doc = json_set(doc, '$.timeZone', ${timeZone}) where module = 'business_day'`,
    );
    try {
      return await fn();
    } finally {
      await suite.db.run(
        sql`update settings set doc = json_set(doc, '$.timeZone', ${before!.timeZone}) where module = 'business_day'`,
      );
    }
  }

  async function savedPrinter(
    app: Hono,
    host: string,
    name: string,
    patch: Record<string, unknown>,
  ): Promise<string> {
    const id = await createNetworkPrinter(app, host, 9100, name);
    const res = await send(app, "PATCH", `/management-api/printers/${id}`, {
      cookie: managerCookie,
      body: patch,
    });
    expect(res.status).toBe(204);
    return id;
  }

  async function jobsFor(
    printerId: string,
  ): Promise<{ id: string; kind: string; payload: Uint8Array }[]> {
    const rows = await suite.db
      .select({ id: printJobs.id, kind: printJobs.kind, payload: printJobs.payload })
      .from(printJobs)
      .where(eq(printJobs.printerId, printerId));
    return rows.map((row) => ({ ...row, payload: new Uint8Array(row.payload!) }));
  }

  it("prints calibration in the committed venue zone without remounting the routes", async () => {
    const app = mountApp({ now: () => NOW });
    const printerId = await createNetworkPrinter(app, "10.0.0.129", 9100, "Clock edit calibration");
    const print = async () => {
      const response = await app.request(`/management-api/printers/${printerId}/print-test-page`, {
        method: "POST",
        headers: { cookie: managerCookie, "accept-language": "en-GB" },
      });
      expect(response.status).toBe(202);
      const { jobId } = (await response.json()) as { jobId: string };
      return printedLines((await jobsFor(printerId)).find((job) => job.id === jobId)!.payload).join(
        "\n",
      );
    };
    expect(await print()).toContain("1 oct 2026, 15:05");
    await withVenueTimeZone("Atlantic/Canary", async () => {
      expect(await print()).toContain("1 oct 2026, 14:05");
    });
  });

  it.each([
    { locale: "es-ES", marks: ["DOCUMENTO DE PRUEBA", "Este documento no es una", "factura"] },
    { locale: "ca-ES", marks: ["PROVA", "Aquest document no és una", "factura"] },
  ] as const)(
    "enqueues one document job drawn at the printer's saved setting, in the $locale receipt language",
    async ({ locale, marks }) => {
      await seedVenueSettings(suite.db, { invoiceLocales: [locale] });
      const words = { caption: "QR tributario:", legend: "VERI*FACTU" };
      const app = mountApp({ now: () => NOW, receiptQrText: words });
      const printer = { paperWidth: "58mm", resolution: "203dpi" } as const;
      const printerId = await savedPrinter(app, "10.0.0.120", `Front ${locale}`, printer);
      const res = await withVenueTimeZone("Atlantic/Canary", async () =>
        app.request(`/management-api/printers/${printerId}/print-test-page`, {
          method: "POST",
          headers: { cookie: managerCookie, "accept-language": "en-GB,en;q=0.9" },
        }),
      );
      expect(res.status).toBe(202);
      const body = (await res.json()) as { jobId: string };
      expect(body).toEqual({ jobId: body.jobId });
      const jobs = await jobsFor(printerId);
      expect(jobs.map(({ id, kind }) => ({ id, kind }))).toEqual([
        { id: body.jobId, kind: "document" },
      ]);
      const venue = await withTransaction(suite.db, (tx) =>
        readPrintedVenue(tx, {}, null, printer, locale),
      );
      expect([...jobs[0]!.payload]).toEqual([
        ...formatPrinterTestPage({
          ...venue!,
          printer,
          printerName: `Front ${locale}`,
          now: NOW,
          timeZone: "Atlantic/Canary",
          receiptLocale: locale,
          qrText: words,
        }),
      ]);
      const text = printedLines(jobs[0]!.payload)
        .map((line) => line.trim())
        .filter((line) => line !== "");
      expect(text.slice(0, 3)).toEqual(marks);
      expect(text.slice(-4, -1)).toEqual(marks);
      for (const mark of marks.slice(0, 2))
        expect(text.filter((line) => line === mark)).toHaveLength(2);
      expect(text.at(-1)).toBe(`Front ${locale} · 58mm · 203dpi`);
      expect(text.some((line) => line.endsWith("01/10/2026 14:05"))).toBe(true);
      expect(text).toContain("VERI*FACTU");
    },
  );

  it("prints the sample issuer and tax number, not the taxpayer's, under the default department's trading name", async () => {
    await suite.db.run(
      sql`update taxpayer set legal_name = 'Santet Deli S.L.', tax_id = 'B76543210' where id = 1`,
    );
    await suite.db.insert(departments).values([
      { name: "Bar", tradingName: "Bar Santet", isDefault: false },
      { name: "Deli", tradingName: "Deli", isDefault: true },
    ]);
    const app = mountApp({ now: () => NOW });
    const printerId = await savedPrinter(app, "10.0.0.126", "Deli printer", {
      paperWidth: "58mm",
      resolution: "180dpi",
    });
    const res = await send(app, "POST", `/management-api/printers/${printerId}/print-test-page`, {
      cookie: managerCookie,
    });
    expect(res.status).toBe(202);
    const { jobId } = (await res.json()) as { jobId: string };
    const [job] = await suite.db
      .select({ payload: printJobs.payload, printoutKind: printJobs.printoutKind })
      .from(printJobs)
      .where(eq(printJobs.id, jobId));
    expect(job).toMatchObject({ printoutKind: "test_page" });
    const text = printedLines(job!.payload).map((line) => line.trim());
    expect(text).toContain("Deli");
    expect(text).not.toContain("Bar Santet");
    expect(text.some((line) => line.includes("Santet Deli S.L."))).toBe(false);
    expect(text.some((line) => line.includes("B76543210"))).toBe(false);
    const { locale } = await withTransaction(suite.db, (tx) => readReceiptLanguage(tx));
    const issuerName = receiptLabelsFor(locale).sampleIssuerName;
    expect(text).toContain("NIF: B00000000");
    expect(text.indexOf("Deli")).toBeLessThan(text.indexOf(issuerName));
  });

  it.each([false, true])(
    "marks the page once above the QR and once above the printer's line, practice mode %s",
    async (practiceMode) => {
      await seedVenueSettings(suite.db, { invoiceLocales: ["es-ES"] });
      const words = { caption: "QR tributario:", legend: "VERI*FACTU" };
      const app = mountApp({ now: () => NOW, receiptQrText: words, practiceMode });
      const printerId = await savedPrinter(app, "10.0.0.130", "Marked", {
        paperWidth: "80mm",
        resolution: "203dpi",
      });
      const res = await send(app, "POST", `/management-api/printers/${printerId}/print-test-page`, {
        cookie: managerCookie,
      });
      expect(res.status).toBe(202);
      const [job] = await jobsFor(printerId);
      const text = printedLines(job!.payload)
        .map((line) => line.trim())
        .filter((line) => line !== "" && !/^-+$/.test(line));
      const marks = ["DOCUMENTO DE PRUEBA", "Este documento no es una factura"];
      expect(text.filter((line) => marks.includes(line))).toEqual([...marks, ...marks]);
      expect(text.slice(0, 3)).toEqual([...marks, "QR tributario:"]);
      expect(text.slice(-3)).toEqual([...marks, "Marked · 80mm · 203dpi"]);
    },
  );

  it("prints no trading name when the venue has no active default department", async () => {
    await suite.db.insert(departments).values([
      { name: "Bar", tradingName: "Bar Santet", isDefault: false },
      { name: "Deli", tradingName: "Deli Santet", isDefault: true, active: false },
    ]);
    const app = mountApp({ now: () => NOW });
    const printerId = await savedPrinter(app, "10.0.0.127", "Headerless", {
      paperWidth: "80mm",
      resolution: "203dpi",
    });
    const res = await send(app, "POST", `/management-api/printers/${printerId}/print-test-page`, {
      cookie: managerCookie,
    });
    expect(res.status).toBe(202);
    const [job] = await jobsFor(printerId);
    const text = printedLines(job!.payload)
      .map((line) => line.trim())
      .filter((line) => line !== "");
    expect(text).not.toContain("Bar Santet");
    expect(text).not.toContain("Deli Santet");
    expect(text.at(-1)).toBe("Headerless · 80mm · 203dpi");
  });

  it("refuses with 409 venue.not_found, queueing nothing, when the venue has no taxpayer", async () => {
    const app = mountApp({ now: () => NOW });
    const printerId = await savedPrinter(app, "10.0.0.128", "No taxpayer", {
      paperWidth: "58mm",
      resolution: "203dpi",
    });
    await suite.db.delete(taxpayer);
    const res = await send(app, "POST", `/management-api/printers/${printerId}/print-test-page`, {
      cookie: managerCookie,
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: { code: "venue.not_found", params: {} } });
    expect(await jobsFor(printerId)).toEqual([]);
  });

  it("follows the printer's saved paper width: a 58mm and an 80mm printer differ", async () => {
    const app = mountApp({ now: () => NOW });
    const narrow = await savedPrinter(app, "10.0.0.121", "Narrow", {
      paperWidth: "58mm",
      resolution: "203dpi",
    });
    const wide = await savedPrinter(app, "10.0.0.122", "Wide", {
      paperWidth: "80mm",
      resolution: "203dpi",
    });
    const widths = async (printerId: string): Promise<Set<number>> => {
      const res = await send(app, "POST", `/management-api/printers/${printerId}/print-test-page`, {
        cookie: managerCookie,
      });
      expect(res.status).toBe(202);
      const [job] = await jobsFor(printerId);
      return new Set(
        printedCommands(job!.payload)
          .filter((command) => command.text !== undefined)
          .map((command) => command.widthDots!),
      );
    };
    expect(await widths(narrow)).toEqual(new Set([384]));
    expect(await widths(wide)).toEqual(new Set([576]));
  });

  it("sends no drawer pulse, even to a printer with a cash drawer attached", async () => {
    const app = mountApp();
    const printerId = await savedPrinter(app, "10.0.0.123", "With drawer", { hasCashDrawer: true });
    const res = await send(app, "POST", `/management-api/printers/${printerId}/print-test-page`, {
      cookie: managerCookie,
    });
    expect(res.status).toBe(202);
    const jobs = await jobsFor(printerId);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.kind).toBe("document");
    expect(opensDrawer(jobs[0]!.payload)).toBe(false);
  });

  it("refuses an unknown or a deactivated printer with 404 printer.not_found", async () => {
    const app = mountApp();
    const deactivated = await createNetworkPrinter(app, "10.0.0.124", 9100, "Switched off");
    await suite.db.update(printers).set({ active: false }).where(eq(printers.id, deactivated));
    for (const id of [randomUUID(), deactivated]) {
      const res = await send(app, "POST", `/management-api/printers/${id}/print-test-page`, {
        cookie: managerCookie,
      });
      expect(res.status, id).toBe(404);
      expect(await res.json()).toMatchObject({ error: { code: "printer.not_found" } });
    }
    expect(await jobsFor(deactivated)).toEqual([]);
  });

  it("refuses a malformed id with 400", async () => {
    const app = mountApp();
    const res = await send(app, "POST", "/management-api/printers/not-a-uuid/print-test-page", {
      cookie: managerCookie,
    });
    expect(res.status).toBe(400);
  });

  it("refuses no session with 401 and a staff session with 403", async () => {
    const app = mountApp();
    const printerId = await createNetworkPrinter(app, "10.0.0.125", 9100, "No session");
    const path = `/management-api/printers/${printerId}/print-test-page`;
    const anonymous = await send(app, "POST", path);
    expect(anonymous.status).toBe(401);
    expect(await anonymous.json()).toMatchObject({
      error: { code: "management_session.required" },
    });
    const staff = await send(app, "POST", path, { cookie: staffCookie });
    expect(staff.status).toBe(403);
    expect(await staff.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
    expect(await jobsFor(printerId)).toEqual([]);
  });
});

describe("mountPrintApi — management: recent jobs", () => {
  async function officeHistory(status: "done" | "failed") {
    return withTransaction(suite.db, async (tx) => {
      const printerId = await insertA4Printer(tx);
      const { saleId } = await seedCashSale(tx);
      const at = "2100-01-01T00:00:00.000Z";
      const [job] = await tx
        .insert(printJobs)
        .values({
          printerId,
          saleId,
          kind: "a4",
          pageDocument: "invoice",
          status,
          createdAt: at,
          attempts: MAX_DELIVERY_ATTEMPTS,
          deliveredAt: status === "done" ? at : null,
        })
        .returning({
          id: printJobs.id,
          createdAt: printJobs.createdAt,
          deliveredAt: printJobs.deliveredAt,
        });
      return job!;
    });
  }

  it("lists office pages with the active paper hold and distinguishes failed from uncertain", async () => {
    const app = mountApp();
    const ids = await withTransaction(suite.db, async (tx) => {
      const printerId = await insertA4Printer(tx);
      const personId = await seedPerson(tx, { displayName: "Invoice operator" });
      const { saleId } = await seedCashSale(tx);
      const jobs = await tx
        .insert(printJobs)
        .values(
          (["printing", "queued", "failed", "failed"] as const).map(
            (status): typeof printJobs.$inferInsert => ({
              printerId,
              saleId,
              kind: "a4",
              pageDocument: "invoice",
              status,
              printerHold: status === "printing" ? "paper_out" : null,
            }),
          ),
        )
        .returning({ id: printJobs.id });
      await tx.insert(invoiceDeliveries).values({
        saleId,
        printerId,
        printJobId: jobs[3]!.id,
        medium: "a4",
        designation: "original",
        status: "unknown",
        generation: 1,
        requestKey: randomUUID(),
        expiredAt: nowIso(),
        personId,
      });
      return jobs.map(({ id }) => id);
    });
    const response = await send(app, "GET", "/management-api/print-jobs", {
      cookie: managerCookie,
    });
    expect(response.status).toBe(200);
    const rows = (await response.json()).jobs as { id: string }[];
    expect(ids.map((id) => rows.find((row) => row.id === id))).toMatchObject([
      {
        pageDocument: "invoice",
        status: "printing",
        printerHold: "paper_out",
        canResend: false,
        reprintPrinterIds: [],
      },
      { pageDocument: "invoice", status: "queued", printerHold: "paper_out" },
      { pageDocument: "invoice", status: "failed", printerHold: null },
      { pageDocument: "invoice", status: "unknown", printerHold: null },
    ]);
  });

  it("shows Demo paper and drawer openings newest first, only to managers in practice mode", async () => {
    const app = mountApp({ practiceMode: true });
    const printerId = await createUsbPrinter(app, "WAITRON-DEMO-PRINTER", "Demo printer");
    await enqueue(printerId, esc(WIDE).line("Kitchen ticket").bytes());
    const receipt = await enqueue(printerId, esc(WIDE).line("Receipt").bytes());
    const drawer = await withTransaction(suite.db, (tx) =>
      enqueuePrintJob(tx, printerId, esc().kick().bytes(), null, { kind: "drawer" }),
    );
    const demo = await configureDemoPrinter(suite.db, true);
    await deliverDemoPrinterJobs(suite.db, demo!);

    const path = "/management-api/demo-printer/jobs";
    const response = await send(app, "GET", path, { cookie: managerCookie });
    expect(response.status).toBe(200);
    const jobs = (await response.json()) as { kind: string; preview: { text: string } | null }[];
    expect(jobs.map(({ kind, preview }) => ({ kind, text: preview?.text ?? null }))).toEqual([
      { kind: "drawer", text: null },
      { kind: "document", text: "Receipt\n" },
      { kind: "document", text: "Kitchen ticket\n" },
    ]);
    expect((await send(app, "GET", path)).status).toBe(401);
    expect((await send(app, "GET", path, { cookie: staffCookie })).status).toBe(403);
    expect(
      (await send(mountApp({ practiceMode: false }), "GET", path, { cookie: managerCookie }))
        .status,
    ).toBe(404);
    await withTransaction(suite.db, (tx) =>
      tx
        .update(printJobs)
        .set({ payload: new Uint8Array(0) })
        .where(eq(printJobs.id, receipt)),
    );
    const after = await send(app, "GET", path, { cookie: managerCookie });
    expect(after.status).toBe(200);
    expect(
      ((await after.json()) as { kind: string; preview: { text: string } | null }[]).map(
        ({ kind, preview }) => ({ kind, text: preview?.text ?? null }),
      ),
    ).toEqual([
      { kind: "drawer", text: null },
      { kind: "document", text: "Kitchen ticket\n" },
    ]);
    expect(
      (await suite.db.select().from(printJobs).where(eq(printJobs.id, receipt)))[0]!.payload!
        .byteLength,
    ).toBe(0);
    await withTransaction(suite.db, (tx) =>
      tx
        .update(printJobs)
        .set({ payload: new Uint8Array(0) })
        .where(eq(printJobs.id, drawer.jobId)),
    );
    const withoutDrawer = await send(app, "GET", path, { cookie: managerCookie });
    expect(((await withoutDrawer.json()) as { kind: string }[]).map((row) => row.kind)).toEqual([
      "document",
    ]);
    expect(
      (await suite.db.select().from(printJobs).where(eq(printJobs.id, drawer.jobId)))[0]!.payload!
        .byteLength,
    ).toBe(0);
  });

  it("answers 409 for an expired print payload resend", async () => {
    const app = mountApp();
    const printerId = await createPrinterVia(app, "unused");
    const id = await enqueue(printerId, new Uint8Array(0));
    await suite.db.update(printJobs).set({ status: "done" }).where(eq(printJobs.id, id));
    const response = await send(app, "POST", `/management-api/print-jobs/${id}/resend`, {
      cookie: managerCookie,
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: "print_job.payload_expired" } });
  });

  it("explains an expired print payload instead of drawing an empty preview", async () => {
    const app = mountApp();
    const printerId = await createPrinterVia(app, "unused");
    const id = await enqueue(printerId, new Uint8Array(0));
    await suite.db.update(printJobs).set({ status: "done" }).where(eq(printJobs.id, id));
    const response = await send(app, "GET", `/management-api/print-jobs/${id}/preview`, {
      cookie: managerCookie,
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: "print_job.payload_expired" } });
  });

  it("returns a job preview only to printer managers", async () => {
    const app = mountApp();
    const printerId = await createPrinterVia(app, "unused");
    const jobId = await enqueue(
      printerId,
      esc(WIDE).init().line("Receipt <safe>").feedAndCut().bytes(),
    );
    const path = `/management-api/print-jobs/${jobId}/preview`;
    const preview = await send(app, "GET", path, { cookie: managerCookie });
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({ text: "Receipt <safe>\n" });
    expect((await send(app, "GET", path)).status).toBe(401);
    expect((await send(app, "GET", path, { cookie: staffCookie })).status).toBe(403);
    expect(
      (
        await send(app, "GET", `/management-api/print-jobs/${randomUUID()}/preview`, {
          cookie: managerCookie,
        })
      ).status,
    ).toBe(404);
  });

  it("previews a job at the width its lines were drawn, with the job's own images and their text", async () => {
    const app = mountApp();
    const created = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: {
        name: "Preview 58",
        transport: "network_tcp",
        host: "10.0.0.42",
        paperWidth: "58mm",
        resolution: "203dpi",
      },
    });
    const { id: narrow } = (await created.json()) as { id: string };
    const narrowPayload = esc({ paperWidth: "58mm", resolution: "203dpi" })
      .init()
      .line("Café 12,50 €")
      .bytes();
    const narrowJob = await enqueue(narrow, narrowPayload);
    const narrowPreview = await send(
      app,
      "GET",
      `/management-api/print-jobs/${narrowJob}/preview`,
      {
        cookie: managerCookie,
      },
    );
    expect(narrowPreview.status).toBe(200);
    expect(await narrowPreview.json()).toMatchObject({
      widthDots: 384,
      columns: 30,
      text: "Café 12,50 €\n",
      blocks: [
        {
          kind: "image",
          width: 384,
          height: 30,
          data: Buffer.from(narrowPayload.subarray(10)).toString("base64"),
          text: "Café 12,50 €",
        },
      ],
      unsupported: false,
      truncated: false,
    });
    const wide = await createNetworkPrinter(app, "10.0.0.43", 9100, "Preview 80");
    const wideJob = await enqueue(wide, esc(WIDE).init().line("x").bytes());
    const widePreview = await send(app, "GET", `/management-api/print-jobs/${wideJob}/preview`, {
      cookie: managerCookie,
    });
    expect(await widePreview.json()).toMatchObject({ widthDots: 512, columns: 42 });
  });

  it("previews a job drawn before its printer's setting changed at the width it was drawn, and a job with no line at the setting now", async () => {
    const app = mountApp();
    const created = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: {
        name: "New preview 80",
        transport: "network_tcp",
        host: "10.0.0.44",
        paperWidth: "80mm",
        resolution: "203dpi",
      },
    });
    const { id: printerId } = (await created.json()) as { id: string };
    const drawnAt384 = await enqueue(
      printerId,
      esc({ paperWidth: "58mm", resolution: "203dpi" }).init().line("Café").bytes(),
    );
    const drawerOnly = await enqueue(printerId, esc().init().kick().bytes());
    const preview = async (jobId: string) =>
      (
        await send(app, "GET", `/management-api/print-jobs/${jobId}/preview`, {
          cookie: managerCookie,
        })
      ).json();
    expect(await preview(drawnAt384)).toMatchObject({ widthDots: 384, columns: 30 });
    expect(await preview(drawerOnly)).toMatchObject({ widthDots: 576, columns: 42 });
  });

  it("answers print_job.not_found when previewing an unknown print job id", async () => {
    const app = mountApp();
    const preview = await send(app, "GET", `/management-api/print-jobs/${randomUUID()}/preview`, {
      cookie: managerCookie,
    });
    expect(preview.status).toBe(404);
    expect(await preview.json()).toMatchObject({ error: { code: "print_job.not_found" } });
  });

  it("answers the last print time as a UTC ISO timestamp", async () => {
    const app = mountApp();
    const printerId = await createPrinterVia(app, "unused", "Timestamp printer");
    // A stored value with a +02:00 offset must still answer the canonical UTC ISO spelling.
    await suite.db.insert(printJobs).values({
      printerId,
      payload: new Uint8Array([0x01]),
      status: "done",
      deliveredAt: "2020-01-02T03:04:05.678+02:00",
    });
    const result = await send(app, "GET", "/management-api/printers", { cookie: managerCookie });
    expect(result.status).toBe(200);
    const rows = (await result.json()) as { id: string; lastPrintAt: string | null }[];
    expect(rows.find((row) => row.id === printerId)?.lastPrintAt).toBe("2020-01-02T01:04:05.678Z");
  });

  it("summarises all printer jobs", async () => {
    const app = mountApp();
    const printerId = await createPrinterVia(app, "unused", "Summary printer");
    const emptyId = await createPrinterVia(app, "unused", "Empty printer");
    const payload = new Uint8Array([0x01]);
    await suite.db
      .insert(printJobs)
      .values(Array.from({ length: 101 }, () => ({ printerId, payload })));
    const stamped = nowIso();
    await suite.db.insert(printJobs).values([
      {
        printerId,
        payload,
        status: "done",
        attempts: 0,
        createdAt: "2020-01-01T00:00:00.000Z",
        deliveredAt: "2020-01-02T00:00:00.000Z",
      },
      { printerId, payload, status: "failed", attempts: 4, createdAt: stamped },
      { printerId, payload, status: "failed", attempts: 5, createdAt: stamped },
      { printerId, payload, status: "printing", attempts: 0, createdAt: stamped },
    ]);
    const result = await send(app, "GET", "/management-api/printers", { cookie: managerCookie });
    const printers = (await result.json()) as {
      id: string;
      pendingJobs: number;
      lastPrintAt: string | null;
    }[];
    expect(printers.find((p) => p.id === printerId)).toMatchObject({ pendingJobs: 103 });
    expect(printers.find((p) => p.id === printerId)!.lastPrintAt).toBe("2020-01-02T00:00:00.000Z");
    expect(printers.find((p) => p.id === emptyId)).toMatchObject({
      pendingJobs: 0,
      lastPrintAt: null,
    });
    const jobsResult = await send(app, "GET", "/management-api/print-jobs", {
      cookie: managerCookie,
    });
    const jobs = (await jobsResult.json()).jobs as { id: string; printerId: string }[];
    expect(jobs.filter((job) => job.printerId === printerId)).toHaveLength(105);
  });

  it("keeps every unfinished job alongside the last 100 completed jobs by delivery time", async () => {
    const app = mountApp();
    const printerId = await createPrinterVia(app, "unused");
    try {
      const before = await send(app, "GET", "/management-api/print-jobs", {
        cookie: managerCookie,
      });
      const existing = (await before.json()).jobs as { id: string; status: string }[];
      const existingPending = existing.filter((job) => job.status !== "done");
      // Each timestamp binds as the canonical `toISOString()` spelling, which is what makes a text
      // column's comparison a time ordering.
      const payload = new Uint8Array([0x01]);
      const pending = await suite.db
        .insert(printJobs)
        .values(
          (
            [
              ["queued", 0],
              ["printing", 0],
              ["failed", 4],
              ["failed", 5],
            ] as const
          ).map(([status, attempts]) => ({
            printerId,
            payload,
            status,
            attempts,
            createdAt: "2020-01-01T00:00:00.000Z",
          })),
        )
        .returning({ id: printJobs.id });
      const second = 1_000;
      const completed = await suite.db
        .insert(printJobs)
        .values(
          Array.from({ length: 101 }, (_, i) => {
            const n = i + 1;
            return {
              printerId,
              payload,
              status: "done" as const,
              createdAt: new Date(Date.parse("2021-01-01T00:00:00Z") - n * second).toISOString(),
              deliveredAt: new Date(Date.parse("2099-01-01T00:00:00Z") + n * second).toISOString(),
            };
          }),
        )
        .returning({ id: printJobs.id, deliveredAt: printJobs.deliveredAt });
      const office = await officeHistory("done");
      const result = await send(app, "GET", "/management-api/print-jobs", {
        cookie: managerCookie,
      });
      expect(result.status).toBe(200);
      const jobs = (await result.json()).jobs as {
        id: string;
        status: string;
        createdAt: string;
      }[];
      expect(jobs).toHaveLength(existingPending.length + 104);
      expect(
        jobs
          .filter((job) => job.status !== "done")
          .map((job) => job.id)
          .sort(),
      ).toEqual([...existingPending, ...pending].map((job) => job.id).sort());
      expect(
        jobs
          .filter((job) => job.status === "done")
          .map((job) => job.id)
          .sort(),
      ).toEqual(
        [...completed, office]
          .sort((a, b) => Date.parse(b.deliveredAt!) - Date.parse(a.deliveredAt!))
          .slice(0, 100)
          .map((job) => job.id)
          .sort(),
      );
      const created = jobs.map((job) => Date.parse(job.createdAt));
      expect(created).toEqual([...created].sort((a, b) => b - a));
      expect(jobs.every((job) => !("payload" in job))).toBe(true);
      const older = await send(app, "GET", "/management-api/print-jobs?completedPage=1", {
        cookie: managerCookie,
      });
      expect(older.status).toBe(200);
      const olderJobs = (await older.json()).jobs as { id: string; status: string }[];
      expect(olderJobs.filter((job) => job.id === completed[0]!.id)).toHaveLength(1);
      expect(olderJobs.some((job) => job.id === completed.at(-1)!.id)).toBe(false);
      expect(olderJobs.some((job) => job.id === pending[0]!.id)).toBe(true);
    } finally {
      await suite.db.execute(sql`delete from print_jobs where printer_id = ${printerId}`);
    }
  });

  it("bounds exhausted failures without hiding queued, printing or retryable jobs", async () => {
    const app = mountApp();
    const printerId = await createPrinterVia(app, "unused");
    try {
      // A date-only spelling would not sort against a full timestamp in this text column.
      const payload = new Uint8Array([0x01]);
      const second = 1_000;
      const pending = await suite.db
        .insert(printJobs)
        .values(
          (
            [
              ["queued", 0],
              ["printing", 0],
              ["failed", 4],
            ] as const
          ).flatMap(([status, attempts]) =>
            Array.from({ length: 101 }, () => ({
              printerId,
              payload,
              status,
              attempts,
              createdAt: "2020-01-01T00:00:00.000Z",
            })),
          ),
        )
        .returning({ id: printJobs.id });
      const failed = await suite.db
        .insert(printJobs)
        .values(
          Array.from({ length: 101 }, (_, i) => ({
            printerId,
            payload,
            status: "failed" as const,
            attempts: 5,
            createdAt: new Date(
              Date.parse("2099-01-01T00:00:00Z") + (i + 1) * second,
            ).toISOString(),
          })),
        )
        .returning({ id: printJobs.id, createdAt: printJobs.createdAt });
      const office = await officeHistory("failed");
      const response = await send(app, "GET", "/management-api/print-jobs", {
        cookie: managerCookie,
      });
      expect(response.status).toBe(200);
      const rows = (await response.json()).jobs as {
        id: string;
        printerId: string;
        status: string;
        attempts: number;
      }[];
      const mine = rows.filter((row) => row.printerId === printerId || row.id === office.id);
      expect(mine).toHaveLength(403);
      expect(
        mine
          .filter((row) => row.status !== "failed" || row.attempts < 5)
          .map((row) => row.id)
          .sort(),
      ).toEqual(pending.map((row) => row.id).sort());
      expect(
        mine
          .filter((row) => row.status === "failed" && row.attempts >= 5)
          .map((row) => row.id)
          .sort(),
      ).toEqual(
        [...failed, office]
          .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
          .slice(0, 100)
          .map((row) => row.id)
          .sort(),
      );
    } finally {
      await suite.db.execute(sql`delete from print_jobs where printer_id = ${printerId}`);
    }
  });

  it("does not let missing completion timestamps hide recently delivered jobs", async () => {
    const app = mountApp();
    const printerId = await createPrinterVia(app, "unused");
    try {
      const payload = new Uint8Array([0x01]);
      await suite.db.insert(printJobs).values(
        Array.from({ length: 101 }, () => ({
          printerId,
          payload,
          status: "done" as const,
        })),
      );
      const completed = await suite.db
        .insert(printJobs)
        .values({
          printerId,
          payload,
          status: "done",
          deliveredAt: "2099-01-01T00:00:00.000Z",
        })
        .returning({ id: printJobs.id });
      const response = await send(app, "GET", "/management-api/print-jobs", {
        cookie: managerCookie,
      });
      expect(response.status).toBe(200);
      const rows = (await response.json()).jobs as { id: string; status: string }[];
      expect(rows.some((row) => row.id === completed[0]!.id)).toBe(true);
      expect(rows.filter((row) => row.status === "done")).toHaveLength(100);
    } finally {
      await suite.db.execute(sql`delete from print_jobs where printer_id = ${printerId}`);
    }
  });

  it("lists recent jobs newest-first without the payload", async () => {
    const app = mountApp();
    const { agentId } = await joinAndAccept(app);
    const printerId = await createPrinterVia(app, agentId);
    const jobId = await enqueue(printerId, new Uint8Array([1, 2, 3]));
    const res = await send(app, "GET", "/management-api/print-jobs", { cookie: managerCookie });
    expect(res.status).toBe(200);
    const rows = (await res.json()).jobs as { id: string; status: string; printerId: string }[];
    const mine = rows.find((r) => r.id === jobId)!;
    expect(mine).toMatchObject({ status: "queued", printerId });
    expect(mine).not.toHaveProperty("payload");
  });
});

describe("mountPrintApi — the hardware.manage gate", () => {
  const DUMMY = "00000000-0000-0000-0000-000000000000";

  const routes: ["GET" | "POST" | "PATCH" | "DELETE", string, unknown?][] = [
    ["GET", "/management-api/print-agents"],
    ["PATCH", `/management-api/print-agents/${DUMMY}`, { name: "Renamed" }],
    ["POST", `/management-api/print-agents/${DUMMY}/revoke`],
    ["POST", "/management-api/printers", { name: "X", transport: "network_tcp", host: "10.0.0.1" }],
    ["GET", "/management-api/printers"],
    ["PATCH", `/management-api/printers/${DUMMY}`, { name: "X" }],
    ["GET", `/management-api/printers/${DUMMY}/delete-impact`],
    ["DELETE", `/management-api/printers/${DUMMY}`],
    ["POST", `/management-api/printers/${DUMMY}/test-print`],
    ["GET", "/management-api/print-jobs"],
  ];

  it("refuses every management route unauthenticated → 401 management_session.required", async () => {
    const app = mountApp();
    for (const [method, path, body] of routes) {
      const res = await send(app, method, path, body === undefined ? {} : { body });
      expect(res.status, `${method} ${path}`).toBe(401);
      expect((await res.json()) as { error: { code: string } }).toMatchObject({
        error: { code: "management_session.required" },
      });
    }
  });

  it("refuses every management route for a staff session → 403 (the gate, proven by deletion)", async () => {
    // A `staff`-role session holds no `hardware.manage`.
    const app = mountApp();
    for (const [method, path, body] of routes) {
      const res = await send(app, method, path, {
        cookie: staffCookie,
        ...(body === undefined ? {} : { body }),
      });
      expect(res.status, `${method} ${path}`).toBe(403);
      expect((await res.json()) as { error: { code: string } }).toMatchObject({
        error: { code: "authorization.not_permitted" },
      });
    }
  });
});

describe("agent inventory screening and the discovered-printer list", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function discoveredRows(app: Hono): Promise<Record<string, unknown>[]> {
    const res = await send(app, "GET", "/management-api/discovered-printers", {
      cookie: managerCookie,
    });
    expect(res.status).toBe(200);
    return (await res.json()) as Record<string, unknown>[];
  }

  it("drops malformed inventory entries and keeps the well-formed ones", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app, "Screening agent");
    const btKey = `BT-${randomUUID()}`;
    await pull(app, token, {
      visible: [
        null,
        "usb",
        { transport: "wifi", localKey: "wifi-1" },
        { transport: "usb", localKey: 42 },
        { transport: "bluetooth", localKey: btKey, name: "Pocket" },
      ],
      scanned: [
        null,
        7,
        { transport: "carrier_pigeon", host: "10.9.253.9" },
        { transport: "network_tcp", host: "10.9.253.1", port: 91.5 },
      ],
    });

    const rows = await discoveredRows(app);
    expect(rows.map((row) => ({ ...row, lastSeenAt: undefined }))).toEqual([
      {
        agentId,
        agentName: "Screening agent",
        transport: "bluetooth",
        localKey: btKey,
        name: "Pocket",
        alreadyRegistered: false,
        printerId: null,
        lastSeenAt: undefined,
        seenNow: true,
      },
      {
        agentId,
        agentName: "Screening agent",
        transport: "network_tcp",
        host: "10.9.253.1",
        seenNow: false,
        alreadyRegistered: false,
        printerId: null,
        lastSeenAt: undefined,
      },
    ]);
  });

  it("claims a bluetooth printer's job once the pulling box sees its key", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app);
    const btKey = `BT-${randomUUID()}`;
    const created = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: { name: "Pocket printer", transport: "bluetooth", localKey: btKey },
    });
    expect(created.status).toBe(201);
    const { id: printerId } = (await created.json()) as { id: string };
    const jobId = await enqueue(printerId, esc(WIDE).line("Table 2").cut().bytes());

    const blind = await pull(app, token, { visible: [], scanned: [] });
    expect(blind.jobs.filter((job) => job.printerId === printerId)).toEqual([]);
    const seen = await pull(app, token, {
      visible: [{ transport: "bluetooth", localKey: btKey }],
      scanned: [],
    });
    expect(seen.jobs.filter((job) => job.printerId === printerId).map((job) => job.id)).toEqual([
      jobId,
    ]);
  });

  async function bluetoothPrinterWithJob(app: Hono): Promise<{ mac: string; jobId: string }> {
    const mac = lowerMac().toUpperCase();
    const created = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: { name: "Pocket printer", transport: "bluetooth", localKey: mac },
    });
    const { id: printerId } = (await created.json()) as { id: string };
    return { mac, jobId: await enqueue(printerId, esc(WIDE).line("Table 2").cut().bytes()) };
  }

  it.each([false, "false", null, 0, [], {}].map((value) => [value]))(
    "ignores the retired Bluetooth capability field when claiming a visible printer (%j)",
    async (value) => {
      const app = mountApp();
      const { token } = await joinAndAccept(app);
      const { mac, jobId } = await bluetoothPrinterWithJob(app);
      const response = await send(app, "POST", "/print-api/agent/jobs", {
        bearer: token,
        body: {
          visible: [{ transport: "bluetooth", localKey: mac }],
          pairedBluetooth: [{ localKey: mac }],
          bluetoothPrinting: value,
        },
      });
      expect(response.status).toBe(200);
      const reply = (await response.json()) as PullReply;
      expect(reply.jobs.map((job) => job.id)).toContain(jobId);
      expect(await jobRow(jobId)).toMatchObject({
        status: "printing",
        attempts: 0,
        last_error: null,
      });
    },
  );

  it("keeps an invisible paired printer queued despite a retired negative capability report", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app);
    const { mac, jobId } = await bluetoothPrinterWithJob(app);
    const reply = await pull(app, token, {
      visible: [],
      pairedBluetooth: [{ localKey: mac }],
      bluetoothPrinting: false,
    });
    expect(reply.jobs.map((job) => job.id)).not.toContain(jobId);
    expect(await jobRow(jobId)).toEqual({
      status: "queued",
      attempts: 0,
      last_error: null,
      delivered_at: null,
    });
  });

  it("keeps an unseen Bluetooth printer queued when the box reports a different pairing", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app);
    const { jobId } = await bluetoothPrinterWithJob(app);

    await pull(app, token, {
      visible: [],
      pairedBluetooth: [{ localKey: lowerMac().toUpperCase() }],
    });

    expect(await jobRow(jobId)).toMatchObject({ status: "queued", attempts: 0, last_error: null });
  });

  it("claims a paired Bluetooth printer job when the box reports it visible", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app);
    const { mac, jobId } = await bluetoothPrinterWithJob(app);

    const reply = await pull(app, token, {
      visible: [{ transport: "bluetooth", localKey: mac }],
      pairedBluetooth: [{ localKey: mac }],
    });

    expect(reply.jobs.map((job) => job.id)).toContain(jobId);
    expect(await jobRow(jobId)).toMatchObject({ status: "printing", last_error: null });
  });

  async function bluetoothPrinter(app: Hono): Promise<{ mac: string; printerId: string }> {
    const mac = lowerMac().toUpperCase();
    const created = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: { name: "Pocket printer", transport: "bluetooth", localKey: mac },
    });
    return { mac, printerId: ((await created.json()) as { id: string }).id };
  }

  it("leaves a paired bluetooth printer's job for another box that reported it can print to it within fifteen seconds", async () => {
    const app = mountApp();
    const printing = await joinAndAccept(app, "Back bar agent");
    const blind = await joinAndAccept(app, "Line kitchen agent");
    const { mac, printerId } = await bluetoothPrinter(app);
    // The same device in the same pull's scan must not wipe what the visible report said.
    await pull(app, printing.token, {
      visible: [{ transport: "bluetooth", localKey: mac }],
      scanned: [{ transport: "bluetooth", localKey: mac }],
      pairedBluetooth: [{ localKey: mac }],
    });
    const jobId = await enqueue(printerId, esc(WIDE).line("Table 6").cut().bytes());

    await pull(app, blind.token, {
      visible: [],
      pairedBluetooth: [{ localKey: mac }],
    });
    expect(await jobRow(jobId)).toMatchObject({ status: "queued", attempts: 0, last_error: null });

    const reply = await pull(app, printing.token, {
      visible: [{ transport: "bluetooth", localKey: mac }],
      pairedBluetooth: [{ localKey: mac }],
    });
    expect(reply.jobs.map((job) => job.id)).toContain(jobId);
  });

  it("keeps the job queued when the other box's visible report expires", async () => {
    const app = mountApp();
    const printing = await joinAndAccept(app, "Back bar agent");
    const blind = await joinAndAccept(app, "Line kitchen agent");
    const { mac, printerId } = await bluetoothPrinter(app);
    const reportedAt = Math.floor(performance.now());
    vi.spyOn(performance, "now").mockReturnValue(reportedAt);
    await pull(app, printing.token, {
      visible: [{ transport: "bluetooth", localKey: mac }],
      pairedBluetooth: [{ localKey: mac }],
    });
    const jobId = await enqueue(printerId, esc(WIDE).line("Table 7").cut().bytes());

    vi.spyOn(performance, "now").mockReturnValue(reportedAt + 15_001);
    await pull(app, blind.token, {
      visible: [],
      pairedBluetooth: [{ localKey: mac }],
    });

    expect(await jobRow(jobId)).toMatchObject({
      status: "queued",
      attempts: 0,
      last_error: null,
    });
  });

  it("keeps the job queued when neither box reports the printer visible", async () => {
    const app = mountApp();
    const other = await joinAndAccept(app, "Back bar agent");
    const blind = await joinAndAccept(app, "Line kitchen agent");
    const { mac, printerId } = await bluetoothPrinter(app);
    await pull(app, other.token, {
      visible: [],
      pairedBluetooth: [{ localKey: mac }],
    });
    const jobId = await enqueue(printerId, esc(WIDE).line("Table 8").cut().bytes());

    await pull(app, blind.token, {
      visible: [],
      pairedBluetooth: [{ localKey: mac }],
    });

    expect(await jobRow(jobId)).toMatchObject({
      status: "queued",
      attempts: 0,
      last_error: null,
    });
  });

  function deferred<T = void>(): { promise: Promise<T>; resolve: (value: T) => void } {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((r) => (resolve = r));
    return { promise, resolve };
  }

  /** A pull whose body is sent only on `release`; `reading` settles once the route asks for it. */
  function heldPull(
    app: Hono,
    token: string,
  ): {
    reading: Promise<void>;
    release: (inventory: unknown) => void;
    response: Promise<Response>;
  } {
    const reading = deferred();
    const inventory = deferred<unknown>();
    const body = new ReadableStream<Uint8Array>(
      {
        async pull(controller) {
          reading.resolve();
          controller.enqueue(new TextEncoder().encode(JSON.stringify(await inventory.promise)));
          controller.close();
        },
      },
      { highWaterMark: 0 },
    );
    const response = Promise.resolve(
      app.request("/print-api/agent/jobs", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body,
        duplex: "half",
      } as RequestInit),
    );
    return { reading: reading.promise, release: inventory.resolve, response };
  }

  it("leaves the job when the other box reports it can print to the printer while this box's pull waits for the write lock", async () => {
    const app = mountApp();
    const printing = await joinAndAccept(app, "Back bar agent");
    const blind = await joinAndAccept(app, "Line kitchen agent");
    const { mac, printerId } = await bluetoothPrinter(app);
    const jobId = await enqueue(printerId, esc(WIDE).line("Table 9").cut().bytes());

    // Both pulls are past authentication, which takes the write lock, before a writer is held.
    const blindPull = heldPull(app, blind.token);
    const printingPull = heldPull(app, printing.token);
    await Promise.all([blindPull.reading, printingPull.reading]);
    const writerHeld = deferred();
    const releaseWriter = deferred();
    const writer = withTransaction(suite.db, async () => {
      writerHeld.resolve();
      await releaseWriter.promise;
    });
    await writerHeld.promise;

    // A pull that asks for the write lock has recorded its report and now waits behind the writer.
    const withWriteLock = suite.db.withWriteLock.bind(suite.db);
    let lockAsked = deferred();
    const lockSpy = vi
      .spyOn(suite.db, "withWriteLock")
      .mockImplementation(<T>(body: () => Promise<T>): Promise<T> => {
        lockAsked.resolve();
        return withWriteLock(body);
      });
    try {
      blindPull.release({
        visible: [],
        pairedBluetooth: [{ localKey: mac }],
      });
      await lockAsked.promise;
      lockAsked = deferred();
      printingPull.release({
        visible: [{ transport: "bluetooth", localKey: mac }],
        pairedBluetooth: [{ localKey: mac }],
      });
      await lockAsked.promise;
    } finally {
      lockSpy.mockRestore();
      releaseWriter.resolve();
    }
    await writer;

    const [blindResponse, printingResponse] = await Promise.all([
      blindPull.response,
      printingPull.response,
    ]);
    expect(blindResponse.status).toBe(200);
    expect(printingResponse.status).toBe(200);
    expect(await jobRow(jobId)).toMatchObject({ status: "printing", last_error: null });
    const reply = (await printingResponse.json()) as PullReply;
    expect(reply.jobs.map((job) => job.id)).toContain(jobId);
  });

  function lowerMac(): string {
    return Array.from(randomBytes(6), (b) => b.toString(16).padStart(2, "0")).join(":");
  }

  async function storedKey(app: Hono, printerId: string): Promise<string | null | undefined> {
    const rows = (await (
      await send(app, "GET", "/management-api/printers", { cookie: managerCookie })
    ).json()) as { id: string; localKey: string | null }[];
    return rows.find((r) => r.id === printerId)?.localKey;
  }

  async function claimedFor(app: Hono, token: string, printerId: string, mac: string) {
    const reply = await pull(app, token, {
      visible: [{ transport: "bluetooth", localKey: mac }],
      scanned: [],
    });
    return reply.jobs.filter((job) => job.printerId === printerId).map((job) => job.id);
  }

  it("stores a bluetooth printer created with a lower-case address in upper case, so its job is claimed", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app);
    const mac = lowerMac();
    const created = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: { name: "Pocket printer", transport: "bluetooth", localKey: mac },
    });
    expect(created.status).toBe(201);
    const { id: printerId } = (await created.json()) as { id: string };
    expect(await storedKey(app, printerId)).toBe(mac.toUpperCase());

    const jobId = await enqueue(printerId, esc(WIDE).line("Table 3").cut().bytes());
    expect(await claimedFor(app, token, printerId, mac.toUpperCase())).toEqual([jobId]);
  });

  it("refuses a lower-case address that an upper-case bluetooth printer already holds", async () => {
    const app = mountApp();
    await joinAndAccept(app);
    const mac = lowerMac();
    const first = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: { name: "First", transport: "bluetooth", localKey: mac.toUpperCase() },
    });
    expect(first.status).toBe(201);
    const dup = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: { name: "Second", transport: "bluetooth", localKey: mac },
    });
    expect(dup.status).toBe(409);
    expect(await dup.json()).toMatchObject({
      error: { code: "printer.already_registered", params: { localKey: mac.toUpperCase() } },
    });
  });

  it("stores a lower-case address given to an existing bluetooth printer in upper case, so its job is claimed", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app);
    const created = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: { name: "Pocket printer", transport: "bluetooth", localKey: `BT-${randomUUID()}` },
    });
    expect(created.status).toBe(201);
    const { id: printerId } = (await created.json()) as { id: string };
    const mac = lowerMac();
    const edited = await send(app, "PATCH", `/management-api/printers/${printerId}`, {
      cookie: managerCookie,
      body: { localKey: mac },
    });
    expect(edited.status).toBe(204);
    expect(await storedKey(app, printerId)).toBe(mac.toUpperCase());

    const jobId = await enqueue(printerId, esc(WIDE).line("Table 4").cut().bytes());
    expect(await claimedFor(app, token, printerId, mac.toUpperCase())).toEqual([jobId]);
  });

  it("upper-cases an address-shaped key only once the printer's transport is bluetooth", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app);
    const mac = lowerMac();
    const printerId = await createUsbPrinter(app, mac, "Was USB");
    expect(await storedKey(app, printerId)).toBe(mac);

    const edited = await send(app, "PATCH", `/management-api/printers/${printerId}`, {
      cookie: managerCookie,
      body: { transport: "bluetooth" },
    });
    expect(edited.status).toBe(204);
    expect(await storedKey(app, printerId)).toBe(mac.toUpperCase());

    const jobId = await enqueue(printerId, esc(WIDE).line("Table 5").cut().bytes());
    expect(await claimedFor(app, token, printerId, mac.toUpperCase())).toEqual([jobId]);
  });

  it("marks a port-less office-printer report as the same address as port 9100", async () => {
    const app = mountApp();
    const first = await joinAndAccept(app, "Kitchen agent");
    const second = await joinAndAccept(app, "Bar agent");
    const host = "10.9.254.1";
    await pull(app, first.token, {
      visible: [],
      scanned: [{ transport: "network_tcp", host, pagePrinter: true }],
    });
    await pull(app, second.token, {
      visible: [],
      scanned: [{ transport: "network_tcp", host, port: 9100 }],
    });

    const rows = await discoveredRows(app);
    expect(rows.find((r) => r.agentId === second.agentId && r.host === host)).toMatchObject({
      port: 9100,
      pagePrinter: true,
    });
    const portless = rows.find((r) => r.agentId === first.agentId && r.host === host);
    expect(portless).not.toHaveProperty("port");
    expect(portless).toMatchObject({ pagePrinter: true });
  });

  it("drops a reported device after fifteen seconds of elapsed time", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app);
    vi.useFakeTimers({ toFake: ["Date"] });
    const serial = `SN-${randomUUID()}`;
    const elapsed = vi.spyOn(performance, "now").mockReturnValue(1_000);
    await pull(app, token, { visible: [{ transport: "usb", localKey: serial }], scanned: [] });
    expect((await discoveredRows(app)).find((r) => r.localKey === serial)).toBeDefined();

    elapsed.mockReturnValue(16_001);
    expect((await discoveredRows(app)).find((r) => r.localKey === serial)).toBeUndefined();
  });

  it.each([-86_400_000, 86_400_000])(
    "keeps a reported device after a wall-clock step of %i ms",
    async (step) => {
      const app = mountApp();
      const { token } = await joinAndAccept(app);
      const serial = `SN-${randomUUID()}`;
      vi.useFakeTimers({ toFake: ["Date"] });
      const reportedAt = Date.now();
      vi.spyOn(performance, "now").mockReturnValue(1_000);
      await pull(app, token, { visible: [{ transport: "usb", localKey: serial }], scanned: [] });

      vi.setSystemTime(reportedAt + step);
      await signInManager();
      expect((await discoveredRows(app)).find((r) => r.localKey === serial)).toMatchObject({
        lastSeenAt: new Date(reportedAt).toISOString(),
      });
    },
  );

  it("answers not_approved to a join-status poll with no Bearer, or a pending join's id with no secret", async () => {
    const app = mountApp();
    const bare = await app.request("/print-api/agent/join/status");
    expect(bare.status).toBe(200);
    expect(await bare.json()).toEqual({ status: "not_approved" });
    // The selector of a real pending join, sent without its secret, must not read as pending.
    const { joinId } = await knock(app);
    const dotless = await send(app, "GET", "/print-api/agent/join/status", { bearer: joinId });
    expect(dotless.status).toBe(200);
    expect(await dotless.json()).toEqual({ status: "not_approved" });
  });
});

describe("printer layout and calibration requests", () => {
  it("patches a printer's paper width", async () => {
    const app = mountApp();
    const id = await createNetworkPrinter(app, "10.0.0.46", 9100, "Wide");
    const patched = await send(app, "PATCH", `/management-api/printers/${id}`, {
      cookie: managerCookie,
      body: { paperWidth: "58mm" },
    });
    expect(patched.status).toBe(204);
    const listed = (await (
      await send(app, "GET", "/management-api/printers", { cookie: managerCookie })
    ).json()) as { id: string; paperWidth: string }[];
    expect(listed.find((p) => p.id === id)).toMatchObject({ paperWidth: "58mm" });
  });

  it("refuses a sample receipt with no resolution", async () => {
    const app = mountApp();
    const printerId = await createNetworkPrinter(app, "10.0.0.47", 9100, "No resolution");
    const sample = await send(app, "POST", `/management-api/printers/${printerId}/sample-receipt`, {
      cookie: managerCookie,
      body: { paperWidth: "80mm" },
    });
    expect(sample.status).toBe(400);
    expect(await sample.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "resolution" } },
    });
  });
});

describe("Bluetooth Pair and Delete commands", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Distinctive enough that finding it in a body is never a coincidence.
  const PIN = "Zq7#Pw";

  function randomMac(): string {
    return Array.from(randomBytes(6), (b) => b.toString(16).padStart(2, "0").toUpperCase()).join(
      ":",
    );
  }

  function scannedMac(mac: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return { transport: "bluetooth", localKey: mac, ...extra };
  }

  async function command(
    app: Hono,
    agentId: string,
    kind: "pair",
    body: unknown,
  ): Promise<Response> {
    return send(app, "POST", `/management-api/print-agents/${agentId}/bluetooth/${kind}`, {
      cookie: managerCookie,
      body,
    });
  }

  async function discoveredRows(app: Hono): Promise<Record<string, unknown>[]> {
    const res = await send(app, "GET", "/management-api/discovered-printers", {
      cookie: managerCookie,
    });
    expect(res.status).toBe(200);
    return (await res.json()) as Record<string, unknown>[];
  }

  it("refuses Pair with printer.bluetooth_not_discovered when the agent has not scanned the address", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app, "Pairing agent");
    const mac = randomMac();
    // Reported as paired and visible, but never scanned: neither is a scan.
    await pull(app, token, {
      visible: [{ transport: "bluetooth", localKey: mac }],
      scanned: [],
      pairedBluetooth: [{ localKey: mac }],
    });

    const res = await command(app, agentId, "pair", { address: mac, pin: PIN });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: "printer.bluetooth_not_discovered", params: { address: mac } },
    });
    expect((await pull(app, token)).bluetoothCommands).toBeUndefined();
  });

  it("refuses Pair when only another agent scanned the address", async () => {
    const app = mountApp();
    const scanner = await joinAndAccept(app, "Scanner");
    const other = await joinAndAccept(app, "Other");
    const mac = randomMac();
    await pull(app, scanner.token, { scanned: [scannedMac(mac)] });

    const res = await command(app, other.agentId, "pair", { address: mac, pin: PIN });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { code: "printer.bluetooth_not_discovered", params: { address: mac } },
    });
    expect((await pull(app, other.token)).bluetoothCommands).toBeUndefined();
  });

  it("refuses Pair on a USB scan of the same text, which is not a Bluetooth scan", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app);
    const mac = randomMac();
    await pull(app, token, { scanned: [{ transport: "usb", localKey: mac }] });

    const res = await command(app, agentId, "pair", { address: mac, pin: PIN });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: "printer.bluetooth_not_discovered" } });
  });

  it("reads a lower-case Bluetooth scan as the upper-case address a Pair names, in one row with its pairing", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app);
    const mac = randomMac();
    await pull(app, token, {
      scanned: [scannedMac(mac.toLowerCase(), { printerLike: true })],
      pairedBluetooth: [{ localKey: mac }],
    });

    const rows = (await discoveredRows(app)).filter(
      (r) => r.agentId === agentId && r.transport === "bluetooth",
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ localKey: mac, printerLike: true, paired: true });
    const res = await command(app, agentId, "pair", { address: mac, pin: PIN });
    expect(res.status).toBe(202);
  });

  it("replaces complete paired snapshots for only their agent and preserves malformed snapshots' valid positives", async () => {
    const app = mountApp();
    const holder = await joinAndAccept(app, "Holder");
    const other = await joinAndAccept(app, "Other");
    const first = randomMac();
    const second = randomMac();
    await pull(app, holder.token, {
      scanned: [scannedMac(first), scannedMac(second)],
      pairedBluetooth: [{ localKey: first }],
    });
    await pull(app, other.token, { pairedBluetooth: [{ localKey: first }] });
    for (const inventory of [
      {},
      { pairedBluetooth: {} },
      { pairedBluetooth: [null, { localKey: second }] },
    ]) {
      await pull(app, holder.token, inventory);
      expect(
        (await discoveredRows(app)).find(
          (r) => r.agentId === holder.agentId && r.localKey === first,
        )?.paired,
      ).toBe(true);
    }
    expect(
      (await discoveredRows(app)).find((r) => r.agentId === holder.agentId && r.localKey === second)
        ?.paired,
    ).toBe(true);
    await pull(app, holder.token, { pairedBluetooth: [{ localKey: second }] });
    let rows = await discoveredRows(app);
    expect(
      rows.find((r) => r.agentId === holder.agentId && r.localKey === first),
    ).not.toHaveProperty("paired");
    expect(rows.find((r) => r.agentId === other.agentId && r.localKey === first)?.paired).toBe(
      true,
    );
    await pull(app, holder.token, { pairedBluetooth: [] });
    rows = await discoveredRows(app);
    expect(
      rows.find((r) => r.agentId === holder.agentId && r.localKey === second),
    ).not.toHaveProperty("paired");
  });

  it("refuses Pair once the scan is older than the discovered list keeps it, even while the pairing report is fresh", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app);
    const mac = randomMac();
    const scannedAt = Math.floor(performance.now());
    vi.spyOn(performance, "now").mockReturnValue(scannedAt);
    await pull(app, token, { scanned: [scannedMac(mac)] });

    vi.spyOn(performance, "now").mockReturnValue(scannedAt + 10_000);
    await pull(app, token, { pairedBluetooth: [{ localKey: mac }] });
    vi.spyOn(performance, "now").mockReturnValue(scannedAt + 15_001);
    await pull(app, token, { pairedBluetooth: [{ localKey: mac }] });

    const pair = await command(app, agentId, "pair", { address: mac, pin: PIN });
    expect(pair.status).toBe(400);
    expect(await pair.json()).toMatchObject({
      error: { code: "printer.bluetooth_not_discovered" },
    });
  });

  it("accepts Pair up to fifteen seconds after the scan, the window the discovered list shows when no discovery window is open", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app);
    const mac = randomMac();
    const scannedAt = Math.floor(performance.now());
    vi.spyOn(performance, "now").mockReturnValue(scannedAt);
    await pull(app, token, { scanned: [scannedMac(mac)] });
    vi.spyOn(performance, "now").mockReturnValue(scannedAt + 15_000);

    expect((await discoveredRows(app)).filter((r) => r.localKey === mac)).toHaveLength(1);
    const res = await command(app, agentId, "pair", { address: mac, pin: PIN });
    expect(res.status).toBe(202);
  });

  it("keeps listing devices reported once per slow scan pass for as long as the window is renewed", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app);
    const scannedOnly = randomMac();
    const paired = randomMac();
    const host = `10.77.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250) + 1}`;
    const start = Math.floor(performance.now());
    vi.spyOn(performance, "now").mockReturnValue(start);
    const opened = await send(app, "POST", "/management-api/printer-discovery/start", {
      cookie: managerCookie,
    });
    expect(opened.status).toBe(200);
    const listed = async () =>
      (await discoveredRows(app))
        .filter((r) => r.localKey === scannedOnly || r.localKey === paired || r.host === host)
        .map((r) => ({ key: r.localKey ?? r.host, paired: r.paired ?? false }))
        .sort((a, b) => String(a.key).localeCompare(String(b.key)));
    const everything = [
      { key: scannedOnly, paired: false },
      { key: paired, paired: true },
      { key: host, paired: false },
    ].sort((a, b) => a.key.localeCompare(b.key));

    // Twelve passes of 20 s each: longer than one 15 s report lifetime, and four minutes in all,
    // past the three-minute window one start opens.
    const PASS_MS = 20_000;
    for (let pass = 0; pass < 12; pass++) {
      const reportedAt = start + pass * PASS_MS;
      vi.spyOn(performance, "now").mockReturnValue(reportedAt);
      if (pass > 0 && pass % 3 === 0) {
        const renewed = await send(app, "POST", "/management-api/printer-discovery/renew", {
          cookie: managerCookie,
        });
        expect(renewed.status).toBe(200);
      }
      await pull(app, token, {
        scanned: [scannedMac(scannedOnly), { transport: "network_tcp", host, port: 9100 }],
        pairedBluetooth: [{ localKey: paired }],
      });
      vi.spyOn(performance, "now").mockReturnValue(reportedAt + PASS_MS - 1);
      expect(await listed()).toEqual(everything);
    }
    const lastReport = start + 11 * PASS_MS;
    vi.spyOn(performance, "now").mockReturnValue(lastReport + 45_000);
    expect(await listed()).toEqual(everything);
    const pairing = await command(app, agentId, "pair", { address: scannedOnly, pin: PIN });
    expect(pairing.status).toBe(202);
    const { command: running } = (await pairing.json()) as { command: { id: string } };
    await pull(app, token, { bluetoothOutcomes: [{ id: running.id, ok: true }] });
    const pairedPrinter = await registerBluetooth(app, paired);
    expect((await deleteBluetooth(app, pairedPrinter)).bluetoothUnpair.commands).toHaveLength(1);
    vi.spyOn(performance, "now").mockReturnValue(lastReport + 45_001);
    expect(await listed()).toEqual([]);
  });

  it("refuses a second differing command with the current action and its remaining deadline", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app);
    const macs = [randomMac(), randomMac()];
    vi.spyOn(Date, "now").mockReturnValue(Date.now());
    await pull(app, token, { scanned: macs.map((mac) => scannedMac(mac)) });
    expect((await command(app, agentId, "pair", { address: macs[0], pin: PIN })).status).toBe(202);
    const refused = await command(app, agentId, "pair", { address: macs[1], pin: PIN });
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({
      error: { code: "printer.bluetooth_command_busy", params: { kind: "pair", seconds: 120 } },
    });
    expect((await pull(app, token)).bluetoothCommands).toHaveLength(1);
  });

  it("refuses a malformed address or PIN with management.request_invalid naming the field", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app);
    const mac = randomMac();
    await pull(app, token, { scanned: [scannedMac(mac)], pairedBluetooth: [{ localKey: mac }] });

    const refusals: [kind: "pair", body: unknown, field: string][] = [
      ["pair", { pin: PIN }, "address"],
      ["pair", { address: "AA:BB:CC:DD:EE", pin: PIN }, "address"],
      ["pair", { address: "*", pin: PIN }, "address"],
      ["pair", { address: 42, pin: PIN }, "address"],
      ["pair", { address: mac }, "pin"],
      ["pair", { address: mac, pin: "" }, "pin"],
      ["pair", { address: mac, pin: "12 34" }, "pin"],
      ["pair", { address: mac, pin: "1".repeat(17) }, "pin"],
      ["pair", { address: mac, pin: 1234 }, "pin"],
    ];
    for (const [kind, body, field] of refusals) {
      const res = await command(app, agentId, kind, body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(await res.json()).toEqual({
        error: { code: "management.request_invalid", params: { field } },
      });
    }
    const agentPath = `/management-api/print-agents/not-a-uuid/bluetooth/pair`;
    const badAgent = await send(app, "POST", agentPath, {
      cookie: managerCookie,
      body: { address: mac, pin: PIN },
    });
    expect(badAgent.status).toBe(400);
    expect((await pull(app, token)).bluetoothCommands).toBeUndefined();
  });

  it("normalises a lower-case address to upper case", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app);
    const mac = randomMac();
    await pull(app, token, { scanned: [scannedMac(mac)] });

    const res = await command(app, agentId, "pair", { address: mac.toLowerCase(), pin: PIN });
    expect(res.status).toBe(202);
    expect(((await res.json()) as { command: { address: string } }).command.address).toBe(mac);
    expect((await pull(app, token)).bluetoothCommands).toEqual([
      { id: expect.any(String), kind: "pair", address: mac, pin: PIN },
    ]);
  });

  it("sends a Pair to the named agent's pulls, and only its pulls, until the pull that carries its outcome", async () => {
    const app = mountApp();
    const target = await joinAndAccept(app, "Target");
    const bystander = await joinAndAccept(app, "Bystander");
    const mac = randomMac();
    await pull(app, target.token, { scanned: [scannedMac(mac, { printerLike: true })] });
    await pull(app, bystander.token, { scanned: [scannedMac(mac)] });

    const res = await command(app, target.agentId, "pair", { address: mac, pin: PIN });
    expect(res.status).toBe(202);
    const { command: queued } = (await res.json()) as { command: { id: string } };
    expect(queued).toEqual({
      id: expect.any(String),
      kind: "pair",
      address: mac,
      state: "pending",
      expiresInMs: 120_000,
    });

    const expected = [{ id: queued.id, kind: "pair", address: mac, pin: PIN }];
    expect((await pull(app, target.token)).bluetoothCommands).toEqual(expected);
    expect((await pull(app, target.token)).bluetoothCommands).toEqual(expected);
    expect((await pull(app, bystander.token)).bluetoothCommands).toBeUndefined();
    // An outcome from another agent naming this id does not settle it.
    await pull(app, bystander.token, { bluetoothOutcomes: [{ id: queued.id, ok: true }] });
    expect((await pull(app, target.token)).bluetoothCommands).toEqual(expected);

    const settled = await pull(app, target.token, {
      scanned: [scannedMac(mac, { printerLike: true })],
      pairedBluetooth: [{ localKey: mac }],
      bluetoothOutcomes: [{ id: queued.id, ok: true }],
    });
    expect(settled.bluetoothCommands).toBeUndefined();
    expect((await pull(app, target.token)).bluetoothCommands).toBeUndefined();

    const row = (await discoveredRows(app)).find(
      (r) => r.agentId === target.agentId && r.localKey === mac,
    );
    expect(row).toMatchObject({
      transport: "bluetooth",
      printerLike: true,
      paired: true,
      bluetoothCommand: { id: queued.id, kind: "pair", address: mac, state: "succeeded" },
    });
    const bystanderRow = (await discoveredRows(app)).find(
      (r) => r.agentId === bystander.agentId && r.localKey === mac,
    );
    expect(bystanderRow).not.toHaveProperty("bluetoothCommand");
    expect(bystanderRow).not.toHaveProperty("paired");
    expect(bystanderRow).not.toHaveProperty("printerLike");
  });

  it("can send Forget again after a late success when the agent recently reported the pairing", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app);
    const mac = randomMac();
    const at = holdClocks();
    at(0);
    const report = { pairedBluetooth: [{ localKey: mac }] };
    await pull(app, token, report);
    const removed = await deleteBluetooth(app, await registerBluetooth(app, mac));
    const { command } = removed.bluetoothUnpair.commands[0]!;
    at(119_000);
    await pull(app, token, report);
    at(121_000);
    await pull(app, token, { bluetoothOutcomes: [{ id: command.id, ok: true }] });
    const again = await deleteBluetooth(app, await registerBluetooth(app, mac));
    expect(again.bluetoothUnpair.commands).toHaveLength(1);
  });

  it("sends a Forget without a PIN, and keeps a failed outcome's error bounded to 500 characters", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app);
    const mac = randomMac();
    await pull(app, token, { pairedBluetooth: [{ localKey: mac, name: "Pocket" }] });

    const removed = await deleteBluetooth(app, await registerBluetooth(app, mac));
    const { command: queued } = removed.bluetoothUnpair.commands[0]!;
    expect((await pull(app, token)).bluetoothCommands).toEqual([
      { id: queued.id, kind: "forget", address: mac },
    ]);

    const reason = `Failed to remove device: ${"x".repeat(600)}`;
    await pull(app, token, {
      pairedBluetooth: [{ localKey: mac, name: "Pocket" }],
      bluetoothOutcomes: [{ id: queued.id, ok: false, error: reason }],
    });
    const row = (await discoveredRows(app)).find((r) => r.localKey === mac);
    expect(row).toMatchObject({
      agentId,
      transport: "bluetooth",
      name: "Pocket",
      paired: true,
      bluetoothCommand: {
        id: queued.id,
        kind: "forget",
        address: mac,
        state: "failed",
        error: reason.slice(0, 500),
      },
    });
  });

  it("keeps a failed outcome's known reason code and drops one it does not know", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app);
    const known = randomMac();
    const unknown = randomMac();
    const paired = [
      { localKey: known, name: "Pocket" },
      { localKey: unknown, name: "Kitchen" },
    ];
    await pull(app, token, { pairedBluetooth: paired });
    const ids: string[] = [];
    for (const address of [known, unknown]) {
      const removed = await deleteBluetooth(app, await registerBluetooth(app, address));
      const id = removed.bluetoothUnpair.commands[0]!.command.id;
      ids.push(id);
      await pull(app, token, {
        pairedBluetooth: paired,
        bluetoothOutcomes: [
          address === known
            ? {
                id,
                ok: false,
                error: "No default controller available",
                reason: "bluetooth_unavailable",
              }
            : { id, ok: false, error: "printer melted", reason: "printer_melted" },
        ],
      });
    }
    const rows = await discoveredRows(app);
    expect(rows.find((r) => r.localKey === known)?.bluetoothCommand).toEqual({
      id: ids[0],
      kind: "forget",
      address: known,
      state: "failed",
      error: "No default controller available",
      reason: "bluetooth_unavailable",
    });
    expect(rows.find((r) => r.localKey === unknown)?.bluetoothCommand).toEqual({
      id: ids[1],
      kind: "forget",
      address: unknown,
      state: "failed",
      error: "printer melted",
    });
  });

  it("ignores malformed outcomes and paired reports", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app);
    const mac = randomMac();
    await pull(app, token, { scanned: [scannedMac(mac)] });
    const res = await command(app, agentId, "pair", { address: mac, pin: PIN });
    const { command: queued } = (await res.json()) as { command: { id: string } };

    const bad = randomMac();
    const reply = await pull(app, token, {
      pairedBluetooth: [null, "x", { localKey: "not-a-mac" }, { localKey: 7 }, { name: bad }],
      bluetoothOutcomes: [
        null,
        { id: queued.id },
        { id: queued.id, ok: "yes" },
        { id: queued.id, ok: true, error: 5 },
        { id: 7, ok: true },
      ],
    });
    expect(reply.bluetoothCommands).toEqual([
      { id: queued.id, kind: "pair", address: mac, pin: PIN },
    ]);
    const rows = await discoveredRows(app);
    expect(rows.filter((r) => r.agentId === agentId && r.paired === true)).toEqual([]);
    expect(rows.filter((r) => r.agentId === agentId).map((r) => r.localKey)).toEqual([mac]);

    // A non-array field is no report at all, and the pull still succeeds.
    const odd = await pull(app, token, { pairedBluetooth: {}, bluetoothOutcomes: "done" });
    expect(odd.bluetoothCommands).toHaveLength(1);
  });

  it("takes at most eight outcomes from one pull", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app);
    const mac = randomMac();
    await pull(app, token, { scanned: [scannedMac(mac)] });
    const res = await command(app, agentId, "pair", { address: mac, pin: PIN });
    const { command: queued } = (await res.json()) as { command: { id: string } };

    const filler = Array.from({ length: 8 }, () => ({ id: randomUUID(), ok: true }));
    const late = await pull(app, token, {
      bluetoothOutcomes: [...filler, { id: queued.id, ok: true }],
    });
    expect(late.bluetoothCommands).toHaveLength(1);
    const settled = await pull(app, token, { bluetoothOutcomes: [{ id: queued.id, ok: true }] });
    expect(settled.bluetoothCommands).toBeUndefined();
  });

  it("expires a command two minutes after it was queued and a result a minute after it arrived", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app);
    const first = randomMac();
    const second = randomMac();
    const at = holdClocks();
    at(0);
    await pull(app, token, { scanned: [scannedMac(first), scannedMac(second)] });
    const res = await command(app, agentId, "pair", { address: second, pin: PIN });
    const { command: queued } = (await res.json()) as { command: { id: string } };
    await pull(app, token, { bluetoothOutcomes: [{ id: queued.id, ok: true }] });
    await command(app, agentId, "pair", { address: first, pin: PIN });

    at(59_999);
    await pull(app, token, { scanned: [scannedMac(first), scannedMac(second)] });
    let rows = await discoveredRows(app);
    expect(rows.find((r) => r.localKey === second)).toMatchObject({
      bluetoothCommand: { state: "succeeded" },
    });

    at(60_000);
    await pull(app, token, { scanned: [scannedMac(first), scannedMac(second)] });
    rows = await discoveredRows(app);
    expect(rows.find((r) => r.localKey === second)).not.toHaveProperty("bluetoothCommand");
    expect(rows.find((r) => r.localKey === first)).toMatchObject({
      bluetoothCommand: { state: "pending" },
    });

    at(120_000);
    const reply = await pull(app, token, { scanned: [scannedMac(first), scannedMac(second)] });
    expect(reply.bluetoothCommands).toBeUndefined();
    rows = await discoveredRows(app);
    expect(rows.find((r) => r.localKey === first)).not.toHaveProperty("bluetoothCommand");
  });

  it("answers agent.not_found when Pair names an unknown agent", async () => {
    const app = mountApp();
    const unknown = randomUUID();
    const res = await command(app, unknown, "pair", { address: randomMac(), pin: PIN });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: { code: "agent.not_found", params: { id: unknown } },
    });
  });

  it("withholds a failed Pair's whole error when the agent's outcome carries the PIN", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app);
    const plain = randomMac();
    const straddled = randomMac();
    const scanned = [scannedMac(plain), scannedMac(straddled)];
    await pull(app, token, { scanned });
    for (const mac of [plain, straddled]) {
      const res = await command(app, agentId, "pair", { address: mac, pin: PIN });
      expect(res.status).toBe(202);
      const id = ((await res.json()) as { command: { id: string } }).command.id;
      await pull(app, token, {
        scanned,
        bluetoothOutcomes: [
          {
            id,
            ok: false,
            error: mac === plain ? `Pair failed for PIN ${PIN}` : `${"x".repeat(497)}${PIN}`,
          },
        ],
      });
    }
    const listed = await send(app, "GET", "/management-api/discovered-printers", {
      cookie: managerCookie,
    });
    const listing = await listed.text();
    expect(listing).not.toContain(PIN.slice(0, 3));
    const rows = (JSON.parse(listing) as Record<string, unknown>[]).filter(
      (r) => r.agentId === agentId,
    );
    for (const mac of [plain, straddled]) {
      expect(rows.find((r) => r.localKey === mac)).toMatchObject({
        bluetoothCommand: { state: "failed", error: PIN_WITHHELD },
      });
    }
  });

  it("tells the dashboard how long a pending command has left, in the 202 and on its row", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app);
    const mac = randomMac();
    const at = holdClocks();
    at(0);
    await pull(app, token, { scanned: [scannedMac(mac)] });
    const res = await command(app, agentId, "pair", { address: mac, pin: PIN });
    const { command: queued } = (await res.json()) as { command: Record<string, unknown> };
    expect(queued).toMatchObject({ state: "pending", expiresInMs: 120_000 });

    at(10_000);
    await pull(app, token, { scanned: [scannedMac(mac)] });
    expect((await discoveredRows(app)).find((r) => r.localKey === mac)).toMatchObject({
      bluetoothCommand: { id: queued.id, state: "pending", expiresInMs: 110_000 },
    });

    await pull(app, token, {
      scanned: [scannedMac(mac)],
      bluetoothOutcomes: [{ id: queued.id, ok: true }],
    });
    const row = (await discoveredRows(app)).find((r) => r.localKey === mac);
    expect(row).toMatchObject({ bluetoothCommand: { state: "succeeded" } });
    expect(row).not.toHaveProperty("bluetoothCommand.expiresInMs");
  });

  it("reads a lower-case visible Bluetooth address as upper case: one row with its pairing, and it claims", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app);
    const mac = randomMac();
    const created = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: { name: "Pocket printer", transport: "bluetooth", localKey: mac },
    });
    const { id: printerId } = (await created.json()) as { id: string };
    const jobId = await enqueue(printerId, esc(WIDE).line("Table 7").cut().bytes());

    const reply = await pull(app, token, {
      visible: [{ transport: "bluetooth", localKey: mac.toLowerCase() }],
      pairedBluetooth: [{ localKey: mac }],
    });
    expect(reply.jobs.filter((job) => job.printerId === printerId).map((job) => job.id)).toEqual([
      jobId,
    ]);
    const rows = (await discoveredRows(app)).filter(
      (r) => r.agentId === agentId && r.transport === "bluetooth",
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ localKey: mac, paired: true });
  });

  it("never returns or logs the PIN outside the pending command in the named agent's pull", async () => {
    const lines: string[] = [];
    const log: Logger = (...args) => {
      lines.push(JSON.stringify(args));
    };
    const app = mountApp({ log });
    const { agentId, token } = await joinAndAccept(app);
    const mac = randomMac();
    await pull(app, token, { scanned: [scannedMac(mac)] });

    const res = await command(app, agentId, "pair", { address: mac, pin: PIN });
    expect(res.status).toBe(202);
    const accepted = await res.text();
    expect(accepted).not.toContain(PIN);
    expect(JSON.parse(accepted)).not.toHaveProperty("command.pin");

    const refused = await command(app, agentId, "pair", { address: mac, pin: `${PIN} ` });
    expect(refused.status).toBe(400);
    expect(await refused.text()).not.toContain(PIN);

    const listed = await send(app, "GET", "/management-api/discovered-printers", {
      cookie: managerCookie,
    });
    const listing = await listed.text();
    expect(listing).toContain(mac);
    expect(listing).not.toContain(PIN);
    expect(listing).not.toContain('"pin"');

    const pulled = await send(app, "POST", "/print-api/agent/jobs", { bearer: token, body: {} });
    expect(await pulled.text()).toContain(PIN);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join("\n")).not.toContain(PIN);
  });

  it("lists a paired device no scan reported, matched to its registered printer, and never claims its jobs", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app);
    const mac = randomMac();
    const created = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: { name: "Pocket printer", transport: "bluetooth", localKey: mac },
    });
    expect(created.status).toBe(201);
    const { id: printerId } = (await created.json()) as { id: string };
    const jobId = await enqueue(printerId, esc(WIDE).line("Table 5").cut().bytes());

    const reply = await pull(app, token, {
      visible: [],
      scanned: [],
      pairedBluetooth: [{ localKey: mac.toLowerCase(), name: "Pocket" }],
    });
    expect(reply.jobs.filter((job) => job.printerId === printerId)).toEqual([]);
    expect((await jobRow(jobId)).status).toBe("queued");

    const rows = (await discoveredRows(app)).filter((r) => r.agentId === agentId);
    expect(rows.map((r) => ({ ...r, lastSeenAt: undefined }))).toEqual([
      {
        agentId,
        agentName: "Line kitchen agent",
        transport: "bluetooth",
        localKey: mac,
        name: "Pocket",
        paired: true,
        seenNow: false,
        alreadyRegistered: true,
        printerId,
      },
    ]);
    expect(Date.parse(rows[0]!.lastSeenAt as string)).toBeGreaterThan(0);
  });

  it("keeps a scan's description when a later pairing report arrives, and drops the row once both are stale", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app);
    const mac = randomMac();
    const start = Math.floor(performance.now());
    vi.spyOn(performance, "now").mockReturnValue(start);
    await pull(app, token, {
      scanned: [scannedMac(mac, { name: "Scanned printer", printerLike: true, make: "Epson" })],
    });
    vi.spyOn(performance, "now").mockReturnValue(start + 10_000);
    await pull(app, token, { pairedBluetooth: [{ localKey: mac, name: "Other name" }] });

    vi.spyOn(performance, "now").mockReturnValue(start + 20_000);
    expect((await discoveredRows(app)).find((r) => r.localKey === mac)).toMatchObject({
      name: "Scanned printer",
      make: "Epson",
      printerLike: true,
      paired: true,
    });
    vi.spyOn(performance, "now").mockReturnValue(start + 25_001);
    expect((await discoveredRows(app)).filter((r) => r.localKey === mac)).toEqual([]);
  });

  it("keeps a scanned printer marked as a printer while later pulls report it only as paired and visible", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app);
    const mac = randomMac();
    const visible = [{ transport: "bluetooth", localKey: mac, model: "BlueTooth Printer" }];
    const pairedBluetooth = [{ localKey: mac, name: "BlueTooth Printer" }];
    const start = Math.floor(performance.now());
    vi.spyOn(performance, "now").mockReturnValue(start);
    await pull(app, token, {
      visible,
      scanned: [scannedMac(mac, { name: "BlueTooth Printer", printerLike: true })],
      pairedBluetooth,
    });
    const expected = { printerLike: true, paired: true, name: "BlueTooth Printer" };
    expect((await discoveredRows(app)).find((r) => r.localKey === mac)).toMatchObject(expected);
    for (const at of [2_000, 30_000, 60_000]) {
      vi.spyOn(performance, "now").mockReturnValue(start + at);
      await pull(app, token, { visible, pairedBluetooth });
      expect((await discoveredRows(app)).find((r) => r.localKey === mac)).toMatchObject(expected);
    }
  });

  it("takes a later scan's answer over an earlier printer mark", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app);
    const mac = randomMac();
    await pull(app, token, { scanned: [scannedMac(mac, { printerLike: true })] });
    await pull(app, token, { scanned: [scannedMac(mac)] });
    const row = (await discoveredRows(app)).find((r) => r.localKey === mac);
    expect(row).toBeDefined();
    expect(row).not.toHaveProperty("printerLike");
  });

  it("lists a paired device on a fresh server before any scan has marked it", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app);
    const mac = randomMac();
    await pull(app, token, {
      visible: [{ transport: "bluetooth", localKey: mac, model: "BlueTooth Printer" }],
      pairedBluetooth: [{ localKey: mac, name: "BlueTooth Printer" }],
    });
    const row = (await discoveredRows(app)).find((r) => r.localKey === mac);
    expect(row).toMatchObject({ paired: true });
    expect(row).not.toHaveProperty("printerLike");
  });

  it("carries the agent's answer on whether a paired device is a printer, before any scan", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app);
    const printer = randomMac();
    const headset = randomMac();
    const untold = randomMac();
    const visible = [printer, headset, untold].map((mac) => ({
      transport: "bluetooth",
      localKey: mac,
    }));
    const pairedBluetooth = [
      { localKey: printer, name: "BlueTooth Printer", printerLike: true },
      { localKey: headset, name: "Buds", printerLike: false },
      { localKey: untold, name: "Thing" },
    ];
    for (let i = 0; i < 2; i++) await pull(app, token, { visible, pairedBluetooth });
    const rows = await discoveredRows(app);
    expect(rows.find((r) => r.localKey === printer)).toMatchObject({
      paired: true,
      printerLike: true,
    });
    expect(rows.find((r) => r.localKey === headset)).toMatchObject({
      paired: true,
      printerLike: false,
    });
    const row = rows.find((r) => r.localKey === untold);
    expect(row).toMatchObject({ paired: true });
    expect(row).not.toHaveProperty("printerLike");
  });

  it("keeps a scan's printer mark over a paired report that cannot tell", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app);
    const mac = randomMac();
    await pull(app, token, {
      scanned: [scannedMac(mac, { printerLike: true })],
      pairedBluetooth: [{ localKey: mac }],
    });
    await pull(app, token, { pairedBluetooth: [{ localKey: mac, printerLike: "yes" }] });
    expect((await discoveredRows(app)).find((r) => r.localKey === mac)).toMatchObject({
      paired: true,
      printerLike: true,
    });
  });

  it("marks paired only while the pairing report is fresh", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app);
    const mac = randomMac();
    const start = Math.floor(performance.now());
    vi.spyOn(performance, "now").mockReturnValue(start);
    await pull(app, token, { pairedBluetooth: [{ localKey: mac }] });
    vi.spyOn(performance, "now").mockReturnValue(start + 10_000);
    await pull(app, token, { scanned: [scannedMac(mac)] });

    vi.spyOn(performance, "now").mockReturnValue(start + 15_001);
    const row = (await discoveredRows(app)).find((r) => r.localKey === mac);
    expect(row).toBeDefined();
    expect(row).not.toHaveProperty("paired");
  });

  it("drops the paired report's printer answer once that report is no longer fresh", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app);
    const mac = randomMac();
    const start = Math.floor(performance.now());
    vi.spyOn(performance, "now").mockReturnValue(start);
    await pull(app, token, { pairedBluetooth: [{ localKey: mac, printerLike: true }] });
    vi.spyOn(performance, "now").mockReturnValue(start + 10_000);
    await pull(app, token, { scanned: [scannedMac(mac)] });

    vi.spyOn(performance, "now").mockReturnValue(start + 15_001);
    const row = (await discoveredRows(app)).find((r) => r.localKey === mac);
    expect(row).toBeDefined();
    expect(row).not.toHaveProperty("paired");
    expect(row).not.toHaveProperty("printerLike");
  });

  it("keeps printerLike only when the agent sent exactly true", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app);
    const like = randomMac();
    const unlike = randomMac();
    const host = "10.9.252.1";
    await pull(app, token, {
      scanned: [
        scannedMac(like, { printerLike: true }),
        scannedMac(unlike, { printerLike: "yes" }),
        { transport: "network_tcp", host, port: 9100, printerLike: true },
      ],
    });
    const rows = await discoveredRows(app);
    expect(rows.find((r) => r.localKey === like)).toMatchObject({ printerLike: true });
    expect(rows.find((r) => r.localKey === unlike)).not.toHaveProperty("printerLike");
    // The mark describes Bluetooth devices only.
    expect(rows.find((r) => r.host === host)).not.toHaveProperty("printerLike");
  });
  describe("deleting a Bluetooth printer", () => {
    async function deletedAt(printerId: string): Promise<string | null> {
      const { rows } = await suite.db.execute<{ deleted_at: string | null }>(
        sql`select deleted_at from printers where id = ${printerId}`,
      );
      return rows[0]!.deleted_at;
    }

    it("deletes immediately, unpairs on every reporting box and restores the same id after pairing again", async () => {
      const app = mountApp();
      const first = await joinAndAccept(app, "Bar box");
      const second = await joinAndAccept(app, "Kitchen box");
      const mac = randomMac();
      const id = await registerBluetooth(app, mac);
      for (const { token } of [first, second])
        await pull(app, token, { pairedBluetooth: [{ localKey: mac }] });

      const removed = await send(app, "DELETE", `/management-api/printers/${id}`, {
        cookie: managerCookie,
      });
      expect(removed.status).toBe(200);
      expect(await deletedAt(id)).toEqual(expect.any(String));
      expect(await removed.json()).toMatchObject({
        bluetoothUnpair: {
          commands: [
            {
              agentId: first.agentId,
              agentName: "Bar box",
              command: { kind: "forget", address: mac },
            },
            {
              agentId: second.agentId,
              agentName: "Kitchen box",
              command: { kind: "forget", address: mac },
            },
          ],
          warnings: [],
        },
      });

      const add = () =>
        send(app, "POST", "/management-api/printers", {
          cookie: managerCookie,
          body: { name: "New name", transport: "bluetooth", localKey: mac },
        });
      const busy = await add();
      expect(await busy.json()).toMatchObject({
        error: { code: "printer.bluetooth_command_busy" },
      });

      for (const { token } of [first, second]) {
        const reply = await pull(app, token);
        expect(reply.bluetoothCommands).toMatchObject([{ kind: "forget", address: mac }]);
        await pull(app, token, {
          visible: [scannedMac(mac)],
          bluetoothOutcomes: [{ id: reply.bluetoothCommands![0]!.id, ok: true }],
        });
      }
      expect(
        (await discoveredRows(app)).filter((row) => row.localKey === mac && row.paired),
      ).toEqual([]);
      await pull(app, first.token, { pairedBluetooth: [{ localKey: mac }] });
      const restored = await add();
      expect(restored.status).toBe(201);
      expect(await restored.json()).toMatchObject({ id });
    });

    it("names a box that cannot accept the unpair and still sends it to the other box", async () => {
      const app = mountApp();
      const busy = await joinAndAccept(app, "Busy box");
      const ready = await joinAndAccept(app, "Ready box");
      const mac = randomMac();
      const other = randomMac();
      const printer = await registerBluetooth(app, mac);
      await pull(app, busy.token, {
        pairedBluetooth: [{ localKey: mac }],
        scanned: [scannedMac(other)],
      });
      await pull(app, ready.token, { pairedBluetooth: [{ localKey: mac }] });
      expect((await command(app, busy.agentId, "pair", { address: other, pin: PIN })).status).toBe(
        202,
      );

      const result = await deleteBluetooth(app, printer);
      expect(await deletedAt(printer)).toEqual(expect.any(String));
      expect(result.bluetoothUnpair).toMatchObject({
        commands: [{ agentId: ready.agentId, command: { kind: "forget", address: mac } }],
        warnings: [{ agentName: "Busy box" }],
      });
      expect((await pull(app, busy.token)).bluetoothCommands).toMatchObject([
        { kind: "pair", address: other },
      ]);
    });

    it.each([
      ["stale", null],
      ["revoked", "Bar box"],
    ] as const)("still deletes when the paired box is %s", async (state, agentName) => {
      const app = mountApp();
      const agent = await joinAndAccept(app, "Bar box");
      const mac = randomMac();
      const id = await registerBluetooth(app, mac);
      const at = holdClocks();
      at(0);
      await pull(app, agent.token, { pairedBluetooth: [{ localKey: mac }] });
      if (state === "stale") {
        at(15_001);
      } else {
        const revoked = await send(
          app,
          "POST",
          `/management-api/print-agents/${agent.agentId}/revoke`,
          {
            cookie: managerCookie,
          },
        );
        expect(revoked.status).toBe(204);
      }

      const result = await deleteBluetooth(app, id);
      expect(await deletedAt(id)).toEqual(expect.any(String));
      expect(result.bluetoothUnpair).toEqual({ commands: [], warnings: [{ agentName }] });
      if (state === "stale")
        expect((await pull(app, agent.token)).bluetoothCommands).toBeUndefined();
    });
  });
});

describe("a deleted printer in discovery", () => {
  interface Discovered {
    agentId: string;
    transport: string;
    localKey?: string;
    host?: string;
    port?: number;
    alreadyRegistered: boolean;
    printerId: string | null;
  }

  async function discovered(app: Hono): Promise<Discovered[]> {
    const res = await send(app, "GET", "/management-api/discovered-printers", {
      cookie: managerCookie,
    });
    expect(res.status).toBe(200);
    return (await res.json()) as Discovered[];
  }

  async function create(app: Hono, body: Record<string, unknown>): Promise<string> {
    const res = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body,
    });
    expect(res.status).toBe(201);
    return ((await res.json()) as { id: string }).id;
  }

  async function disable(_app: Hono, id: string): Promise<void> {
    await suite.db.update(printers).set({ active: false }).where(eq(printers.id, id));
  }

  async function remove(app: Hono, id: string): Promise<void> {
    const res = await send(app, "DELETE", `/management-api/printers/${id}`, {
      cookie: managerCookie,
    });
    expect(res.status).toBe(200);
  }

  async function printerRow(id: string): Promise<Record<string, unknown>> {
    const { rows } = await suite.db.execute<Record<string, unknown>>(
      sql`select * from printers where id = ${id}`,
    );
    return rows[0]!;
  }

  function uniqueHost(): string {
    const [a, b] = randomUUID().split("-")[0]!.match(/../g)!;
    return `10.77.${parseInt(a!, 16) % 250}.${parseInt(b!, 16) % 250}`;
  }

  function randomMac(): string {
    return Array.from(randomBytes(6), (b) => b.toString(16).padStart(2, "0").toUpperCase()).join(
      ":",
    );
  }

  // Each case: what the agent reports, the create body for the registration, and how to find the
  // discovered row. The Bluetooth address is registered lower-cased, as a manager may type it, and
  // the network printers once with 9100 named and once with no port at all.
  const shapes: {
    label: string;
    make: () => {
      inventory: { visible: unknown[]; scanned: unknown[] };
      body: (name: string) => Record<string, unknown>;
      find: (row: Discovered) => boolean;
      /** Stores the port as NULL, which the create route never writes (the column defaults to 9100). */
      nullPort?: true;
    };
  }[] = [
    {
      label: "a USB serial",
      make: () => {
        const serial = `SN-DEL-${randomUUID()}`;
        return {
          inventory: { visible: [{ transport: "usb", localKey: serial }], scanned: [] },
          body: (name) => ({ name, transport: "usb", localKey: serial }),
          find: (row) => row.localKey === serial,
        };
      },
    },
    {
      label: "a Bluetooth address registered lower-cased",
      make: () => {
        const mac = randomMac();
        return {
          inventory: { visible: [{ transport: "bluetooth", localKey: mac }], scanned: [] },
          body: (name) => ({ name, transport: "bluetooth", localKey: mac.toLowerCase() }),
          find: (row) => row.localKey === mac,
        };
      },
    },
    {
      label: "a network host on an explicit 9100",
      make: () => {
        const host = uniqueHost();
        return {
          inventory: { visible: [], scanned: [{ transport: "network_tcp", host, port: 9100 }] },
          body: (name) => ({ name, transport: "network_tcp", host, port: 9100 }),
          find: (row) => row.host === host && row.port === 9100,
        };
      },
    },
    {
      label: "a network host whose stored port is NULL, matched on the default 9100",
      make: () => {
        const host = uniqueHost();
        return {
          inventory: { visible: [], scanned: [{ transport: "network_tcp", host, port: 9100 }] },
          body: (name) => ({ name, transport: "network_tcp", host }),
          find: (row) => row.host === host && row.port === 9100,
          nullPort: true,
        };
      },
    },
  ];

  for (const shape of shapes) {
    it(`${shape.label}: Add recognises a deleted printer and restores its saved identity`, async () => {
      const app = mountApp();
      const { token } = await joinAndAccept(app, "Discovery agent");
      const { inventory, body, find, nullPort } = shape.make();
      const register = async (name: string) => {
        const id = await create(app, body(name));
        if (nullPort)
          await suite.db.update(printers).set({ port: null }).where(eq(printers.id, id));
        return id;
      };
      const original = await register("Old kitchen");
      await pull(app, token, inventory);

      await disable(app, original);
      expect((await discovered(app)).find(find)).toMatchObject({
        alreadyRegistered: true,
        printerId: original,
      });

      await remove(app, original);
      expect((await discovered(app)).find(find)).toMatchObject({
        alreadyRegistered: false,
        printerId: null,
        retainedName: "Old kitchen",
      });

      const replacement = await register("New kitchen");
      expect(replacement).toBe(original);
      if (nullPort) expect((await printerRow(replacement)).port).toBeNull();
      expect((await discovered(app)).find(find)).toMatchObject({
        alreadyRegistered: true,
        printerId: replacement,
      });
      expect(await printerRow(original)).toMatchObject({ name: "Old kitchen" });
      expect((await printerRow(original)).deleted_at).toBeNull();
    });
  }

  it("a deleted printer on one port leaves the live printer on another port of the same host matched", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app, "Discovery agent");
    const host = uniqueHost();
    const deleted = await create(app, { name: "Old", transport: "network_tcp", host, port: 9100 });
    const live = await create(app, { name: "Live", transport: "network_tcp", host, port: 9101 });
    await pull(app, token, {
      visible: [],
      scanned: [
        { transport: "network_tcp", host, port: 9100 },
        { transport: "network_tcp", host, port: 9101 },
      ],
    });
    await remove(app, deleted);

    const rows = await discovered(app);
    expect(rows.find((r) => r.host === host && r.port === 9100)).toMatchObject({
      alreadyRegistered: false,
      printerId: null,
    });
    expect(rows.find((r) => r.host === host && r.port === 9101)).toMatchObject({
      alreadyRegistered: true,
      printerId: live,
    });
  });

  it("two live printers still cannot share a device key after a replacement, while network duplicates stay allowed", async () => {
    const app = mountApp();
    const serial = `SN-DEL-${randomUUID()}`;
    await remove(app, await create(app, { name: "Old", transport: "usb", localKey: serial }));
    await create(app, { name: "New", transport: "usb", localKey: serial });
    const third = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: { name: "Third", transport: "usb", localKey: serial },
    });
    expect(third.status).toBe(409);
    expect(((await third.json()) as { error: { code: string } }).error.code).toBe(
      "printer.already_registered",
    );

    const host = uniqueHost();
    const first = await create(app, { name: "A", transport: "network_tcp", host, port: 9100 });
    const second = await create(app, { name: "B", transport: "network_tcp", host, port: 9100 });
    expect(second).not.toBe(first);
  });

  it("Add does not replay ended jobs after a late result, pull or unpairing", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app, "Stale agent");
    const mac = randomMac();
    const original = await create(app, {
      name: "Old kitchen",
      transport: "bluetooth",
      localKey: mac,
    });
    const claimed = await enqueue(original, esc(WIDE).line("claimed").cut().bytes());
    const visible = {
      visible: [{ transport: "bluetooth", localKey: mac }],
      pairedBluetooth: [{ localKey: mac }],
      scanned: [],
    };
    const first = await pull(app, token, visible);
    expect(first.jobs.map((job) => job.id)).toEqual([claimed]);
    const waiting = await enqueue(original, esc(WIDE).line("waiting").cut().bytes());

    const at = holdClocks();
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    at(0);
    const removal = await deleteBluetooth(app, original);
    const { command } = removal.bluetoothUnpair.commands[0]!;
    expect((await pull(app, token)).bluetoothCommands).toMatchObject([{ id: command.id }]);
    at(120_001);
    const replacement = await create(app, {
      name: "New kitchen",
      transport: "bluetooth",
      localKey: mac,
    });
    expect(replacement).toBe(original);
    const endedJobs = [await jobRow(claimed), await jobRow(waiting)];

    const late = await send(app, "POST", `/print-api/agent/jobs/${claimed}/result`, {
      bearer: token,
      body: { status: "done" },
    });
    expect(late.status).toBe(204);
    const stale = await pull(app, token, visible);
    expect(stale.jobs).toEqual([]);

    await pull(app, token, { bluetoothOutcomes: [{ id: command.id, ok: true }] });

    expect([await jobRow(claimed), await jobRow(waiting)]).toEqual(endedJobs);
    const { rows } = await suite.db.execute<{ id: string; printer_id: string }>(
      sql`select id, printer_id from print_jobs
        where id in (${claimed}, ${waiting}) order by id`,
    );
    expect(rows.every((row) => row.printer_id === original)).toBe(true);
    expect(Number((await printerRow(replacement)).active)).toBe(1);
  });
});

describe("a deleted printer's job history", () => {
  interface JobRow {
    id: string;
    printerId: string;
    printerName: string;
    status: string;
    canResend: boolean;
  }

  async function finish(jobId: string, status: "done" | "failed"): Promise<void> {
    await suite.db
      .update(printJobs)
      .set(
        status === "done"
          ? { status, deliveredAt: new Date().toISOString() }
          : { status, attempts: MAX_DELIVERY_ATTEMPTS, lastError: "offline" },
      )
      .where(eq(printJobs.id, jobId));
  }

  it("names the old printer on its jobs, previews them as drawn, and offers no resend to it", async () => {
    const app = mountApp();
    const serial = `SN-HIST-${randomUUID()}`;
    const created = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: {
        name: "Old kitchen",
        transport: "usb",
        localKey: serial,
        paperWidth: "58mm",
        resolution: "203dpi",
      },
    });
    const { id: original } = (await created.json()) as { id: string };
    const narrow = esc({ paperWidth: "58mm", resolution: "203dpi" }).init().line("Table 7").bytes();
    const printed = await enqueue(original, narrow);
    const exhausted = await enqueue(original, esc(WIDE).line("lost").bytes());
    await finish(printed, "done");
    await finish(exhausted, "failed");
    const off = await createUsbPrinter(app, `SN-HIST-${randomUUID()}`, "Off printer");
    const offJob = await enqueue(off, esc(WIDE).line("off").bytes());
    await finish(offJob, "done");
    await suite.db.update(printers).set({ active: false }).where(eq(printers.id, off));

    const deleted = await send(app, "DELETE", `/management-api/printers/${original}`, {
      cookie: managerCookie,
    });
    expect(deleted.status).toBe(200);

    const res = await send(app, "GET", "/management-api/print-jobs", { cookie: managerCookie });
    expect(res.status).toBe(200);
    const rows = (await res.json()).jobs as JobRow[];
    const byId = new Map(rows.map((row) => [row.id, row]));
    expect(byId.get(printed)).toMatchObject({
      printerId: original,
      printerName: "Old kitchen",
      status: "done",
      canResend: false,
    });
    expect(byId.get(exhausted)).toMatchObject({
      printerId: original,
      printerName: "Old kitchen",
      status: "failed",
      canResend: false,
    });
    expect(byId.get(offJob)).toMatchObject({ printerName: "Off printer", canResend: true });
    expect(Object.keys(byId.get(printed)!).sort()).toEqual(
      [
        "attempts",
        "canResend",
        "createdAt",
        "deliveredAt",
        "id",
        "lastError",
        "printerId",
        "printerName",
        "reprintPrinterIds",
        "reprintRule",
        "status",
        "stuck",
      ].sort(),
    );

    const preview = await send(app, "GET", `/management-api/print-jobs/${printed}/preview`, {
      cookie: managerCookie,
    });
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({ widthDots: 384, text: "Table 7\n" });

    const jobsBefore = await suite.db.select({ id: printJobs.id }).from(printJobs);
    const resend = await send(app, "POST", `/management-api/print-jobs/${printed}/resend`, {
      cookie: managerCookie,
    });
    expect(resend.status).toBe(404);
    expect(((await resend.json()) as { error: { code: string } }).error.code).toBe(
      "printer.not_found",
    );
    expect(await suite.db.select({ id: printJobs.id }).from(printJobs)).toHaveLength(
      jobsBefore.length,
    );
    const restored = await createUsbPrinter(app, serial, "Scanned name");
    expect(restored).toBe(original);
    const [saved] = await suite.db.select().from(printers).where(eq(printers.id, restored));
    expect(saved).toMatchObject({ name: "Old kitchen", paperWidth: "58mm", resolution: "203dpi" });
    expect(await suite.db.select({ id: printJobs.id }).from(printJobs)).toHaveLength(
      jobsBefore.length,
    );
  });
});

describe("a deleted printer's alerts", () => {
  it("raises no waiting-jobs or station-down alert for the jobs its deletion ended, while a live printer's still do", async () => {
    const app = mountApp();
    const station = await withTransaction(suite.db, (tx) =>
      createStation(tx, { name: `Grill ${randomUUID()}` }),
    );
    const deleted = await createNetworkPrinter(app, "10.78.0.1", 9100, "Old kitchen");
    const live = await createNetworkPrinter(app, "10.78.0.2", 9100, "Live kitchen");
    await attachStationPrinterForTest(suite.db, station.id, deleted);
    await attachStationPrinterForTest(suite.db, station.id, live);
    const oldJob = await enqueue(deleted, esc(WIDE).line("Table 1").cut().bytes());
    await enqueue(live, esc(WIDE).line("Table 2").cut().bytes());
    const kept = () =>
      suite.db
        .select({ id: printJobs.id, printerId: printJobs.printerId, payload: printJobs.payload })
        .from(printJobs)
        .where(eq(printJobs.id, oldJob));
    const keptBefore = await kept();
    expect(keptBefore).toHaveLength(1);
    const later = new Date(Date.now() + JOBS_WAITING_MS + 60_000);
    const read = () =>
      withTransaction(suite.db, async (tx) => ({
        waiting: (await printingAlertSource("serving-box").read({ tx, now: later }))
          .map((alert) => alert.key)
          .filter((key) => key.endsWith(deleted) || key.endsWith(live))
          .sort(),
        down: (await stationPrintersDown(tx, later, [station.id]))
          .map((row) => row.printerName)
          .sort(),
      }));
    expect(await read()).toEqual({
      waiting: [`printer.jobs_waiting:${deleted}`, `printer.jobs_waiting:${live}`].sort(),
      down: ["Live kitchen", "Old kitchen"],
    });

    const res = await send(app, "DELETE", `/management-api/printers/${deleted}`, {
      cookie: managerCookie,
    });
    expect(res.status).toBe(200);

    expect(await read()).toEqual({
      waiting: [`printer.jobs_waiting:${live}`],
      down: ["Live kitchen"],
    });
    // The job the alert was about stays in history, on the old printer, with its bytes.
    expect(await kept()).toEqual(keptBefore);
  });
});

describe("office printers in discovery and the receipt-printer create route", () => {
  const PRINTABLE = {
    port: 631,
    resourcePath: "/ipp/print",
    printable: true,
    documentFormat: "application/pdf",
    media: "iso_a4_210x297mm",
    resolutionDpi: 300,
    supportedFormats: ["application/pdf", "image/urf"],
  } as const;
  const UNANSWERED = {
    port: 631,
    resourcePath: "/ipp/print",
    printable: false,
    reason: "invalid_reply",
    supportedFormats: [],
  } as const;

  async function discoveredRows(app: Hono): Promise<Record<string, unknown>[]> {
    const res = await send(app, "GET", "/management-api/discovered-printers", {
      cookie: managerCookie,
    });
    expect(res.status).toBe(200);
    return (await res.json()) as Record<string, unknown>[];
  }

  async function printerRows(host: string): Promise<{ id: string }[]> {
    return suite.db.select({ id: printers.id }).from(printers).where(eq(printers.host, host));
  }

  const queueEntry = (
    host: string,
    path: string,
    office: unknown = { ...PRINTABLE, resourcePath: path },
  ) => ({
    transport: "network_tcp",
    host,
    port: 631,
    ippOnly: true,
    name: path,
    serverName: "Back-office PC",
    ipp: { port: 631, resourcePath: path },
    office,
  });

  it("A576 one queue's office mark never classifies a sibling queue", async () => {
    const app = mountApp();
    const a = await joinAndAccept(app, "Office agent");
    const host = "10.9.249.7";
    await pull(app, a.token, {
      scanned: [
        { ...queueEntry(host, "/printers/kitchen"), pagePrinter: true },
        queueEntry(host, "/printers/labels", { ...UNANSWERED, resourcePath: "/printers/labels" }),
      ],
    });
    const rows = await discoveredRows(app);
    expect(
      rows.find((r) => (r.ipp as { resourcePath?: string })?.resourcePath === "/printers/kitchen"),
    ).toHaveProperty("pagePrinter", true);
    expect(
      rows.find((r) => (r.ipp as { resourcePath?: string })?.resourcePath === "/printers/labels"),
    ).not.toHaveProperty("pagePrinter");
  });

  it("A576 mixed-case hosts share one queue's fresh mark without borrowing its registration authority", async () => {
    const app = mountApp();
    const a = await joinAndAccept(app, "Lending agent");
    const b = await joinAndAccept(app, "Borrowing agent");
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now());
    try {
      await pull(app, b.token, {
        scanned: [
          queueEntry("office.local", "/printers/kitchen", {
            ...UNANSWERED,
            resourcePath: "/printers/kitchen",
          }),
        ],
      });
      clock.mockReturnValue(Date.now() + 1000);
      await pull(app, a.token, {
        scanned: [{ ...queueEntry("OFFICE.local", "/printers/kitchen"), pagePrinter: true }],
      });
      const borrowed = (await discoveredRows(app)).find((r) => r.agentId === b.agentId);
      expect(borrowed).toMatchObject({
        officeLent: true,
        pagePrinter: true,
        office: { ...PRINTABLE, resourcePath: "/printers/kitchen" },
      });
      const response = await send(app, "POST", "/management-api/page-printers", {
        cookie: managerCookie,
        body: { agentId: b.agentId, host: "office.local", port: 631, path: "/printers/kitchen" },
      });
      expect(await response.json()).toMatchObject({
        error: { code: "page_printer.not_printable" },
      });
    } finally {
      clock.mockRestore();
    }
  });

  it("A576 retains distinct queues and the advertised server name through repeated pulls", async () => {
    const app = mountApp();
    const agent = await joinAndAccept(app, "Office agent");
    const host = "10.9.249.1";
    const kitchen = queueEntry(host, "/printers/kitchen");
    const reception = queueEntry(host, "/printers/reception", {
      ...PRINTABLE,
      resourcePath: "/printers/reception",
      resolutionDpi: 600,
    });
    await pull(app, agent.token, { scanned: [kitchen, reception, kitchen] });
    const initial = await discoveredRows(app);
    expect(initial.filter((r) => r.host === host)).toHaveLength(2);
    expect(
      initial.find(
        (r) => (r.ipp as { resourcePath?: string })?.resourcePath === "/printers/reception",
      ),
    ).toMatchObject({ office: reception.office, serverName: "Back-office PC" });
    const refused = { ...UNANSWERED, resourcePath: "/printers/kitchen" };
    await pull(app, agent.token, { scanned: [queueEntry(host, "/printers/kitchen", refused)] });
    const updated = await discoveredRows(app);
    expect(
      updated.find(
        (r) => (r.ipp as { resourcePath?: string })?.resourcePath === "/printers/kitchen",
      )?.office,
    ).toEqual(refused);
    expect(
      updated.find(
        (r) => (r.ipp as { resourcePath?: string })?.resourcePath === "/printers/reception",
      )?.office,
    ).toEqual(reception.office);
  });

  it("A576 lends capabilities only for the same known queue", async () => {
    const app = mountApp();
    const a = await joinAndAccept(app, "Kitchen agent");
    const b = await joinAndAccept(app, "Bar agent");
    const host = "10.9.249.2";
    await pull(app, a.token, { scanned: [queueEntry(host, "/printers/kitchen")] });
    const refused = {
      ...UNANSWERED,
      resourcePath: "/printers/reception",
      reason: "unsupported_document_format",
      supportedFormats: ["application/postscript"],
    };
    await pull(app, b.token, {
      scanned: [
        queueEntry(host, "/printers/reception", refused),
        queueEntry(host, "/printers/kitchen", { ...UNANSWERED, resourcePath: "/printers/kitchen" }),
      ],
    });
    const rows = (await discoveredRows(app)).filter((r) => r.agentId === b.agentId);
    expect(rows).toHaveLength(2);
    expect(
      rows.find((r) => (r.ipp as { resourcePath?: string })?.resourcePath === "/printers/reception")
        ?.office,
    ).toEqual(refused);
    expect(
      rows.find((r) => (r.ipp as { resourcePath?: string })?.resourcePath === "/printers/kitchen"),
    ).toMatchObject({
      office: { ...PRINTABLE, resourcePath: "/printers/kitchen" },
      officeLent: true,
    });
    for (const [path, code] of [
      ["/printers/kitchen", "page_printer.not_printable"],
      ["/printers/other", "page_printer.not_found"],
    ]) {
      const response = await send(app, "POST", "/management-api/page-printers", {
        cookie: managerCookie,
        body: { agentId: b.agentId, host, port: 631, path },
      });
      expect(await response.json()).toMatchObject({ error: { code } });
    }
  });

  it("A576 keeps queue freshness independent and expires the donor's capabilities", async () => {
    const app = mountApp();
    const a = await joinAndAccept(app, "Office agent");
    const host = "10.9.249.3";
    const start = Math.floor(performance.now());
    const clock = vi.spyOn(performance, "now").mockReturnValue(start);
    try {
      await pull(app, a.token, {
        scanned: [queueEntry(host, "/printers/kitchen"), queueEntry(host, "/printers/reception")],
      });
      expect((await discoveredRows(app)).filter((r) => r.host === host)).toHaveLength(2);
      clock.mockReturnValue(start + 15_000);
      expect((await discoveredRows(app)).filter((r) => r.host === host)).toHaveLength(2);
      clock.mockReturnValue(start + 15_001);
      await pull(app, a.token, { scanned: [queueEntry(host, "/printers/reception")] });
      const rows = (await discoveredRows(app)).filter((r) => r.host === host);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.ipp).toEqual({ port: 631, resourcePath: "/printers/reception" });
    } finally {
      clock.mockRestore();
    }
  });

  it("A576 takes a printable duplicate in one pull but replaces it with the next pull's refusal", async () => {
    const app = mountApp();
    const a = await joinAndAccept(app, "Office agent");
    const host = "10.9.249.5";
    const printable = queueEntry(host, "/printers/kitchen");
    const refused = queueEntry(host, "/printers/kitchen", {
      ...UNANSWERED,
      resourcePath: "/printers/kitchen",
    });
    await pull(app, a.token, { scanned: [printable, refused] });
    expect((await discoveredRows(app)).find((r) => r.host === host)?.office).toEqual(
      printable.office,
    );
    await pull(app, a.token, { scanned: [refused] });
    expect((await discoveredRows(app)).find((r) => r.host === host)?.office).toEqual(
      refused.office,
    );
  });

  it("uses the newest office report for registration after the wall clock steps back", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app, "Office agent");
    const host = "10.9.249.5";
    const path = "/printers/kitchen";
    const printable = queueEntry(host, path);
    const raw = { ...printable, port: 9100, ippOnly: undefined };
    vi.useFakeTimers({ toFake: ["Date"] });
    const start = Date.now();
    const elapsed = vi.spyOn(performance, "now").mockReturnValue(1_000);
    onTestFinished(() => {
      vi.useRealTimers();
      elapsed.mockRestore();
    });
    await pull(app, token, { scanned: [raw, printable] });

    vi.setSystemTime(start - 86_400_000);
    await signInManager();
    elapsed.mockReturnValue(2_000);
    await pull(app, token, {
      scanned: [queueEntry(host, path, { ...UNANSWERED, resourcePath: path })],
    });
    const response = await send(app, "POST", "/management-api/page-printers", {
      cookie: managerCookie,
      body: { agentId, host, port: 631, path },
    });
    expect(await response.json()).toMatchObject({
      error: { code: "page_printer.not_printable" },
    });
  });

  it("A576 IPP-only queues do not inherit a disabled raw registration", async () => {
    const app = mountApp();
    const host = "10.9.249.4";
    const created = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: { name: "Legacy raw", transport: "network_tcp", host, port: 631 },
    });
    expect(created.status).toBe(201);
    const { id } = await created.json();
    await suite.db.update(printers).set({ active: false }).where(eq(printers.id, id));
    const a = await joinAndAccept(app, "Office agent");
    await pull(app, a.token, { scanned: [queueEntry(host, "/printers/kitchen")] });
    expect((await discoveredRows(app)).find((r) => r.host === host)).toMatchObject({
      alreadyRegistered: false,
      printerId: null,
    });
  });

  it("A576 a reported raw local key cannot collapse two IPP queues", async () => {
    const app = mountApp();
    const a = await joinAndAccept(app, "Office agent");
    await pull(app, a.token, {
      scanned: [
        { ...queueEntry("OFFICE.local", "/printers/kitchen"), localKey: "raw-marker" },
        { ...queueEntry("office.local", "/printers/reception"), localKey: "raw-marker" },
      ],
    });
    const rows = (await discoveredRows(app)).filter((r) => r.localKey === "raw-marker");
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => (r.ipp as { resourcePath: string }).resourcePath)).toEqual([
      "/printers/kitchen",
      "/printers/reception",
    ]);
  });

  it("A576 raw ports sharing a queue retain their own receipt registrations", async () => {
    const app = mountApp();
    const host = "10.9.249.6";
    const ids: string[] = [];
    for (const port of [9100, 9101]) {
      const response = await send(app, "POST", "/management-api/printers", {
        cookie: managerCookie,
        body: { name: `Raw ${port}`, transport: "network_tcp", host, port },
      });
      expect(response.status).toBe(201);
      ids.push((await response.json()).id);
    }
    const a = await joinAndAccept(app, "Office agent");
    await pull(app, a.token, {
      scanned: [9100, 9101].map((port) => ({
        ...queueEntry(host, "/printers/kitchen"),
        port,
        ippOnly: undefined,
      })),
    });
    const rows = (await discoveredRows(app)).filter((r) => r.host === host);
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.printerId)).toEqual(ids);
    expect(rows.map((r) => r.port)).toEqual([9100, 9101]);
  });

  it("carries a pulled office report, IPP queue and IPP-only mark to the discovered-printers list", async () => {
    const app = mountApp();
    const { agentId, token } = await joinAndAccept(app, "Office agent");
    const merged = "10.9.240.1";
    const ippOnly = "10.9.240.2";
    const urfReport = {
      port: 8631,
      resourcePath: "/ipp/printer",
      printable: true,
      documentFormat: "image/urf",
      media: "na_letter_8.5x11in",
      resolutionDpi: 600,
      supportedFormats: ["image/urf"],
    };
    await pull(app, token, {
      visible: [],
      scanned: [
        {
          transport: "network_tcp",
          host: merged,
          port: 9100,
          pagePrinter: true,
          ipp: { port: 631, resourcePath: "/ipp/print" },
          office: PRINTABLE,
        },
        {
          transport: "network_tcp",
          host: ippOnly,
          port: 631,
          ippOnly: true,
          ipp: { port: 631, resourcePath: "/ipp/print" },
          office: UNANSWERED,
        },
        {
          transport: "network_tcp",
          host: "10.9.240.3",
          port: 8631,
          ippOnly: true,
          pagePrinter: true,
          office: urfReport,
        },
        {
          transport: "network_tcp",
          host: "10.9.240.4",
          port: 9100,
          pagePrinter: true,
          office: {
            port: 631,
            resourcePath: "/ipp/print",
            printable: false,
            reason: "unsupported_document_format",
            supportedFormats: ["application/postscript"],
          },
        },
      ],
    });

    const rows = await discoveredRows(app);
    const at = (host: string) => rows.find((r) => r.host === host);
    expect(at(merged)).toEqual({
      agentId,
      agentName: "Office agent",
      transport: "network_tcp",
      host: merged,
      port: 9100,
      pagePrinter: true,
      ipp: { port: 631, resourcePath: "/ipp/print" },
      office: PRINTABLE,
      alreadyRegistered: false,
      printerId: null,
      lastSeenAt: expect.any(String),
      seenNow: false,
    });
    expect(at(ippOnly)).toMatchObject({
      port: 631,
      ippOnly: true,
      ipp: { port: 631, resourcePath: "/ipp/print" },
      office: UNANSWERED,
    });
    expect(at(ippOnly)).not.toHaveProperty("pagePrinter");
    expect(at("10.9.240.3")).toMatchObject({ ippOnly: true, office: urfReport });
    expect(at("10.9.240.3")).not.toHaveProperty("ipp");
    expect(at("10.9.240.4")?.office).toEqual({
      port: 631,
      resourcePath: "/ipp/print",
      printable: false,
      reason: "unsupported_document_format",
      supportedFormats: ["application/postscript"],
    });
  });

  it("keeps the boundary values of an office report", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app, "Boundary agent");
    const formats = Array.from({ length: 32 }, (_, i) => `x/${String(i).padStart(98, "f")}`);
    const longPath = `/${"p".repeat(254)}`;
    const reports = [
      { ...PRINTABLE, port: 1 },
      { ...PRINTABLE, port: 65535, resourcePath: longPath },
      { ...PRINTABLE, supportedFormats: formats },
      { ...UNANSWERED, reason: "unsupported_media" },
      { ...UNANSWERED, reason: "unsupported_raster" },
      { ...PRINTABLE, documentFormat: "image/pwg-raster", resolutionDpi: 600 },
    ];
    await pull(app, token, {
      visible: [],
      scanned: reports.map((office, i) => ({
        transport: "network_tcp",
        host: "10.9.241.1",
        port: 9200 + i,
        office,
        ipp: { port: office.port, resourcePath: office.resourcePath },
      })),
    });

    const rows = await discoveredRows(app);
    reports.forEach((office, i) => {
      const row = rows.find((r) => r.port === 9200 + i);
      expect(row?.office).toEqual(office);
      expect(row?.ipp).toEqual({ port: office.port, resourcePath: office.resourcePath });
    });
  });

  it("keeps the first 32 formats of a report that advertises more", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app, "Many formats agent");
    const formats = Array.from({ length: 33 }, (_, i) => `x/format-${i}`);
    await pull(app, token, {
      visible: [],
      scanned: [
        {
          transport: "network_tcp",
          host: "10.9.241.9",
          port: 9100,
          office: { ...PRINTABLE, supportedFormats: formats },
        },
      ],
    });

    const row = (await discoveredRows(app)).find((r) => r.host === "10.9.241.9");
    expect(row?.office).toEqual({ ...PRINTABLE, supportedFormats: formats.slice(0, 32) });
  });

  it("drops a malformed office report, IPP queue or IPP-only mark, and keeps the device", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app, "Screening agent");
    const host = "10.9.242.1";
    const malformed: Record<string, unknown>[] = [
      { office: "yes" },
      { office: null },
      { office: [PRINTABLE] },
      { office: { ...PRINTABLE, printable: "true" } },
      { office: { ...PRINTABLE, documentFormat: "application/postscript" } },
      { office: { ...PRINTABLE, media: "iso_a5_148x210mm" } },
      { office: { ...PRINTABLE, resolutionDpi: 1200 } },
      { office: { ...PRINTABLE, resolutionDpi: "300" } },
      { office: { ...PRINTABLE, port: 0 } },
      { office: { ...PRINTABLE, port: 65536 } },
      { office: { ...PRINTABLE, port: 631.5 } },
      { office: { ...PRINTABLE, port: "631" } },
      { office: { ...PRINTABLE, resourcePath: "ipp/print" } },
      { office: { ...PRINTABLE, resourcePath: `/${"p".repeat(255)}` } },
      { office: { ...PRINTABLE, resourcePath: "/ipp/\nprint" } },
      { office: { ...PRINTABLE, resourcePath: 7 } },
      { office: { ...PRINTABLE, supportedFormats: "application/pdf" } },
      { office: { ...PRINTABLE, supportedFormats: [`x/${"f".repeat(99)}`] } },
      { office: { ...PRINTABLE, supportedFormats: [""] } },
      { office: { ...PRINTABLE, supportedFormats: [42] } },
      { office: { ...PRINTABLE, supportedFormats: ["application/pdf\u0007"] } },
      { office: { ...PRINTABLE, supportedFormats: ["applicación/pdf"] } },
      { office: { ...UNANSWERED, reason: "on_fire" } },
      { office: { ...UNANSWERED, reason: undefined } },
      { office: { ...UNANSWERED, supportedFormats: undefined } },
      { ippOnly: "true" },
      { ippOnly: 1 },
      { ippOnly: false },
      { ipp: { port: 0, resourcePath: "/ipp/print" } },
      { ipp: { port: 65536, resourcePath: "/ipp/print" } },
      { ipp: { port: 631, resourcePath: "ipp" } },
      { ipp: { port: 631, resourcePath: `/${"p".repeat(255)}` } },
      { ipp: { port: 631, resourcePath: "/ipp/\u0000" } },
      { ipp: { port: "631", resourcePath: "/ipp/print" } },
      { ipp: "631" },
      { ipp: null },
    ];
    await pull(app, token, {
      visible: [],
      scanned: malformed.map((fields, i) => ({
        transport: "network_tcp",
        host,
        port: 9300 + i,
        ...fields,
      })),
    });

    const rows = await discoveredRows(app);
    malformed.forEach((_, i) => {
      const row = rows.find((r) => r.port === 9300 + i);
      expect(row, `case ${i}`).toBeDefined();
      expect(row, `case ${i}`).not.toHaveProperty("office");
      expect(row, `case ${i}`).not.toHaveProperty("ippOnly");
      expect(row, `case ${i}`).not.toHaveProperty("ipp");
    });
    // A dropped report no longer marks its device for the create route's refusal.
    const created = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: { name: "Raw", transport: "network_tcp", host, port: 9304 },
    });
    expect(created.status).toBe(201);
  });

  it("carries only the report's named fields, never other text the agent sent", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app, "Chatty agent");
    await pull(app, token, {
      visible: [],
      scanned: [
        {
          transport: "network_tcp",
          host: "10.9.243.1",
          port: 9100,
          pagePrinter: true,
          office: { ...PRINTABLE, printerInfo: "Front desk HP", reason: "invalid_reply" },
        },
        {
          transport: "network_tcp",
          host: "10.9.243.2",
          port: 631,
          ippOnly: true,
          office: { ...UNANSWERED, documentFormat: "application/pdf", status: "jammed" },
        },
      ],
    });

    const rows = await discoveredRows(app);
    expect(rows.find((r) => r.host === "10.9.243.1")?.office).toEqual(PRINTABLE);
    expect(rows.find((r) => r.host === "10.9.243.2")?.office).toEqual(UNANSWERED);
  });

  it("drops the IPP fields from a device that is not on the network", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app, "USB agent");
    const serial = `SN-${randomUUID()}`;
    await pull(app, token, {
      visible: [],
      scanned: [
        {
          transport: "usb",
          localKey: serial,
          ippOnly: true,
          ipp: { port: 631, resourcePath: "/ipp/print" },
          office: PRINTABLE,
        },
      ],
    });

    const row = (await discoveredRows(app)).find((r) => r.localKey === serial);
    expect(row).toBeDefined();
    expect(row).not.toHaveProperty("office");
    expect(row).not.toHaveProperty("ippOnly");
    expect(row).not.toHaveProperty("ipp");
  });

  it("gives every agent's entry for an address the printable report one agent's query answered", async () => {
    const app = mountApp();
    const first = await joinAndAccept(app, "Kitchen agent");
    const second = await joinAndAccept(app, "Bar agent");
    const merged = "10.9.244.1";
    const ippOnly = "10.9.244.2";
    await pull(app, first.token, {
      visible: [],
      scanned: [
        {
          transport: "network_tcp",
          host: merged,
          port: 9100,
          pagePrinter: true,
          office: PRINTABLE,
        },
        { transport: "network_tcp", host: ippOnly, port: 631, ippOnly: true, office: PRINTABLE },
        { transport: "network_tcp", host: "10.9.244.3", port: 9100 },
      ],
    });
    // The second agent's query failed: the merged device is unmarked, the IPP-only one unreadable.
    await pull(app, second.token, {
      visible: [],
      scanned: [
        {
          transport: "network_tcp",
          host: merged,
          port: 9100,
          ipp: { port: 631, resourcePath: "/ipp/print" },
        },
        { transport: "network_tcp", host: ippOnly, port: 631, ippOnly: true, office: UNANSWERED },
        { transport: "network_tcp", host: "10.9.244.3", port: 9100 },
      ],
    });

    const rows = await discoveredRows(app);
    const at = (agentId: string, host: string) =>
      rows.find((r) => r.agentId === agentId && r.host === host);
    for (const agentId of [first.agentId, second.agentId]) {
      expect(at(agentId, merged)).toMatchObject({ pagePrinter: true, office: PRINTABLE });
      expect(at(agentId, ippOnly)).toMatchObject({ ippOnly: true, office: PRINTABLE });
      expect(at(agentId, "10.9.244.3")).not.toHaveProperty("office");
    }
  });

  it("marks a report lent from another agent's entry, and leaves an agent's own report unmarked", async () => {
    const app = mountApp();
    const first = await joinAndAccept(app, "Kitchen agent");
    const second = await joinAndAccept(app, "Bar agent");
    const host = "10.9.244.11";
    await pull(app, first.token, {
      visible: [],
      scanned: [{ transport: "network_tcp", host, port: 631, ippOnly: true, office: PRINTABLE }],
    });
    await pull(app, second.token, {
      visible: [],
      scanned: [{ transport: "network_tcp", host, port: 631, ippOnly: true, office: UNANSWERED }],
    });

    const rows = await discoveredRows(app);
    const own = rows.find((r) => r.agentId === first.agentId && r.host === host);
    const lent = rows.find((r) => r.agentId === second.agentId && r.host === host);
    expect(own).toMatchObject({ office: PRINTABLE });
    expect(own).not.toHaveProperty("officeLent");
    // A6's POST reads only the named agent's own report, so this row cannot be registered.
    expect(lent).toMatchObject({ office: PRINTABLE, officeLent: true });
  });

  it("keeps an agent's own unreadable report when no agent's query answered", async () => {
    const app = mountApp();
    const first = await joinAndAccept(app, "Kitchen agent");
    const second = await joinAndAccept(app, "Bar agent");
    const host = "10.9.245.1";
    const refused = {
      ...UNANSWERED,
      reason: "unsupported_document_format",
      supportedFormats: ["application/postscript"],
    };
    await pull(app, first.token, {
      visible: [],
      scanned: [{ transport: "network_tcp", host, port: 631, ippOnly: true, office: refused }],
    });
    await pull(app, second.token, {
      visible: [],
      scanned: [{ transport: "network_tcp", host, port: 631, ippOnly: true, office: UNANSWERED }],
    });

    const rows = await discoveredRows(app);
    expect(rows.find((r) => r.agentId === first.agentId)?.office).toEqual(refused);
    expect(rows.find((r) => r.agentId === second.agentId)?.office).toEqual(UNANSWERED);
  });

  it("refuses a receipt printer at an address a fresh discovery entry marks as an office printer", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app, "Office agent");
    await pull(app, token, {
      visible: [],
      scanned: [
        // Marked by the paper-size answer alone.
        { transport: "network_tcp", host: "10.9.246.1", port: 9100, pagePrinter: true },
        // An IPP-only device whose query failed.
        { transport: "network_tcp", host: "10.9.246.2", port: 631, ippOnly: true },
        // A report alone, with no other mark.
        { transport: "network_tcp", host: "10.9.246.3", port: 9101, office: UNANSWERED },
        // The queue the report names, on a raw device.
        {
          transport: "network_tcp",
          host: "10.9.246.4",
          port: 9100,
          office: { ...PRINTABLE, port: 8631 },
        },
        // No port reported: the default 9100.
        { transport: "network_tcp", host: "10.9.246.5", pagePrinter: true },
        { transport: "network_tcp", host: "hp-office.local", port: 9100, pagePrinter: true },
      ],
    });

    const attempts: { host: string; port?: number }[] = [
      { host: "10.9.246.1", port: 9100 },
      { host: "10.9.246.1" },
      { host: "10.9.246.2", port: 631 },
      { host: "10.9.246.3", port: 9101 },
      { host: "10.9.246.4", port: 8631 },
      { host: "10.9.246.5", port: 9100 },
      { host: "HP-Office.local", port: 9100 },
    ];
    for (const target of attempts) {
      const res = await send(app, "POST", "/management-api/printers", {
        cookie: managerCookie,
        body: { name: "Not a receipt printer", transport: "network_tcp", ...target },
      });
      expect(res.status, JSON.stringify(target)).toBe(409);
      expect(await res.json()).toEqual({ error: { code: "printer.office_printer", params: {} } });
      expect(await printerRows(target.host)).toEqual([]);
    }
  });

  it("still creates a plain receipt printer, and one at a raw and IPP device whose query failed", async () => {
    const app = mountApp();
    const first = await joinAndAccept(app, "Kitchen agent");
    const second = await joinAndAccept(app, "Bar agent");
    await pull(app, first.token, {
      visible: [],
      scanned: [
        { transport: "network_tcp", host: "10.9.247.1", port: 9100 },
        {
          transport: "network_tcp",
          host: "10.9.247.2",
          port: 9100,
          ipp: { port: 631, resourcePath: "/ipp/print" },
        },
        // An office printer on another port of the same host as a receipt printer.
        { transport: "network_tcp", host: "10.9.247.3", port: 9101, pagePrinter: true },
      ],
    });
    // Another agent's office mark on another host does not spill over.
    await pull(app, second.token, {
      visible: [],
      scanned: [{ transport: "network_tcp", host: "10.9.247.9", port: 9100, pagePrinter: true }],
    });

    for (const target of [
      { host: "10.9.247.1", port: 9100 },
      { host: "10.9.247.2", port: 9100 },
      { host: "10.9.247.2" },
      { host: "10.9.247.3", port: 9100 },
      { host: "10.9.247.8", port: 9100 },
    ]) {
      const res = await send(app, "POST", "/management-api/printers", {
        cookie: managerCookie,
        body: {
          name: `Receipt ${target.host}:${target.port}`,
          transport: "network_tcp",
          ...target,
        },
      });
      expect(res.status, JSON.stringify(target)).toBe(201);
    }
    expect(await printerRows("10.9.247.2")).toHaveLength(2);
  });

  it("accepts a typed-in office printer address once no agent has reported it for fifteen seconds", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app, "Office agent");
    const host = "10.9.248.1";
    const elapsed = vi.spyOn(performance, "now").mockReturnValue(1_000);
    onTestFinished(() => elapsed.mockRestore());
    await pull(app, token, {
      visible: [],
      scanned: [{ transport: "network_tcp", host, port: 9100, pagePrinter: true }],
    });
    const body = { name: "Typed in", transport: "network_tcp", host, port: 9100 };

    elapsed.mockReturnValue(16_000);
    const fresh = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body,
    });
    expect(fresh.status).toBe(409);
    elapsed.mockReturnValue(16_001);
    const stale = await send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body,
    });
    expect(stale.status).toBe(201);
  });

  it("answers a caller without hardware.manage with the permission refusal, not the office mark", async () => {
    const app = mountApp();
    const { token } = await joinAndAccept(app, "Office agent");
    const host = "10.9.249.1";
    await pull(app, token, {
      visible: [],
      scanned: [{ transport: "network_tcp", host, port: 9100, pagePrinter: true }],
    });

    const res = await send(app, "POST", "/management-api/printers", {
      cookie: staffCookie,
      body: { name: "Sneaky", transport: "network_tcp", host, port: 9100 },
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
  });
});

describe("drawer expiry and printer visibility in the queue", () => {
  afterEach(() => vi.useRealTimers());

  async function listed(app: Hono) {
    const response = await send(app, "GET", "/management-api/print-jobs", {
      cookie: managerCookie,
    });
    expect(response.status).toBe(200);
    return (await response.json()).jobs as {
      id: string;
      status: string;
      attempts: number;
      lastError: string | null;
      waitReason?: string;
      canResend: boolean;
    }[];
  }

  it("leaves failed drawers out of pending counts without pretending they had five attempts", async () => {
    const app = mountApp();
    const printerId = await createPrinterVia(app, "unused");
    await suite.db.insert(printJobs).values([
      {
        printerId,
        payload: Buffer.from([1]),
        kind: "drawer",
        status: "failed",
        attempts: 0,
        lastError: "print_job.drawer_expired",
      },
      {
        printerId,
        payload: Buffer.from([2]),
        kind: "drawer",
        status: "failed",
        attempts: 1,
        lastError: "uncertain send",
      },
      {
        printerId,
        payload: Buffer.from([3]),
        kind: "document",
        status: "failed",
        attempts: 1,
        lastError: "paper out",
      },
    ]);
    const response = await send(app, "GET", "/management-api/printers", { cookie: managerCookie });
    expect(response.status).toBe(200);
    expect(
      ((await response.json()) as { id: string; pendingJobs: number }[]).find(
        (row) => row.id === printerId,
      ),
    ).toMatchObject({ pendingJobs: 1 });
    const rows = await listed(app);
    expect(rows.filter((row) => row.lastError === "print_job.drawer_expired")).toMatchObject([
      { status: "failed", attempts: 0, canResend: false },
    ]);
  });

  it.each(["usb", "bluetooth"] as const)(
    "explains %s waits using every agent's fresh visibility",
    async (transport) => {
      const app = mountApp();
      const a = await joinAndAccept(app, "Agent A");
      const b = await joinAndAccept(app, "Agent B");
      const printerId = await createPrinterVia(app, a.agentId);
      const localKey = transport === "usb" ? "QUEUE-USB" : "5A:4A:45:D4:FB:BB";
      await suite.db
        .update(printers)
        .set({ transport, localKey, host: null, port: null })
        .where(eq(printers.id, printerId));
      const doc = await enqueue(printerId, new Uint8Array([1]));
      const drawer = await withTransaction(suite.db, (tx) =>
        enqueuePrintJob(tx, printerId, new Uint8Array([2]), null, { kind: "drawer" }),
      );
      await suite.db
        .update(printJobs)
        .set({ status: "failed", attempts: 1, lastError: "paper out" })
        .where(eq(printJobs.id, doc));
      vi.useFakeTimers({ toFake: ["performance"] });
      expect((await listed(app)).filter((row) => [doc, drawer.jobId].includes(row.id))).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: doc,
            waitReason: "printer.not_visible",
            lastError: "paper out",
            attempts: 1,
          }),
          expect.objectContaining({
            id: drawer.jobId,
            waitReason: "printer.not_visible",
            status: "queued",
            attempts: 0,
          }),
        ]),
      );
      await pull(app, a.token, {
        scanned: [{ transport, localKey }],
        ...(transport === "bluetooth" ? { pairedBluetooth: [{ localKey }] } : {}),
      });
      expect((await listed(app)).find((row) => row.id === doc)?.waitReason).toBe(
        "printer.not_visible",
      );
      await pull(app, b.token, { visible: [{ transport, localKey }] });
      await pull(app, a.token);
      expect((await listed(app)).find((row) => row.id === doc)?.waitReason).toBeUndefined();
      vi.advanceTimersByTime(15_001);
      expect((await listed(app)).find((row) => row.id === doc)?.waitReason).toBe(
        "printer.not_visible",
      );
      expect((await listed(mountApp())).find((row) => row.id === doc)?.waitReason).toBe(
        "printer.not_visible",
      );
      await pull(app, b.token, { visible: [{ transport, localKey }] });
      expect((await listed(app)).find((row) => row.id === doc)?.waitReason).toBeUndefined();
      await suite.db.update(printers).set({ active: false }).where(eq(printers.id, printerId));
      expect((await listed(mountApp())).find((row) => row.id === doc)?.waitReason).toBeUndefined();
      const [stored] = await suite.db.select().from(printJobs).where(eq(printJobs.id, doc));
      expect(stored).toMatchObject({ lastError: "paper out", attempts: 1 });
    },
  );

  it("explains an old queued drawer on a read without expiring it or adding a network wait reason", async () => {
    const app = mountApp();
    const printerId = await createPrinterVia(app, "unused");
    const network = await enqueue(printerId, new Uint8Array([1]));
    await suite.db
      .update(printers)
      .set({ transport: "usb", localKey: "UNSEEN", host: null, port: null })
      .where(eq(printers.id, printerId));
    const drawer = await withTransaction(suite.db, (tx) =>
      enqueuePrintJob(tx, printerId, new Uint8Array([2]), null, { kind: "drawer" }),
    );
    await suite.db
      .update(printJobs)
      .set({ createdAt: "2020-01-01T00:00:00.000Z" })
      .where(eq(printJobs.id, drawer.jobId));
    const rows = await listed(app);
    expect(rows.find((row) => row.id === drawer.jobId)).toMatchObject({
      status: "queued",
      waitReason: "printer.not_visible",
      lastError: null,
    });
    const [stored] = await suite.db.select().from(printJobs).where(eq(printJobs.id, drawer.jobId));
    expect(stored).toMatchObject({ status: "queued", attempts: 0, lastError: null });
    await suite.db
      .update(printers)
      .set({ transport: "network_tcp", localKey: null, host: "10.0.0.9", port: 9100 })
      .where(eq(printers.id, printerId));
    expect((await listed(app)).find((row) => row.id === network)?.waitReason).toBeUndefined();
  });
  it("only gives unfinished jobs a visibility reason", async () => {
    const app = mountApp();
    const printerId = await createUsbPrinter(app, "MATRIX-USB", "Queue matrix");
    const states = [
      { kind: "document", status: "queued", attempts: 0, waiting: true },
      { kind: "document", status: "printing", attempts: 0, waiting: true },
      { kind: "document", status: "failed", attempts: 4, waiting: true },
      { kind: "document", status: "failed", attempts: 5, waiting: false },
      { kind: "document", status: "done", attempts: 0, waiting: false },
      { kind: "drawer", status: "queued", attempts: 0, waiting: true },
      { kind: "drawer", status: "printing", attempts: 0, waiting: true },
      { kind: "drawer", status: "failed", attempts: 0, waiting: false },
      { kind: "drawer", status: "failed", attempts: 1, waiting: false },
      { kind: "drawer", status: "done", attempts: 0, waiting: false },
    ] as const;
    const jobs = states.map((state) => ({
      id: randomUUID(),
      printerId,
      payload: Buffer.from([1]),
      kind: state.kind,
      status: state.status,
      attempts: state.attempts,
    }));
    await suite.db.insert(printJobs).values(jobs);
    const before = await suite.db
      .select()
      .from(printJobs)
      .where(eq(printJobs.printerId, printerId))
      .orderBy(printJobs.id);
    const rows = await listed(app);
    for (const [index, state] of states.entries()) {
      const row = rows.find((item) => item.id === jobs[index]!.id);
      expect(row).toBeDefined();
      expect(row!.waitReason).toBe(state.waiting ? "printer.not_visible" : undefined);
    }
    expect(
      await suite.db
        .select()
        .from(printJobs)
        .where(eq(printJobs.printerId, printerId))
        .orderBy(printJobs.id),
    ).toEqual(before);
  });

  it("does not give the in-process Demo printer an agent-visibility reason", async () => {
    const app = mountApp({ practiceMode: true });
    const printerId = await createUsbPrinter(app, "WAITRON-DEMO-PRINTER", "Demo printer");
    const jobId = await enqueue(printerId, new Uint8Array([1]));
    expect((await listed(app)).find((row) => row.id === jobId)?.waitReason).toBeUndefined();
  });
});

it.each([false, true])(
  "publishes discovery descriptions, but not unchanged pull timestamps (combined: %s)",
  async (combined) => {
    const bus = new LiveEvents();
    const changes: unknown[] = [];
    bus.subscribe((event) => {
      changes.push(event);
    });
    const app = mountApp({ bus });
    const { token } = await joinAndAccept(app);
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const device = { transport: "usb", localKey: "usb:1", name: "Kitchen" };
    const inventory = (name: string) => ({
      scanned: [{ ...device, name }],
      ...(combined ? { visible: [{ transport: "usb", localKey: "usb:1" }] } : {}),
    });
    const event = { kind: "change", change: { resources: [{ type: "printer_discovery" }] } };
    await pull(app, token, inventory("Kitchen"));
    expect(changes).toEqual([event]);
    vi.setSystemTime(Date.now() + 2000);
    await pull(app, token, inventory("Kitchen"));
    expect(changes).toEqual([event]);
    await pull(app, token, inventory("Pass"));
    expect(changes).toEqual([event, event]);
    await pull(app, token, {
      pairedBluetooth: [{ localKey: "AA:BB:CC:DD:EE:FF", name: "Receipt" }],
    });
    expect(changes).toEqual([event, event, event]);
    await pull(app, token, {
      pairedBluetooth: [{ localKey: "AA:BB:CC:DD:EE:FF", name: "Receipt" }],
    });
    expect(changes).toEqual([event, event, event]);
  },
);

it("publishes a scanned Bluetooth device becoming paired, but not its pairing restamp", async () => {
  const bus = new LiveEvents();
  const changes: unknown[] = [];
  bus.subscribe((event) => {
    changes.push(event);
  });
  const app = mountApp({ bus });
  const { token } = await joinAndAccept(app);
  const device = { transport: "bluetooth", localKey: "AA:BB:CC:DD:EE:01" };
  await pull(app, token, { scanned: [device] });
  const read = async () =>
    (await (
      await send(app, "GET", "/management-api/discovered-printers", {
        cookie: managerCookie,
      })
    ).json()) as { paired?: true }[];
  expect((await read())[0]?.paired).toBeUndefined();
  const event = { kind: "change", change: { resources: [{ type: "printer_discovery" }] } };
  expect(changes).toEqual([event]);
  await pull(app, token, { pairedBluetooth: [{ localKey: device.localKey }] });
  expect((await read())[0]?.paired).toBe(true);
  expect(changes).toEqual([event, event]);
  await pull(app, token, { pairedBluetooth: [{ localKey: device.localKey }] });
  expect(changes).toEqual([event, event]);
  await pull(app, token, { pairedBluetooth: [] });
  expect((await read())[0]?.paired).toBeUndefined();
  expect(changes).toEqual([event, event, event]);
});

describe("held print pulls", () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  async function rig() {
    const bus = new LiveEvents();
    const gate = createHandoverGate();
    const stop = new AbortController();
    const app = mountApp({ bus, gate, stopping: AbortSignal.any([gate.closed, stop.signal]) });
    const { token, agentId } = await joinAndAccept(app);
    await installChangeFeed(
      suite.db,
      CORE_CHANGE_SOURCES.filter(({ table }) =>
        ["print_jobs", "invoice_deliveries", "printers"].includes(table),
      ),
    );
    const unsubscribe = subscribeToChanges(changeSubscriber(bus, noopLog));
    onTestFinished(() => {
      stop.abort();
      bus.close();
      unsubscribe();
    });
    const request = (wait = "25", signal?: AbortSignal) =>
      app.request(`/print-api/agent/jobs?wait=${wait}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ visible: [], scanned: [] }),
        signal,
      });
    return { app, bus, gate, stop, token, agentId, request };
  }
  async function held(bus: LiveEvents, count = 1) {
    await vi.waitFor(() => expect(bus.subscriberCount).toBe(count));
  }

  it("keeps unseen USB work queued while reachable work wakes the pull", async () => {
    const r = await rig();
    const usb = await createUsbPrinter(r.app, "other-usb");
    const network = await createNetworkPrinter(r.app, "192.0.2.7", 9100);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const pending = r.request();
    await held(r.bus);
    const other = await enqueue(usb, new Uint8Array([1]));
    // A complete unrelated claim turn leaves this pull held and the USB work queued.
    await pull(r.app, r.token);
    expect(r.bus.subscriberCount).toBe(1);
    expect((await jobRow(other)).status).toBe("queued");
    const own = await enqueue(network, new Uint8Array([2]));
    let answered = false;
    void Promise.resolve(pending).then(() => {
      answered = true;
    });
    await vi.waitFor(() => expect(answered).toBe(true), { timeout: 1_000 });
    const response = await pending;
    expect(response.status).toBe(200);
    expect((await response.json()).jobs).toMatchObject([{ id: own }]);
    expect(r.bus.subscriberCount).toBe(0);
  });

  it.each(["0", "26", "1.5", "no"])("refuses wait=%s", async (wait) => {
    const r = await rig();
    const response = await r.request(wait);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "management.request_invalid", params: { field: "wait" } },
    });
  });

  it("computes the remaining discovery duration after a held pull", async () => {
    const r = await rig();
    let now = Date.now();
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    const steady = vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const opened = await send(r.app, "POST", "/management-api/printer-discovery/start", {
        cookie: managerCookie,
      });
      expect(opened.status).toBe(200);
      const pending = r.request("1");
      await held(r.bus);
      now += 1_000;
      await vi.advanceTimersByTimeAsync(1_000);
      expect(await (await pending).json()).toMatchObject({
        jobs: [],
        discoveryExpiresInMs: 179_000,
      });
    } finally {
      clock.mockRestore();
      steady.mockRestore();
    }
  });

  it.each(["collection_ticket", "kitchen_notice"] as const)(
    "wakes a held pull at the %s deadline without a receipt request",
    async (kind) => {
      const r = await rig();
      const printer = await createNetworkPrinter(r.app, "192.0.2.15", 9100);
      vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
      const dueAt = Date.now() + 5_000;
      const { jobId } = await withTransaction(suite.db, (tx) =>
        enqueuePrintJob(tx, printer, new Uint8Array([1]), kind, {
          nextAttemptAt: new Date(dueAt).toISOString(),
        }),
      );
      if (kind === "kitchen_notice")
        await withTransaction(suite.db, (tx) =>
          enqueuePrintJob(tx, printer, new Uint8Array([2]), kind),
        );
      const pending = r.request();
      await held(r.bus);
      await vi.advanceTimersByTimeAsync(dueAt - Date.now() - 1);
      expect(r.bus.subscriberCount).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(r.bus.subscriberCount).toBe(0);
      expect((await (await pending).json()).jobs).toMatchObject([{ id: jobId }]);
    },
  );

  it("wakes a held pull when a reachable document is due to retry", async () => {
    const r = await rig();
    const printer = await createNetworkPrinter(r.app, "192.0.2.15", 9100);
    const id = await enqueue(printer, new Uint8Array([1]));
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    expect((await pull(r.app, r.token)).jobs).toMatchObject([{ id }]);
    const report = await send(r.app, "POST", `/print-api/agent/jobs/${id}/result`, {
      bearer: r.token,
      body: { status: "failed", error: "printer offline" },
    });
    expect(report.status).toBe(204);
    await enqueue(printer, new Uint8Array([2]));
    const dueAt = Date.now() + 5_000;
    const pending = r.request();
    await held(r.bus);
    await vi.advanceTimersByTimeAsync(dueAt - Date.now() - 1);
    expect(r.bus.subscriberCount).toBe(1);
    expect((await jobRow(id)).status).toBe("failed");
    await vi.advanceTimersByTimeAsync(1);
    expect(r.bus.subscriberCount).toBe(0);
    expect((await (await pending).json()).jobs).toMatchObject([{ id }]);
  });

  it("answers a printer change during the first claim without waiting for the deadline", async () => {
    const r = await rig();
    const claim = invoicePrint.claimInvoicePrintJobs;
    const claims = vi
      .spyOn(invoicePrint, "claimInvoicePrintJobs")
      .mockImplementationOnce((...args) => {
        r.bus.publish({ resources: [{ type: "printers" }] });
        return claim(...args);
      });
    onTestFinished(() => {
      claims.mockRestore();
    });
    const response = await r.request("1");
    expect((await response.json()).jobs).toEqual([]);
    expect(claims).toHaveBeenCalledTimes(1);
  });

  it("answers empty at the requested deadline", async () => {
    const r = await rig();
    const claims = vi.spyOn(invoicePrint, "claimInvoicePrintJobs");
    onTestFinished(() => {
      claims.mockRestore();
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const pending = r.request("1");
    await held(r.bus);
    expect(claims).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(claims).toHaveBeenCalledTimes(2);
    expect((await (await pending).json()).jobs).toEqual([]);
    expect(r.bus.subscriberCount).toBe(0);
  });

  it.each(["gate", "stop", "bus"])("%s closing releases three admitted pulls", async (kind) => {
    const r = await rig();
    const pending = [r.request(), r.request(), r.request()];
    await held(r.bus, 3);
    if (kind === "gate") r.gate.close({ allowed: () => false });
    else if (kind === "stop") r.stop.abort();
    else r.bus.close();
    await vi.waitFor(() => expect(r.bus.subscriberCount).toBe(0), { timeout: 500 });
    for (const response of await Promise.all(pending))
      expect((await response.json()).jobs).toEqual([]);
    expect(await r.gate.settled(0)).toEqual({ remaining: [] });
    expect(r.bus.subscriberCount).toBe(0);
    if (kind === "stop") expect((await r.request()).status).toBe(503);
  });

  it("an aborted held request claims nothing after a job arrives", async () => {
    const r = await rig();
    const printer = await createNetworkPrinter(r.app, "192.0.2.8", 9100);
    const abort = new AbortController();
    const pending = r.request("25", abort.signal);
    await held(r.bus);
    abort.abort();
    const id = await enqueue(printer, new Uint8Array([3]));
    await pending;
    expect((await jobRow(id)).status).toBe("queued");
    expect(r.bus.subscriberCount).toBe(0);
  });

  it.each(["queued", "printing"] as const)(
    "settles a %s drawer at its deadline during a hold",
    async (status) => {
      const r = await rig();
      const printer = await createUsbPrinter(r.app, "missing-drawer");
      const now = Date.now();
      const id = await withTransaction(suite.db, async (tx) => {
        const { jobId } = await enqueuePrintJob(tx, printer, new Uint8Array([7]), null, {
          kind: "drawer",
        });
        await tx
          .update(printJobs)
          .set({
            status,
            createdAt: new Date(now - 29_000).toISOString(),
            claimedAt: status === "printing" ? new Date(now - 59_000).toISOString() : null,
            claimedBy: status === "printing" ? r.agentId : null,
          })
          .where(eq(printJobs.id, jobId));
        return jobId;
      });
      vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
      vi.setSystemTime(now);
      const pending = r.request();
      await held(r.bus);
      await vi.advanceTimersByTimeAsync(1_000);
      expect((await jobRow(id)).last_error).toBe(
        status === "queued" ? "print_job.drawer_expired" : "print_job.drawer_outcome_unknown",
      );
      expect((await (await pending).json()).jobs).toEqual([]);
    },
  );

  it("ends quiet holds before printer reports expire and keeps Bluetooth Delete able to unpair", async () => {
    const r = await rig();
    const address = "AA:BB:CC:DD:EE:FF";
    const printer = await registerBluetooth(r.app, address);
    await pull(r.app, r.token, { pairedBluetooth: [{ localKey: address }] });
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    const pending = r.request();
    await held(r.bus);
    await vi.advanceTimersByTimeAsync(13_000);
    expect(r.bus.subscriberCount).toBe(0);
    await pending;
    await pull(r.app, r.token, { pairedBluetooth: [{ localKey: address }] });
    await vi.advanceTimersByTimeAsync(3_000);
    const removed = await deleteBluetooth(r.app, printer);
    expect(removed).toMatchObject({
      bluetoothUnpair: {
        commands: [{ agentId: r.agentId, command: { kind: "forget", address } }],
      },
    });
  });

  it("queued USB work refreshes inventory while another printer waits to retry", async () => {
    const r = await rig();
    const printer = await createUsbPrinter(r.app, "returning-usb");
    const network = await createNetworkPrinter(r.app, "192.0.2.16", 9100);
    const failed = await enqueue(network, new Uint8Array([3]));
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    expect((await pull(r.app, r.token)).jobs).toMatchObject([{ id: failed }]);
    const report = await send(r.app, "POST", `/print-api/agent/jobs/${failed}/result`, {
      bearer: r.token,
      body: { status: "failed", error: "printer offline" },
    });
    expect(report.status).toBe(204);
    const id = await enqueue(printer, new Uint8Array([4]));
    const pending = r.request();
    await held(r.bus);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(r.bus.subscriberCount).toBe(0);
    expect((await (await pending).json()).jobs).toEqual([]);
    expect(
      (await pull(r.app, r.token, { visible: [{ transport: "usb", localKey: "returning-usb" }] }))
        .jobs,
    ).toMatchObject([{ id }]);
  });

  it("a Bluetooth command ends the hold with that command", async () => {
    const r = await rig();
    const address = "AA:BB:CC:DD:EE:FF";
    await pull(r.app, r.token, {
      scanned: [{ transport: "bluetooth", localKey: address, printerLike: true }],
    });
    const pending = r.request();
    await held(r.bus);
    const command = await send(
      r.app,
      "POST",
      `/management-api/print-agents/${r.agentId}/bluetooth/pair`,
      {
        cookie: managerCookie,
        body: { address, pin: "1234" },
      },
    );
    expect(command.status).toBe(202);
    expect((await (await pending).json()).bluetoothCommands).toMatchObject([
      { address, kind: "pair" },
    ]);
  });

  it.each([
    ["queued", true],
    ["printing", true],
    ["queued", false],
  ] as const)(
    "office sample %s shortens only its assigned agent's poll (assigned %s)",
    async (state, assigned) => {
      const r = await rig();
      const agentId = assigned ? r.agentId : (await joinAndAccept(r.app, "Other")).agentId;
      const printerId = await insertA4Printer(suite.db, {
        name: "Office",
        host: "192.0.2.9",
        agentId,
      });
      await withTransaction(suite.db, async (tx) => {
        const now = new Date().toISOString();
        const { jobId } = await enqueueA4PrintJob(tx, printerId, null, now);
        if (state === "printing")
          await tx
            .update(printJobs)
            .set({ status: state, claimedBy: agentId, claimedAt: now })
            .where(eq(printJobs.id, jobId));
      });
      vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
      const pending = r.request();
      await held(r.bus);
      await vi.advanceTimersByTimeAsync(2_000);
      const heldAfterTwoSeconds = r.bus.subscriberCount;
      await vi.advanceTimersByTimeAsync(11_000);
      expect((await (await pending).json()).jobs).toEqual([]);
      expect(heldAfterTwoSeconds).toBe(assigned ? 0 : 1);
    },
  );

  it("an office test page wakes a held receipt pull, then can be claimed", async () => {
    const r = await rig();
    const printerId = await insertA4Printer(suite.db, {
      name: "Office",
      host: "192.0.2.9",
      agentId: r.agentId,
    });
    const pending = r.request();
    await held(r.bus);
    const requested = await send(
      r.app,
      "POST",
      `/management-api/page-printers/${printerId}/test-page`,
      { cookie: managerCookie },
    );
    expect(requested.status).toBe(202);
    let answered = false;
    void Promise.resolve(pending).then(() => {
      answered = true;
    });
    await vi.waitFor(() => expect(answered).toBe(true), { timeout: 500 });
    expect((await (await pending).json()).jobs).toEqual([]);
    const claim = await send(r.app, "POST", "/print-api/agent/page-jobs/claim", {
      bearer: r.token,
    });
    expect(claim.status).toBe(200);
    expect((await claim.json()).id).toBe((await requested.json()).id);
  });
});

it("sets only receipts and slips on selected profiles even with a drawer", async () => {
  const [one, two] = await seedDeviceProfiles(suite.db, [
    { name: "Bar", formFactor: "pos" },
    { name: "Terrace", formFactor: "pos" },
  ]);
  const app = mountApp();
  const add = () =>
    send(app, "POST", "/management-api/printers", {
      cookie: managerCookie,
      body: {
        name: "Bar",
        transport: "usb",
        localKey: "bar",
        profileIds: [one!.id],
        hasCashDrawer: true,
      },
    });
  const response = await add();
  expect(response.status).toBe(201);
  const { id } = (await response.json()) as { id: string };
  const lists = (profileId: string) =>
    withTransaction(suite.db, (tx) => readProfilePrinterLists(tx, profileId));
  expect(await lists(one!.id)).toEqual({
    ...emptyPrinterLists(),
    receiptPrinterIds: [id],
    receiptPrinterDefaultId: id,
    paymentSlipPrinterIds: [id],
    paymentSlipPrinterDefaultId: id,
  });
  expect(await lists(two!.id)).toEqual(emptyPrinterLists());
  const selected = await lists(one!.id);
  await withTransaction(suite.db, (tx) =>
    setProfilePrinterLists(tx, one!.id, { ...selected, paymentSlipPrinterDefaultId: null }),
  );
  await suite.db.update(printers).set({ active: false }).where(eq(printers.id, id));
  expect(await (await add()).json()).toMatchObject({ id, outcome: "enabled" });
  expect((await lists(one!.id)).paymentSlipPrinterDefaultId).toBeNull();
});
