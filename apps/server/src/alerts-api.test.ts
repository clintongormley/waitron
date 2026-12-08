// Route authorization over one transaction per request.
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  devices,
  incidents,
  printJobs,
  printers,
  withTransaction,
  type Database,
} from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  seedDevice,
  seedVenue,
  seedVenueSettings,
  seedBusinessDay,
} from "@waitron/db/testing/seed.js";
import { loadKeyRing, putCredential } from "@waitron/credentials";
import { listOpenIncidents, recordIncident } from "@waitron/core";
import {
  hashSessionToken,
  type BuiltInRoleKey,
  resolveManagementSession,
  startManagementSession,
  withPassiveManagementRead,
} from "@waitron/identity";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { MANAGEMENT_COOKIE, type Logger } from "@waitron/server-kit";
import type { AlertSource } from "@waitron/module";
import {
  cardReaders,
  type CardProviderContribution,
  type CardProviderRuntimeDeps,
  type ReaderStatus,
} from "@waitron/payments";
import { AppError, deviceOrigin, jobOrigin, type DeviceId, type Origin } from "@waitron/shared";
import { SUMUP_CARD_PROVIDER } from "@waitron/payments-sumup";
import { mountAlertsApi } from "./alerts-api.js";
import {
  awaitingCertAlertSource,
  contentSuggestionsAlertSource,
  backupAlertSource,
  batteryAlertSource,
  firstStartAlertSource,
  printingAlertSource,
  sealedStateAlertSource,
} from "./alert-sources.js";
import { createTtlCache } from "./ttl-cache.js";
import { clockDisagreesAlertSource } from "./clock-disagrees-alert.js";
import { sharedClockServiceReading } from "./clock-service-reading.js";
import { clockSyncAlertSource } from "./clock-sync-alert.js";
import { createClockWitnessStore } from "./clock-witnesses.js";
import { createAlertRegistry } from "./alerts.js";
import { expectWriteRunsWhileHostHeld, heldClockStatus } from "./testing/held-clock-status.js";
import { clockServiceAnswer } from "./testing/synchronised-box-host.js";
import { ALL_ALERT_CLAIMS } from "./modules.js";
import "./errors.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
let db: Database;
beforeAll(() => {
  db = suite.db;
});

const NOW = new Date("2026-09-14T12:00:00.000Z");
const noopLog: Logger = () => {};

interface Venue {
  deviceId: DeviceId;
  manager: string;
  supervisor: string;
  staff: string;
  admin: string;
}

async function seedVenueWithStaff(): Promise<Venue> {
  await seedVenue(db, {
    name: "Dining room",
    invoiceLocales: ["es-ES"],
  });
  const { deviceId } = await seedDevice(db, { label: "Till 1" });
  const cookie = (role: BuiltInRoleKey, name: string) =>
    withTransaction(db, async (tx) => {
      const [p] = await seedPersons(tx, {
        displayName: name,
        pinHash: fixturePinHash("1234"),
        role,
      });
      const session = await startManagementSession(tx, { method: "password", personId: p!.id });
      return `${MANAGEMENT_COOKIE}=${session.token}`;
    });
  return {
    deviceId,
    manager: await cookie("manager", "Martha"),
    supervisor: await cookie("supervisor", "Simon"),
    staff: await cookie("staff", "Sofia"),
    admin: await cookie("admin", "Anna"),
  };
}

async function raise(
  v: Venue,
  code: string,
  severity: "warning" | "error" = "error",
  origin: Origin = deviceOrigin(v.deviceId),
): Promise<string> {
  return withTransaction(db, async (tx) => {
    await recordIncident(tx, {
      origin,
      error: new AppError(code as never, {} as never),
      severity,
      detectedAt: NOW,
    });
    const open = await listOpenIncidents(tx);
    return open.find((i) => i.code === code)!.id;
  });
}

function appFor(registry = createAlertRegistry({ claims: ALL_ALERT_CLAIMS, sources: [] })): Hono {
  const app = new Hono();
  // Mirror boot.ts: a GET carrying `x-waitron-live: 1` runs under a passive read.
  app.use("*", async (c, next) => {
    if (c.req.method === "GET" && c.req.header("x-waitron-live") === "1") {
      await withPassiveManagementRead(next);
    } else await next();
  });
  mountAlertsApi(
    app,
    {
      db,
      registry,
      now: () => NOW,
    },
    noopLog,
  );
  return app;
}

