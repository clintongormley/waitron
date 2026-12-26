import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { removeBuiltInPermissionForTest, seedPersons } from "@waitron/identity/test/person-rows.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CORE_MIGRATIONS,
  printers,
  printJobs,
  stationPrinterPairs,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedCashSale, seedDeviceProfiles, seedVenue } from "@waitron/db/testing/seed.js";
import { emptyPrinterLists, readProfilePrinterLists } from "@waitron/layouts";
import { startManagementSession } from "@waitron/identity";
import { nodeId as brandNodeId } from "@waitron/shared";
import { createPrinter, enqueuePrintJob } from "@waitron/printing";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { createStation } from "./kitchen.js";
import { acceptPrintAgentJoinRequest } from "./join-requests.js";
import type { Logger } from "./logger.js";
import { createPairingMode } from "./pairing-mode.js";
import { mountPrintApi } from "./print-api.js";
import { createPageTestPages } from "./page-test-pages.js";
import { readPrinterJobSummaries } from "./printer-job-summaries.js";
import { signedMembershipDoc } from "./testing/membership-doc-fixture.js";

import "./errors.js";
import type { TradingContext } from "./trading-context.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  timeoutMs: 60_000,
});

const noopLog: Logger = () => {};
const PRINTABLE = {
  port: 631,
  resourcePath: "/ipp/print",
  printable: true,
  documentFormat: "application/pdf",
  media: "iso_a4_210x297mm",
  resolutionDpi: 600,
  supportedFormats: ["application/pdf", "image/urf"],
} as const;
const UNANSWERED = {
  port: 631,
  resourcePath: "/ipp/print",
  printable: false,
  reason: "invalid_reply",
  supportedFormats: [],
} as const;
/** Text the printer announced; none of it may reach a response or a stored name. */
const ANNOUNCED = { make: "HP", model: "LaserJet Pro M404dn", name: "HP LaserJet secret-floor-3" };

let cfg: TradingContext;
let managerCookie: string;
let staffCookie: string;

beforeEach(async () => {
  await seedVenue(suite.db, {
    name: "Counter",
    invoiceLocales: ["es-ES"],
  });
  cfg = {
    nodeId: brandNodeId(randomUUID()),
    locale: "es-ES",
    simplifiedInvoiceLimit: null,
  };
  const sessions = await withTransaction(suite.db, async (tx) => {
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
    return {
      manager: (await startManagementSession(tx, { method: "password", personId: mgr!.id })).token,
      staff: (await startManagementSession(tx, { method: "password", personId: stf!.id })).token,
    };
  });
  managerCookie = `${MANAGEMENT_COOKIE}=${sessions.manager}`;
  staffCookie = `${MANAGEMENT_COOKIE}=${sessions.staff}`;
});

afterEach(() => {
  vi.restoreAllMocks();
});

function mountApp(testPages = createPageTestPages()): Hono {
  const app = new Hono();
  const pairingMode = createPairingMode();
  pairingMode.open();
  mountPrintApi(
    app,
    {
      db: suite.db,
      cfg,
      pairingMode,
      testPages,
      readMembership: async () => signedMembershipDoc(1, { signerNodeId: "box", nodes: [] }),
      readInvoiceDocument: () => Promise.reject(new Error("No invoice is read here")),
      layOutSaleReceipt: () => Promise.reject(new Error("No receipt is laid out here")),
      venueLocale: "es-ES",
    },
    noopLog,
  );
  return app;
}