const get = (app: Hono, path: string, cookie?: string) =>
  app.request(path, { method: "GET", headers: cookie === undefined ? {} : { cookie } });
const post = (app: Hono, path: string, cookie: string) =>
  app.request(path, { method: "POST", headers: { cookie } });

describe("alert routes", () => {
  it("refuses a request with no session", async () => {
    const res = await get(appFor(), "/management-api/alerts");
    expect(res.status).toBe(401);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "management_session.required",
    );
  });

  it("lists open alerts for a manager", async () => {
    const v = await seedVenueWithStaff();
    await raise(v, "payment.bill_settle_failed");
    await raise(v, "chain.verification_failed");
    const res = await get(appFor(), "/management-api/alerts", v.manager);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { visible: boolean; alerts: { code: string }[] };
    expect(body.visible).toBe(true);
    expect(body.alerts.map((a) => a.code).sort()).toEqual([
      "chain.verification_failed",
      "payment.bill_settle_failed",
    ]);
  });

  it("names a device alert's device and a job alert's source", async () => {
    const v = await seedVenueWithStaff();
    await raise(v, "payment.bill_settle_failed");
    await raise(v, "fiscal.registro_rechazado", "error", jobOrigin("fiscal_filing"));
    const app = appFor();
    const body = (await (await get(app, "/management-api/alerts", v.manager)).json()) as {
      alerts: { code: string; source?: string; deviceId?: string | null; deviceName?: string }[];
    };
    const byCode = new Map(body.alerts.map((a) => [a.code, a]));
    expect(byCode.get("payment.bill_settle_failed")).toMatchObject({
      source: "device",
      deviceId: v.deviceId,
      deviceName: "Till 1",
    });
    expect(byCode.get("fiscal.registro_rechazado")).toMatchObject({
      source: "fiscal_filing",
      deviceId: null,
      deviceName: null,
    });
  });

  it("still names a device that was revoked after the alert", async () => {
    const v = await seedVenueWithStaff();
    await raise(v, "payment.bill_settle_failed");
    await db.update(devices).set({ active: false }).where(eq(devices.id, v.deviceId));
    const body = (await (await get(appFor(), "/management-api/alerts", v.manager)).json()) as {
      alerts: { deviceName?: string }[];
    };
    expect(body.alerts.map((a) => a.deviceName)).toEqual(["Till 1"]);
  });

  it("answers not visible and empty to a session holding no alert permission", async () => {
    const v = await seedVenueWithStaff();
    await raise(v, "payment.bill_settle_failed");
    const res = await get(appFor(), "/management-api/alerts", v.staff);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ visible: false, alerts: [] });
  });

  it("marks an incident handled; it moves from open to handled with who and when", async () => {
    const v = await seedVenueWithStaff();
    const id = await raise(v, "payment.bill_settle_failed");
    const app = appFor();
    const res = await post(app, `/management-api/alerts/incidents/${id}/handled`, v.manager);
    expect(res.status).toBe(204);
    expect(
      (
        (await (await get(app, "/management-api/alerts", v.manager)).json()) as {
          alerts: unknown[];
        }
      ).alerts,
    ).toEqual([]);
    const handled = (await (
      await get(app, "/management-api/alerts/handled", v.manager)
    ).json()) as {
      visible: boolean;
      alerts: { key: string; handledBy: string; handledAt: string }[];
    };
    expect(handled.visible).toBe(true);
    expect(handled.alerts).toEqual([
      expect.objectContaining({
        key: `incident:${id}`,
        handledBy: "Martha",
        handledAt: NOW.toISOString(),
      }),
    ]);
  });

  it("succeeds when the incident is already handled", async () => {
    const v = await seedVenueWithStaff();
    const id = await raise(v, "payment.bill_settle_failed");
    const app = appFor();
    expect(
      (await post(app, `/management-api/alerts/incidents/${id}/handled`, v.manager)).status,
    ).toBe(204);
    expect(
      (await post(app, `/management-api/alerts/incidents/${id}/handled`, v.manager)).status,
    ).toBe(204);
  });

  it("refuses a session that sees some alerts to handle an incident in an area it does not hold", async () => {
    // Every real role that sees alerts holds every alert permission today, so this registry puts
    // fiscal. under an admin-only permission: the manager still sees payments and diagnostics.
    const registry = createAlertRegistry({
      claims: [
        { prefix: "fiscal.", area: "fiscal", permission: "node.manage" },
        { prefix: "payment.", area: "payments", permission: "hardware.manage" },
      ],
      sources: [],
    });
    const v = await seedVenueWithStaff();
    const id = await raise(v, "fiscal.registro_rechazado");
    const app = appFor(registry);
    const refused = await post(app, `/management-api/alerts/incidents/${id}/handled`, v.manager);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({
      error: { code: "authorization.not_permitted", params: { permission: "node.manage" } },
    });
    expect(
      (await post(app, `/management-api/alerts/incidents/${id}/handled`, v.admin)).status,
    ).toBe(204);
  });

  it("shows and lets handle only payment alerts to a session holding hardware.manage alone", async () => {
    const v = await seedVenueWithStaff();
    await db.execute(
      sql`update roles set permissions = '["hardware.manage"]' where built_in_key = 'supervisor'`,
    );
    const payment = await raise(v, "payment.bill_settle_failed");
    const others = [
      await raise(v, "fiscal.registro_rechazado"),
      await raise(v, "chain.verification_failed"),
      await raise(v, "clock.jump_detected"),
      await raise(v, "printing.mystery"),
    ];
    const app = appFor();
    const codes = async (path: string) =>
      ((await (await get(app, path, v.supervisor)).json()) as { alerts: { code: string }[] }).alerts
        .map((a) => a.code)
        .sort();
    expect(await codes("/management-api/alerts")).toEqual(["payment.bill_settle_failed"]);

    const expected = ["fiscal.view", "fiscal.view", "fiscal.view", "system.manage"];
    for (const [i, id] of others.entries()) {
      const res = await post(app, `/management-api/alerts/incidents/${id}/handled`, v.supervisor);
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({
        error: { code: "authorization.not_permitted", params: { permission: expected[i] } },
      });
    }
    expect(
      (await post(app, `/management-api/alerts/incidents/${payment}/handled`, v.supervisor)).status,
    ).toBe(204);
    // Handled by the full manager, so the handled list has something to hide from this session.
    for (const id of others)
      expect(
        (await post(app, `/management-api/alerts/incidents/${id}/handled`, v.manager)).status,
      ).toBe(204);
    expect(await codes("/management-api/alerts/handled")).toEqual(["payment.bill_settle_failed"]);
    expect(
      (
        (await (await get(app, "/management-api/alerts/handled", v.manager)).json()) as {
          alerts: unknown[];
        }
      ).alerts,
    ).toHaveLength(5);
  });

  it("shows and lets handle a stuck card refund alert to Refund payments alone, and not to hardware.manage alone", async () => {
    const v = await seedVenueWithStaff();
    await db.execute(
      sql`update roles set permissions = '["sale.refund"]' where built_in_key = 'supervisor'`,
    );
    await db.execute(
      sql`update roles set permissions = '["hardware.manage"]' where built_in_key = 'manager'`,
    );
    const stuck = await raise(v, "payment.tender_refund_unresolved");
    const app = appFor();
    const codes = async (cookie: string) =>
      (
        (await (await get(app, "/management-api/alerts", cookie)).json()) as {
          alerts: { code: string }[];
        }
      ).alerts.map((a) => a.code);
    expect(await codes(v.supervisor)).toEqual(["payment.tender_refund_unresolved"]);
    expect(await codes(v.manager)).toEqual([]);

    const refused = await post(app, `/management-api/alerts/incidents/${stuck}/handled`, v.manager);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({
      error: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
    });
    expect(
      (await post(app, `/management-api/alerts/incidents/${stuck}/handled`, v.supervisor)).status,
    ).toBe(204);
  });

  it("answers alert.not_found to a session holding no alert permission, even for a real id", async () => {
    const v = await seedVenueWithStaff();
    const id = await raise(v, "fiscal.registro_rechazado");
    const res = await post(appFor(), `/management-api/alerts/incidents/${id}/handled`, v.staff);
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("alert.not_found");
  });

  it("answers alert.not_found for an unknown and a malformed id", async () => {
    const a = await seedVenueWithStaff();
    const app = appFor();
    for (const id of ["00000000-0000-4000-8000-000000000000", "not-a-uuid"]) {
      const res = await post(app, `/management-api/alerts/incidents/${id}/handled`, a.manager);
      expect(res.status).toBe(404);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
        "alert.not_found",
      );
    }
  });
});

const postBody = (app: Hono, id: string, cookie: string | undefined, body: string) =>
  app.request(`/management-api/alerts/incidents/${id}/handled`, {
    method: "POST",
    headers: cookie === undefined ? {} : { cookie },
    body,
  });

async function storedIncident(
  id: string,
): Promise<{ acknowledgedAt: string | null; acknowledgedNote: string | null }> {
  const [row] = await db
    .select({
      acknowledgedAt: incidents.acknowledgedAt,
      acknowledgedNote: incidents.acknowledgedNote,
    })
    .from(incidents)
    .where(eq(incidents.id, id));
  return row!;
}

async function expectError(res: Response, status: number, error: unknown): Promise<void> {
  expect(res.status).toBe(status);
  expect(await res.json()).toEqual({ error });
}

describe("a note sent with marking an alert handled", () => {
  const note = (text: unknown) => JSON.stringify({ note: text });

  it("refuses a body that does not parse and leaves the incident open", async () => {
    const v = await seedVenueWithStaff();
    const id = await raise(v, "printing.mystery");
    await expectError(await postBody(appFor(), id, v.manager, '{note:"x"'), 400, {
      code: "management.request_invalid",
      params: { field: "body" },
    });
    expect(await storedIncident(id)).toEqual({ acknowledgedAt: null, acknowledgedNote: null });
  });
  it("refuses a note on any incident as not found, and handles it without one", async () => {
    const v = await seedVenueWithStaff();
    const app = appFor();
    const id = await raise(v, "printing.mystery");
    await expectError(await postBody(app, id, v.manager, note("Paper jam")), 404, {
      code: "alert.not_found",
      params: { id },
    });
    expect(await storedIncident(id)).toEqual({ acknowledgedAt: null, acknowledgedNote: null });
    expect((await postBody(app, id, v.manager, "")).status).toBe(204);
    expect(await storedIncident(id)).toEqual({
      acknowledgedAt: NOW.toISOString(),
      acknowledgedNote: null,
    });
  });

  it("refuses a note of any length as not found", async () => {
    const v = await seedVenueWithStaff();
    const id = await raise(v, "printing.mystery");
    await expectError(await postBody(appFor(), id, v.manager, note("x".repeat(501))), 404, {
      code: "alert.not_found",
      params: { id },
    });
    expect(await storedIncident(id)).toEqual({ acknowledgedAt: null, acknowledgedNote: null });
  });

  it("handles it for a whitespace-only note, an empty body, null, {} and an absent note", async () => {
    const v = await seedVenueWithStaff();
    const app = appFor();
    for (const body of [note("   \n\t "), "", "null", "{}", note(undefined)]) {
      const id = await raise(v, "printing.mystery");
      expect((await postBody(app, id, v.manager, body)).status).toBe(204);
      expect(await storedIncident(id)).toEqual({
        acknowledgedAt: NOW.toISOString(),
        acknowledgedNote: null,
      });
    }
  });

  it("refuses a note that is not a string under the note, and a body that is not an object as the body", async () => {
    const v = await seedVenueWithStaff();
    const app = appFor();
    const id = await raise(v, "printing.mystery");
    for (const body of [note(42), note(null), note(["x"])]) {
      await expectError(await postBody(app, id, v.manager, body), 400, {
        code: "management.request_invalid",
        params: { field: "note" },
      });
    }
    for (const body of ["[]", '"x"', "7"]) {
      await expectError(await postBody(app, id, v.manager, body), 400, {
        code: "management.request_invalid",
        params: { field: "body" },
      });
    }
    expect(await storedIncident(id)).toEqual({ acknowledgedAt: null, acknowledgedNote: null });
  });
});