async function send(
  app: Hono,
  method: "GET" | "POST" | "PATCH" | "DELETE" | "PUT",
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

async function joinAgent(app: Hono, label: string): Promise<{ agentId: string; token: string }> {
  const res = await send(app, "POST", "/print-api/agent/join", { body: { name: label } });
  expect(res.status).toBe(201);
  const { token, verificationNumber } = (await res.json()) as {
    token: string;
    verificationNumber: string;
  };
  const agentId = token.slice(0, token.indexOf("."));
  await withTransaction(suite.db, async (tx) => {
    const result = await acceptPrintAgentJoinRequest(tx, cfg, agentId, {
      choice: verificationNumber,
    });
    expect(result.ok).toBe(true);
  });
  return { agentId, token };
}

async function scan(app: Hono, token: string, scanned: unknown[]): Promise<void> {
  const res = await send(app, "POST", "/print-api/agent/jobs", {
    bearer: token,
    body: { visible: [], scanned },
  });
  expect(res.status).toBe(200);
}

function officeEntry(host: string, office: unknown = PRINTABLE) {
  return { transport: "network_tcp", host, port: 9100, pagePrinter: true, office, ...ANNOUNCED };
}

function target(agentId: string, host: string, extra: Record<string, unknown> = {}) {
  return { agentId, host, port: PRINTABLE.port, path: PRINTABLE.resourcePath, ...extra };
}

async function register(app: Hono, body: unknown, cookie = managerCookie): Promise<Response> {
  return send(app, "POST", "/management-api/page-printers", { cookie, body });
}

async function registered(app: Hono, body: unknown): Promise<{ id: string; outcome: string }> {
  const res = await register(app, body);
  expect(res.status, await res.clone().text()).toBeLessThan(300);
  return (await res.json()) as { id: string; outcome: string };
}

async function list(app: Hono): Promise<Record<string, unknown>[]> {
  const res = await send(app, "GET", "/management-api/page-printers", { cookie: managerCookie });
  expect(res.status).toBe(200);
  return (await res.json()) as Record<string, unknown>[];
}

async function stored(id: string) {
  const [row] = await suite.db.select().from(printers).where(eq(printers.id, id));
  return row;
}

it("A576 creates enables and repoints only the selected queue", async () => {
  const app = mountApp();
  const a = await joinAgent(app, "Office agent");
  const host = "10.61.20.1";
  const queue = (path: string, report: unknown = { ...PRINTABLE, resourcePath: path }) => ({
    ...officeEntry(host, report),
    port: 631,
    ippOnly: true,
    ipp: { port: 631, resourcePath: path },
  });
  await scan(app, a.token, [queue("/printers/kitchen"), queue("/printers/reception")]);
  const kitchen = await registered(
    app,
    target(a.agentId, host, { path: "/printers/kitchen", name: "Kitchen A4" }),
  );
  const reception = await registered(
    app,
    target(a.agentId, host, { path: "/printers/reception", name: "Reception A4" }),
  );
  expect(kitchen.id).not.toBe(reception.id);
  const disabled = await send(app, "DELETE", `/management-api/page-printers/${kitchen.id}`, {
    cookie: managerCookie,
  });
  expect(disabled.status).toBe(200);
  expect(await stored(reception.id)).toMatchObject({ active: true, agentId: a.agentId });
  expect(
    await registered(app, target(a.agentId, host, { path: "/printers/kitchen", name: "Ignored" })),
  ).toEqual({ id: kitchen.id, outcome: "enabled" });
  const keptKitchen = await stored(kitchen.id);
  const b = await joinAgent(app, "Second agent");
  await scan(app, b.token, [
    queue("/printers/reception", {
      ...PRINTABLE,
      resourcePath: "/printers/reception",
      resolutionDpi: 600,
    }),
  ]);
  expect(
    await registered(
      app,
      target(b.agentId, host, { path: "/printers/reception", name: "Ignored" }),
    ),
  ).toEqual({ id: reception.id, outcome: "repointed" });
  expect(await stored(kitchen.id)).toEqual(keptKitchen);
  expect(await stored(reception.id)).toMatchObject({
    name: "Reception A4",
    agentId: b.agentId,
    resourcePath: "/printers/reception",
    resolutionDpi: 600,
  });
});

async function onePrinter(app: Hono, host = "10.61.0.1") {
  const agent = await joinAgent(app, "Office agent");
  await scan(app, agent.token, [officeEntry(host)]);
  const { id } = await registered(app, target(agent.agentId, host, { name: "Office" }));
  return { ...agent, id, host };
}

describe("page-printer management routes", () => {
  it("refuses every route to a role without hardware.manage, and serves a manager", async () => {
    const app = mountApp();
    const { agentId, id, host } = await onePrinter(app);
    const routes: { method: "GET" | "POST" | "PATCH" | "DELETE"; path: string; body?: unknown }[] =
      [
        { method: "GET", path: "/management-api/page-printers" },
        { method: "POST", path: "/management-api/page-printers", body: target(agentId, host) },
        { method: "PATCH", path: `/management-api/page-printers/${id}`, body: { name: "Renamed" } },
        { method: "GET", path: `/management-api/page-printers/${id}/delete-impact` },
      ];
    for (const route of routes) {
      const refused = await send(app, route.method, route.path, {
        cookie: staffCookie,
        body: route.body,
      });
      expect(refused.status, `${route.method} ${route.path}`).toBe(403);
      expect(await refused.json()).toMatchObject({
        error: { code: "authorization.not_permitted" },
      });
    }
    expect(await stored(id)).toMatchObject({ name: "Office" });

    for (const route of routes) {
      const served = await send(app, route.method, route.path, {
        cookie: managerCookie,
        body: route.body,
      });
      expect(served.status, `${route.method} ${route.path}`).toBeLessThan(300);
    }
    expect(await stored(id)).toMatchObject({ name: "Renamed" });
  });

  it("registers from a fresh entry, taking the capabilities from the agent's report, never the body", async () => {
    const app = mountApp();
    const agent = await joinAgent(app, "Office agent");
    await scan(app, agent.token, [officeEntry("10.61.1.1")]);

    const res = await register(
      app,
      target(agent.agentId, "10.61.1.1", {
        name: "  Office  ",
        documentFormat: "image/urf",
        supportedFormats: ["image/urf"],
        media: "na_letter_8.5x11in",
        resolutionDpi: 300,
        active: false,
      }),
    );
    expect(res.status).toBe(201);
    const { id, outcome } = (await res.json()) as { id: string; outcome: string };
    expect(outcome).toBe("created");
    expect(await stored(id)).toMatchObject({
      name: "Office",
      host: "10.61.1.1",
      port: 631,
      resourcePath: "/ipp/print",
      documentFormat: "application/pdf",
      supportedFormats: ["application/pdf", "image/urf"],
      media: "iso_a4_210x297mm",
      resolutionDpi: 600,
      active: true,
      agentId: agent.agentId,
    });
  });

  it("names the printer after its host when the manager gives no name, never after its announcement", async () => {
    const app = mountApp();
    const agent = await joinAgent(app, "Office agent");
    await scan(app, agent.token, [officeEntry("hp-office.local"), officeEntry("10.61.2.2")]);
    const unnamed = await registered(app, target(agent.agentId, "hp-office.local"));
    const blank = await registered(app, target(agent.agentId, "10.61.2.2", { name: "   " }));
    expect((await stored(unnamed.id))!.name).toBe("hp-office.local");
    expect((await stored(blank.id))!.name).toBe("10.61.2.2");
  });

  it("refuses a register with no matching fresh entry as page_printer.not_found", async () => {
    const app = mountApp();
    const agent = await joinAgent(app, "Office agent");
    const other = await joinAgent(app, "Other agent");
    await scan(app, agent.token, [officeEntry("10.61.3.1")]);
    const misses = [
      target(agent.agentId, "10.61.3.9"),
      target(other.agentId, "10.61.3.1"),
      target(agent.agentId, "10.61.3.1", { port: 632 }),
      target(agent.agentId, "10.61.3.1", { path: "/ipp/other" }),
      target(randomUUID(), "10.61.3.1"),
    ];
    for (const body of misses) {
      const res = await register(app, body);
      expect(res.status, JSON.stringify(body)).toBe(404);
      expect(await res.json()).toEqual({ error: { code: "page_printer.not_found", params: {} } });
    }
    expect(await suite.db.select().from(printers).where(eq(printers.kind, "a4"))).toEqual([]);
  });

  it("matches the entry's host without regard to case", async () => {
    const app = mountApp();
    const agent = await joinAgent(app, "Office agent");
    await scan(app, agent.token, [officeEntry("HP-Office.local")]);
    const { outcome } = await registered(app, target(agent.agentId, "hp-office.LOCAL"));
    expect(outcome).toBe("created");
  });

  it("refuses an entry just past the discovered list's bound, and serves one at it", async () => {
    const app = mountApp();
    const agent = await joinAgent(app, "Office agent");
    const reportedAt = Math.floor(performance.now());
    const elapsed = vi.spyOn(performance, "now").mockReturnValue(reportedAt);
    await scan(app, agent.token, [officeEntry("10.61.4.1")]);

    elapsed.mockReturnValue(reportedAt + 15_001);
    const stale = await register(app, target(agent.agentId, "10.61.4.1"));
    expect(stale.status).toBe(404);
    expect(await stale.json()).toEqual({ error: { code: "page_printer.not_found", params: {} } });

    elapsed.mockReturnValue(reportedAt + 15_000);
    expect((await registered(app, target(agent.agentId, "10.61.4.1"))).outcome).toBe("created");
  });

  it("keeps an entry listed for the longer bound while a discovery window is open", async () => {
    const app = mountApp();
    const agent = await joinAgent(app, "Office agent");
    const reportedAt = Math.floor(performance.now());
    const elapsed = vi.spyOn(performance, "now").mockReturnValue(reportedAt);
    const start = await send(app, "POST", "/management-api/printer-discovery/start", {
      cookie: managerCookie,
    });
    expect(start.status).toBe(200);
    await scan(app, agent.token, [officeEntry("10.61.4.2")]);
    elapsed.mockReturnValue(reportedAt + 30_000);
    expect((await registered(app, target(agent.agentId, "10.61.4.2"))).outcome).toBe("created");
  });

  it("refuses an entry whose printer cannot print an invoice as page_printer.not_printable", async () => {
    const app = mountApp();
    const agent = await joinAgent(app, "Office agent");
    await scan(app, agent.token, [officeEntry("10.61.5.1", UNANSWERED)]);
    const res = await register(app, target(agent.agentId, "10.61.5.1"));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: { code: "page_printer.not_printable", params: {} },
    });
    expect(await suite.db.select().from(printers).where(eq(printers.kind, "a4"))).toEqual([]);
  });

  it("takes a printable report over an unprintable one the same agent sent for the same queue", async () => {
    const app = mountApp();
    const agent = await joinAgent(app, "Office agent");
    await scan(app, agent.token, [
      { ...officeEntry("10.61.5.2", UNANSWERED), port: 631, ippOnly: true },
      officeEntry("10.61.5.2"),
      { ...officeEntry("10.61.5.2", UNANSWERED), port: 9101 },
    ]);
    expect((await registered(app, target(agent.agentId, "10.61.5.2"))).outcome).toBe("created");
  });

  it("takes the agent's latest report for a queue over an older printable one", async () => {
    const app = mountApp();
    const agent = await joinAgent(app, "Office agent");
    const first = Math.floor(performance.now());
    const elapsed = vi.spyOn(performance, "now").mockReturnValue(first);
    await scan(app, agent.token, [officeEntry("10.61.5.3")]);
    elapsed.mockReturnValue(first + 1_000);
    await scan(app, agent.token, [{ ...officeEntry("10.61.5.3", UNANSWERED), port: 631 }]);
    const res = await register(app, target(agent.agentId, "10.61.5.3"));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "page_printer.not_printable" } });
  });

  it("refuses a malformed register body, storing nothing", async () => {
    const app = mountApp();
    const agent = await joinAgent(app, "Office agent");
    await scan(app, agent.token, [officeEntry("10.61.6.1")]);
    const cases: [Record<string, unknown>, string][] = [
      [{ agentId: "not-a-uuid" }, "agentId"],
      [{ host: 7 }, "host"],
      [{ host: "  " }, "host"],
      [{ port: "631" }, "port"],
      [{ port: 6.5 }, "port"],
      [{ path: null }, "path"],
      [{ name: 3 }, "name"],
    ];
    for (const [change, field] of cases) {
      const res = await register(app, { ...target(agent.agentId, "10.61.6.1"), ...change });
      expect(res.status, field).toBe(400);
      expect(await res.json()).toEqual({
        error: { code: "management.request_invalid", params: { field } },
      });
    }
    expect(await suite.db.select().from(printers).where(eq(printers.kind, "a4"))).toEqual([]);
  });

  it("lists each page printer with its recorded agent's id and name, and no announced text", async () => {
    const app = mountApp();
    const { agentId, id } = await onePrinter(app, "10.61.7.1");
    const orphanId = await insertA4Printer(suite.db, {
      name: "Unassigned printer",
      host: "10.61.7.2",
      documentFormat: "image/pwg-raster",
      supportedFormats: ["image/pwg-raster"],
    });

    const res = await send(app, "GET", "/management-api/page-printers", { cookie: managerCookie });
    const text = await res.text();
    for (const announced of Object.values(ANNOUNCED)) expect(text).not.toContain(announced);
    expect(JSON.parse(text)).toEqual([
      {
        id,
        name: "Office",
        host: "10.61.7.1",
        port: 631,
        resourcePath: "/ipp/print",
        documentFormat: "application/pdf",
        supportedFormats: ["application/pdf", "image/urf"],
        media: "iso_a4_210x297mm",
        resolutionDpi: 600,
        active: true,
        agentId,
        agentName: "Office agent",
      },
      {
        id: orphanId,
        name: "Unassigned printer",
        host: "10.61.7.2",
        port: 631,
        resourcePath: "/ipp/print",
        documentFormat: "image/pwg-raster",
        supportedFormats: ["image/pwg-raster"],
        media: "iso_a4_210x297mm",
        resolutionDpi: 300,
        active: true,
        agentId: null,
        agentName: null,
      },
    ]);
  });

  it("adds the held count and latest completed time to the requested office printer summary", async () => {
    const app = mountApp();
    const { id } = await onePrinter(app, "10.61.7.3");
    const idle = await insertA4Printer(suite.db, { name: "Idle", host: "10.61.7.4" });
    const earlier = "2026-11-25T18:13:36.000Z";
    const latest = "2026-11-25T18:15:24.000Z";
    await withTransaction(suite.db, async (tx) => {
      const { saleId } = await seedCashSale(tx);
      const job = { printerId: id, saleId, kind: "a4", pageDocument: "invoice" } as const;
      await tx.insert(printJobs).values([
        { ...job, status: "done", deliveredAt: latest },
        { ...job, status: "printing", printerHold: "paper_out" },
        { ...job, status: "done", deliveredAt: earlier },
      ]);
      const receipt = await createPrinter(tx, {
        name: "Counter",
        transport: "network_tcp",
        host: "10.61.7.5",
        port: 9100,
      });
      await enqueuePrintJob(tx, receipt.id, new Uint8Array([7]), null);
      const summaries = await readPrinterJobSummaries(tx, "a4");
      expect([...summaries.keys()]).toEqual([id]);
    });
    const res = await send(app, "GET", "/management-api/page-printers?jobSummary=1", {
      cookie: managerCookie,
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id,
          pendingJobs: 1,
          lastPrintAt: latest,
          printerHold: "paper_out",
        }),
        expect.objectContaining({ id: idle, pendingJobs: 0, lastPrintAt: null, printerHold: null }),
      ]),
    );
    await suite.db
      .update(printJobs)
      .set({ status: "failed" })
      .where(eq(printJobs.status, "printing"));
    const ended = await send(app, "GET", "/management-api/page-printers?jobSummary=1", {
      cookie: managerCookie,
    });
    expect(ended.status).toBe(200);
    expect(await ended.json()).toContainEqual(
      expect.objectContaining({ id, pendingJobs: 0, printerHold: null }),
    );
  });

  it("includes the hold from an office printer's test page", async () => {
    const testPages = createPageTestPages();
    const app = mountApp(testPages);
    const { id, agentId } = await onePrinter(app, "10.61.7.6");
    testPages.request(id, "es-ES");
    const page = testPages.claim(agentId, [
      { id, agentId, active: true, documentFormat: "application/pdf", resolutionDpi: 600 },
    ]);
    const claim = { deliveryId: page!.id, token: page!.token, generation: 1, holder: agentId };
    expect(testPages.renew(claim, "cover_open")).toBe(true);
    const response = await send(app, "GET", "/management-api/page-printers?jobSummary=1", {
      cookie: managerCookie,
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toContainEqual(
      expect.objectContaining({ id, printerHold: "cover_open" }),
    );
  });

  it("adds only the full-invoice assignment and keeps it when another agent takes over", async () => {
    const [profile] = await seedDeviceProfiles(suite.db, [{ name: "Bar", formFactor: "pos" }]);
    const app = mountApp();
    const first = await joinAgent(app, "First agent");
    const second = await joinAgent(app, "Second agent");
    const host = "10.61.8.4";
    await scan(app, first.token, [officeEntry(host)]);
    const { id } = await registered(
      app,
      target(first.agentId, host, { profileIds: [profile!.id] }),
    );
    const lists = () => withTransaction(suite.db, (tx) => readProfilePrinterLists(tx, profile!.id));
    expect(await lists()).toEqual({ ...emptyPrinterLists(), invoicePrinterIds: [id] });
    await scan(app, second.token, [officeEntry(host)]);
    expect(await registered(app, target(second.agentId, host))).toEqual({
      id,
      outcome: "repointed",
    });
    expect((await stored(id))!.agentId).toBe(second.agentId);
    expect(await lists()).toEqual({ ...emptyPrinterLists(), invoicePrinterIds: [id] });
  });

  it("requires venue.configure to add an office printer with profiles", async () => {
    const [profile] = await seedDeviceProfiles(suite.db, [{ name: "Bar", formFactor: "pos" }]);
    const app = mountApp();
    const agent = await joinAgent(app, "Office agent");
    const host = "10.61.8.6";
    await scan(app, agent.token, [officeEntry(host)]);
    await withTransaction(suite.db, (tx) =>
      removeBuiltInPermissionForTest(tx, "manager", "venue.configure"),
    );

    const response = await register(
      app,
      target(agent.agentId, host, { profileIds: [profile!.id] }),
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      error: { code: "authorization.not_permitted", params: { permission: "venue.configure" } },
    });
    expect(await list(app)).toEqual([]);
    expect(
      await withTransaction(suite.db, (tx) => readProfilePrinterLists(tx, profile!.id)),
    ).toEqual(emptyPrinterLists());
  });

  it("does not register an office printer when a purpose is refused", async () => {
    const [profile] = await seedDeviceProfiles(suite.db, [{ name: "Bar", formFactor: "pos" }]);
    const app = mountApp();
    const agent = await joinAgent(app, "Office agent");
    const host = "10.61.8.5";
    await scan(app, agent.token, [officeEntry(host)]);

    for (const [field, ids] of [
      ["stationIds", [randomUUID()]],
      ["profileIds", [profile!.id, randomUUID()]],
    ] as const) {
      const response = await register(app, target(agent.agentId, host, { [field]: ids }));
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field } },
      });
      expect(await list(app)).toEqual([]);
      expect(
        await withTransaction(suite.db, (tx) => readProfilePrinterLists(tx, profile!.id)),
      ).toEqual(emptyPrinterLists());
    }
  });

  it("re-points an active printer to a new agent's fresh entry at its address, under the same id", async () => {
    const app = mountApp();
    const { id, host } = await onePrinter(app, "10.61.8.1");
    const second = await joinAgent(app, "Second agent");
    await scan(app, second.token, [officeEntry(host)]);

    const res = await register(app, target(second.agentId, host, { name: "Ignored" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id, outcome: "repointed" });
    expect((await list(app))[0]).toMatchObject({
      id,
      name: "Office",
      agentId: second.agentId,
      agentName: "Second agent",
    });
  });

  it("refuses a re-point from a new agent's entry just past the bound, keeping the recorded agent", async () => {
    const app = mountApp();
    const { id, host, agentId } = await onePrinter(app, "10.61.8.2");
    const second = await joinAgent(app, "Second agent");
    const reportedAt = Math.floor(performance.now());
    const elapsed = vi.spyOn(performance, "now").mockReturnValue(reportedAt);
    await scan(app, second.token, [officeEntry(host)]);
    elapsed.mockReturnValue(reportedAt + 15_001);

    const res = await register(app, target(second.agentId, host));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: "page_printer.not_found", params: {} } });
    expect((await stored(id))!.agentId).toBe(agentId);
  });

  it("renames, deletes after an impact read, and adds again only through a fresh entry", async () => {
    const app = mountApp();
    const { id, host, agentId } = await onePrinter(app, "10.61.9.1");

    const renamed = await send(app, "PATCH", `/management-api/page-printers/${id}`, {
      cookie: managerCookie,
      body: { name: "  Reception  " },
    });
    expect(renamed.status).toBe(204);
    expect((await stored(id))!.name).toBe("Reception");

    const impact = await send(app, "GET", `/management-api/page-printers/${id}/delete-impact`, {
      cookie: managerCookie,
    });
    expect(impact.status).toBe(200);
    expect(await impact.json()).toEqual({
      target: { id, name: "Reception" },
      refusals: [],
      ends: [],
      removes: [],
    });
    const refused = await send(app, "DELETE", `/management-api/page-printers/${id}`, {
      cookie: staffCookie,
    });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
    const disabled = await send(app, "DELETE", `/management-api/page-printers/${id}`, {
      cookie: managerCookie,
    });
    expect(disabled.status).toBe(200);
    expect(await disabled.json()).toEqual({
      target: { id, name: "Reception" },
      refusals: [],
      ends: [],
      removes: [],
    });
    expect((await stored(id))!.active).toBe(false);
    expect(await list(app)).toEqual([]);

    const enable = await send(app, "PATCH", `/management-api/page-printers/${id}`, {
      cookie: managerCookie,
      body: { name: "Other printer", active: true },
    });
    expect(enable.status).toBe(400);
    expect(await enable.json()).toEqual({
      error: { code: "management.request_invalid", params: { field: "active" } },
    });
    expect(await stored(id)).toMatchObject({ name: "Reception", active: false });

    const res = await register(app, target(agentId, host, { name: "Ignored" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id, outcome: "enabled" });
    expect(await stored(id)).toMatchObject({ name: "Reception", active: true });
  });

  it("refuses a malformed or empty PATCH, and an unknown id", async () => {
    const app = mountApp();
    const { id } = await onePrinter(app, "10.61.9.3");
    const cases: [unknown, string][] = [
      [{}, "name"],
      [{ name: "  " }, "name"],
      [{ name: 4 }, "name"],
      [{ active: "false" }, "active"],
      [{ active: false }, "active"],
      [{ name: "Changed", active: false }, "active"],
    ];
    for (const [body, field] of cases) {
      const res = await send(app, "PATCH", `/management-api/page-printers/${id}`, {
        cookie: managerCookie,
        body,
      });
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(await res.json()).toEqual({
        error: { code: "management.request_invalid", params: { field } },
      });
    }
    expect(await stored(id)).toMatchObject({ name: "Office", active: true });

    const malformed = await send(app, "PATCH", "/management-api/page-printers/nope", {
      cookie: managerCookie,
      body: { name: "X" },
    });
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toMatchObject({ error: { code: "shared.invalid_id" } });
    for (const body of [{ name: "X" }]) {
      const unknown = await send(app, "PATCH", `/management-api/page-printers/${randomUUID()}`, {
        cookie: managerCookie,
        body,
      });
      expect(unknown.status).toBe(404);
      expect(await unknown.json()).toEqual({
        error: { code: "page_printer.not_found", params: {} },
      });
    }
  });

  it("serves no venue-wide invoice printer route", async () => {
    const app = mountApp();
    const { id } = await onePrinter(app, "10.61.10.1");
    const res = await send(app, "PUT", "/management-api/page-printers/invoice-printer", {
      cookie: managerCookie,
      body: { pagePrinterId: id },
    });
    expect(res.status).toBe(404);
    expect((await list(app))[0]).not.toHaveProperty("invoicePrinter");
  });
});

describe("a page printer is never a receipt printer", () => {
  it("is never listed by GET /management-api/printers", async () => {
    const app = mountApp();
    await onePrinter(app, "10.61.11.1");
    const res = await send(app, "GET", "/management-api/printers", { cookie: managerCookie });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });

  it("is refused by the receipt printer's PATCH and by a station's attach, by domain code", async () => {
    const app = mountApp();
    const { id } = await onePrinter(app, "10.61.11.2");
    const patch = await send(app, "PATCH", `/management-api/printers/${id}`, {
      cookie: managerCookie,
      body: { name: "Receipts" },
    });
    expect(patch.status).toBe(404);
    expect(await patch.json()).toMatchObject({ error: { code: "printer.not_found" } });

    const station = await withTransaction(suite.db, (tx) => createStation(tx, { name: "Grill" }));
    const attach = await send(
      app,
      "POST",
      `/management-api/stations/${station.id}/printers/${id}`,
      { cookie: managerCookie },
    );
    expect(attach.status).toBe(404);
    expect(await attach.json()).toMatchObject({ error: { code: "printer.not_found" } });
    expect(
      await suite.db
        .select({
          stationId: stationPrinterPairs.stationId,
          printerId: stationPrinterPairs.printerId,
        })
        .from(stationPrinterPairs),
    ).toEqual([]);
    expect(await stored(id)).toMatchObject({ name: "Office", active: true });
  });

  it("is refused by Put on every station, by domain code, and joins no station", async () => {
    const app = mountApp();
    const { id } = await onePrinter(app, "10.61.11.3");
    await withTransaction(suite.db, (tx) => createStation(tx, { name: "Grill" }));

    const res = await send(app, "POST", `/management-api/printers/${id}/stations`, {
      cookie: managerCookie,
    });

    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: "printer.not_found" } });
    expect(
      await suite.db
        .select({
          stationId: stationPrinterPairs.stationId,
          printerId: stationPrinterPairs.printerId,
        })
        .from(stationPrinterPairs),
    ).toEqual([]);
  });
});