// A card-provider seat whose only live method reports a 5% battery by default.
function stubCardProvider(
  status: () => Promise<ReaderStatus> = async () => ({ online: true, batteryPercent: 5 }),
): CardProviderContribution {
  const unused = (): never => {
    throw new Error("stubCardProvider: this method is not used by the battery source");
  };
  return {
    providerId: "stub",
    credentialPurpose: "payments.stripe",
    credentialFields: [],
    readerAdd: { kind: "reference", refLabelKey: "x" },
    connect: unused,
    build: unused,
    readers: {
      canUnpair: false,
      list: unused,
      add: unused,
      remove: unused,
      status,
    },
  };
}

const cardRuntimeDeps = (): CardProviderRuntimeDeps => ({
  db,
  ring: {} as never,
});

/**
 * The server-owned ongoing sources, wired as boot does. By default only the printing and battery
 * sources can fire; `backupDisabled`/`awaitingCert` make those two fire too.
 */
function ongoingRegistry(opts: { backupDisabled?: boolean; awaitingCert?: boolean } = {}) {
  return createAlertRegistry({
    claims: ALL_ALERT_CLAIMS,
    sources: [
      backupAlertSource({
        listStatus: async () =>
          opts.backupDisabled ? { configured: false } : { configured: true, destinations: [] },
        outcomes: { failed: new Map() },
        now: () => NOW,
        readStream: () => ({ state: "off" }),
      }),
      sealedStateAlertSource({ failedSince: null, errorCode: null }),
      firstStartAlertSource({ failedSince: null }),
      awaitingCertAlertSource({ current: opts.awaitingCert ?? false }),
      printingAlertSource("serving-box"),
      batteryAlertSource({
        providers: [stubCardProvider()],
        runtimeDeps: cardRuntimeDeps,
        cache: createTtlCache<ReaderStatus>({ ttlMs: 5 * 60_000, now: () => NOW }),
      }),
    ],
  });
}

async function seedLowReader(name = "Card reader"): Promise<void> {
  await db.insert(cardReaders).values({ provider: "stub", providerRef: `ref-${name}`, name });
}

/** A document print job old enough to count as stuck, on an active printer. */
async function seedStuckPrintJob(): Promise<void> {
  await seedVenueSettings(db, {
    name: "Bar",
    invoiceLocales: ["es-ES"],
  });
  await seedBusinessDay(db, {});
  const [printer] = await db
    .insert(printers)
    .values({
      name: "Bar",
      transport: "network_tcp",
      host: "10.0.0.1",
      active: true,
    })
    .returning({ id: printers.id });
  await db.insert(printJobs).values({
    printerId: printer!.id,
    payload: Uint8Array.from([0x01]),
    kind: "document",
    status: "queued",
    attempts: 0,
    createdAt: new Date(NOW.getTime() - 5 * 60_000).toISOString(),
  });
}

const liveGet = (app: Hono, cookie: string) =>
  app.request("/management-api/alerts", {
    method: "GET",
    headers: { cookie, "x-waitron-live": "1" },
  });

describe("ongoing alert sources through the route", () => {
  it("returns a prompt reader's warning beside a timed-out reader within the alerts deadline", async () => {
    const v = await seedVenueWithStaff();
    await seedLowReader("Counter");
    await seedLowReader("Terrace");
    let started!: () => void;
    const entered = new Promise<void>((resolve) => (started = resolve));
    let release!: (status: ReaderStatus) => void;
    const held = new Promise<ReaderStatus>((resolve) => (release = resolve));
    const provider = stubCardProvider();
    provider.readers.status = async (_deps, ref) => {
      if (ref === "ref-Terrace") {
        started();
        return held;
      }
      return { online: true, batteryPercent: 5 };
    };
    const source = batteryAlertSource({
      providers: [provider],
      runtimeDeps: cardRuntimeDeps,
      cache: createTtlCache<ReaderStatus>({ ttlMs: 5 * 60_000, now: () => NOW }),
    });
    const app = appFor(createAlertRegistry({ claims: ALL_ALERT_CLAIMS, sources: [source] }));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const read = get(app, "/management-api/alerts", v.manager);
      await entered;
      await vi.advanceTimersByTimeAsync(45_000);
      const response = await read;
      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        alerts: { code: string; area: string; params: { reader?: string; percent?: number } }[];
      };
      expect(body.alerts).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: "reader.battery_low",
            area: "card_reader",
            params: { reader: "Counter", percent: 5 },
          }),
          expect.objectContaining({
            code: "reader.status_unavailable",
            area: "card_reader",
            params: { reader: "Terrace" },
          }),
        ]),
      );
      expect(body.alerts.some((alert) => alert.code === "alert.source_unavailable")).toBe(false);
    } finally {
      release({ online: true, batteryPercent: 90 });
      vi.useRealTimers();
    }
  });

  it("answers with battery unavailable while a provider status remains held", async () => {
    const v = await seedVenueWithStaff();
    await seedLowReader();
    await raise(v, "payment.bill_settle_failed");
    let entered!: () => void;
    const started = new Promise<void>((resolve) => (entered = resolve));
    let release!: (status: ReaderStatus) => void;
    const held = new Promise<ReaderStatus>((resolve) => (release = resolve));
    const source = batteryAlertSource({
      providers: [
        stubCardProvider(async () => {
          entered();
          return held;
        }),
      ],
      runtimeDeps: cardRuntimeDeps,
      cache: createTtlCache<ReaderStatus>({ ttlMs: 5 * 60_000, now: () => NOW }),
    });
    const app = appFor(createAlertRegistry({ claims: ALL_ALERT_CLAIMS, sources: [source] }));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const result: { body?: { alerts: { code: string; area: string }[] } } = {};
      const read = Promise.resolve(get(app, "/management-api/alerts", v.manager)).then(
        async (res) => {
          result.body = (await res.json()) as typeof result.body;
        },
      );
      await started;
      await vi.advanceTimersByTimeAsync(50_000);
      expect(result.body?.alerts).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: "payment.bill_settle_failed" }),
          expect.objectContaining({ code: "alert.source_unavailable", area: "card_reader" }),
        ]),
      );
      await read;
    } finally {
      release({ online: true, batteryPercent: 5 });
      vi.useRealTimers();
    }
  });

  it("keeps a low-battery reading when a provider status takes 39 seconds", async () => {
    const v = await seedVenueWithStaff();
    await seedLowReader();
    let entered!: () => void;
    const started = new Promise<void>((resolve) => (entered = resolve));
    const source = batteryAlertSource({
      providers: [
        stubCardProvider(async () => {
          entered();
          await new Promise((resolve) => setTimeout(resolve, 39_000));
          return { online: true, batteryPercent: 5 };
        }),
      ],
      runtimeDeps: cardRuntimeDeps,
      cache: createTtlCache<ReaderStatus>({ ttlMs: 5 * 60_000, now: () => NOW }),
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const app = appFor(createAlertRegistry({ claims: ALL_ALERT_CLAIMS, sources: [source] }));
      const read = Promise.resolve(get(app, "/management-api/alerts", v.manager));
      await started;
      await vi.advanceTimersByTimeAsync(39_000);
      const body = (await (await read).json()) as { alerts: { code: string; params: unknown }[] };
      expect(body.alerts).toContainEqual(
        expect.objectContaining({
          code: "reader.battery_low",
          params: { reader: "Card reader", percent: 5 },
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports a SumUp reader's low battery through its real credential read", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const v = await seedVenueWithStaff();
    const ring = loadKeyRing({
      WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
      WAITRON_CREDENTIALS_KEY_VERSION: "1",
    });
    await withTransaction(db, (tx) =>
      putCredential(tx, ring, {
        personId: null,
        purpose: "payments.sumup",
        value: {
          apiKey: "sup_sk_x",
          merchantCode: "MABC123",
        },
      }),
    );
    await db.insert(cardReaders).values({
      provider: "sumup",
      providerRef: "rdr_low",
      name: "Counter",
    });
    const paths: string[] = [];
    const fetch = (async (input: string | URL | Request) => {
      const path = new URL(String(input)).pathname;
      paths.push(path);
      if (path.endsWith("/status"))
        return new Response(
          JSON.stringify({
            data: { status: "ONLINE", battery_level: 5, last_activity: NOW.toISOString() },
          }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          },
        );
      return new Response(JSON.stringify({ id: "rdr_low", status: "paired" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof globalThis.fetch;
    const registry = createAlertRegistry({
      claims: ALL_ALERT_CLAIMS,
      sources: [
        batteryAlertSource({
          providers: [SUMUP_CARD_PROVIDER],
          runtimeDeps: () => ({ db, ring, fetch }),
          cache: createTtlCache<ReaderStatus>({ ttlMs: 5 * 60_000, now: () => NOW }),
        }),
      ],
    });

    const response = await get(appFor(registry), "/management-api/alerts", v.manager);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { alerts: { code: string; params: unknown }[] };
    expect(body.alerts).toContainEqual(
      expect.objectContaining({
        code: "reader.battery_low",
        params: { reader: "Counter", percent: 5 },
      }),
    );
    expect(paths).toContain("/v0.1/merchants/MABC123/readers/rdr_low/status");
  });

  it("filters ongoing sources by permission: hardware.manage sees printing and card_reader alerts", async () => {
    const v = await seedVenueWithStaff();
    await db.execute(
      sql`update roles set permissions = '["hardware.manage"]' where built_in_key = 'supervisor'`,
    );
    await seedLowReader();
    await seedStuckPrintJob();
    const app = appFor(ongoingRegistry({ backupDisabled: true, awaitingCert: true }));

    const managerAreas = (
      (await (await get(app, "/management-api/alerts", v.manager)).json()) as {
        alerts: { area: string }[];
      }
    ).alerts.map((a) => a.area);
    expect(new Set(managerAreas)).toEqual(new Set(["backup", "fiscal", "printing", "card_reader"]));

    const body = (await (await get(app, "/management-api/alerts", v.supervisor)).json()) as {
      alerts: { code: string; area: string }[];
    };
    expect(body.alerts.map((a) => a.area)).toEqual(["printing", "card_reader"]);
    expect(body.alerts.map((a) => a.code)).toEqual(["printer.jobs_waiting", "reader.battery_low"]);
  });

  it("isolates a throwing ongoing source: its area yields exactly one alert.source_unavailable and the others survive", async () => {
    const v = await seedVenueWithStaff();
    const working: AlertSource = {
      area: "printing",
      permission: "hardware.manage",
      read: async () => [
        {
          key: "agent.silent:a1",
          code: "agent.silent",
          params: {},
          severity: "warning",
          since: null,
        },
      ],
    };
    const failing: AlertSource = {
      area: "card_reader",
      permission: "hardware.manage",
      read: async () => {
        throw new Error("stub battery probe failed");
      },
    };
    const registry = createAlertRegistry({ claims: ALL_ALERT_CLAIMS, sources: [working, failing] });
    const body = (await (
      await get(appFor(registry), "/management-api/alerts", v.manager)
    ).json()) as { alerts: { code: string; area: string; params: unknown }[] };

    // The working source's alert is untouched by the other source's failure…
    expect(body.alerts).toContainEqual(
      expect.objectContaining({ code: "agent.silent", area: "printing" }),
    );
    // …and the failing source collapses to a single synthetic naming its own area — not an HTTP error,
    // not silence, and not one-per-attempt.
    expect(body.alerts.filter((a) => a.code === "alert.source_unavailable")).toEqual([
      expect.objectContaining({
        code: "alert.source_unavailable",
        area: "card_reader",
        params: { area: "card_reader" },
      }),
    ]);
  });

  it("waits for the box's time service without holding the write lock", async () => {
    const v = await seedVenueWithStaff();
    const held = heldClockStatus();
    const reading = sharedClockServiceReading({ clockStatus: held.status }, () => NOW);
    const witnesses = createClockWitnessStore({
      wall: () => NOW.getTime(),
      monotonic: () => 0,
    });
    for (const [id, address] of [
      ["till-a", "192.168.10.31"],
      ["till-b", "192.168.10.32"],
    ] as const) {
      witnesses.noteDevice(id, address, NOW.getTime() + 2 * 3_600_000, {
        wallMs: NOW.getTime(),
        monoMs: 0,
      });
    }
    const registry = createAlertRegistry({
      claims: ALL_ALERT_CLAIMS,
      sources: [
        clockSyncAlertSource({ status: reading.read, production: true }),
        clockDisagreesAlertSource(witnesses, reading.read),
      ],
    });
    const response = get(appFor(registry), "/management-api/alerts", v.admin);
    await expectWriteRunsWhileHostHeld(db, held, clockServiceAnswer(false));
    const res = await response;
    expect(res.status).toBe(200);
    const body = (await res.json()) as { alerts: { code: string }[] };
    expect(body.alerts.map((a) => a.code).sort()).toEqual(["clock.disagrees", "clock.sync_off"]);
  });

  it("shows one unavailable alert when transaction and external sources fail in the same area", async () => {
    const v = await seedVenueWithStaff();
    const failing = (readOutsideTransaction: boolean): AlertSource => ({
      area: "card_reader",
      permission: "hardware.manage",
      readOutsideTransaction,
      read: async () => {
        throw new Error("provider unavailable");
      },
    });
    const registry = createAlertRegistry({
      claims: ALL_ALERT_CLAIMS,
      sources: [failing(false), failing(true)],
    });
    const body = (await (
      await get(appFor(registry), "/management-api/alerts", v.manager)
    ).json()) as { alerts: { code: string; area: string }[] };
    expect(body.alerts).toEqual([
      expect.objectContaining({ code: "alert.source_unavailable", area: "card_reader" }),
    ]);
  });

  it("still raises restore.first_start_failed when the backups listing throws", async () => {
    const v = await seedVenueWithStaff();
    const registry = createAlertRegistry({
      claims: ALL_ALERT_CLAIMS,
      sources: [
        backupAlertSource({
          listStatus: async () => {
            throw new Error("backup listing failed");
          },
          outcomes: { failed: new Map() },
          now: () => NOW,
          readStream: () => ({ state: "off" }),
        }),
        firstStartAlertSource({ failedSince: NOW.toISOString() }),
      ],
    });
    const body = (await (
      await get(appFor(registry), "/management-api/alerts", v.manager)
    ).json()) as { alerts: { code: string; area: string }[] };
    expect(body.alerts.map((a) => a.code).sort()).toEqual([
      "alert.source_unavailable",
      "restore.first_start_failed",
    ]);
  });

  it("polls passively: the x-waitron-live GET does not extend the session, an ordinary GET does", async () => {
    const v = await seedVenueWithStaff();
    const app = appFor(ongoingRegistry());
    const sid = v.manager.slice(MANAGEMENT_COOKIE.length + 1);
    // Age the session so a touch would visibly move its expiry.
    const tenMinutesAgo = new Date(Date.now() - 10 * 60_000).toISOString();
    await db.execute(
      sql`update dashboard_sessions set last_seen_at = ${tenMinutesAgo} where token_hash = ${hashSessionToken(sid)}`,
    );
    const expiryOf = () =>
      withTransaction(db, (tx) => resolveManagementSession(tx, sid, { touch: false }));
    const before = (await expiryOf()).expiresAt;

    // The live poll verifies the session but does not slide its idle window.
    expect((await liveGet(app, v.manager)).status).toBe(200);
    expect((await expiryOf()).expiresAt).toBe(before);

    // Control: the same GET without the live header counts as human activity and slides it forward.
    expect((await get(app, "/management-api/alerts", v.manager)).status).toBe(200);
    expect(Date.parse((await expiryOf()).expiresAt)).toBeGreaterThan(Date.parse(before));
  });
});

it("the translation notice source releases the sale write queue before reading", async () => {
  const v = await seedVenueWithStaff();
  const held = heldClockStatus();
  const source = contentSuggestionsAlertSource({ fallbackLanguage: "en", required: [] });
  const read = source.read;
  source.read = async (context) => {
    await held.status();
    return read(context);
  };
  const registry = createAlertRegistry({ claims: ALL_ALERT_CLAIMS, sources: [source] });
  const response = get(appFor(registry), "/management-api/alerts", v.manager);
  try {
    await expectWriteRunsWhileHostHeld(db, held, clockServiceAnswer(false));
  } finally {
    const result = await response;
    expect(result.status).toBe(200);
    expect((await result.json()).alerts).toEqual([]);
  }
});
