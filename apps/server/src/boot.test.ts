import { suggestionEvidence } from "@waitron/menu/test/suggestion-fixture.js";
import { bookingSlot, seedBooking } from "@waitron/bookings/testing/booking-slot.js";
import { seedPerson } from "@waitron/db/testing/seed.js";
import * as verificationRuntime from "./backup-verification-target.js";
import { backupVerificationTargetDigests } from "./backup-verification-protocol.js";
import * as cloudWorkerModule from "./cloud-worker.js";
import * as cloudReplacementModule from "./cloud-replacement.js";
import * as cloudClientModule from "./cloud-client.js";
import { cloudFixture } from "../test/cloud-fixture.js";
import { installationFixture } from "../test/cloud-installation-fixture.js";
import { emergencyReply } from "../test/cloud-emergency-fixture.js";
import { saveSmtpForTest } from "./testing/saved-smtp.js";
import { seedModuleSettings } from "../test/module-settings.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { DECLARATION_PAGE_WORDS } from "./i18n/declaration-page.js";
import { NOT_SET_UP_WORDS } from "./i18n/trust-page.js";
import { writeModuleConfig } from "./module-config.js";
import { ownedHourSetup } from "../test/owned-hour-setup.js";
import { departments } from "@waitron/venue-service";
import { uploadImage } from "@waitron/media";
import { samplePreparedImage } from "@waitron/media/testing/sample-image.js";
import {
  hashPassword,
  hashPin,
  hashSessionToken,
  loginWithPin,
  tillSessions,
  persons,
  startManagementSession,
} from "@waitron/identity";
import { bookings } from "@waitron/bookings";
import { absences } from "@waitron/workforce";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { generateKeyPairSync, randomBytes, randomUUID, X509Certificate } from "node:crypto";
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, isAbsolute, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { and, eq, sql } from "drizzle-orm";
import {
  afterEach,
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";
import { Agent, fetch as undiciFetch } from "undici";
import {
  captureError,
  deviceProfiles,
  kitchenStations,
  printJobs,
  products,
  printers,
  openVenueDatabase,
  readDeploymentEnvironment,
  readMembershipTrustSet,
  readNodeMembership,
  readVenueSettings,
  stampDeployment,
  withTransaction,
  workingOrders,
  billPayments,
  applicationVersion,
  type Database,
  type Transaction,
  type VenueDatabase,
} from "@waitron/db";
import { isAppError } from "@waitron/shared";
import { deleteCredential, loadKeyRing, putCredential } from "@waitron/credentials";
import { emptyDrainResult } from "@waitron/fiscal";
import { seedPendingEnvios } from "@waitron/fiscal-verifactu/test/drain-fixtures.js";
import {
  applyMigrations,
  appliedSchemaVersion,
  expectedSchemaVersion,
  manifestSets,
  migrationOptionsFor,
} from "@waitron/migrations";
import { modulesWithSets, orderedMigrationSets } from "@waitron/module";
import {
  addMember,
  contentSuggestionJobs,
  contentSuggestions,
  createMenu,
  createCategory,
  createProduct,
  menuReleases,
  previewMenu,
  publishMenu,
  queueMenuPublication,
  readMenuStructure,
  readContentLanguages,
  resolveTranslationCells,
  updateProduct,
} from "@waitron/menu";
import { DEFAULT_MIGRATIONS_ROOT, MAX_UPLOAD_BYTES, type StartedServer } from "./boot.js";
import * as fiscalJobs from "./fiscal-jobs.js";
import { ephemeralServerFixture } from "./testing/ephemeral-server-fixture.js";
import { listBoxIpv4 } from "./box-reach.js";
import { ALL_MODULES } from "./modules.js";
import { mintMtlsMaterial } from "@waitron/server-kit/testing/mtls.js";
import { ensureBoxSecrets, tightenTlsDir } from "./box-secrets.js";
import { deleteStreamSettings, writeStreamSettings } from "./stream-host.js";
import { loadNodeIdentity } from "./node-config.js";
import type { TradingContext } from "./trading-context.js";
import { defaultLayout } from "./testing/floor-sets.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import { createHourTestClock } from "./testing/hour-test-clock.js";
import { DEVICE_CLOCK_HEADER, DEV_DEVICE_HEADER } from "./device-session.js";
import { enqueuePrintJob, esc } from "@waitron/printing";
import type { Turns } from "./backup-turns.js";
import { freePort } from "./testing/free-ports.js";
import { retainHttpListener, type RetainedHttpListener } from "./testing/retained-http-listener.js";
import { adoptRetainedListeners } from "./testing/retained-http-adoption.mjs";
import { synchronisedBoxHost } from "./testing/synchronised-box-host.js";
import { peerCertificate } from "./testing/box-tls.js";
import {
  seedDevice,
  seedDeviceProfiles,
  seedWorkingOrder,
  attachStationPrinterForTest,
} from "@waitron/db/testing/seed.js";
import {
  TILL_ENV,
  TRADING_STATE_DIR,
  KEY_ENV,
  seedSharedVenue,
  copyMigrationsRoot,
  freshVenue,
  awaitListening,
  httpsVia,
  POLL_TRIES,
  POLL_INTERVAL_MS,
  poll,
  fetchHealthOk,
  type LogLine,
  withCapturedStdout,
  withMockedKill,
  provisionVenueBody,
  parseEnvLines,
  waitForEvent,
  startFakeSmtp,
  seedTradingVenue,
} from "./testing/boot-harness.js";
import { TEST_PRODUCER, useTestProducer } from "./testing/test-producer.js";

useTestProducer();

vi.mock("./backup-verification-target.js", { spy: true });

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

const { beforeServerStarts, startServer, httpPort, startConfiguredServer } =
  ephemeralServerFixture();
let fixtureDatabase: Database;
let onFixtureRequest: (() => void) | undefined;
const fixtureWrites = new Map<string, (db: Transaction) => Promise<void>>();

// Live fixture writes join the server's queue through its own database handle.
vi.mock("./management-api.js", async (original) => {
  const actual = await original<typeof import("./management-api.js")>();
  return {
    ...actual,
    mountManagementApi: (...args: Parameters<typeof actual.mountManagementApi>) => {
      const [app, deps] = args;
      fixtureDatabase = deps.db;
      app.post("/__test/fixture/:id", async (c) => {
        const write = fixtureWrites.get(c.req.param("id"));
        if (write === undefined) return c.body(null, 404);
        onFixtureRequest?.();
        await withTransaction(deps.db, write);
        return c.body(null, 204);
      });
      return actual.mountManagementApi(...args);
    },
  };
});

async function liveFixture<T>(port: number, write: (db: Transaction) => Promise<T>): Promise<T> {
  const id = randomUUID();
  let result!: T;
  fixtureWrites.set(id, async (db) => {
    result = await write(db);
  });
  try {
    const response = await fetch(`http://127.0.0.1:${port}/__test/fixture/${id}`, {
      method: "POST",
    });
    expect(response.status, await response.text()).toBe(204);
    return result;
  } finally {
    fixtureWrites.delete(id);
  }
}

/**
 * The one test below that provisions a usable `fiscal.aeat` credential needs the AEAT transport to
 * build a real mTLS `Agent`, and `startServer` has no seam to point it at a test double. Mocking
 * `undici`'s `fetch` keeps that SOAP POST inside this process; `Agent` passes through untouched, so
 * the test's `Agent.prototype.close` spy observes a genuine pool. The global `fetch` this file
 * uses against its own server is Node's built-in one, which this mock does not replace.
 */
vi.mock("undici", async (importOriginal) => {
  const actual = await importOriginal<typeof import("undici")>();
  return {
    ...actual,
    fetch: vi.fn(() =>
      Promise.reject(
        new Error("undici fetch disabled in boot.test.ts — see this file's own header comment"),
      ),
    ),
  };
});

/**
 * Passes through to the real queue that `boot.ts` builds, counting the bodies routes hand it and the
 * bodies it starts, and holding every started body on `gate` while a test sets one.
 */
const backupQueue = vi.hoisted(() => ({
  gate: undefined as Promise<void> | undefined,
  handed: 0,
  started: 0,
}));
vi.mock("./backup-turns.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./backup-turns.js")>();
  return {
    ...actual,
    createTurns: (): Turns => {
      const turns = actual.createTurns();
      return (body) => {
        backupQueue.handed += 1;
        return turns(async () => {
          backupQueue.started += 1;
          await backupQueue.gate;
          return body();
        });
      };
    },
  };
});

/** Every clock witness store a boot creates, so a test can read what the server noted in it. */
const witnessStores = vi.hoisted(() => [] as import("./clock-witnesses.js").ClockWitnessStore[]);
vi.mock("./clock-witnesses.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./clock-witnesses.js")>();
  return {
    ...actual,
    createClockWitnessStore: (...args: Parameters<typeof actual.createClockWitnessStore>) => {
      const store = actual.createClockWitnessStore(...args);
      witnessStores.push(store);
      return store;
    },
  };
});

/**
 * `boot.ts` imports `tightenTlsDir` directly, with no injection seam. This spy calls through to the
 * real one, so a test can make the trading start's call refuse without touching `ensureBoxSecrets`,
 * which calls its own module's copy.
 */
vi.mock("./box-secrets.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./box-secrets.js")>();
  return {
    ...actual,
    tightenTlsDir: vi.fn(actual.tightenTlsDir),
  };
});

/**
 * `startServer` end to end: the field mapping in `boot.ts` — `timings.scheduler.*` into
 * `SchedulerDeps`, the `settlementLagMs` conditional spread, the migrations-root default,
 * and the whole `close()` sequence.
 *
 * The suite owns a venue DIRECTORY, because boot needs one and `useVenueDb` does not expose its own.
 * The suite's handle stays open across the file; reads beside a running server are safe in
 * write-ahead mode. Fixture writes while it runs use the server's own handle and queue.
 */

/**
 * The shared, migrated venue directory every boot below points `WAITRON_VENUE_DIR` at, plus the
 * suite's own open handle on it. The suite migrates it, not boot, because the identity rows have to
 * exist before boot reads them.
 */
let migrationsRoot: string;
let sharedVenueDir: string;
let sharedStore: VenueDatabase;
let sharedDb: Database;

/**
 * A venue directory this process cannot open, for the tests whose refusal must fire before any
 * storage is touched. An absent path would not do: `openVenueStore` creates its directory.
 */
const UNOPENABLE_VENUE_DIR = "/dev/null/venue";

beforeAll(async () => {
  sharedVenueDir = await mkdtemp(join(tmpdir(), "waitron-boot-venue-"));
  await applyMigrations(sharedVenueDir, migrationOptionsFor(manifestSets(), null));
  sharedStore = await openVenueDatabase(sharedVenueDir);
  sharedDb = sharedStore.venue;
  await seedSharedVenue(sharedDb);
  migrationsRoot = await mkdtemp(join(tmpdir(), "waitron-boot-migrations-"));
  await copyMigrationsRoot(migrationsRoot);
}, 180_000);

beforeEach(async () => {
  await sharedDb.execute(sql`delete from settings where module = 'modules'`);
  await writeModuleConfig(sharedDb, { overrides: new Map([["fiscal-none", false]]) }, null);
});

// A `beforeAll` that threw before a `mkdtemp` returned must not add an `rm(undefined)` failure beside
// the real one.
afterAll(async () => {
  if (sharedStore !== undefined) await sharedStore.close();
  if (sharedVenueDir !== undefined) await rm(sharedVenueDir, { recursive: true, force: true });
  if (migrationsRoot !== undefined) await rm(migrationsRoot, { recursive: true, force: true });
  await rm(TRADING_STATE_DIR, { recursive: true, force: true });
});

async function waitForPass(state: { lastPassAt: Date | null }): Promise<void> {
  await poll(() => state.lastPassAt ?? undefined);
  expect(state.lastPassAt).not.toBeNull();
}

/** `boot.ts`'s listen-failure handler exits from `process.stdout.write`'s completion callback, a
 * later tick than the logged line, so a test polls for the exit. */
async function waitForExit(exits: readonly (number | undefined)[]): Promise<void> {
  await poll(() => (exits.length === 0 ? undefined : exits.length));
  expect(exits.length).toBeGreaterThan(0);
}

/** Records `process.exit` calls instead of letting the listen-failure handler end the worker. */
async function withMockedExit<T>(fn: (exits: (number | undefined)[]) => Promise<T>): Promise<T> {
  const original = process.exit;
  const exits: (number | undefined)[] = [];
  process.exit = ((code?: number) => {
    exits.push(code);
    return undefined as never;
  }) as typeof process.exit;
  try {
    return await fn(exits);
  } finally {
    process.exit = original;
  }
}

async function assertPassiveManagementReads(port: number): Promise<void> {
  const { personId, departmentId, policy, session } = await liveFixture(port, async (db) => {
    const [person] = await seedPersons(db, {
      displayName: "Passive read probe",
      pinHash: hashPin("1234"),
      role: "manager",
    });
    const personId = person!.id;
    const [department] = await db
      .insert(departments)
      .values({
        name: "Receipt mount probe",
        tradingName: "Probe",
      })
      .returning();
    const departmentId = department!.id;
    const policy = { printTradingName: true } as const;
    const session = await startManagementSession(db, { method: "password", personId });
    return { personId, departmentId, policy, session };
  });
  try {
    // Backdated in JavaScript, in the `toISOString()` spelling `@waitron/identity`'s own writers of
    // this column use, which is what makes the keepalive's staleness comparison a time ordering.
    const BACKDATE_MS = 10 * 60_000;
    const age = async (): Promise<string> => {
      const staleSeenAt = new Date(Date.now() - BACKDATE_MS).toISOString();
      return (
        await liveFixture(port, async (db) =>
          db.execute<{ seen: string }>(
            sql`update dashboard_sessions set last_seen_at = ${staleSeenAt} where token_hash = ${hashSessionToken(session.token)} returning last_seen_at as seen`,
          ),
        )
      ).rows[0]!.seen;
    };
    const seen = async (): Promise<string> =>
      (
        await sharedDb.execute<{ seen: string }>(
          sql`select last_seen_at as seen from dashboard_sessions where token_hash = ${hashSessionToken(session.token)}`,
        )
      ).rows[0]!.seen;
    const cookie = `${MANAGEMENT_COOKIE}=${session.token}`;
    const before = await age();
    const cloud = await fetch(`http://127.0.0.1:${port}/management-api/cloud/status`, {
      headers: { cookie },
    });
    expect(cloud.status).toBe(200);
    expect(await cloud.json()).toMatchObject({ configured: false, state: "not_connected" });
    expect(await seen()).toBe(before);
    const passive = await fetch(`http://127.0.0.1:${port}/management-api/printers`, {
      headers: { cookie, "x-waitron-live": "1" },
    });
    expect(passive.status).toBe(200);
    await passive.text();
    expect(await seen()).toBe(before);
    const normal = await fetch(`http://127.0.0.1:${port}/management-api/printers`, {
      headers: { cookie },
    });
    expect(normal.status).toBe(200);
    await normal.text();
    expect(await seen()).not.toBe(before);
    const beforeMutation = await age();
    const mutation = await fetch(
      `http://127.0.0.1:${port}/management-api/printer-discovery/start`,
      {
        method: "POST",
        headers: { cookie, "x-waitron-live": "1", origin: "https://dashboard.example.com" },
      },
    );
    expect(mutation.status).toBe(200);
    await mutation.text();
    expect(await seen()).not.toBe(beforeMutation);
    const previewUrl = `http://127.0.0.1:${port}/management-api/receipt-preview`;
    const receiptPath = `http://127.0.0.1:${port}/management-api/venue-service/departments/${departmentId}/receipt`;
    const headers = { cookie, "content-type": "application/json" };
    const invalidDescription = await fetch(receiptPath, {
      method: "PUT",
      headers,
      body: JSON.stringify({ receipt: { operationDescription: "" }, policy }),
    });
    expect(invalidDescription.status).toBe(400);
    expect(await invalidDescription.json()).toEqual({
      error: { code: "management.request_invalid", params: { field: "operationDescription" } },
    });
    const previewBody = { departmentId, receipt: { operationDescription: "Probe meals" }, policy };
    const saved = await fetch(receiptPath, {
      method: "PUT",
      headers,
      body: JSON.stringify({ receipt: previewBody.receipt, policy }),
    });
    expect(saved.status).toBe(204);
    const read = await fetch(receiptPath, { headers });
    expect(read.status).toBe(200);
    const model = await read.json();
    expect(model.receipt).toEqual(previewBody.receipt);
    expect(model.policy).toEqual(policy);
    expect(model).not.toHaveProperty("venueDefaults");
    for (const oldRoute of ["receipt", "receipt-settings"]) {
      expect(
        (await fetch(`http://127.0.0.1:${port}/management-api/${oldRoute}`, { headers })).status,
      ).toBe(404);
    }
    const beforePreview = await age();
    const passivePreview = await fetch(previewUrl, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ ...previewBody, passive: true }),
    });
    expect(passivePreview.status).toBe(200);
    await passivePreview.text();
    expect(await seen()).toBe(beforePreview);
    const activePreview = await fetch(previewUrl, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(previewBody),
    });
    expect(activePreview.status).toBe(200);
    const drawn = (await activePreview.json()) as { preview: { text: string } };
    expect(drawn.preview.text).toContain("VERI*FACTU");
    expect(await seen()).not.toBe(beforePreview);
  } finally {
    await liveFixture(port, async (db) => {
      await db
        .update(departments)
        .set({
          receiptText: null,
          receiptLogoImageId: null,
          receiptLogoRasters: null,
          receiptUpdatedAt: null,
        })
        .where(eq(departments.id, departmentId));
      await db.delete(departments).where(eq(departments.id, departmentId));
      await db.execute(sql`delete from dashboard_sessions where person_id = ${personId}`);
      await db.execute(
        sql`delete from activity_log where person_id=${personId} or (subject_kind='person' and subject_id=${personId})`,
      );
      await db.execute(sql`delete from persons where id = ${personId}`);
    });
  }
}

const retained: RetainedHttpListener[] = [];
afterEach(async () => {
  for (const held of retained.splice(0)) if (held.server.listening) await held.close();
  vi.unstubAllEnvs();
});

describe("startServer, against a migrated venue directory", () => {
  it("starts a box with a leftover retired key and ignores it", async () => {
    const port = await freePort();
    const server = await startServer({
      ...KEY_ENV,
      WAITRON_VENUE_DIR: sharedVenueDir,
      WAITRON_HTTP_PORT: String(port),
      WAITRON_MIGRATIONS_DIR: migrationsRoot,
      [["WAITRON", "ACCOUNT", "KEY"].join("_")]: "invalid-retired-key",
    });
    try {
      await awaitListening(httpPort());
    } finally {
      await server.close();
    }
  });

  it("keeps a live fixture behind the server's open transaction", async () => {
    const port = await freePort();
    let server: StartedServer | undefined;
    let release!: () => void;
    let holding: Promise<void> | undefined;
    let writing: Promise<{ id: string }[]> | undefined;
    const id = randomUUID();
    try {
      server = await startServer({
        ...KEY_ENV,
        WAITRON_VENUE_DIR: sharedVenueDir,
        WAITRON_HTTP_PORT: String(port),
        WAITRON_MIGRATIONS_DIR: migrationsRoot,
      });
      await awaitListening(httpPort());
      let acquired!: () => void;
      const locked = new Promise<void>((resolve) => {
        acquired = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      holding = withTransaction(fixtureDatabase, async () => {
        acquired();
        await gate;
      });
      await locked;
      const requested = new Promise<void>((resolve) => {
        onFixtureRequest = resolve;
      });
      let entered = false;
      writing = liveFixture(httpPort(), async (tx) => {
        entered = true;
        const rows = await seedPersons(tx, {
          id,
          displayName: "Queued fixture",
          role: "staff",
          pinHash: hashPin("1234"),
        });
        return rows.map((row) => ({ id: row.id }));
      });
      await requested;
      expect(entered).toBe(false);
      release();
      await holding;
      expect(await writing).toEqual([{ id }]);
      expect(
        await sharedDb
          .select({ displayName: persons.displayName })
          .from(persons)
          .where(eq(persons.id, id)),
      ).toEqual([{ displayName: "Queued fixture" }]);
    } finally {
      onFixtureRequest = undefined;
      release?.();
      await Promise.allSettled([holding, writing]);
      await server?.close();
      beforeServerStarts();
      await sharedDb.delete(persons).where(eq(persons.id, id));
    }
  });

  it("starts the pretend printer in Demo and delivers its jobs", async () => {
    const port = await freePort();
    let server: StartedServer | undefined;
    try {
      server = await startServer({
        ...KEY_ENV,
        WAITRON_VENUE_DIR: sharedVenueDir,
        WAITRON_HTTP_PORT: String(port),
        WAITRON_MIGRATIONS_DIR: migrationsRoot,
        WAITRON_ONBOARDING_INTENT: "demo",
      });
      await awaitListening(httpPort());
      expect(() => beforeServerStarts()).toThrow(
        "write to the venue database before the server starts",
      );
      const [printer] = await sharedDb
        .select({ id: printers.id, active: printers.active })
        .from(printers)
        .where(eq(printers.localKey, "WAITRON-DEMO-PRINTER"));
      expect(printer?.active).toBe(true);
      const { jobId } = await liveFixture(httpPort(), (tx) =>
        enqueuePrintJob(tx, printer!.id, esc().kick().bytes(), null, { kind: "drawer" }),
      );
      await vi.waitFor(async () => {
        const [job] = await sharedDb
          .select({ status: printJobs.status })
          .from(printJobs)
          .where(eq(printJobs.id, jobId));
        expect(job?.status).toBe("done");
      });
    } finally {
      await server?.close();
    }
    expect(() => beforeServerStarts()).not.toThrow();
  });

  it.each([false, true])(
    "serves the first till read with locally warmed hints (corrupt=%s)",
    async (corrupt) => {
      const f = await installationFixture(undefined, {
        emergency: async (_v, saved, _q, res) => {
          const r = (saved.view as { registration: { installationId: string; venueId: string } })
            .registration;
          res.end(
            JSON.stringify(emergencyReply(r.installationId, r.venueId, new Date().toISOString())),
          );
        },
      });
      onTestFinished(() => f.close());
      await f.client.refresh();
      await f.client.emergency(KEY_ENV.WAITRON_MANAGEMENT_ORIGIN);
      if (corrupt)
        await writeFile(join(f.options.stateDir, "cloud/connection.json"), "invalid JSON");
      const restarted = cloudClientModule.createCloudConnection(f.options);
      const factory = vi
        .spyOn(cloudClientModule, "createCloudConnection")
        .mockReturnValue(restarted);
      const job = cloudWorkerModule.cloudConnectionJob;
      const worker = vi
        .spyOn(cloudWorkerModule, "cloudConnectionJob")
        .mockImplementation((options) => ({ ...job(options), applies: () => false }));
      const port = await freePort();
      let server: StartedServer | undefined;
      try {
        await withCapturedStdout(async (lines) => {
          server = await startServer({
            ...KEY_ENV,
            WAITRON_VENUE_DIR: sharedVenueDir,
            WAITRON_HTTP_PORT: String(port),
            WAITRON_MIGRATIONS_DIR: migrationsRoot,
            WAITRON_CLOUD_ORIGIN: "https://cloud.example.test",
          });
          if (corrupt) {
            const line = lines.find((value) => {
              try {
                return JSON.parse(value).event === "cloud.emergency_state_failed";
              } catch {
                return false;
              }
            });
            expect(line).toBeDefined();
            expect(JSON.parse(line!)).toMatchObject({
              level: "warn",
              errorCode: "cloud.state_invalid",
            });
          }
        });
        const response = await fetch(`http://127.0.0.1:${httpPort()}/api/till`);
        expect(response.status).toBe(200);
        const setup = await response.json();
        if (corrupt) expect(setup.cloudEmergency).toBeUndefined();
        else
          expect(setup.cloudEmergency).toMatchObject({
            address: "https://emergency.example.test/",
          });
        const venueName = (await readVenueSettings(sharedDb)).doc.name;
        expect(venueName).not.toBe("");
        expect(await factory.mock.calls[0]![0].readVenueName()).toBe(venueName);
      } finally {
        await server?.close();
        factory.mockRestore();
        worker.mockRestore();
      }
    },
  );

  it.each(["preproduction", "production"] as const)(
    "boots and serves local requests when a saved %s Cloud replacement cannot be resumed",
    async (environment) => {
      const port = await freePort();
      const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-replacement-"));
      const venue = await freshVenue();
      const replacement = vi.spyOn(cloudReplacementModule, "createCloudReplacement");
      let server: StartedServer | undefined;
      try {
        await seedTradingVenue(venue.store.venue);
        await stampDeployment(venue.store.venue, environment);
        await mkdir(join(stateDir, "cloud"), { recursive: true });
        await writeFile(join(stateDir, "cloud/replacement.json"), "corrupt", { mode: 0o600 });
        server = await startServer({
          ...KEY_ENV,
          WAITRON_ENV: environment,
          WAITRON_VENUE_DIR: venue.directory,
          WAITRON_STATE_DIR: stateDir,
          WAITRON_HTTP_PORT: String(port),
          WAITRON_MIGRATIONS_DIR: migrationsRoot,
          WAITRON_CLOUD_ORIGIN: "https://cloud.example.test",
          WAITRON_TUNNEL_CONTROL_DIR: join(stateDir, "tunnel"),
        });
        expect(replacement).toHaveBeenCalledWith(
          expect.objectContaining({ environment, tunnelDir: join(stateDir, "tunnel") }),
        );
        const response = await fetchHealthOk(`http://127.0.0.1:${httpPort()}/health`);
        expect(response.status).toBe(200);
      } finally {
        replacement.mockRestore();
        await server?.close();
        await venue.store.close();
        await rm(venue.directory, { recursive: true, force: true });
        await rm(stateDir, { recursive: true, force: true });
      }
    },
  );

  it("files the saved Demo sign-in through the primary's startup worker", async () => {
    const expiresAt = new Date(Date.now() + 600_000).toISOString();
    const cloud = await cloudFixture(undefined, "test", async (proof, _saved, _req, res) => {
      res.end(
        JSON.stringify({
          requestId: proof[3],
          expiresAt,
          ...(proof[2] === "status"
            ? { state: "account_bound" }
            : {
                state: "complete",
                registration: {
                  venueId: cloud.venueId,
                  installationId: cloud.installationId,
                  organisationId: cloud.organisationId,
                  legalBusinessId: cloud.legalBusinessId,
                },
              }),
        }),
      );
    });
    const venue = await freshVenue();
    const statePath = join(cloud.stateDir, "cloud", "connection.json");
    let server: StartedServer | undefined;
    try {
      await seedTradingVenue(venue.store.venue);
      const { publicKey, privateKey } = generateKeyPairSync("ed25519");
      const requestId = randomUUID();
      await mkdir(join(cloud.stateDir, "cloud"), { mode: 0o700 });
      await writeFile(
        statePath,
        JSON.stringify({
          version: 4,
          origin: cloud.options.origin,
          publicKey: publicKey.export({ type: "spki", format: "der" }).toString("base64url"),
          privateKey: privateKey.export({ type: "pkcs8", format: "der" }).toString("base64url"),
          attempt: {
            kind: "setup",
            setupIntent: "demo",
            phase: "account_bound",
            requestId,
            expiresAt,
            publishedNodeId: TILL_ENV.WAITRON_NODE_ID,
            tab: randomUUID(),
            session: "a".repeat(64),
            state: randomBytes(32).toString("base64url"),
            verifier: randomBytes(32).toString("base64url"),
          },
        }),
        { mode: 0o600 },
      );
      server = await startServer({
        ...KEY_ENV,
        WAITRON_ENV: "dev",
        WAITRON_VENUE_DIR: venue.directory,
        WAITRON_STATE_DIR: cloud.stateDir,
        WAITRON_MIGRATIONS_DIR: migrationsRoot,
        WAITRON_HTTP_PORT: String(await freePort()),
        WAITRON_ONBOARDING_INTENT: "demo",
        WAITRON_CLOUD_ORIGIN: cloud.options.origin,
        WAITRON_DEMO_CLOUD_SIGN_IN: "enabled",
      });
      await vi.waitFor(
        async () => {
          expect(JSON.parse(await readFile(statePath, "utf8"))).toMatchObject({
            version: 2,
            venueId: cloud.venueId,
          });
        },
        { timeout: 10_000 },
      );
      expect(cloud.requests.map(([format, , action]) => [format, action])).toEqual([
        ["waitron-cloud-pair-demo-v1", "status"],
        ["waitron-cloud-pair-demo-v1", "complete"],
      ]);
      expect(cloud.requests[1]?.[7]).toEqual([
        "ES",
        "Main room",
        ["", "", "", "", ""],
        "Route Wiring SL",
      ]);
    } finally {
      await server?.close();
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
      await cloud.close();
    }
  });

  it("boots, pins the tick-clamp mapping, folds settlementLagMs, threads environment, runs a pass, serves /health and shuts down cleanly", async () => {
    const makeDrainJob = vi.spyOn(fiscalJobs, "drainJob");
    onTestFinished(() => {
      makeDrainJob.mockRestore();
    });
    const held = await retainHttpListener();
    retained.push(held);
    const port = held.port;
    const adoption = adoptRetainedListeners([held]);
    // Read back below to show the rotating file sink is wired into `startServer`.
    const logDir = await mkdtemp(join(tmpdir(), "waitron-boot-logs-"));
    const [server, listening] = await withCapturedStdout(async (lines) => {
      const started = await startConfiguredServer(
        {
          ...KEY_ENV,
          WAITRON_VENUE_DIR: sharedVenueDir,
          WAITRON_HTTP_PORT: String(port),
          WAITRON_LOG_DIR: logDir,
          WAITRON_MIGRATIONS_DIR: migrationsRoot,
          // The non-default value: `preproduction` is also what a hardcoded argument would produce.
          WAITRON_ENV: "production",
        },
        {},
        {
          timings: { minTickMs: 1000, maxTickMs: 94327, skipRetryMs: 9000, settlementLagMs: 1000 },
        },
      );
      const listeningEvent = await waitForEvent(lines, "server.listening");
      return [started, listeningEvent] as const;
    }).catch(async (error: unknown) => {
      adoption.restore();
      if (held.server.listening) await held.close();
      throw error;
    });

    try {
      await adoption.bound;
      expect(makeDrainJob.mock.results[0]?.value).toMatchObject({
        minSleepMs: 1000,
        maxSleepMs: 94327,
      });
      await vi.waitFor(() =>
        expect(server.health.readJobs?.()["fiscal.drain"]?.lastRunAt).not.toBeNull(),
      );
      expect(server.health.readJobs?.()["fiscal.drain"]?.nextDueAt).toBeNull();

      // Pins that `config.environment` reaches boot's runtime, not only `loadConfig`'s return value.
      expect(listening.environment).toBe("production");
      expect(listening.port).toBe(port);

      expect(server.health.readJobs?.()).toHaveProperty("backups.scheduled");
      expect(server.health.startedAt).toBeInstanceOf(Date);
      expect(server.health.lastPassAt).not.toBeNull();
      expect(
        Object.values(server.health.duties).every((duty) => duty.consecutiveFailures === 0),
      ).toBe(true);

      const response = await fetchHealthOk(`http://127.0.0.1:${port}/health`);
      expect(response.headers.get("x-waitron-build")).toBeNull();
      const body = (await response.json()) as { ok: boolean; venueHolder: unknown };
      expect(body.ok).toBe(true);
      // The booted server holds its own venue folder, so it reports itself, from the holder file.
      expect(body.venueHolder).toMatchObject({ stale: false });

      // `GET /api/staff` needs no session and, with no staff seeded, answers `[]`; a 404 would mean
      // `mountTillApi` never ran.
      const staff = await fetch(`http://127.0.0.1:${port}/api/staff`);
      expect(staff.status).toBe(200);
      // `requestIdMiddleware` wraps the routes mounted after it.
      expect(staff.headers.get("x-request-id")).toMatch(/^[A-Za-z0-9._-]+$/);
      expect(staff.headers.get("x-waitron-build")).toBe(applicationVersion(process.env));
      expect(await staff.json()).toEqual([]);
      await assertPassiveManagementReads(port);

      // Fully gated, so 401 rather than 404; a 404 would mean `mountMenuApi` never ran.
      const menus = await fetch(`http://127.0.0.1:${port}/management-api/menus`);
      expect(menus.status).toBe(401);
      expect(menus.headers.get("x-waitron-build")).toBe(applicationVersion(process.env));
      expect((await menus.json()) as { error: { code: string } }).toMatchObject({
        error: { code: "management_session.required" },
      });

      const recipe = await fetch(
        `http://127.0.0.1:${port}/management-api/products/${randomUUID()}/recipe`,
      );
      expect(recipe.status).toBe(404);

      const recovery = await fetch(`http://127.0.0.1:${port}/api/box/recovery-bundle`, {
        method: "POST",
      });
      expect(recovery.status).toBe(404);

      const packPasskey = await fetch(
        `http://127.0.0.1:${port}/management-api/session/me/fresh-sign-in/passkey-options`,
        { method: "POST" },
      );
      expect(packPasskey.status).toBe(401);
      expect((await packPasskey.json()) as { error: { code: string } }).toMatchObject({
        error: { code: "management_session.required" },
      });

      const oldPackPasskey = await fetch(
        `http://127.0.0.1:${port}/api/backup/recovery-pack/passkey-options`,
        { method: "POST" },
      );
      expect(oldPackPasskey.status).toBe(404);
      await oldPackPasskey.text();

      // `server.listening` is an `info` event, so the file half of the tee'd logger appended it.
      expect(existsSync(join(logDir, "waitron.log"))).toBe(true);
      const logText = await readFile(join(logDir, "waitron.log"), "utf8");
      expect(logText).toContain('"event":"server.listening"');

      // Trading mode ran boot's one `applyMigrations`, before the mode branch. A consistency check:
      // `beforeAll` pre-migrated this directory, so the from-empty proof is the setup-mode
      // fresh-database test below.
      for (const set of orderedMigrationSets(ALL_MODULES)) {
        const expected = expectedSchemaVersion(set, migrationsRoot);
        // `fiscal-none` owns an EMPTY migration set (it has no tables), so its version is legitimately
        // 0; every other set ships migrations, so `> 0` is the control that a real set was measured.
        if (set.name === "fiscal-none") expect(expected).toBe(0);
        else expect(expected).toBeGreaterThan(0);
        expect(await appliedSchemaVersion(sharedStore, set)).toBe(expected);
      }
    } finally {
      adoption.restore();
      await server.close();
      await rm(logDir, { recursive: true, force: true });
    }

    await expect(server.close()).resolves.toBeUndefined();

    // The listener actually closed: a request against the same port now fails to connect rather
    // than hanging or succeeding against a server that never really stopped.
    await expect(fetch(`http://127.0.0.1:${port}/health`)).rejects.toThrow();
  }, 60_000);

  it.each([
    ["offers Prepare sign-in on a box with only a Cloud address", undefined],
    ["also offers Cloud Demo sign-up once its switch is on, before a key exists", "enabled"],
  ])("%s", async (_name, demoSwitch) => {
    const held = await retainHttpListener();
    retained.push(held);
    const adoption = adoptRetainedListeners([held]);
    const origin = `https://127.0.0.1:${held.port}`;
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-demo-state-"));
    let server: StartedServer | undefined;
    try {
      server = await startConfiguredServer({
        WAITRON_VENUE_DIR: sharedVenueDir,
        WAITRON_HTTP_PORT: String(held.port),
        WAITRON_MIGRATIONS_DIR: migrationsRoot,
        WAITRON_STATE_DIR: stateDir,
        WAITRON_ENV: "preproduction",
        WAITRON_HTTP_LANDING_PORT: "0",
        WAITRON_MANAGEMENT_ORIGIN: origin,
        WAITRON_CLOUD_ORIGIN: "https://cloud.example.test",
        WAITRON_DEMO_CLOUD_SIGN_IN: demoSwitch,
      });
      await adoption.bound;
      const { via, close } = httpsVia(await readFile(join(stateDir, "tls", "ca.crt")));
      try {
        const reply = await fetch(origin + "/setup-api/status", via);
        expect(reply.status).toBe(200);
        const status = await reply.json();
        expect(status).toHaveProperty("cloudSignInAvailable", true);
        expect(status.demoCloudSignInAvailable).toBe(demoSwitch && true);
        await expect(readFile(join(stateDir, "cloud/connection.json"))).rejects.toMatchObject({
          code: "ENOENT",
        });
      } finally {
        await close();
      }
    } finally {
      adoption.restore();
      await server?.close();
      await rm(stateDir, { recursive: true, force: true });
    }
  });

  it("boots in setup mode over HTTPS from a minted self-signed cert, serves /setup-api/status, refuses plain HTTP, and does not mount the trading routes", async () => {
    // A separate state directory keeps the generated setup keys out of the source checkout.
    const port = await freePort();
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-setup-state-"));
    const server = await startServer({
      WAITRON_VENUE_DIR: sharedVenueDir,
      WAITRON_HTTP_PORT: String(port),
      WAITRON_MIGRATIONS_DIR: migrationsRoot,
      WAITRON_STATE_DIR: stateDir,
      WAITRON_ENV: "preproduction",
      WAITRON_HTTP_LANDING_PORT: "0", // No privileged port-80 bind in tests.
    });
    // The leaf carries `127.0.0.1` as an IP SAN, so a loopback dial verifies against the minted CA.
    const ca = await readFile(join(stateDir, "tls", "ca.crt"));
    const { via, close } = httpsVia(ca);
    try {
      // `config.environment` threads through the setup branch into `mountSetup`.
      const publicStatus = await fetch(`https://127.0.0.1:${httpPort()}/public/availability`, via);
      expect(publicStatus.status).toBe(503);
      expect(await publicStatus.json()).toEqual({ available: false });
      const status = await fetch(`https://127.0.0.1:${httpPort()}/setup-api/status`, via);
      expect(status.status).toBe(200);
      expect(await status.json()).toEqual({
        provisioned: false,
        environment: "preproduction",
        needs: ["venue"],
      });

      // The placeholder shell answers any unclaimed path (200 HTML) over HTTPS too.
      const root = await fetch(`https://127.0.0.1:${httpPort()}/`, via);
      expect(root.status).toBe(200);
      expect(root.headers.get("x-waitron-build")).toBe(applicationVersion(process.env));
      expect(root.headers.get("content-type")).toContain("text/html");
      expect(await root.text()).toMatch(/set ?up/i);

      // /health still answers (503: a setup box runs no duty loop); only that it answers is asserted.
      const health = await fetch(`https://127.0.0.1:${httpPort()}/health`, via);
      expect(health.status).toBeLessThan(600);

      // The trading routes are not mounted: /api/staff answers the reset refusal, not the trading
      // roster's JSON.
      const staff = await fetch(`https://127.0.0.1:${httpPort()}/api/staff`, via);
      expect(staff.status).toBe(404);
      expect(staff.headers.get("x-waitron-build")).toBe(applicationVersion(process.env));
      expect(await staff.json()).toEqual({ error: { code: "node.reset", params: {} } });

      const management = await fetch(
        `https://127.0.0.1:${httpPort()}/management-api/session/me`,
        via,
      );
      expect(management.status).toBe(404);
      expect(management.headers.get("x-waitron-build")).toBe(applicationVersion(process.env));
      expect(await management.json()).toEqual({ error: { code: "node.reset", params: {} } });

      expect(await readFile(join(stateDir, "secrets.env"), "utf8")).toMatch(
        /WAITRON_CREDENTIALS_KEY=/,
      );

      // A plain-HTTP dial to the TLS port is torn down.
      await expect(fetch(`http://127.0.0.1:${httpPort()}/setup-api/status`)).rejects.toThrow();
    } finally {
      await server.close();
      await close();
      await rm(stateDir, { recursive: true, force: true });
    }
    // The probe trusts the box's CA, so a still-listening server would answer rather than reject; a
    // CA-blind fetch would reject either way.
    await expect(server.close()).resolves.toBeUndefined();
    const afterClose = httpsVia(ca);
    try {
      await expect(
        fetch(`https://127.0.0.1:${httpPort()}/health`, afterClose.via),
      ).rejects.toThrow();
    } finally {
      await afterClose.close();
    }
  }, 60_000);

  it("boots in trading mode over HTTPS from the box's minted leaf and refuses plain HTTP", async () => {
    // A box never sets `WAITRON_TLS_*`, so trading must fall back to the minted leaf; plain HTTP there
    // gives every phone and till already trusting the box a handshake error. The state dir carries a
    // real minted leaf, the shape a box has after one setup boot.
    const port = await freePort();
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-trading-tls-"));
    await seedModuleSettings(sharedVenueDir, { "fiscal-none": false });
    await ensureBoxSecrets({
      stateDir,
      hostnames: ["waitron.local", "localhost"],
      now: () => new Date(),
    });
    const server = await startServer({
      ...KEY_ENV,
      // Override the shared TRADING_STATE_DIR with this box's own dir — the one holding the leaf.
      WAITRON_STATE_DIR: stateDir,
      WAITRON_VENUE_DIR: sharedVenueDir,
      WAITRON_HTTP_PORT: String(port),
      WAITRON_MIGRATIONS_DIR: migrationsRoot,
      WAITRON_ENV: "preproduction",
      WAITRON_HTTP_LANDING_PORT: "0", // No privileged port-80 bind in tests.
    });
    const ca = await readFile(join(stateDir, "tls", "ca.crt"));
    const { via, close } = httpsVia(ca);
    try {
      const health = await fetchHealthOk(`https://127.0.0.1:${httpPort()}/health`, via);
      expect(health.status).toBe(200);

      const trust = await fetch(`https://127.0.0.1:${httpPort()}/setup/trust`, via);
      expect(trust.status).toBe(200);
      const trustHtml = await trust.text();
      expect(trustHtml).toContain("to this Waitron box");
      expect(trustHtml).not.toContain(NOT_SET_UP_WORDS.en);
      const connection = await fetch(
        `https://127.0.0.1:${httpPort()}/setup/connection?lang=es`,
        via,
      );
      expect(connection.status).toBe(200);
      const connectionHtml = await connection.text();
      expect(connectionHtml).toContain('id="connection-download"');
      expect(connectionHtml).not.toContain(NOT_SET_UP_WORDS.es);
      for (const path of ["/ca.crt", "/setup-api/ca.crt"]) {
        const download = await fetch(`https://127.0.0.1:${httpPort()}${path}`, via);
        expect(download.status).toBe(200);
        expect(await download.text()).toBe(ca.toString());
      }
      expect((await fetch(`https://127.0.0.1:${httpPort()}/setup-api/discovery`, via)).status).toBe(
        404,
      );

      // The control: a plain-HTTP dial to the same port is torn down.
      await expect(fetch(`http://127.0.0.1:${httpPort()}/health`)).rejects.toThrow();
    } finally {
      await server.close();
      await close();
      await rm(stateDir, { recursive: true, force: true });
    }
  }, 60_000);

  describe("a trading start and the box's tls folder", () => {
    async function tradingStateDir(prefix: string): Promise<string> {
      const stateDir = await mkdtemp(join(tmpdir(), prefix));
      await seedModuleSettings(sharedVenueDir, { "fiscal-none": false });
      return stateDir;
    }

    function startTrading(stateDir: string, port: number) {
      return startServer(
        {
          ...KEY_ENV,
          WAITRON_STATE_DIR: stateDir,
          WAITRON_VENUE_DIR: sharedVenueDir,
          WAITRON_HTTP_PORT: String(port),
          WAITRON_MIGRATIONS_DIR: migrationsRoot,
          WAITRON_ENV: "preproduction",
          WAITRON_HTTP_LANDING_PORT: "0",
        },
        {},
      );
    }

    function tightenFailures(lines: readonly string[]): string[] {
      return lines.filter((line) => {
        try {
          return (JSON.parse(line) as LogLine).event === "tls.tighten_failed";
        } catch {
          return false;
        }
      });
    }

    it("makes a group- and world-readable tls folder owner-only", async () => {
      const port = await freePort();
      const stateDir = await tradingStateDir("waitron-boot-tls-mode-");
      await ensureBoxSecrets({ stateDir, hostnames: ["localhost"], now: () => new Date() });
      await chmod(join(stateDir, "tls"), 0o755);
      const server = await startTrading(stateDir, port);
      try {
        expect((await stat(join(stateDir, "tls"))).mode & 0o777).toBe(0o700);
      } finally {
        await server.close();
        await rm(stateDir, { recursive: true, force: true });
      }
    }, 60_000);

    it("leaves a linked tls folder, and the folder it points to, as it found them, and still serves", async () => {
      await withCapturedStdout(async (lines) => {
        const port = await freePort();
        const stateDir = await tradingStateDir("waitron-boot-tls-link-");
        const elsewhere = await mkdtemp(join(tmpdir(), "waitron-boot-tls-elsewhere-"));
        await ensureBoxSecrets({
          stateDir: elsewhere,
          hostnames: ["localhost"],
          now: () => new Date(),
        });
        await chmod(join(elsewhere, "tls"), 0o755);
        await symlink(join(elsewhere, "tls"), join(stateDir, "tls"));
        const server = await startTrading(stateDir, port);
        const { via, close } = httpsVia(await readFile(join(elsewhere, "tls", "ca.crt")));
        try {
          expect((await fetchHealthOk(`https://127.0.0.1:${httpPort()}/health`, via)).status).toBe(
            200,
          );
          expect((await lstat(join(stateDir, "tls"))).isSymbolicLink()).toBe(true);
          expect((await stat(join(elsewhere, "tls"))).mode & 0o777).toBe(0o755);
          expect(tightenFailures(lines)).toEqual([]);
        } finally {
          await server.close();
          await close();
          await rm(stateDir, { recursive: true, force: true });
          await rm(elsewhere, { recursive: true, force: true });
        }
      });
    }, 60_000);

    it("creates no tls folder on a box that has none, and logs no failure for it", async () => {
      await withCapturedStdout(async (lines) => {
        const port = await freePort();
        const stateDir = await tradingStateDir("waitron-boot-tls-none-");
        const server = await startTrading(stateDir, port);
        try {
          expect((await fetchHealthOk(`http://127.0.0.1:${httpPort()}/health`)).status).toBe(200);
          expect(existsSync(join(stateDir, "tls"))).toBe(false);
          expect(tightenFailures(lines)).toEqual([]);
        } finally {
          await server.close();
          await rm(stateDir, { recursive: true, force: true });
        }
      });
    }, 60_000);

    it.each([
      ["rejects", (refusal: Error) => vi.mocked(tightenTlsDir).mockRejectedValueOnce(refusal)],
      [
        "throws before it returns",
        (refusal: Error) =>
          vi.mocked(tightenTlsDir).mockImplementationOnce(() => {
            throw refusal;
          }),
      ],
    ])(
      "logs a failure to tighten it and keeps serving, when the call %s",
      async (_, refuse) => {
        await withCapturedStdout(async (lines) => {
          const port = await freePort();
          const stateDir = await tradingStateDir("waitron-boot-tls-refused-");
          await mkdir(join(stateDir, "tls"));
          refuse(
            Object.assign(new Error(`EPERM: operation not permitted, ${stateDir}`), {
              code: "EPERM",
            }),
          );
          const server = await startTrading(stateDir, port);
          try {
            expect((await fetchHealthOk(`http://127.0.0.1:${httpPort()}/health`)).status).toBe(200);
            const line = await waitForEvent(lines, "tls.tighten_failed");
            expect(line).toMatchObject({ level: "warn", errno: "EPERM" });
            expect(JSON.stringify(line)).not.toContain(stateDir);
          } finally {
            await server.close();
            await rm(stateDir, { recursive: true, force: true });
          }
        });
      },
      60_000,
    );

    it("reissues, before it serves, a leaf that does not name this box", async () => {
      const port = await freePort();
      const stateDir = await tradingStateDir("waitron-boot-tls-leaf-names-");
      await ensureBoxSecrets({ stateDir, hostnames: ["localhost"], now: () => new Date() });
      const server = await startTrading(stateDir, port);
      const ca = await readFile(join(stateDir, "tls", "ca.crt"));
      try {
        await awaitListening(httpPort());
        // A device naming this box and pinning its authority completes the handshake only if the
        // served leaf names it.
        const served = await peerCertificate({
          port: httpPort(),
          ca,
          servername: "box-3333.waitron.local",
        });
        expect(served?.subjectAltName).toContain("DNS:waitron.local");
      } finally {
        await server.close();
        await rm(stateDir, { recursive: true, force: true });
      }
    }, 60_000);

    it("logs a failed reissue and keeps serving the old leaf", async () => {
      await withCapturedStdout(async (lines) => {
        const port = await freePort();
        const stateDir = await tradingStateDir("waitron-boot-tls-leaf-kept-");
        await ensureBoxSecrets({ stateDir, hostnames: ["localhost"], now: () => new Date() });
        await rm(join(stateDir, "tls", "ca.key"));
        const before = await readFile(join(stateDir, "tls", "server.pem"), "utf8");
        const server = await startTrading(stateDir, port);
        const { via, close } = httpsVia(await readFile(join(stateDir, "tls", "ca.crt")));
        try {
          expect((await fetchHealthOk(`https://127.0.0.1:${httpPort()}/health`, via)).status).toBe(
            200,
          );
          const line = await waitForEvent(lines, "tls.leaf_reissue_failed");
          expect(line).toMatchObject({ level: "warn", errno: "ENOENT" });
          expect(JSON.stringify(line)).not.toContain(stateDir);
          expect(await readFile(join(stateDir, "tls", "server.pem"), "utf8")).toBe(before);
        } finally {
          await server.close();
          await close();
          await rm(stateDir, { recursive: true, force: true });
        }
      });
    }, 60_000);
  });

  // The only suite that observes boot's own wiring of the advertised addresses
  // (`box-secrets.test.ts` injects its own `listIpv4`): the override must reach both the leaf on disk
  // and `mountDiscovery`'s deps.
  it("setup mode mints the leaf for WAITRON_BOX_ADDRESSES and serves it as the discovery address", async () => {
    const held = await retainHttpListener();
    const port = held.port;
    const adoption = adoptRetainedListeners([held]);
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-box-addresses-"));
    // A private address inside the box CA's permitted name space that this host is unlikely to hold,
    // so the negative assertion below shows the override, not a resolved interface, is in the SAN.
    const override = "10.1.2.3";
    const server = await startConfiguredServer({
      WAITRON_VENUE_DIR: sharedVenueDir,
      WAITRON_HTTP_PORT: String(port),
      WAITRON_MIGRATIONS_DIR: migrationsRoot,
      WAITRON_STATE_DIR: stateDir,
      WAITRON_ENV: "preproduction",
      WAITRON_HTTP_LANDING_PORT: "0", // No privileged port-80 bind in tests.
      WAITRON_BOX_ADDRESSES: override,
    }).catch(async (error: unknown) => {
      adoption.restore();
      if (held.server.listening) await held.close();
      throw error;
    });
    try {
      await adoption.bound;
      const leaf = new X509Certificate(await readFile(join(stateDir, "tls", "server.pem"), "utf8"));
      const san = leaf.subjectAltName ?? "";
      const ca = await readFile(join(stateDir, "tls", "ca.crt"));
      expect(san).toContain(override);
      // Every address `listBoxIpv4()` finds must be absent, or boot resolved the interfaces despite
      // the override.
      for (const address of listBoxIpv4()) {
        expect(san).not.toContain(address);
      }

      // Discovery reads the override through `mountDiscovery`'s deps, a separate call site from the
      // cert above.
      const { via, close } = httpsVia(ca);
      try {
        const discovery = await fetch(`https://127.0.0.1:${port}/setup-api/discovery`, via);
        expect(discovery.status).toBe(200);
        const body = (await discovery.json()) as { addresses: string[]; qrTarget: string };
        expect(body.addresses).toEqual([override]);
        expect(body.qrTarget).toBe(`https://${override}:${port}`);
      } finally {
        await close();
      }
    } finally {
      adoption.restore();
      await server.close();
      if (held.server.listening) await held.close();
      await rm(stateDir, { recursive: true, force: true });
    }
  }, 60_000);

  it("setup mode migrates every module set from an EMPTY database — boot is the sole migrator", async () => {
    // Boot alone must migrate every module set. The other boot tests share a directory this suite
    // migrated, so their journals are populated whether or not boot's migration ran; this one starts
    // from an empty directory. Setup mode needs no seeded venue, so it is the mode that can boot a
    // fresh database, and the deployment probe that runs before migrations reads `null` on it.
    const port = await freePort();
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-empty-state-"));
    const venueDir = await mkdtemp(join(tmpdir(), "waitron-boot-empty-venue-"));
    let server: StartedServer | undefined;
    let probe: VenueDatabase | undefined;
    try {
      server = await startServer({
        WAITRON_VENUE_DIR: venueDir,
        WAITRON_HTTP_PORT: String(port),
        WAITRON_MIGRATIONS_DIR: migrationsRoot,
        WAITRON_STATE_DIR: stateDir,
        WAITRON_ENV: "preproduction",
        WAITRON_HTTP_LANDING_PORT: "0", // No privileged port-80 bind in tests.
      });

      probe = await openVenueDatabase(venueDir);
      // `expected > 0` is the control: an empty journal would make `0 === 0` pass. `fiscal-none`
      // ships no migrations, so its version is legitimately 0.
      const sets = orderedMigrationSets(ALL_MODULES);
      expect(sets).toHaveLength(manifestSets().length);
      for (const set of sets) {
        const expected = expectedSchemaVersion(set, migrationsRoot);
        if (set.name === "fiscal-none") expect(expected).toBe(0);
        else expect(expected).toBeGreaterThan(0);
        expect(await appliedSchemaVersion(probe, set)).toBe(expected);
      }
    } finally {
      if (probe !== undefined) await probe.close();
      if (server !== undefined) await server.close();
      await rm(stateDir, { recursive: true, force: true });
      await rm(venueDir, { recursive: true, force: true });
    }
  }, 60_000);

  it("trading boot migrates core, reads the modules row, then migrates only the enabled sets", async () => {
    const port = await freePort();
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-modules-filter-state-"));
    const venueDir = await mkdtemp(join(tmpdir(), "waitron-boot-filter-venue-"));
    await seedModuleSettings(venueDir, { bookings: false, "fiscal-none": false });
    const seed = await openVenueDatabase(venueDir);
    try {
      await seedSharedVenue(seed.venue);
    } finally {
      await seed.close();
    }
    await seedModuleSettings(venueDir, { bookings: false, "fiscal-none": false });
    let server: StartedServer | undefined;
    let probe: VenueDatabase | undefined;
    try {
      server = await startServer({
        ...KEY_ENV,
        WAITRON_VENUE_DIR: venueDir,
        WAITRON_HTTP_PORT: String(port),
        WAITRON_MIGRATIONS_DIR: migrationsRoot,
        WAITRON_STATE_DIR: stateDir,
        WAITRON_ENV: "preproduction",
      });
      const response = await fetch(`http://127.0.0.1:${httpPort()}/management-api/bookings`);
      expect(response.status).toBe(404);
      await response.text();
      probe = await openVenueDatabase(venueDir);
      // A scalar subquery answers one row whose column is NULL when the table is missing, where an
      // empty result would also be what a query selecting nothing at all returns.
      const bookingsReg = await probe.venue.execute<{
        reg: string | null;
        bookings: string | null;
        persons: string | null;
      }>(
        sql.raw(
          `select (select name from sqlite_master where type = 'table' and name = '__drizzle_migrations_bookings') as reg, (select name from sqlite_master where type = 'table' and name = 'bookings') as bookings, (select name from sqlite_master where type = 'table' and name = 'persons') as persons`,
        ),
      );
      expect(bookingsReg.rows[0]!.reg).toBeNull();
      expect(bookingsReg.rows[0]!.bookings).toBeNull();
      expect(bookingsReg.rows[0]!.persons).toBe("persons");
      // The filter kept every enabled set: `payments` is enabled by default.
      const payments = modulesWithSets(ALL_MODULES).find((m) => m.name === "payments")!;
      const paymentsExpected = expectedSchemaVersion(payments.migrations, migrationsRoot);
      expect(paymentsExpected).toBeGreaterThan(0);
      expect(await appliedSchemaVersion(probe, payments.migrations)).toBe(paymentsExpected);
      const core = modulesWithSets(ALL_MODULES).find((m) => m.name === "core")!;
      const coreExpected = expectedSchemaVersion(core.migrations, migrationsRoot);
      expect(coreExpected).toBeGreaterThan(0);
      expect(await appliedSchemaVersion(probe, core.migrations)).toBe(coreExpected);
    } finally {
      if (probe !== undefined) await probe.close();
      if (server !== undefined) await server.close();
      await rm(stateDir, { recursive: true, force: true });
      await rm(venueDir, { recursive: true, force: true });
    }
  }, 60_000);

  it("no modules row with both fiscal modules is ambiguous", async () => {
    await sharedDb.execute(sql`delete from settings where module = 'modules'`);
    const outcome = await startServer({
      ...KEY_ENV,
      WAITRON_VENUE_DIR: sharedVenueDir,
      WAITRON_HTTP_PORT: String(await freePort()),
      WAITRON_MIGRATIONS_DIR: migrationsRoot,
      WAITRON_ENV: "preproduction",
    }).then(
      async (server) => {
        await server.close();
        return undefined;
      },
      (error: unknown) => error,
    );
    expect(outcome).toMatchObject({ code: "module.fiscal_slot_ambiguous" });
  }, 60_000);

  it("trading mode logs module.reconcile drift naming a soft-disabled module", async () => {
    // A module the database has migrated but module settings no longer enables is `softDisabled`, and
    // boot logs it at `info`. The shared directory is migrated for every module and seeded, so this
    // boot succeeds.
    const port = await freePort();
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-drift-state-"));
    // `fiscal-none` disabled too, so the fiscal slot resolves to the seeded node's Veri*Factu.
    await seedModuleSettings(sharedVenueDir, { bookings: false, "fiscal-none": false });
    let server: StartedServer | undefined;
    try {
      const [started, reconcileLine] = await withCapturedStdout(async (lines) => {
        const s = await startServer(
          {
            ...KEY_ENV,
            WAITRON_VENUE_DIR: sharedVenueDir,
            WAITRON_HTTP_PORT: String(port),
            WAITRON_MIGRATIONS_DIR: migrationsRoot,
            WAITRON_STATE_DIR: stateDir,
            WAITRON_ENV: "production",
          },
          {},
          { timings: { minTickMs: 50, maxTickMs: 200, skipRetryMs: 100 } },
        );
        const found = await waitForEvent(lines, "module.reconcile");
        return [s, found] as const;
      });
      server = started;
      await awaitListening(httpPort());
      expect(reconcileLine.softDisabled).toEqual(["bookings"]);
      expect(reconcileLine.toMigrate).toEqual([]);
    } finally {
      if (server !== undefined) await server.close();
      await rm(stateDir, { recursive: true, force: true });
    }
  }, 60_000);

  it("refuses a production start of an unreleased bundle before opening the venue — server.unreleased_build", async () => {
    const port = await freePort();
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-unreleased-state-"));
    try {
      const outcome = await startServer(
        {
          ...KEY_ENV,
          WAITRON_HTTP_PORT: String(port),
          WAITRON_MIGRATIONS_DIR: migrationsRoot,
          WAITRON_STATE_DIR: stateDir,
          WAITRON_ENV: "production",
          WAITRON_HTTP_LANDING_PORT: "0", // No privileged port-80 bind in tests.
        },
        {},
        {
          timings: { minTickMs: 50, maxTickMs: 200, skipRetryMs: 100 },
          builtRelease: { bundled: true, version: null },
        },
      ).then(
        async (started) => {
          await started.close();
          return "started";
        },
        (error: unknown) => error,
      );
      expect(outcome).toMatchObject({ code: "server.unreleased_build" });
      expect(existsSync(join(stateDir, "venue", "venue.db"))).toBe(false);
    } finally {
      await rm(stateDir, { recursive: true, force: true });
    }
  }, 60_000);

  it("starts in production from a bundle stamped as a release (the unreleased-build check passes it)", async () => {
    const port = await freePort();
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-released-state-"));
    await seedModuleSettings(sharedVenueDir, { bookings: false, "fiscal-none": false });
    let server: StartedServer | undefined;
    try {
      server = await startServer(
        {
          ...KEY_ENV,
          WAITRON_VENUE_DIR: sharedVenueDir,
          WAITRON_HTTP_PORT: String(port),
          WAITRON_MIGRATIONS_DIR: migrationsRoot,
          WAITRON_STATE_DIR: stateDir,
          WAITRON_ENV: "production",
        },
        {},
        {
          timings: { minTickMs: 50, maxTickMs: 200, skipRetryMs: 100 },
          builtRelease: { bundled: true, version: "1.2.3" },
        },
      );
      await awaitListening(httpPort());
    } finally {
      if (server !== undefined) await server.close();
      await rm(stateDir, { recursive: true, force: true });
    }
  }, 60_000);

  it("refuses a trading boot whose enabled set fills no fiscal slot (fiscal off) — module.fiscal_slot_empty", async () => {
    // The fiscal backend comes from whichever enabled module fills the `fiscal` seat; with neither
    // fiscal-slot member enabled, a trading boot must refuse rather than mount till routes that
    // cannot chain a sale. Disabling only Veri*Factu would leave `fiscal-none` in the slot, and the
    // seeded `verifactu` node would refuse with `fiscal_slot_mismatch` instead.
    const port = await freePort();
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-fiscaloff-state-"));
    try {
      await seedModuleSettings(sharedVenueDir, { "fiscal-verifactu": false, "fiscal-none": false });
      await expect(
        startServer({
          ...KEY_ENV,
          WAITRON_VENUE_DIR: sharedVenueDir,
          WAITRON_HTTP_PORT: String(port),
          WAITRON_MIGRATIONS_DIR: migrationsRoot,
          WAITRON_STATE_DIR: stateDir,
          WAITRON_ENV: "preproduction",
          WAITRON_HTTP_LANDING_PORT: "0", // No privileged port-80 bind in tests.
        }),
      ).rejects.toMatchObject({ code: "module.fiscal_slot_empty" });
    } finally {
      await rm(stateDir, { recursive: true, force: true });
    }
  }, 60_000);

  it.each(["identity", "credentials", "workforce", "staffing"])(
    "refuses a trading boot whose module settings switches %s off — module.mandatory_not_disableable",
    async (name) => {
      const port = await freePort();
      const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-mandatory-state-"));
      let started: Promise<StartedServer> | undefined;
      try {
        await sharedDb.execute(
          sql`update settings set doc = ${JSON.stringify({ modules: { [name]: false, "fiscal-none": false } })} where module = 'modules'`,
        );
        started = startServer({
          ...KEY_ENV,
          WAITRON_VENUE_DIR: sharedVenueDir,
          WAITRON_HTTP_PORT: String(port),
          WAITRON_MIGRATIONS_DIR: migrationsRoot,
          WAITRON_STATE_DIR: stateDir,
          WAITRON_ENV: "preproduction",
          WAITRON_HTTP_LANDING_PORT: "0", // No privileged port-80 bind in tests.
        });
        await expect(started).rejects.toMatchObject({
          code: "module.mandatory_not_disableable",
          params: { module: name },
        });
      } finally {
        // A start that wrongly succeeds is still closed.
        await started?.then(
          (server) => server.close(),
          () => undefined,
        );
        await rm(stateDir, { recursive: true, force: true });
      }
    },
    60_000,
  );

  it("starts a trading boot whose module settings switches workforce-es off", async () => {
    const port = await freePort();
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-workforce-es-off-state-"));
    await seedModuleSettings(sharedVenueDir, { "workforce-es": false, "fiscal-none": false });
    let server: StartedServer | undefined;
    try {
      server = await startServer({
        ...KEY_ENV,
        WAITRON_VENUE_DIR: sharedVenueDir,
        WAITRON_HTTP_PORT: String(port),
        WAITRON_MIGRATIONS_DIR: migrationsRoot,
        WAITRON_STATE_DIR: stateDir,
        WAITRON_ENV: "preproduction",
        WAITRON_HTTP_LANDING_PORT: "0", // No privileged port-80 bind in tests.
      });
      await awaitListening(httpPort());
    } finally {
      if (server !== undefined) await server.close();
      await rm(stateDir, { recursive: true, force: true });
    }
  }, 60_000);

  it("setup mode serves the built setup wizard at / end-to-end when WAITRON_SETUP_APP_DIR is configured", async () => {
    // `config.setupAppDir` threads through boot's setup branch into `mountSetup`'s `mountSpa`, so
    // `GET /` serves the built wizard rather than the inline placeholder.
    const wizardApp = mkdtempSync(join(tmpdir(), "waitron-boot-setup-spa-"));
    writeFileSync(join(wizardApp, "index.html"), "<html>setup-wizard-served-e2e</html>");
    const port = await freePort();
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-setup-spa-state-"));
    const server = await startServer({
      WAITRON_VENUE_DIR: sharedVenueDir,
      WAITRON_HTTP_PORT: String(port),
      WAITRON_MIGRATIONS_DIR: migrationsRoot,
      WAITRON_STATE_DIR: stateDir,
      WAITRON_ENV: "preproduction",
      WAITRON_HTTP_LANDING_PORT: "0", // No privileged port-80 bind in tests.
      WAITRON_SETUP_APP_DIR: wizardApp,
    });
    const ca = await readFile(join(stateDir, "tls", "ca.crt"));
    const { via, close } = httpsVia(ca);
    try {
      const root = await fetch(`https://127.0.0.1:${httpPort()}/`, via);
      expect(root.status).toBe(200);
      expect(root.headers.get("content-type")).toContain("text/html");
      const text = await root.text();
      expect(text).toContain("setup-wizard-served-e2e"); // the built wizard
      expect(text).not.toContain("needs setup"); // NOT the inline placeholder shell

      // The setup API still answers as JSON: the wizard's `mountSpa` catch-all (registered LAST) did not
      // shadow /setup-api/status.
      const publicStatus = await fetch(`https://127.0.0.1:${httpPort()}/public/availability`, via);
      expect(publicStatus.status).toBe(503);
      expect(await publicStatus.json()).toEqual({ available: false });
      const status = await fetch(`https://127.0.0.1:${httpPort()}/setup-api/status`, via);
      expect(status.status).toBe(200);
      expect(await status.json()).toEqual({
        provisioned: false,
        environment: "preproduction",
        needs: ["venue"],
      });
    } finally {
      await server.close();
      await close();
      await rm(stateDir, { recursive: true, force: true });
      rmSync(wizardApp, { recursive: true, force: true }); // guarded teardown (CLAUDE.md §4)
    }
  }, 60_000);

  it("a trading boot serves dashboard pages in place without redirecting to setup", async () => {
    const venue = await freshVenue();
    await seedSharedVenue(venue.store.venue);
    const wizardApp = mkdtempSync(join(tmpdir(), "waitron-boot-trading-setup-spa-"));
    const tillApp = mkdtempSync(join(tmpdir(), "waitron-boot-trading-till-spa-"));
    const dashboardApp = mkdtempSync(join(tmpdir(), "waitron-boot-trading-dashboard-spa-"));
    writeFileSync(join(dashboardApp, "index.html"), "<html>dashboard-page</html>");
    writeFileSync(join(wizardApp, "index.html"), "<html>setup-wizard</html>");
    writeFileSync(join(tillApp, "index.html"), "<html>till-page</html>");
    const port = await freePort();
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-trading-spa-state-"));
    await seedModuleSettings(venue.directory, { "fiscal-none": false });
    const [admin] = await seedPersons(venue.store.venue, {
      displayName: "SPA Admin",
      role: "admin",
    });
    const session = await withTransaction(venue.store.venue, (tx) =>
      startManagementSession(tx, { method: "password", personId: admin!.id }),
    );
    let server: StartedServer | undefined;
    try {
      server = await startServer({
        ...KEY_ENV,
        WAITRON_VENUE_DIR: venue.directory,
        WAITRON_HTTP_PORT: String(port),
        WAITRON_MIGRATIONS_DIR: migrationsRoot,
        WAITRON_STATE_DIR: stateDir,
        WAITRON_ENV: "preproduction",
        WAITRON_HTTP_LANDING_PORT: "0", // No privileged port-80 bind in tests.
        WAITRON_SETUP_APP_DIR: wizardApp,
        WAITRON_TILL_APP_DIR: tillApp,
        WAITRON_DASHBOARD_APP_DIR: dashboardApp,
      });
      const root = await fetch(`http://127.0.0.1:${httpPort()}/`);
      expect(root.status).toBe(200);
      expect(await root.text()).toBe("<html data-box-guides>dashboard-page</html>");
      const pair = await fetch(`http://127.0.0.1:${httpPort()}/management-api/pairing-mode`, {
        headers: { cookie: `${MANAGEMENT_COOKIE}=${session.token}` },
      });
      expect(pair.status).toBe(200);
      expect((await pair.json()).deviceAddress).toBe("https://dashboard.example.com/app/");
      const html = { headers: { Accept: "text/html" }, redirect: "manual" as const };
      const unknown = await fetch(`http://127.0.0.1:${httpPort()}/anything/else`, html);
      expect(unknown.status).toBe(200);
      expect(await unknown.text()).toBe("<html data-box-guides>dashboard-page</html>");
      expect(unknown.headers.get("location")).toBeNull();
      const tabs = await fetch(`http://127.0.0.1:${httpPort()}/app/tabs/counter`, html);
      expect(tabs.status).toBe(200);
      expect(await tabs.text()).toBe("<html>till-page</html>");
    } finally {
      await server?.close();
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
      rmSync(dashboardApp, { recursive: true, force: true });
      await rm(stateDir, { recursive: true, force: true });
      rmSync(wizardApp, { recursive: true, force: true });
      rmSync(tillApp, { recursive: true, force: true });
    }
  }, 60_000);

  it("fails the boot LOUDLY when WAITRON_SETUP_APP_DIR is set but holds no index.html, naming the var", async () => {
    // A configured-but-unbuilt wizard dir fails the boot before storage is touched; were the check to
    // run after the stamp probe, the unopenable venue directory would fail with `ENOTDIR` instead.
    const emptyDir = mkdtempSync(join(tmpdir(), "waitron-boot-setup-noindex-"));
    try {
      let caught: unknown;
      try {
        await startServer(
          {
            WAITRON_VENUE_DIR: UNOPENABLE_VENUE_DIR,
            WAITRON_MIGRATIONS_DIR: migrationsRoot,
            WAITRON_SETUP_APP_DIR: emptyDir,
          },
          {},
          { timings: { minTickMs: 50, maxTickMs: 200, skipRetryMs: 100 } },
        );
      } catch (error) {
        caught = error;
      }
      expect(isAppError(caught)).toBe(true);
      expect(isAppError(caught) && caught.code).toBe("server.config_invalid");
      // Names the env var the operator must fix and a reason CODE, never the path itself — the no-leak,
      // name-the-variable discipline every other `server.config_invalid` follows.
      expect(isAppError(caught) && caught.params).toEqual({
        variable: "WAITRON_SETUP_APP_DIR",
        reason: "missing_index_html",
      });
    } finally {
      rmSync(emptyDir, { recursive: true, force: true }); // guarded teardown (CLAUDE.md §4)
    }
  });

  it.each(["preproduction", "production"] as const)(
    "%s setup boots with v2 Cloud recovery",
    async (environment) => {
      const held = await retainHttpListener();
      const port = held.port;
      const adoption = adoptRetainedListeners([held]);
      const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-cloud-seat-state-"));
      const venueDir = await mkdtemp(join(tmpdir(), "waitron-boot-cloud-seat-venue-"));
      const input = {
        runtime: { release: "test", revision: "a".repeat(40), fingerprint: "b".repeat(64) },
        modules: [
          {
            name: "core",
            packageVersion: "1.0.0",
            requires: {},
            schema: 1,
            migrationTable: "__drizzle_migrations_db",
            migrationDigest: "c".repeat(64),
            semanticsVersion: 1,
            policyDigest: "d".repeat(64),
          },
        ],
      };
      const target = { version: 1 as const, ...input, ...backupVerificationTargetDigests(input) };
      const readTarget = vi.spyOn(verificationRuntime, "currentBackupVerificationTarget");
      const outbound = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
        const { payload } = JSON.parse(String(init?.body));
        const [, , requestId] = JSON.parse(Buffer.from(payload, "base64url").toString());
        return Response.json({
          version: 2,
          requestId,
          state: "awaiting_owner",
          operationId: null,
          expiresAt: new Date(Date.now() + 60000).toISOString(),
        });
      });
      const localFetch = fetch;
      readTarget.mockReturnValue(target);
      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation((url, init) =>
          String(url).startsWith("https://cloud.example.test/")
            ? outbound(url, init)
            : localFetch(url, init),
        );
      let server: StartedServer | undefined;
      try {
        server = await startConfiguredServer({
          WAITRON_VENUE_DIR: venueDir,
          WAITRON_HTTP_PORT: String(port),
          WAITRON_MIGRATIONS_DIR: migrationsRoot,
          WAITRON_STATE_DIR: stateDir,
          WAITRON_ENV: environment,
          WAITRON_CLOUD_ORIGIN: "https://cloud.example.test",
          WAITRON_HTTP_LANDING_PORT: "0",
          ...(environment === "production"
            ? {
                WAITRON_MANAGEMENT_RP_ID: "localhost",
                WAITRON_MANAGEMENT_ORIGIN: `https://localhost:${port}`,
              }
            : {}),
        });
        await adoption.bound;
        const { via, close } = httpsVia(await readFile(join(stateDir, "tls", "ca.crt")));
        try {
          const response = await fetch(
            `https://127.0.0.1:${port}/setup-api/cloud-recovery/status`,
            via,
          );
          expect(response.status).toBe(500);
          const body = await response.json();
          expect(body.error.code).toBe("server.internal");
          const started = await localFetch(
            `https://127.0.0.1:${port}/setup-api/cloud-recovery/start`,
            { ...via, method: "POST" },
          );
          expect(started.status).toBe(200);
          expect(JSON.parse(String(outbound.mock.calls[0]?.[1]?.body))).toMatchObject({
            version: 2,
            target,
          });
          expect(await started.json()).toMatchObject({ version: 2, state: "awaiting_owner" });
          expect(readTarget).toHaveBeenCalledOnce();
        } finally {
          await close();
        }
      } finally {
        readTarget.mockRestore();
        fetchSpy.mockRestore();
        adoption.restore();
        await server?.close();
        if (held.server.listening) await held.close();
        await rm(stateDir, { recursive: true, force: true });
        await rm(venueDir, { recursive: true, force: true });
      }
    },
  );

  it("setup mode serves the discovery JSON, the CA download, and the trust page over HTTPS", async () => {
    // Requests trust the persisted box CA, exercising the real listener and boot route mounting.
    const port = await freePort();
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-disc-"));
    const server = await startServer({
      WAITRON_VENUE_DIR: sharedVenueDir,
      WAITRON_HTTP_PORT: String(port),
      WAITRON_MIGRATIONS_DIR: migrationsRoot,
      WAITRON_STATE_DIR: stateDir,
      WAITRON_ENV: "preproduction",
      WAITRON_HTTP_LANDING_PORT: "0", // No privileged port-80 bind in tests.
    });
    const ca = await readFile(join(stateDir, "tls", "ca.crt"));
    const { via, close } = httpsVia(ca);
    try {
      // The machine-readable discovery document: this box's hostname plus whether its CA is
      // downloadable. `caDownloadAvailable` is TRUE because the shared setup path minted the box's own
      // self-signed CA at <stateDir>/tls/ca.crt (the file `ca` above was just read from).
      const disc = await fetch(`https://127.0.0.1:${httpPort()}/setup-api/discovery`, via);
      expect(disc.status).toBe(200);
      expect(await disc.json()).toMatchObject({
        hostname: "waitron.local",
        caDownloadAvailable: true,
      });

      // The CA download — served as a named attachment so a device can install and trust it.
      const crt = await fetch(`https://127.0.0.1:${httpPort()}/setup-api/ca.crt`, via);
      expect(crt.status).toBe(200);
      expect(crt.headers.get("content-disposition")).toContain("waitron-ca.crt");

      // The server-rendered trust page — HTML, self-contained, over HTTPS.
      const trust = await fetch(`https://127.0.0.1:${httpPort()}/setup/trust`, via);
      expect(trust.status).toBe(200);
      expect(trust.headers.get("content-type")).toContain("text/html");
      expect(await trust.text()).toContain(NOT_SET_UP_WORDS.en);
      const connection = await fetch(
        `https://127.0.0.1:${httpPort()}/setup/connection?lang=es&app=app`,
        via,
      );
      expect(connection.status).toBe(200);
      expect(await connection.text()).toContain(NOT_SET_UP_WORDS.es);

      const guide = await fetch(`https://127.0.0.1:${httpPort()}/help/en/products`, via);
      expect(guide.status).toBe(200);
      expect(guide.headers.get("content-type")).toContain("text/html");
      expect(await guide.text()).toContain('id="variants"');
      // The setup surface's own catch-all would answer this with its 200 placeholder.
      const noGuide = await fetch(`https://127.0.0.1:${httpPort()}/help/en`, via);
      expect(noGuide.status).toBe(404);
      expect(await noGuide.text()).toContain("Page not found");

      const declaration = await fetch(`https://127.0.0.1:${httpPort()}/legal/declaration`, via);
      expect(declaration.status).toBe(404);
      expect(await declaration.text()).toContain(DECLARATION_PAGE_WORDS.en.noneTitle);
      const about = await fetch(`https://127.0.0.1:${httpPort()}/legal/about`, via);
      expect(about.status).toBe(200);
      expect(await about.json()).toMatchObject({ release: null });
    } finally {
      await server.close();
      await close();
      await rm(stateDir, { recursive: true, force: true });
    }
  }, 60_000);

  it("setup mode serves an operator-supplied WAITRON_TLS_* cert while STILL generating its own box secrets", async () => {
    // The operator's `WAITRON_TLS_*` cert is the front door, but `ensureBoxSecrets` runs on every setup
    // boot, so `secrets.env` is still written.
    const port = await freePort();
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-setup-op-tls-"));
    const certDir = await mkdtemp(join(tmpdir(), "waitron-boot-op-cert-"));
    // Signed by a separate, unconstrained CA, as a real operator's would be. The client trusts only
    // that CA, so a completed handshake shows the operator leaf was served.
    const material = mintMtlsMaterial();
    const certFile = join(certDir, "operator.crt");
    const keyFile = join(certDir, "operator.key");
    await writeFile(certFile, material.serverCertPem);
    await writeFile(keyFile, material.serverKeyPem);

    const server = await startServer({
      WAITRON_VENUE_DIR: sharedVenueDir,
      WAITRON_HTTP_PORT: String(port),
      WAITRON_MIGRATIONS_DIR: migrationsRoot,
      WAITRON_STATE_DIR: stateDir,
      WAITRON_TLS_CERT_FILE: certFile,
      WAITRON_TLS_KEY_FILE: keyFile,
      WAITRON_ENV: "preproduction",
      WAITRON_HTTP_LANDING_PORT: "0", // No privileged port-80 bind in tests.
    });
    const { via, close } = httpsVia(material.caPem);
    try {
      const publicStatus = await fetch(`https://127.0.0.1:${httpPort()}/public/availability`, via);
      expect(publicStatus.status).toBe(503);
      expect(await publicStatus.json()).toEqual({ available: false });
      const status = await fetch(`https://127.0.0.1:${httpPort()}/setup-api/status`, via);
      expect(status.status).toBe(200);
      expect(await status.json()).toMatchObject({ provisioned: false });

      // The box still generated its own secrets under operator TLS.
      expect(await readFile(join(stateDir, "secrets.env"), "utf8")).toMatch(
        /WAITRON_CREDENTIALS_KEY=/,
      );

      // The box's own fallback leaf was minted too, so a later boot that drops the operator vars still
      // has a cert to serve.
      expect(existsSync(join(stateDir, "tls", "server.pem"))).toBe(true);
      const discovery = await fetch(`https://127.0.0.1:${httpPort()}/setup-api/discovery`, via);
      expect(await discovery.json()).toMatchObject({ caDownloadAvailable: false });
      for (const path of ["/ca.crt", "/setup-api/ca.crt"]) {
        expect((await fetch(`https://127.0.0.1:${httpPort()}${path}`, via)).status).toBe(404);
      }
      const help = await fetch(`https://127.0.0.1:${httpPort()}/setup/trust`, via);
      expect(await help.text()).not.toContain('download="waitron-ca.crt"');
    } finally {
      await server.close();
      await close();
      await rm(stateDir, { recursive: true, force: true });
      await rm(certDir, { recursive: true, force: true });
    }
  }, 60_000);

  it("setup mode: rejects when startListening fails (missing operator TLS file)", async () => {
    // `config.tls` names files that do not exist, so `startListening` throws inside the setup branch,
    // after it opened `db`. This suite holds the shared folder itself, so the close is checked in
    // `boot.failed-start.test.ts`; only the rejection is asserted here.
    const port = await freePort();
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-setup-tls-missing-"));
    try {
      await expect(
        startServer({
          WAITRON_VENUE_DIR: sharedVenueDir,
          WAITRON_HTTP_PORT: String(port),
          WAITRON_MIGRATIONS_DIR: migrationsRoot,
          WAITRON_STATE_DIR: stateDir,
          // `loadConfig` does not check these paths exist, so the throw comes from reading them.
          WAITRON_TLS_CERT_FILE: join(stateDir, "does-not-exist.crt"),
          WAITRON_TLS_KEY_FILE: join(stateDir, "does-not-exist.key"),
          WAITRON_ENV: "preproduction",
          WAITRON_HTTP_LANDING_PORT: "0", // No privileged port-80 bind in tests.
        }),
      ).rejects.toThrow();
      // `ensureBoxSecrets` runs before `startListening`, so the secrets exist though the boot rejected.
      expect(await readFile(join(stateDir, "secrets.env"), "utf8")).toMatch(
        /WAITRON_CREDENTIALS_KEY=/,
      );
    } finally {
      await rm(stateDir, { recursive: true, force: true });
    }
  }, 60_000);

  it("setup mode: POST /setup-api/provision provisions a demo venue, writes trading.env, stamps preproduction, and requests a restart", async () => {
    // The whole provisioning flow through the real endpoint, on a fresh venue directory:
    // `provisionVenue` stamps the `deployment` singleton and mints a venue, which would pollute the
    // shared one.
    const port = await freePort();
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-provision-state-"));
    const venue = await freshVenue();
    const check = venue.store.venue;
    try {
      await withMockedKill(async (kills) => {
        const server = await startServer({
          WAITRON_VENUE_DIR: venue.directory,
          WAITRON_HTTP_PORT: String(port),
          WAITRON_MIGRATIONS_DIR: migrationsRoot,
          WAITRON_STATE_DIR: stateDir,
          WAITRON_ENV: "preproduction",
          WAITRON_HTTP_LANDING_PORT: "0", // No privileged port-80 bind in tests.
          WAITRON_MANAGEMENT_ORIGIN: "https://box.deli.test",
        });
        const ca = await readFile(join(stateDir, "tls", "ca.crt"));
        const { via, close } = httpsVia(ca);
        try {
          // A valid DEMO venue, no `aeatCert` (a plain demo box files nothing to AEAT).
          const body = {
            mode: "demo",
            venue: provisionVenueBody("60000009R"),
          };
          const response = await fetch(`https://127.0.0.1:${httpPort()}/setup-api/provision`, {
            ...via,
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          });
          expect(response.status).toBe(200);
          const json = (await response.json()) as { provisioned: boolean };
          expect(json.provisioned).toBe(true);

          const [defaultStation] = await check
            .select({ id: kitchenStations.id })
            .from(kitchenStations)
            .where(and(eq(kitchenStations.isDefault, true), eq(kitchenStations.active, true)));
          const profiles = await check
            .select({ kitchenViews: deviceProfiles.kitchenViews })
            .from(deviceProfiles)
            .where(eq(deviceProfiles.formFactor, "kds"));
          expect(profiles).toEqual([
            { kitchenViews: { station: { stationIds: [defaultStation!.id], zoneIds: null } } },
          ]);

          // Parsed, not substring-matched, so a missing key really fails.
          const trading = parseEnvLines(await readFile(join(stateDir, "trading.env"), "utf8"));
          for (const key of ["WAITRON_NODE_ID"]) {
            expect(trading[key]).toBeTruthy();
          }
          expect(trading.WAITRON_ENV).toBe("preproduction");
          expect(trading).not.toHaveProperty(["WAITRON", "ACCOUNT", "KEY"].join("_"));

          expect(await readDeploymentEnvironment(check)).toBe("preproduction");
          const taxpayer = await check.execute<{ n: number }>(
            sql`select cast(count(*) as int) as n from taxpayer`,
          );
          expect(taxpayer.rows[0]!.n).toBe(1);
          const nodes = await check.execute<{ n: number }>(
            sql`select cast(count(*) as int) as n from nodes`,
          );
          expect(nodes.rows[0]!.n).toBe(1);

          // Provisioning established the node's membership identity: its public key makes it the
          // venue's sole trust anchor.
          const trust = await readMembershipTrustSet(check);
          expect(Object.keys(trust)).toHaveLength(1);
          expect(Object.values(trust)[0]).toMatch(/.+/);

          const held = await readNodeMembership(check);
          expect(held?.body.nodes).toEqual([
            {
              nodeId: trading.WAITRON_NODE_ID,
              contactUrl: "https://box.deli.test",
              standing: "serving-primary",
            },
          ]);

          // The restart is requested after the 200 flushes, as a SIGTERM to this process.
          await poll(() => (kills.length > 0 ? kills.length : undefined));
          expect(kills).toEqual([{ pid: process.pid, signal: "SIGTERM" }]);
        } finally {
          await close();
          await server.close();
        }
      });
    } finally {
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
      await rm(stateDir, { recursive: true, force: true });
    }
  }, 60_000);

  it("setup mode: a DEMO provision carrying an AEAT cert is REFUSED (400) — nothing provisioned or sealed", async () => {
    // The AEAT signing cert is meaningful only for a live ES-common venue, so a demo body carrying one
    // is refused before `provision`: the box never seals a real AEAT cert into a preproduction vault.
    // The cert is well-formed, so the refusal is the not-expected gate, not `validateAeatCert`.
    const port = await freePort();
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-provision-reject-state-"));
    const venue = await freshVenue();
    const check = venue.store.venue;
    const material = mintMtlsMaterial();
    try {
      await withMockedKill(async (kills) => {
        const server = await startServer({
          WAITRON_VENUE_DIR: venue.directory,
          WAITRON_HTTP_PORT: String(port),
          WAITRON_MIGRATIONS_DIR: migrationsRoot,
          WAITRON_STATE_DIR: stateDir,
          WAITRON_ENV: "preproduction",
          WAITRON_HTTP_LANDING_PORT: "0", // No privileged port-80 bind in tests.
        });
        const ca = await readFile(join(stateDir, "tls", "ca.crt"));
        const { via, close } = httpsVia(ca);
        try {
          const body = {
            mode: "demo",
            venue: provisionVenueBody("60000011A"),
            aeatCert: {
              pfxBase64: material.clientPfx.toString("base64"),
              passphrase: material.clientPassphrase,
            },
          };
          const response = await fetch(`https://127.0.0.1:${httpPort()}/setup-api/provision`, {
            ...via,
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          });
          expect(response.status).toBe(400);
          const json = (await response.json()) as {
            error: { code: string; params: { field?: string } };
          };
          expect(json.error.code).toBe("setup.request_invalid");
          expect(json.error.params.field).toBe("aeatCert");

          const taxpayer = await check.execute<{ n: number }>(
            sql`select cast(count(*) as int) as n from taxpayer`,
          );
          expect(taxpayer.rows[0]!.n).toBe(0);
          const sealed = await check.execute<{ n: number }>(
            sql`select cast(count(*) as int) as n from venue_credentials where purpose = 'fiscal.aeat'`,
          );
          expect(sealed.rows[0]!.n).toBe(0);

          await delay(50);
          expect(kills).toEqual([]);
        } finally {
          await close();
          await server.close();
        }
      });
    } finally {
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
      await rm(stateDir, { recursive: true, force: true });
    }
  }, 60_000);

  it("setup mode: an accepted fiscal test lets LIVE ES-common seal its certificate, stamp production and restart", async () => {
    // A live ES-common venue files to AEAT, so its cert is expected: an accepted fiscal test
    // authorizes activation, and provisioning seals the cert through the fiscal contribution's
    // `provisioningSecret.seal` seat with the `ring` boot reads back off `secrets.env`. The drain is
    // replaced with one accepted record, so no AEAT call is made.
    //
    // The box boots preproduction, yet the live provision stamps production: `provisionVenue` stamps
    // the endpoint's mode-derived environment, not `config.environment`.
    const port = await freePort();
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-provision-live-seal-state-"));
    const venue = await freshVenue();
    const check = venue.store.venue;
    const material = mintMtlsMaterial();
    const fiscal = ALL_MODULES.find((module) => module.fiscal?.id === "verifactu")!.fiscal!;
    const drain = vi
      .spyOn(fiscal, "drain")
      .mockResolvedValue({ ...emptyDrainResult(), recordsSubmitted: 1, recordsAccepted: 1 });
    try {
      const release = await import("@waitron/fiscal-verifactu/src/hour-release.js");
      vi.spyOn(release, "readHourRelease").mockReturnValue({
        instantMs: Date.parse("2026-10-15T00:00:00Z"),
        committedAt: "2026-10-15T00:00:00.000Z",
        sourceCommit: "a".repeat(40),
        generator: "scripts/generate-hour-release.mjs:v1",
        generatorSha256: "b".repeat(64),
      });
      const testClock = createHourTestClock(Date.now());
      const clocks = await import("@waitron/fiscal-verifactu/src/hour-clock-time-service.js");
      vi.spyOn(clocks, "observeTimeServiceHourClock").mockImplementation(async () => ({
        source: "internet",
        result: "usable",
        instantMs: testClock.wall(),
        uncertaintyMs: 500,
        wallStartedMs: testClock.wall(),
        wallFinishedMs: testClock.wall(),
        monotonicStartedMs: testClock.monotonic(),
        monotonicFinishedMs: testClock.monotonic(),
      }));
      await withMockedKill(async (kills) => {
        const server = await startServer(
          {
            WAITRON_VENUE_DIR: venue.directory,
            WAITRON_HTTP_PORT: String(port),
            WAITRON_MIGRATIONS_DIR: migrationsRoot,
            WAITRON_STATE_DIR: stateDir,
            WAITRON_ENV: "preproduction",
            WAITRON_HTTP_LANDING_PORT: "0", // No privileged port-80 bind in tests.
          },
          {},
          { testClock },
        );
        const ca = await readFile(join(stateDir, "tls", "ca.crt"));
        const { via, close } = httpsVia(ca);
        try {
          const draft = provisionVenueBody("60000013M");
          const owned = await ownedHourSetup(
            (input, init) => fetch(input, { ...init, ...via }),
            `https://127.0.0.1:${httpPort()}`,
            draft,
            draft.admin.password,
            undefined,
            testClock,
          );
          const body = {
            mode: "live",
            aeatCert: {
              pfxBase64: material.clientPfx.toString("base64"),
              passphrase: material.clientPassphrase,
            },
          };
          const tested = await fetch(`https://127.0.0.1:${httpPort()}/setup-api/fiscal-test`, {
            ...via,
            method: "POST",
            headers: owned.headers,
            body: JSON.stringify(body),
          });
          expect(tested.status).toBe(200);
          expect(await tested.json()).toMatchObject({ status: "accepted" });
          expect(drain.mock.calls[0]![0]).toMatchObject({
            environment: "preproduction",
            setupSample: expect.any(Object),
            observeTestReply: expect.any(Function),
          });
          const response = await fetch(`https://127.0.0.1:${httpPort()}/setup-api/provision`, {
            ...via,
            method: "POST",
            headers: owned.headers,
            body: JSON.stringify({
              ...body,
              email: {
                server: "smtp.example.test",
                port: 587,
                encryption: "starttls",
                from: "venue@example.test",
              },
            }),
          });
          expect(response.status).toBe(200);
          const json = (await response.json()) as { provisioned: boolean };
          expect(json.provisioned).toBe(true);

          expect(await readDeploymentEnvironment(check)).toBe("production");

          const sealed = await check.execute<{ n: number }>(
            sql`select cast(count(*) as int) as n from venue_credentials where purpose = 'fiscal.aeat'`,
          );
          expect(sealed.rows[0]!.n).toBe(1);
          const smtp = await check.execute<{ n: number }>(
            sql`select cast(count(*) as int) as n from venue_credentials where purpose = 'email.smtp'`,
          );
          expect(smtp.rows[0]!.n).toBe(1);
          const provisioned = await check.execute<{ id: string }>(
            sql`select cast(id as text) as id from taxpayer`,
          );
          expect(provisioned.rows).toEqual([{ id: "1" }]);

          await poll(() => (kills.length > 0 ? kills.length : undefined));
          expect(kills).toEqual([{ pid: process.pid, signal: "SIGTERM" }]);
        } finally {
          await close();
          await server.close();
        }
      });
    } finally {
      drain.mockRestore();
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
      await rm(stateDir, { recursive: true, force: true });
    }
  }, 60_000);

  describe("a server started with no seams", () => {
    type Answer = {
      state?: { attemptId: string; revision: number; ownerGeneration: number };
      capability?: string;
      reconfirmation: string;
      preparation: {
        id: string;
        status?: string;
        targetMs: number;
        remainingMs: number;
        clock: { secondClock: boolean; unavailable: unknown[] };
      };
    };
    type Send = (path: string, payload?: unknown) => Promise<Answer>;
    async function noSeamsSetup(
      internet: "usable" | "unavailable",
      body: (send: Send) => Promise<void>,
    ) {
      const port = await freePort();
      const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-no-seams-state-"));
      const venue = await freshVenue();
      const release = await import("@waitron/fiscal-verifactu/src/hour-release.js");
      const clocks = await import("@waitron/fiscal-verifactu/src/hour-clock-time-service.js");
      const spies = [
        vi.spyOn(release, "readHourRelease").mockReturnValue({
          instantMs: Date.parse("2026-10-15T00:00:00Z"),
          committedAt: "2026-10-15T00:00:00.000Z",
          sourceCommit: "a".repeat(40),
          generator: "scripts/generate-hour-release.mjs:v1",
          generatorSha256: "b".repeat(64),
        }),
        vi.spyOn(clocks, "observeTimeServiceHourClock").mockImplementation(async () => {
          if (internet === "unavailable")
            return { source: "internet", result: "unavailable", reason: "timeout" };
          const mono = performance.now(),
            now = Date.now();
          return {
            source: "internet",
            result: "usable",
            instantMs: now,
            uncertaintyMs: 500,
            wallStartedMs: now,
            wallFinishedMs: now,
            monotonicStartedMs: mono,
            monotonicFinishedMs: mono,
          };
        }),
      ];
      try {
        // No third argument: the call production makes (`node-entry.ts`).
        const server = await startServer({
          WAITRON_VENUE_DIR: venue.directory,
          WAITRON_HTTP_PORT: String(port),
          WAITRON_MIGRATIONS_DIR: migrationsRoot,
          WAITRON_STATE_DIR: stateDir,
          WAITRON_ENV: "preproduction",
          WAITRON_HTTP_LANDING_PORT: "0",
        });
        const ca = await readFile(join(stateDir, "tls", "ca.crt"));
        const { via, close } = httpsVia(ca);
        let owner: { state: NonNullable<Answer["state"]>; capability: string } | undefined;
        const send = async (path: string, payload?: unknown) => {
          const response = await fetch(
            `https://127.0.0.1:${httpPort()}/setup-api/first-setup/${path}`,
            {
              ...via,
              method: payload === undefined ? "GET" : "POST",
              headers: {
                "Content-Type": "application/json",
                ...(owner === undefined
                  ? {}
                  : {
                      "X-Waitron-Setup-Owner": owner.capability,
                      "X-Waitron-Setup-Attempt": owner.state.attemptId,
                      "X-Waitron-Setup-Revision": String(owner.state.revision),
                      "X-Waitron-Setup-Generation": String(owner.state.ownerGeneration),
                    }),
              },
              ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
            },
          );
          const value = (await response.json()) as Answer;
          expect(response.status, JSON.stringify(value)).toBe(200);
          if (value.state)
            owner = { state: value.state, capability: value.capability ?? owner!.capability };
          return value;
        };
        try {
          await body(send);
        } finally {
          await close();
          await server.close();
        }
      } finally {
        for (const spy of spies) spy.mockRestore();
        await venue.store.close();
        await rm(venue.directory, { recursive: true, force: true });
        await rm(stateDir, { recursive: true, force: true });
      }
    }
    const module = "fiscal-verifactu";
    const claimAndCompare = async (send: Send) => {
      const draft = provisionVenueBody("60000013M");
      await send("claim", {
        venue: draft,
      });
      const challenge = await send("preparation", {
        module,
        proposal: { action: "clock-challenge" },
      });
      const compared = await send("preparation", {
        module,
        proposal: {
          action: "compare-clocks",
          browser: { challengeId: challenge.preparation.id, instantMs: Date.now() },
        },
      });
      return { draft, compared: compared.preparation };
    };

    it("counts its own browser as the box", async () => {
      await noSeamsSetup("unavailable", async (send) => {
        const { compared } = await claimAndCompare(send);
        // A phone switch leaking into production would print `secondClock: true` here.
        expect(compared.clock.secondClock).toBe(false);
        expect(compared.clock.unavailable).toContainEqual(
          expect.objectContaining({ source: "browser", reason: "same_machine" }),
        );
      });
    }, 60_000);

    it("waits at a setup on real time", async () => {
      await noSeamsSetup("usable", async (send) => {
        const { draft, compared } = await claimAndCompare(send);
        const grant = await send("reconfirm", {
          password: draft.admin.password,
          purpose: "block-use",
        });
        const taken = await send("candidates", {
          module,
          proposal: { comparisonId: compared.id },
          reconfirmation: grant.reconfirmation,
        });
        // A test clock leaking into production would print `selected`, or a target that is not a
        // minute start 90 to 150 seconds after this process's real time.
        expect(taken).toMatchObject({ preparation: { status: "waiting" } });
        expect(taken.preparation.targetMs % 60_000).toBe(0);
        expect(taken.preparation.targetMs - Date.now()).toBeGreaterThan(85_000);
        expect(taken.preparation.targetMs - Date.now()).toBeLessThanOrEqual(150_000);
        expect(taken.preparation.remainingMs).toBeGreaterThan(85_000);
        expect(taken.preparation.remainingMs).toBeLessThanOrEqual(150_000);
      });
    }, 60_000);
  });

  it("boots in trading mode when a venue is bound: mounts the trading API and NOT the setup routes", async () => {
    // A provisioned box mounts the till API and not the setup routes.
    const port = await freePort();
    const server = await startServer(
      {
        ...KEY_ENV,
        WAITRON_VENUE_DIR: sharedVenueDir,
        WAITRON_HTTP_PORT: String(port),
        WAITRON_MIGRATIONS_DIR: migrationsRoot,
        WAITRON_ENV: "production",
      },
      {},
      { timings: { minTickMs: 50, maxTickMs: 200, skipRetryMs: 100 } },
    );
    try {
      const staff = await fetch(`http://127.0.0.1:${httpPort()}/api/staff`);
      expect(staff.status).toBe(200);
      expect(await staff.json()).toEqual([]);

      // The enabled fiscal backend's simplified-invoice limit reaches the till's boot read.
      const till = await fetch(`http://127.0.0.1:${httpPort()}/api/till`);
      expect(till.status).toBe(200);
      expect(await till.json()).toMatchObject({
        simplifiedInvoiceLimit: "3000.00",
        fullInvoices: true,
      });

      const theme = await fetch(`http://127.0.0.1:${httpPort()}/api/theme`);
      expect(theme.status).toBe(200);
      expect(await theme.json()).toMatchObject({ css: "", logo: null });

      // A bare 404: no setup routes, and no till SPA catch-all since WAITRON_TILL_APP_DIR is unset.
      const status = await fetch(`http://127.0.0.1:${httpPort()}/setup-api/status`);
      expect(status.status).toBe(404);

      // The role probe a till reroutes on. `environment` pins that `config.environment`, not the
      // "preproduction" default, reaches the probe.
      const probe = await fetch(`http://127.0.0.1:${httpPort()}/api/node`);
      expect(probe.status).toBe(200);
      expect(await probe.json()).toMatchObject({
        nodeId: TILL_ENV.WAITRON_NODE_ID,
        acceptingSales: true,
        environment: "production",
      });

      // The bucket-copy settings are mounted, behind the manager gate.
      const streamSettings = await fetch(`http://127.0.0.1:${httpPort()}/api/backup/stream`);
      expect(streamSettings.status).toBe(401);
      expect(await streamSettings.json()).toMatchObject({
        error: { code: "management_session.required" },
      });
    } finally {
      await server.close();
    }
  }, 60_000);

  it("passes the enabled modules' table-removal seats to the management API: a booked table's master cannot be deleted", async () => {
    const [person] = await seedPersons(sharedDb, {
      displayName: "Floor plan probe",
      pinHash: hashPin("1234"),
      role: "manager",
    });
    const session = await withTransaction(sharedDb, (tx) =>
      startManagementSession(tx, { method: "password", personId: person!.id }),
    );
    const port = await freePort();
    const server = await startServer(
      {
        ...KEY_ENV,
        WAITRON_VENUE_DIR: sharedVenueDir,
        WAITRON_HTTP_PORT: String(port),
        WAITRON_MIGRATIONS_DIR: migrationsRoot,
        WAITRON_ENV: "production",
      },
      {},
      { timings: { minTickMs: 50, maxTickMs: 200, skipRetryMs: 100 } },
    );
    let bookingId: string | undefined;
    try {
      const send = async (method: string, path: string, body?: unknown) =>
        fetch(`http://127.0.0.1:${httpPort()}/management-api${path}`, {
          method,
          headers: {
            cookie: `${MANAGEMENT_COOKIE}=${session.token}`,
            "content-type": "application/json",
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
      const department = await send("POST", "/venue-service/departments", {
        name: "Floor plan boot",
      });
      expect(department.status).toBe(201);
      const departmentId = ((await department.json()) as { id: string }).id;
      const zone = await send("POST", "/venue-service/zones", {
        name: "Floor plan boot",
        departmentId,
        orderStart: "table",
      });
      expect(zone.status).toBe(201);
      const zoneId = ((await zone.json()) as { id: string }).id;
      const { setId } = await liveFixture(httpPort(), (db) => defaultLayout(db, zoneId));
      const planPath = `/floor-plan-sets/${setId}/zones/${zoneId}/floor-plan`;
      const types = (await (
        await send("GET", `/departments/${departmentId}/table-types`)
      ).json()) as { id: string }[];
      const table = {
        key: "a",
        label: "Boot plan 1",
        typeId: types[1]!.id,
        fixed: false,
        placement: null,
        partKeys: [],
      };
      expect(
        (
          await send("PUT", planPath, {
            revision: 0,
            tables: [table],
          })
        ).status,
      ).toBe(200);
      const plan = (await (await send("GET", planPath)).json()) as {
        tables: { liveTableId: string }[];
      };
      const liveTableId = plan.tables[0]!.liveTableId;
      bookingId = await liveFixture(httpPort(), async (db) =>
        seedBooking(db, {
          tableId: liveTableId,
          ...(await bookingSlot(db, "2099-01-01", "20:00")),
          partySize: 2,
          contactName: "Ana",
          createdBy: person!.id,
          status: "booked",
        }),
      );

      const removal = await send("PUT", planPath, {
        revision: 1,
        tables: [],
      });
      expect(removal.status).toBe(409);
      expect(await removal.json()).toMatchObject({
        error: {
          code: "table.booked",
          params: { tableId: liveTableId, date: "2099-01-01", time: "20:00" },
        },
      });
    } finally {
      await server.close();
      if (bookingId !== undefined) {
        await sharedDb.delete(bookings).where(eq(bookings.id, bookingId));
      }
      await sharedDb.execute(sql`delete from dashboard_sessions where person_id = ${person!.id}`);
      await sharedDb.execute(
        sql`delete from activity_log where person_id=${person!.id} or (subject_kind='person' and subject_id=${person!.id})`,
      );
      await sharedDb.execute(sql`delete from persons where id = ${person!.id}`);
    }
  }, 60_000);

  it("trading mode serves public certificate help without setup discovery, alongside trading routes", async () => {
    // No till SPA is configured, so an absent machine-discovery endpoint must return a real 404.
    const port = await freePort();
    const server = await startServer(
      {
        ...KEY_ENV,
        WAITRON_VENUE_DIR: sharedVenueDir,
        WAITRON_HTTP_PORT: String(port),
        WAITRON_MIGRATIONS_DIR: migrationsRoot,
        WAITRON_ENV: "production",
      },
      {},
      { timings: { minTickMs: 50, maxTickMs: 200, skipRetryMs: 100 } },
    );
    try {
      const disc = await fetch(`http://127.0.0.1:${httpPort()}/setup-api/discovery`);
      expect(disc.status).toBe(404);
      expect((await fetch(`http://127.0.0.1:${httpPort()}/setup-api/ca.crt`)).status).toBe(404);
      expect((await fetch(`http://127.0.0.1:${httpPort()}/setup/trust`)).status).toBe(200);
      expect((await fetch(`http://127.0.0.1:${httpPort()}/help/es/products`)).status).toBe(200);
      expect((await fetch(`http://127.0.0.1:${httpPort()}/help/es/nada`)).status).toBe(404);

      const staff = await fetch(`http://127.0.0.1:${httpPort()}/api/staff`);
      expect(staff.status).toBe(200);
      expect(await staff.json()).toEqual([]);

      const health = await fetchHealthOk(`http://127.0.0.1:${httpPort()}/health`);
      expect((await health.json()) as { ok: boolean }).toMatchObject({ ok: true });
    } finally {
      await server.close();
    }
  }, 60_000);

  it("serves the built till at /app/ and dashboard at / when the app dirs are configured, without shadowing the APIs", async () => {
    const tillApp = mkdtempSync(join(tmpdir(), "waitron-boot-till-spa-"));
    const dashApp = mkdtempSync(join(tmpdir(), "waitron-boot-dash-spa-"));
    writeFileSync(join(tillApp, "index.html"), "<html>till-spa-root</html>");
    writeFileSync(join(dashApp, "index.html"), "<html>dashboard-spa-root</html>");
    mkdirSync(join(dashApp, "assets"));
    writeFileSync(join(dashApp, "assets", "d-1.js"), "// dashboard-spa-asset");
    const port = await freePort();
    const server = await startServer({
      ...KEY_ENV,
      WAITRON_VENUE_DIR: sharedVenueDir,
      WAITRON_HTTP_PORT: String(port),
      WAITRON_MIGRATIONS_DIR: migrationsRoot,
      WAITRON_ENV: "production",
      WAITRON_TILL_APP_DIR: tillApp,
      WAITRON_DASHBOARD_APP_DIR: dashApp,
    });
    try {
      const till = await fetch(`http://127.0.0.1:${httpPort()}/app/`);
      expect(till.status).toBe(200);
      expect(till.headers.get("x-waitron-build")).toBe(applicationVersion(process.env));
      expect(till.headers.get("content-type")).toContain("text/html");
      expect(await till.text()).toContain("till-spa-root");

      const dash = await fetch(`http://127.0.0.1:${httpPort()}/`);
      expect(dash.status).toBe(200);
      expect(await dash.text()).toContain("dashboard-spa-root");

      for (const [path, marker] of [
        ["/floor/view/plano", "dashboard-spa-root"],
        ["/app/tabs/counter/menu/lunch", "till-spa-root"],
      ]) {
        const page = await fetch(`http://127.0.0.1:${httpPort()}${path}`, {
          headers: { Accept: "text/html" },
        });
        expect(page.status).toBe(200);
        expect(await page.text()).toContain(marker);
      }

      // The till's catch-all answers a path outside its navigation with an empty 404, so the body
      // is what shows the guide answered first.
      const guide = await fetch(`http://127.0.0.1:${httpPort()}/help/en/products`, {
        headers: { Accept: "text/html" },
      });
      expect(guide.status).toBe(200);
      expect(await guide.text()).toContain('id="variants"');
      const noGuide = await fetch(`http://127.0.0.1:${httpPort()}/help/en`, {
        headers: { Accept: "text/html" },
      });
      expect(noGuide.status).toBe(404);
      expect(await noGuide.text()).toContain("Page not found");
      const declaration = await fetch(`http://127.0.0.1:${httpPort()}/legal/declaration`, {
        headers: { Accept: "text/html" },
      });
      expect(await declaration.text()).toContain(DECLARATION_PAGE_WORDS.en.noneTitle);

      const asset = await fetch(`http://127.0.0.1:${httpPort()}/assets/d-1.js`);
      expect(asset.status).toBe(200);
      expect(asset.headers.get("x-waitron-build")).toBe(applicationVersion(process.env));
      expect(await asset.text()).toContain("dashboard-spa-asset");

      const health = await fetchHealthOk(`http://127.0.0.1:${httpPort()}/health`);
      expect((await health.json()) as { ok: boolean }).toMatchObject({ ok: true });

      const staff = await fetch(`http://127.0.0.1:${httpPort()}/api/staff`);
      expect(staff.status).toBe(200);
      expect(await staff.json()).toEqual([]);
    } finally {
      await server.close();
      rmSync(tillApp, { recursive: true, force: true }); // guarded teardown (CLAUDE.md §4)
      rmSync(dashApp, { recursive: true, force: true });
    }
  }, 60_000);

  it("ignores retired relay settings and keeps the local listener available", async () => {
    const port = await freePort();
    const server = await startServer({
      ...KEY_ENV,
      WAITRON_VENUE_DIR: sharedVenueDir,
      WAITRON_HTTP_PORT: String(port),
      WAITRON_MIGRATIONS_DIR: migrationsRoot,
      WAITRON_ENV: "production",
      WAITRON_TUNNEL_RELAY_URL: "not a relay URL",
      WAITRON_TUNNEL_BOX_ID: "",
      WAITRON_TUNNEL_TOKEN: "",
      WAITRON_TUNNEL_POOL_SIZE: "0",
    });
    try {
      const health = await fetchHealthOk(`http://127.0.0.1:${httpPort()}/health`);
      expect(health.status).toBe(200);
      expect(await health.json()).toMatchObject({ ok: true });
    } finally {
      await server.close();
    }
  }, 60_000);

  it("does not schedule the backup sweep without a saved record, and boots unaffected", async () => {
    const port = await freePort();
    const [server, disabled] = await withCapturedStdout(async (lines) => {
      const started = await startServer({
        ...KEY_ENV,
        WAITRON_VENUE_DIR: sharedVenueDir,
        WAITRON_HTTP_PORT: String(port),
        WAITRON_MIGRATIONS_DIR: migrationsRoot,
        WAITRON_ENV: "production",
      });
      const event = await waitForEvent(lines, "backup.disabled");
      return [started, event] as const;
    });
    try {
      await awaitListening(httpPort());
      expect(disabled.event).toBe("backup.disabled");
    } finally {
      await server.close();
    }
    await expect(fetch(`http://127.0.0.1:${httpPort()}/health`)).rejects.toThrow(); // listener gone
  }, 60_000);

  it("leaves the live copy off when no bucket is configured, boots unaffected, and stops it on shutdown", async () => {
    const port = await freePort();
    const events = await withCapturedStdout(async (lines) => {
      const server = await startServer({
        ...KEY_ENV,
        WAITRON_VENUE_DIR: sharedVenueDir,
        WAITRON_HTTP_PORT: String(port),
        WAITRON_MIGRATIONS_DIR: migrationsRoot,
        WAITRON_ENV: "production",
      });
      try {
        await waitForEvent(lines, "stream.not_configured");
        await awaitListening(httpPort());
      } finally {
        await server.close();
      }
      return lines.map((line) => /"event":"([^"]+)"/.exec(line)?.[1]);
    });
    expect(events).toContain("stream.not_configured");
    // `server.stopped` is logged only once the venue store has closed.
    const streamStopped = events.indexOf("stream.stopped");
    expect(streamStopped).toBeGreaterThan(-1);
    expect(streamStopped).toBeLessThan(events.indexOf("server.stopped"));
  }, 60_000);

  // Plain off is also /health's default, so only a copy that is set up and not running tells the
  // wiring apart from its absence. This venue holds no membership document, so the copy stops
  // before it runs Litestream or calls the bucket.
  it("reports a bucket copy that is set up but not running on /health", async () => {
    const port = await freePort();
    await withTransaction(sharedDb, (tx) =>
      writeStreamSettings(
        tx,
        loadKeyRing(KEY_ENV),
        {
          endpoint: "https://127.0.0.1:1",
          region: "eu-south-2",
          bucket: "venue-copies",
          prefix: "",
          accessKeyId: "AKIAEXAMPLE",
          secretAccessKey: "secret-example",
        },
        null,
      ),
    );
    try {
      const server = await startServer({
        ...KEY_ENV,
        WAITRON_VENUE_DIR: sharedVenueDir,
        WAITRON_HTTP_PORT: String(port),
        WAITRON_MIGRATIONS_DIR: migrationsRoot,
      });
      try {
        await awaitListening(httpPort());
        let stream: { state?: string; reason?: string } = {};
        for (let i = 0; i < POLL_TRIES && stream.reason === undefined; i += 1) {
          const body = (await (await fetch(`http://127.0.0.1:${httpPort()}/health`)).json()) as {
            stream: typeof stream;
          };
          stream = body.stream;
          if (stream.reason === undefined) await delay(POLL_INTERVAL_MS);
        }
        expect(stream).toEqual({
          state: "off",
          reason: "no_membership",
          stateSince: expect.any(String),
        });
      } finally {
        await server.close();
      }
    } finally {
      await withTransaction(sharedDb, (tx) => deleteStreamSettings(tx, null));
    }
  }, 60_000);

  it("boots without a settlement lag, taking the neutral layer's own default", async () => {
    const port = await freePort();
    const server = await startServer(
      {
        ...KEY_ENV,
        WAITRON_VENUE_DIR: sharedVenueDir,
        WAITRON_HTTP_PORT: String(port),
        WAITRON_MIGRATIONS_DIR: migrationsRoot,
      },
      {},
      { timings: { minTickMs: 50, maxTickMs: 200, skipRetryMs: 100 } },
    );

    try {
      await waitForPass(server.health);
    } finally {
      // Two concurrent calls: without the idempotency guard, the loser closes the store a second time
      // and throws.
      await Promise.all([server.close(), server.close()]);
    }
  }, 60_000);

  // Exercise the module route through trading boot, including bytes, CORS and rejected names.
  it("serves database image bytes through the public route on a running server", async () => {
    const port = await freePort();
    beforeServerStarts();
    const prepared = await samplePreparedImage({ width: 8, format: "png" });
    const imageName = await withTransaction(sharedDb, async (tx) => {
      const result = await uploadImage(
        tx,
        {
          image: prepared,
          names: { en: "Bread", es: "Bread" },
        },
        { fallbackLanguage: "es" },
      );
      return result.image.filename;
    });
    const server = await startServer(
      {
        ...KEY_ENV,
        WAITRON_VENUE_DIR: sharedVenueDir,
        WAITRON_HTTP_PORT: String(port),
        WAITRON_MIGRATIONS_DIR: migrationsRoot,
      },
      {},
      { timings: { minTickMs: 50, maxTickMs: 200, skipRetryMs: 100 } },
    );

    try {
      const image = await fetch(`http://127.0.0.1:${httpPort()}/media/${imageName}`);
      expect(image.status).toBe(200);
      expect(image.headers.get("content-type")).toBe("image/webp");
      expect(new Uint8Array(await image.arrayBuffer())).toEqual(prepared.bytes);

      // A traversal attempt is refused by the mounted route's own guard.
      const escape = await fetch(
        `http://127.0.0.1:${httpPort()}/media/${encodeURIComponent("../../etc/passwd")}`,
      );
      expect(escape.status).toBe(404);

      // CORS covers the media surface too, even though it sits outside `/api/*`: a cross-origin
      // fetch from the venue's own advertised origin gets the Allow-Origin echo, a stranger gets none.
      const own = "https://dashboard.example.com";
      const corsSelf = await fetch(`http://127.0.0.1:${httpPort()}/media/${imageName}`, {
        headers: { origin: own },
      });
      expect(corsSelf.status).toBe(200);
      expect(corsSelf.headers.get("access-control-allow-origin")).toBe(own);
      const corsStranger = await fetch(`http://127.0.0.1:${httpPort()}/media/${imageName}`, {
        headers: { origin: "https://evil.example" },
      });
      expect(corsStranger.headers.get("access-control-allow-origin")).toBeNull();
    } finally {
      await server.close();
    }
  }, 60_000);

  // A bind failure cannot throw out of `startServer`, so it must log a structured code and exit
  // non-zero; and `WAITRON_HTTP_HOST` must reach `serve()`'s `hostname` option.
  describe("a listener that fails to bind", () => {
    it("logs server.listen_failed and exits(1) on EADDRINUSE — the common case, a fixed port already taken", async () => {
      const held = await retainHttpListener();
      const port = held.port;
      const occupied = held.server;

      await withMockedExit(async (exits) => {
        let started: StartedServer | undefined;
        try {
          const [server, failure] = await withCapturedStdout(async (lines) => {
            const s = await startConfiguredServer(
              {
                ...KEY_ENV,
                WAITRON_VENUE_DIR: sharedVenueDir,
                WAITRON_HTTP_PORT: String(port),
                WAITRON_MIGRATIONS_DIR: migrationsRoot,
              },
              {},
              { timings: { minTickMs: 1000, maxTickMs: 2000, skipRetryMs: 1500 } },
            );
            const event = await waitForEvent(lines, "server.listen_failed");
            return [s, event] as const;
          });
          started = server;
          expect(failure.port).toBe(port);
          expect(failure.code).toBe("EADDRINUSE");
          await waitForExit(exits);
          // Exactly once: the loop keeps running in the background (nothing aborted it), so a
          // second, spurious exit call here would mean something in the error handler re-fires.
          expect(exits).toEqual([1]);
        } finally {
          // `close()` on a server whose listener never bound rejects.
          if (started !== undefined) await expect(started.close()).rejects.toThrow();
        }
      });

      await new Promise<void>((resolve) => occupied.close(() => resolve()));
    }, 60_000);

    it("logs server.listen_failed and exits(1) on an unresolvable WAITRON_HTTP_HOST, proving the value reaches serve()", async () => {
      const port = await freePort();
      await withMockedExit(async (exits) => {
        let started: StartedServer | undefined;
        try {
          const [server, failure] = await withCapturedStdout(async (lines) => {
            const s = await startConfiguredServer(
              {
                ...KEY_ENV,
                WAITRON_VENUE_DIR: sharedVenueDir,
                WAITRON_HTTP_PORT: String(port),
                // Every other boot binds the default host, so a failure here shows `config.httpHost`
                // reaches `serve()`.
                WAITRON_HTTP_HOST: "not-a-real-hostname.invalid",
                WAITRON_MIGRATIONS_DIR: migrationsRoot,
              },
              {},
              { timings: { minTickMs: 1000, maxTickMs: 2000, skipRetryMs: 1500 } },
            );
            const event = await waitForEvent(lines, "server.listen_failed");
            return [s, event] as const;
          });
          started = server;
          expect(failure.code).toBe("ENOTFOUND");
          await waitForExit(exits);
          expect(exits).toEqual([1]);
        } finally {
          if (started !== undefined) await expect(started.close()).rejects.toThrow();
        }
      });
    }, 60_000);
  });

  it("refuses trading when the configured node is absent from the database", async () => {
    await expect(
      startServer({
        ...KEY_ENV,
        WAITRON_NODE_ID: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        WAITRON_VENUE_DIR: sharedVenueDir,
        WAITRON_HTTP_PORT: String(await freePort()),
        WAITRON_MIGRATIONS_DIR: migrationsRoot,
        WAITRON_ENV: "production",
      }),
    ).rejects.toMatchObject({
      code: "server.node_config_invalid",
      params: { key: "WAITRON_NODE_ID" },
    });
  });

  // Pins which timing reaches the drain: a `timings.minTickMs` passed as `skipRetryMs` would pass
  // the typecheck and every unit test. A due `verifactu_submissions` row is seeded with no `fiscal.aeat` credential,
  // and the filing job's next due time is read back. The row would stay due in the shared directory,
  // where other tests assert `consecutiveFailures === 0`, so the `finally` deletes it.
  it("sleeps on the skip retry, not the minimum tick, for a taxpayer with due fiscal work and no fiscal.aeat credential", async () => {
    const port = await freePort();
    // `seedPendingEnvios`'s fixed `proximo_intento_en` is in the past, so the row is due at once.
    const seeded = await seedPendingEnvios(sharedDb, {
      count: 1,
      identity: {
        nodeId: TILL_ENV.WAITRON_NODE_ID,
        nif: "90000000B",
      },
      producerNif: TEST_PRODUCER.WAITRON_PRODUCER_TAX_ID,
    });

    try {
      const [server, skipped] = await withCapturedStdout(async (lines) => {
        const started = await startServer(
          {
            ...KEY_ENV,
            WAITRON_VENUE_DIR: sharedVenueDir,
            WAITRON_HTTP_PORT: String(port),
            WAITRON_MIGRATIONS_DIR: migrationsRoot,
            // Preparation intentionally performs no fiscal submissions. Use production here because
            // this test exercises the live drain's missing-credential retry schedule.
            WAITRON_ENV: "production",
          },
          {},
          { timings: { minTickMs: 1000, maxTickMs: 600000, skipRetryMs: 45678 } },
        );
        const skippedEvent = await waitForEvent(lines, "drain.skipped");
        return [started, skippedEvent] as const;
      });

      try {
        // The row was reached and skipped for its missing credential, not dropped some other way.
        expect(skipped.errorCode).toBe("credentials.missing");

        await vi.waitFor(() => {
          const job = server.health.readJobs?.()["fiscal.drain"];
          expect(job?.nextDueAt).toEqual(expect.any(String));
          expect(job?.lastRunAt).toEqual(expect.any(String));
          expect(Date.parse(job!.nextDueAt!) - Date.parse(job!.lastRunAt!)).toBe(45678);
        });
      } finally {
        await server.close();
      }
    } finally {
      // Only the `verifactu_submissions` row keeps the directory due.
      await sharedDb.execute(
        sql`update verifactu_submissions set estado = 'aceptado' where registro_id in ${seeded.registroIds}`,
      );
    }
  }, 60_000);

  // The restart reset (topology design §5.2): a claim a previous run left `enviando` one second
  // ago is not stale by the drain's five-minute rule, so only the boot's reset returns it to
  // `pendiente`. No `fiscal.aeat` credential is sealed, so the drain then skips and the reset is the
  // only write the row sees.
  it("returns a previous run's in-flight claim to pendiente on its first pass", async () => {
    const port = await freePort();
    const seeded = await seedPendingEnvios(sharedDb, {
      count: 1,
      identity: {
        nodeId: TILL_ENV.WAITRON_NODE_ID,
        nif: "90000000B",
      },
      producerNif: TEST_PRODUCER.WAITRON_PRODUCER_TAX_ID,
    });
    const [recordId] = seeded.registroIds;
    const claimedAt = new Date(Date.now() - 1_000).toISOString();
    await sharedDb.execute(sql`
      update verifactu_submissions set estado = 'enviando', intentos = 1, enviado_en = ${claimedAt}
      where registro_id = ${recordId}
    `);

    try {
      const server = await startServer({
        ...KEY_ENV,
        WAITRON_VENUE_DIR: sharedVenueDir,
        WAITRON_HTTP_PORT: String(port),
        WAITRON_MIGRATIONS_DIR: migrationsRoot,
        WAITRON_ENV: "production",
      });
      try {
        await vi.waitFor(() =>
          expect(server.health.readJobs?.()["fiscal.drain"]?.lastRunAt).toEqual(expect.any(String)),
        );
        const rows = await sharedDb.execute<{ estado: string; incidencia: number }>(
          sql`select estado, incidencia from verifactu_submissions where registro_id = ${recordId}`,
        );
        expect(rows.rows).toEqual([{ estado: "pendiente", incidencia: 1 }]);
      } finally {
        await server.close();
      }
    } finally {
      await sharedDb.execute(
        sql`update verifactu_submissions set estado = 'aceptado' where registro_id in ${seeded.registroIds}`,
      );
    }
  }, 60_000);

  // On a folder of its own: the editions it writes are append-only, and every other case here
  // boots against the shared folder.
  it("puts the menu editions that fell due while it was down live on its first start", async () => {
    const venue = await freshVenue();
    const queuedAt = new Date("2026-01-01T00:00:00.000Z");
    const db = venue.store.venue;
    let menuId: string;
    let queued: string[];
    try {
      await seedTradingVenue(db);
      ({ menuId, queued } = await withTransaction(db, async (tx) => {
        const menu = await createMenu(tx, { name: "Menu" });
        const food = await createCategory(tx, { name: "Food" });
        const soup = await createProduct(tx, {
          categoryId: food.id,
          name: "Soup",
          pricingUnit: "each",
          unitPrice: "5.00",
        });
        const root = (await readMenuStructure(tx, menu.id)).rootSectionId;
        await addMember(tx, root, { kind: "product", productId: soup.id });
        const first = await previewMenu(tx, menu.id);
        await seedPerson(tx, { id: "manager-ana", displayName: "Test manager Ana" });
        await publishMenu(tx, menu.id, first.hash, "manager-ana", { at: queuedAt });
        const ids: string[] = [];
        for (const [unitPrice, activatesAt] of [
          ["5.50", "2026-01-02T00:00:00.000Z"],
          ["6.00", "2026-01-03T00:00:00.000Z"],
        ] as const) {
          await updateProduct(tx, soup.id, { unitPrice });
          const { hash } = await previewMenu(tx, menu.id);
          const edition = await queueMenuPublication(
            tx,
            menu.id,
            hash,
            new Date(activatesAt),
            "manager-ana",
            { at: queuedAt },
          );
          ids.push(edition.versionId);
        }
        return { menuId: menu.id, queued: ids };
      }));
    } finally {
      await venue.store.close();
    }

    try {
      const port = await freePort();
      const server = await withCapturedStdout(async (lines) => {
        const started = await startServer({
          ...KEY_ENV,
          WAITRON_VENUE_DIR: venue.directory,
          WAITRON_HTTP_PORT: String(port),
          WAITRON_MIGRATIONS_DIR: migrationsRoot,
          WAITRON_ENV: "preproduction",
        });
        await waitForEvent(lines, "menu_publication.activated");
        await awaitListening(httpPort());
        return started;
      });
      try {
        const reader = await openVenueDatabase(venue.directory, { exclusive: false });
        try {
          const [pointer] = await reader.venue
            .select({ versionId: menuReleases.versionId })
            .from(menuReleases)
            .where(sql`${menuReleases.menuId} = ${menuId} and ${menuReleases.state} = 'live'`);
          expect(pointer?.versionId).toBe(queued[1]);
          const rows = await reader.venue
            .select({
              versionId: menuReleases.versionId,
              state: menuReleases.state,
            })
            .from(menuReleases)
            .where(sql`${menuReleases.versionId} in (${queued[0]}, ${queued[1]})`);
          expect(rows).toHaveLength(2);
          for (const row of rows)
            expect(row.state).toBe(row.versionId === queued[1] ? "live" : "superseded");
        } finally {
          await reader.close();
        }
      } finally {
        await server.close();
      }
    } finally {
      await rm(venue.directory, { recursive: true, force: true });
    }
  }, 60_000);

  // A previous run died between a card bill payment's P1 and its reader: the payment is pending and
  // no provider row names it. Nothing in this process drives it, so the first pass fails it.
  it("fails a card bill payment a previous run left with no provider row, on its first pass", async () => {
    const port = await freePort();
    const orderId = randomUUID();
    await seedWorkingOrder(sharedDb, {
      id: orderId,

      deviceId: null,
      orderNumber: 990_002,
    });
    const { deviceId } = await seedDevice(sharedDb, {});
    const [payment] = await sharedDb
      .insert(billPayments)
      .values({
        workingOrderId: orderId,
        source: "device",
        deviceId,
        submissionId: randomUUID(),
        fingerprint: "stranded",
        kind: "contribution",
        method: "card",
        applied: 500,
        state: "pending",
        requestedBy: await seedPerson(sharedDb, { displayName: "Stranded card operator" }),
      })
      .returning({ id: billPayments.id });

    try {
      const server = await startServer(
        {
          ...KEY_ENV,
          WAITRON_VENUE_DIR: sharedVenueDir,
          WAITRON_HTTP_PORT: String(port),
          WAITRON_MIGRATIONS_DIR: migrationsRoot,
          WAITRON_ENV: "production",
        },
        {},
        { boxHost: synchronisedBoxHost() },
      );
      try {
        await vi.waitFor(() =>
          expect(server.health.readJobs?.()["card.follow_up"]?.lastRunAt).toEqual(
            expect.any(String),
          ),
        );
        const [row] = await sharedDb
          .select({ state: billPayments.state })
          .from(billPayments)
          .where(eq(billPayments.id, payment!.id));
        expect(row).toEqual({ state: "failed" });
      } finally {
        await server.close();
      }
    } finally {
      // A bill payment is never deleted, so its order cannot be; it is abandoned instead.
      await sharedDb
        .update(workingOrders)
        .set({ status: "abandoned" })
        .where(eq(workingOrders.id, orderId));
    }
  }, 60_000);

  // The Veri*Factu drain builds an AEAT client resolver each pass and releases it in `finally`
  // (`packages/fiscal-verifactu/src/slot.ts`). Only this test seeds both due work and a usable
  // `fiscal.aeat` credential, so only here is a real `Agent` built for that release to close.
  it("closes the mTLS transport it built for a taxpayer with due fiscal work and a usable fiscal.aeat credential", async () => {
    const port = await freePort();
    const seeded = await seedPendingEnvios(sharedDb, {
      count: 1,
      identity: {
        nodeId: TILL_ENV.WAITRON_NODE_ID,
        nif: "90000000B",
      },
      producerNif: TEST_PRODUCER.WAITRON_PRODUCER_TAX_ID,
    });
    const material = mintMtlsMaterial();
    await withTransaction(sharedDb, (tx) =>
      putCredential(tx, loadKeyRing(KEY_ENV), {
        personId: null,
        purpose: "fiscal.aeat",
        value: {
          pfxBase64: material.clientPfx.toString("base64"),
          passphrase: material.clientPassphrase,
          certKind: "representante",
        },
      }),
    );

    // `startServer` exposes no handle on the transport a pass built, so its release is observed here.
    vi.mocked(undiciFetch).mockClear();
    const closeSpy = vi.spyOn(Agent.prototype, "close");
    try {
      const server = await startServer(
        {
          ...KEY_ENV,
          WAITRON_VENUE_DIR: sharedVenueDir,
          WAITRON_HTTP_PORT: String(port),
          WAITRON_MIGRATIONS_DIR: migrationsRoot,
          // Matches `seedPendingEnvios`'s default `entorno`, so the drain's environment guard does not
          // refuse the row and the pass makes a real submission attempt.
          WAITRON_ENV: "production",
        },
        {},
        { timings: { minTickMs: 1000, maxTickMs: 600000 } },
      );
      try {
        await waitForPass(server.health);
        expect(undiciFetch).toHaveBeenCalledWith(
          expect.anything(),
          expect.objectContaining({ method: "POST" }),
        );
        expect(closeSpy).toHaveBeenCalled();
      } finally {
        await server.close();
      }
    } finally {
      closeSpy.mockRestore();
      // Only the `verifactu_submissions` row keeps the directory due. `incidents` is cleared too, so a change to how
      // a failed submission is handled cannot leave a row behind for a later test.
      await sharedDb.execute(
        sql`update verifactu_submissions set estado = 'aceptado' where registro_id in ${seeded.registroIds}`,
      );
      await sharedDb.execute(sql`delete from incidents `);
    }
  }, 60_000);

  // `stampDeployment` is permanent, so the stamp is deleted in `finally`: left behind, it would fail
  // every later production boot against this directory. This boot sets no `WAITRON_MIGRATIONS_DIR`,
  // so a migration run would throw `migrations.set_missing` from boot's from-source default; reaching
  // `deployment.environment_mismatch` instead shows the stamp guard ran before the migration seam.
  it("refuses to start, and runs no migration, against another environment's database", async () => {
    await stampDeployment(sharedDb, "preproduction");

    try {
      const error = await captureError(() =>
        startServer({
          ...KEY_ENV,
          WAITRON_VENUE_DIR: sharedVenueDir,
          WAITRON_ENV: "production",
        }),
      );
      expect(error).toMatchObject({ code: "deployment.environment_mismatch" });
    } finally {
      await sharedDb.execute(sql`delete from deployment where id = 1`);
    }
  });
});

describe("MAX_UPLOAD_BYTES", () => {
  it("is 20 MiB — the image-library upload ceiling", () => {
    // Bounds how large an upload the server will buffer; MAX_INPUT_PIXELS bounds the decode.
    expect(MAX_UPLOAD_BYTES).toBe(20 * 1024 * 1024);
  });
});

describe("the chooser header reaches device routes through development boot", () => {
  let deviceId1: string;
  let deviceId2: string;

  beforeAll(async () => {
    const cfg: TradingContext = {
      locale: "es-ES",
      ...loadNodeIdentity(TILL_ENV),
      simplifiedInvoiceLimit: null,
    };
    const enrolDevice = async (name: string): Promise<string> => {
      const [profile] = await seedDeviceProfiles(sharedDb, {
        name: `Override profile ${name}`,
        formFactor: "pos",
      });
      const dev = await enrolDeviceForTest(sharedDb, cfg, { name, profileId: profile!.id });
      return dev.deviceId;
    };
    deviceId1 = await enrolDevice("Dev override device 1");
    deviceId2 = await enrolDevice("Dev override device 2");
  }, 60_000);

  it("under devMode, staff schedule writes use header-only device proof through boot", async () => {
    const [person] = await seedPersons(sharedDb, {
      displayName: "Schedule proof probe",
      role: "staff",
      pinHash: hashPin("1234"),
    });
    try {
      const session = await withTransaction(sharedDb, (tx) =>
        loginWithPin(tx, { deviceId: deviceId1, personId: person!.id, pin: "1234" }),
      );
      await withCapturedStdout(async () => {
        const port = await freePort();
        const server = await startServer(
          {
            ...KEY_ENV,
            WAITRON_VENUE_DIR: sharedVenueDir,
            WAITRON_HTTP_PORT: String(port),
            WAITRON_HTTP_HOST: "0.0.0.0",
            WAITRON_MIGRATIONS_DIR: migrationsRoot,
            WAITRON_ENV: "dev",
          },
          {},
          { timings: { minTickMs: 50, maxTickMs: 200, skipRetryMs: 100 } },
        );
        try {
          const headers = {
            cookie: `waitron_till_session_${deviceId1}=${session.token}`,
            [DEV_DEVICE_HEADER]: deviceId1,
            "content-type": "application/json",
          };
          const response = await fetch(`http://127.0.0.1:${httpPort()}/api/schedule/absences`, {
            method: "POST",
            headers,
            body: JSON.stringify({
              kind: "holiday",
              startsOn: "2099-01-01",
              endsOn: "2099-01-02",
              note: "Header-only schedule proof",
            }),
          });
          expect(response.status).toBe(201);
          const { absenceId } = (await response.json()) as { absenceId: string };
          expect(absenceId).toEqual(expect.any(String));
          const read = await fetch(`http://127.0.0.1:${httpPort()}/api/schedule/absences`, {
            headers,
          });
          expect(read.status).toBe(200);
          expect(await read.json()).toContainEqual(
            expect.objectContaining({
              id: absenceId,
              personId: person!.id,
              kind: "holiday",
              startsOn: "2099-01-01",
              endsOn: "2099-01-02",
              note: "Header-only schedule proof",
            }),
          );
        } finally {
          await server.close();
        }
      });
    } finally {
      await withTransaction(sharedDb, async (tx) => {
        await tx.delete(absences).where(eq(absences.personId, person!.id));
        await tx.delete(tillSessions).where(eq(tillSessions.personId, person!.id));
        await tx.delete(persons).where(eq(persons.id, person!.id));
      });
    }
  }, 60_000);

  it("under devMode, the x-waitron-dev-device header authenticates AS that device on /api/device/me (no cookie)", async () => {
    await withCapturedStdout(async (lines) => {
      const port = await freePort();
      const server = await startServer(
        {
          ...KEY_ENV,
          WAITRON_VENUE_DIR: sharedVenueDir,
          WAITRON_HTTP_PORT: String(port),
          WAITRON_HTTP_HOST: "0.0.0.0",
          WAITRON_MIGRATIONS_DIR: migrationsRoot,
          WAITRON_ENV: "dev",
        },
        {},
        { timings: { minTickMs: 50, maxTickMs: 200, skipRetryMs: 100 } },
      );
      try {
        expect(lines.some((line) => line.includes('"event":"mdns.responding"'))).toBe(false);
        // Device-2's binding: the override selected the named device, not device-1 or a default.
        const res = await fetch(`http://127.0.0.1:${httpPort()}/api/device/me`, {
          headers: { [DEV_DEVICE_HEADER]: deviceId2 },
        });
        expect(res.status).toBe(200);
        const body = (await res.json()) as { deviceId: string; name: string };
        expect(body.deviceId).toBe(deviceId2);
        expect(body.name).toBe("Dev override device 2");
      } finally {
        await server.close();
      }
    });
  }, 60_000);

  // Weaker than its name: a mount with no notice sources answers the same, so this proves the read
  // answers both keys and no wired source fails, not that boot wires any source.
  it("the equipment read carries the notice keys", async () => {
    await withCapturedStdout(async () => {
      const port = await freePort();
      const server = await startServer(
        {
          ...KEY_ENV,
          WAITRON_VENUE_DIR: sharedVenueDir,
          WAITRON_HTTP_PORT: String(port),
          WAITRON_HTTP_HOST: "0.0.0.0",
          WAITRON_MIGRATIONS_DIR: migrationsRoot,
          WAITRON_ENV: "dev",
        },
        {},
        { timings: { minTickMs: 50, maxTickMs: 200, skipRetryMs: 100 } },
      );
      try {
        const res = await fetch(`http://127.0.0.1:${httpPort()}/api/device/equipment`, {
          headers: { [DEV_DEVICE_HEADER]: deviceId1 },
        });
        expect(res.status).toBe(200);
        const body = (await res.json()) as { notices: unknown; noticesUnavailable: unknown };
        expect(Array.isArray(body.notices)).toBe(true);
        expect(body.noticesUnavailable).toEqual([]);
      } finally {
        await server.close();
      }
    });
  }, 60_000);

  it("notes no clock from an equipment read made on the box itself, in the store boot created", async () => {
    await withCapturedStdout(async () => {
      const port = await freePort();
      witnessStores.length = 0;
      const server = await startServer(
        {
          ...KEY_ENV,
          WAITRON_VENUE_DIR: sharedVenueDir,
          WAITRON_HTTP_PORT: String(port),
          WAITRON_HTTP_HOST: "0.0.0.0",
          WAITRON_MIGRATIONS_DIR: migrationsRoot,
          WAITRON_ENV: "dev",
        },
        {},
        { timings: { minTickMs: 50, maxTickMs: 200, skipRetryMs: 100 } },
      );
      try {
        const deviceMs = Date.now();
        const res = await fetch(`http://127.0.0.1:${httpPort()}/api/device/equipment`, {
          headers: { [DEV_DEVICE_HEADER]: deviceId1, [DEVICE_CLOCK_HEADER]: String(deviceMs) },
        });
        expect(res.status).toBe(200);
        expect(witnessStores).toHaveLength(1);
        expect(witnessStores[0]!.witnesses()).toEqual([]);
      } finally {
        await server.close();
      }
    });
  }, 60_000);

  it("keeps, with its address, the clock of an equipment read from another machine, in the store boot created", async () => {
    await withCapturedStdout(async () => {
      const port = await freePort();
      witnessStores.length = 0;
      const server = await startServer(
        {
          ...KEY_ENV,
          WAITRON_VENUE_DIR: sharedVenueDir,
          WAITRON_HTTP_PORT: String(port),
          WAITRON_HTTP_HOST: "0.0.0.0",
          WAITRON_MIGRATIONS_DIR: migrationsRoot,
          WAITRON_ENV: "dev",
        },
        {},
        {
          timings: { minTickMs: 50, maxTickMs: 200, skipRetryMs: 100 },
          requestFromBox: () => false,
        },
      );
      try {
        const deviceMs = Date.now();
        const res = await fetch(`http://127.0.0.1:${httpPort()}/api/device/equipment`, {
          headers: { [DEV_DEVICE_HEADER]: deviceId1, [DEVICE_CLOCK_HEADER]: String(deviceMs) },
        });
        expect(res.status).toBe(200);
        expect(witnessStores).toHaveLength(1);
        expect(witnessStores[0]!.witnesses()).toEqual([
          expect.objectContaining({
            id: deviceId1,
            address: "127.0.0.1",
            witnessAt: new Date(deviceMs).toISOString(),
          }),
        ]);
      } finally {
        await server.close();
      }
    });
  }, 60_000);

  it("the equipment read tells a device two hours off that its time is wrong, while the box is synchronised", async () => {
    await withCapturedStdout(async () => {
      const port = await freePort();
      const server = await startServer(
        {
          ...KEY_ENV,
          WAITRON_VENUE_DIR: sharedVenueDir,
          WAITRON_HTTP_PORT: String(port),
          WAITRON_HTTP_HOST: "0.0.0.0",
          WAITRON_MIGRATIONS_DIR: migrationsRoot,
          WAITRON_ENV: "dev",
        },
        {},
        {
          timings: { minTickMs: 50, maxTickMs: 200, skipRetryMs: 100 },
          requestFromBox: () => false,
          boxHost: synchronisedBoxHost(),
        },
      );
      try {
        const deviceMs = Date.now() + 2 * 3_600_000;
        const res = await fetch(`http://127.0.0.1:${httpPort()}/api/device/equipment`, {
          headers: { [DEV_DEVICE_HEADER]: deviceId1, [DEVICE_CLOCK_HEADER]: String(deviceMs) },
        });
        expect(res.status).toBe(200);
        const body = (await res.json()) as { notices: { code: string }[] };
        expect(body.notices.filter((n) => n.code === "clock.device_wrong")).toEqual([
          expect.objectContaining({ code: "clock.device_wrong", severity: "warning" }),
        ]);
      } finally {
        await server.close();
      }
    });
  }, 60_000);

  it("the equipment read names a stuck kitchen printer", async () => {
    const [printer] = await sharedDb
      .insert(printers)
      .values({
        name: "Probe kitchen",
        transport: "network_tcp",
        host: "10.0.0.9",
      })
      .returning({ id: printers.id });
    const [station] = await sharedDb
      .insert(kitchenStations)
      .values({ name: "Probe kitchen", isDefault: false })
      .returning({ id: kitchenStations.id });
    await attachStationPrinterForTest(sharedDb, station!.id, printer!.id);
    const [job] = await sharedDb
      .insert(printJobs)
      .values({
        printerId: printer!.id,
        payload: Uint8Array.from([1]),
        kind: "document",
        status: "queued",
        createdAt: new Date(Date.now() - 3 * 60_000).toISOString(),
      })
      .returning({ id: printJobs.id });
    try {
      await withCapturedStdout(async () => {
        const port = await freePort();
        const server = await startServer(
          {
            ...KEY_ENV,
            WAITRON_VENUE_DIR: sharedVenueDir,
            WAITRON_HTTP_PORT: String(port),
            WAITRON_HTTP_HOST: "0.0.0.0",
            WAITRON_MIGRATIONS_DIR: migrationsRoot,
            WAITRON_ENV: "dev",
          },
          {},
          { timings: { minTickMs: 50, maxTickMs: 200, skipRetryMs: 100 } },
        );
        try {
          const res = await fetch(`http://127.0.0.1:${httpPort()}/api/device/equipment`, {
            headers: { [DEV_DEVICE_HEADER]: deviceId1 },
          });
          expect(res.status).toBe(200);
          const body = (await res.json()) as { notices: unknown[] };
          expect(body.notices).toContainEqual(
            expect.objectContaining({
              owner: "printers",
              code: "printer.jobs_waiting",
              params: expect.objectContaining({ printer: "Probe kitchen" }),
            }),
          );
        } finally {
          await server.close();
        }
      });
    } finally {
      await sharedDb.delete(printJobs).where(eq(printJobs.id, job!.id));
      await sharedDb
        .update(kitchenStations)
        .set({ printerIds: [] })
        .where(eq(kitchenStations.id, station!.id));
      await sharedDb.delete(kitchenStations).where(eq(kitchenStations.id, station!.id));
      await sharedDb.delete(printers).where(eq(printers.id, printer!.id));
    }
  }, 60_000);

  it("passes the development device identity to an Orders receipt-copy request", async () => {
    const [person] = await seedPersons(sharedDb, {
      displayName: "Orders copy probe",
      pinHash: hashPin("1234"),
      role: "staff",
    });
    const session = await withTransaction(sharedDb, (tx) =>
      startManagementSession(tx, { method: "password", personId: person!.id }),
    );
    const port = await freePort();
    const server = await startServer(
      {
        ...KEY_ENV,
        WAITRON_VENUE_DIR: sharedVenueDir,
        WAITRON_HTTP_PORT: String(port),
        WAITRON_HTTP_HOST: "0.0.0.0",
        WAITRON_MIGRATIONS_DIR: migrationsRoot,
        WAITRON_ENV: "dev",
      },
      {},
      { timings: { minTickMs: 50, maxTickMs: 200, skipRetryMs: 100 } },
    );
    try {
      const response = await fetch(
        `http://127.0.0.1:${httpPort()}/management-api/orders/${randomUUID()}/reprint`,
        {
          method: "POST",
          headers: {
            cookie: `${MANAGEMENT_COOKIE}=${session.token}`,
            [DEV_DEVICE_HEADER]: deviceId1,
            "content-type": "application/json",
          },
          body: JSON.stringify({ printerId: randomUUID() }),
        },
      );
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({
        error: { code: "device.forbidden_action", params: { action: "reprint" } },
      });
    } finally {
      await server.close();
      await sharedDb.execute(sql`delete from dashboard_sessions where person_id = ${person!.id}`);
      await sharedDb.execute(
        sql`delete from activity_log where person_id=${person!.id} or (subject_kind='person' and subject_id=${person!.id})`,
      );
      await sharedDb.execute(sql`delete from persons where id = ${person!.id}`);
    }
  }, 60_000);

  it("a non-development boot without Demo refuses the chooser header", async () => {
    const port = await freePort();
    const server = await startServer(
      {
        ...KEY_ENV,
        WAITRON_VENUE_DIR: sharedVenueDir,
        WAITRON_HTTP_PORT: String(port),
        WAITRON_MIGRATIONS_DIR: migrationsRoot,
        WAITRON_ENV: "preproduction",
        WAITRON_HTTP_LANDING_PORT: "0",
      },
      {},
      { timings: { minTickMs: 50, maxTickMs: 200, skipRetryMs: 100 } },
    );
    try {
      // With `config.devMode` false the header is inert, and with no cookie the read is refused.
      const res = await fetch(`http://127.0.0.1:${httpPort()}/api/device/me`, {
        headers: { [DEV_DEVICE_HEADER]: deviceId1 },
      });
      expect(res.status).toBe(401);
    } finally {
      await server.close();
    }
  }, 60_000);
});

describe("DEFAULT_MIGRATIONS_ROOT", () => {
  it("resolves to an absolute path named drizzle, the layout scripts/copy-migrations.mjs builds beside the bundle", () => {
    // Coverage says nothing about this expression's correctness: a relative root or a wrong basename
    // would miss the folders `scripts/copy-migrations.mjs` copies beside the bundle.
    expect(isAbsolute(DEFAULT_MIGRATIONS_ROOT)).toBe(true);
    expect(basename(DEFAULT_MIGRATIONS_ROOT)).toBe("drizzle");
  });
});

describe("startServer — what a trading boot wires behind its management routes", () => {
  const ADMIN_PASSWORD = "dashPass123";
  const ORIGIN = "https://dashboard.example.com";
  let venue: { directory: string; store: VenueDatabase };
  let db: Database;
  let port: number;
  let server: StartedServer;
  let cookie: string;

  beforeAll(async () => {
    venue = await freshVenue();
    db = venue.store.venue;
    await seedTradingVenue(db);
    const [admin] = await seedPersons(db, {
      displayName: "Route Admin",
      pinHash: hashPin("1234"),
      passwordHash: hashPassword(ADMIN_PASSWORD),
      email: "route-admin@example.test",
      role: "admin",
    });
    const session = await withTransaction(db, async (tx) => {
      const session = await startManagementSession(tx, { method: "password", personId: admin!.id });
      await setFreshManagementSignIn(tx, session.token);
      return session;
    });
    cookie = `${MANAGEMENT_COOKIE}=${session.token}`;
    port = await freePort();
    server = await startServer({
      ...KEY_ENV,
      WAITRON_VENUE_DIR: venue.directory,
      WAITRON_HTTP_PORT: String(port),
      WAITRON_MIGRATIONS_DIR: migrationsRoot,
      WAITRON_ENV: "preproduction",
    });
    await awaitListening(httpPort());
  }, 120_000);

  afterAll(async () => {
    if (server !== undefined) await server.close();
    const store = venue?.store;
    if (store !== undefined) await store.close();
    if (venue !== undefined) await rm(venue.directory, { recursive: true, force: true });
  });

  async function invite(email: string): Promise<unknown> {
    const [invitee] = await liveFixture(httpPort(), async (db) =>
      seedPersons(db, {
        displayName: `Invitee ${email}`,
        pinHash: hashPin("1234"),
        email,
        role: "staff",
        status: "pending",
      }),
    );
    const response = await fetch(
      `http://127.0.0.1:${httpPort()}/management-api/staff/${invitee!.id}/invitation`,
      { method: "POST", headers: { cookie, origin: ORIGIN } },
    );
    expect(response.status).toBe(200);
    return response.json();
  }

  async function changeOwnEmail(email: string): Promise<unknown> {
    const response = await fetch(
      `http://127.0.0.1:${httpPort()}/management-api/session/me/profile`,
      {
        method: "PUT",
        headers: { cookie, origin: ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({
          displayName: "Route Admin",
          firstNames: "Route",
          lastNames: "Admin",
          telephone: null,
          email,
          locale: "en-GB",
          currentPassword: ADMIN_PASSWORD,
        }),
      },
    );
    expect(response.status).toBe(200);
    return response.json();
  }

  it("exposes secret-free SMTP settings through trading boot", async () => {
    const endpoint = `http://127.0.0.1:${httpPort()}/management-api/email/settings`;
    const read = await fetch(endpoint, { headers: { cookie } });
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual({
      mode: "unconfigured",
      editable: true,
      settings: null,
      paidCloudEmail: false,
    });
    try {
      const changed = await fetch(endpoint, {
        method: "PUT",
        headers: { cookie, origin: ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({
          server: "smtp.example.test",
          port: 465,
          encryption: "tls",
          user: "private-user",
          password: "private-password",
          from: "venue@example.test",
        }),
      });
      expect(changed.status).toBe(200);
      expect(await changed.json()).toEqual({ saved: true });
      const configured = await fetch(endpoint, { headers: { cookie } });
      expect(configured.status).toBe(200);
      expect(await configured.json()).toEqual({
        mode: "smtp",
        editable: true,
        settings: {
          server: "smtp.example.test",
          port: 465,
          encryption: "tls",
          from: "venue@example.test",
          hasAuthentication: true,
        },
      });
    } finally {
      await liveFixture(httpPort(), (tx) =>
        deleteCredential(tx, { personId: null, purpose: "email.smtp" }),
      );
    }
  });

  it("sends account email through the SMTP gateway the vault holds, and sends none while it holds none", async () => {
    const inbox = await fetch(`http://127.0.0.1:${httpPort()}/management-api/email`, {
      headers: { cookie },
    });
    expect(inbox.status).toBe(200);
    expect(await inbox.json()).toEqual({ mode: "unconfigured", count: 0, messages: [] });
    expect(await invite("first-invitee@example.test")).toEqual({
      invitationSent: false,
      problem: "email.unconfigured",
      uncertain: false,
    });
    expect(await changeOwnEmail("first-change@example.test")).toEqual({
      emailVerificationSent: false,
      problem: "email.unconfigured",
      uncertain: false,
    });

    let markDelivered!: () => void;
    const delivered = new Promise<void>((resolve) => (markDelivered = resolve));
    const smtp = await startFakeSmtp(() => {
      if (smtp.messages.length === 2) markDelivered();
    });
    onTestFinished(smtp.close);
    try {
      await liveFixture(httpPort(), (tx) =>
        saveSmtpForTest(tx, loadKeyRing(KEY_ENV), {
          url: `smtp://127.0.0.1:${smtp.port}`,
          from: "Waitron <no-reply@example.test>",
        }),
      );
      const configured = await fetch(`http://127.0.0.1:${httpPort()}/management-api/email`, {
        headers: { cookie },
      });
      expect(await configured.json()).toEqual({ mode: "smtp", count: 0, messages: [] });

      expect(await invite("second-invitee@example.test")).toEqual({
        invitationSent: true,
        delivery: "queued",
      });
      expect(await changeOwnEmail("second-change@example.test")).toEqual({
        emailVerificationSent: true,
        delivery: "queued",
      });
      await delivered;
      await smtp.close();
      expect(smtp.messages.length).toBe(2);
      expect(smtp.messages[0]).toMatch(/^To: second-invitee@example\.test$/m);
      expect(smtp.messages[1]).toMatch(/^To: second-change@example\.test$/m);
    } finally {
      await smtp.close();
    }
  }, 60_000);

  it("changes the default with a real library image gap and preserves its metadata", async () => {
    const current = (await (
      await fetch(`http://127.0.0.1:${httpPort()}/api/content-languages`)
    ).json()) as { defaultLanguage: string; languages: string[] };
    const image = await samplePreparedImage({ width: 9, format: "png" });
    const saved = await liveFixture(httpPort(), (tx) =>
      uploadImage(
        tx,
        {
          image,
          names: { [current.defaultLanguage]: "Bread" },
        },
        { fallbackLanguage: current.defaultLanguage },
      ),
    );

    const next = { defaultLanguage: "fr", languages: ["fr", "es"] };
    try {
      const response = await fetch(
        `http://127.0.0.1:${httpPort()}/management-api/venue-languages`,
        {
          method: "PUT",
          headers: { cookie, origin: ORIGIN, "content-type": "application/json" },
          body: JSON.stringify({ content: { expected: current, value: next } }),
        },
      );

      expect(response.status).toBe(200);
      expect(
        await (await fetch(`http://127.0.0.1:${httpPort()}/api/content-languages`)).json(),
      ).toEqual({
        defaultLanguage: "fr",
        languages: ["fr", "es"],
      });
      const stored = await fetch(
        `http://127.0.0.1:${httpPort()}/management-api/images/${saved.image.id}`,
        {
          headers: { cookie },
        },
      );
      expect(stored.status).toBe(200);
      expect(((await stored.json()) as { image: { names: unknown } }).image.names).toEqual({
        [current.defaultLanguage]: "Bread",
      });
    } finally {
      const restored = await fetch(
        `http://127.0.0.1:${httpPort()}/management-api/venue-languages`,
        {
          method: "PUT",
          headers: { cookie, origin: ORIGIN, "content-type": "application/json" },
          body: JSON.stringify({ content: { expected: next, value: current } }),
        },
      );
      expect(restored.status).toBe(200);
    }
  }, 60_000);

  it("answers the content-language rules it worked out from the venue's country at boot", async () => {
    const response = await fetch(
      `http://127.0.0.1:${httpPort()}/management-api/content-language-rules`,
      {
        headers: { cookie },
      },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      required: ["es"],
      official: ["es", "ca", "ca-ES-valencia", "gl", "eu"],
      requiredNote: {
        area: {
          en: "Spain",
          es: "España",
          "gl-ES": "España",
          "eu-ES": "Espainia",
          "ca-ES": "Espanya",
          "ca-ES-valencia": "Espanya",
        },
        reason: {
          en: "Waitron keeps Spanish available for customers in Spain.",
          es: "Waitron mantiene disponible el castellano para los clientes en España.",
          "gl-ES": "Waitron mantén dispoñible o castelán para a clientela de España.",
          "ca-ES": "Waitron manté disponible el castellà per als clients d’Espanya.",
          "ca-ES-valencia": "Waitron manté disponible el castellà per als clients d’Espanya.",
        },
      },
    });
  }, 60_000);

  it("raises the backup-disabled alert from the backup supervisor's live status", async () => {
    const response = await fetch(`http://127.0.0.1:${httpPort()}/management-api/alerts`, {
      headers: { cookie },
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { alerts: { code: string }[] };
    expect(body.alerts.map((alert) => alert.code)).toContain("backup.disabled");
  }, 60_000);

  it("raises the Translate all notice for a finished run nobody has opened", async () => {
    const jobId = randomUUID();
    let productId: string;
    await liveFixture(httpPort(), async (tx) => {
      const product = await createProduct(tx, {
        categoryId: null,
        name: "STAFF Notice bread",
        kitchenName: "KITCHEN Notice bread",
        unitId: null,
        unitPrice: "3.00",
      });
      productId = product.id;
      const { defaultLanguage: language } = await readContentLanguages(tx, "en");
      const { cells } = await resolveTranslationCells(
        tx,
        [{ kind: "product", id: productId, language, field: "name" }],
        { fallbackLanguage: "en", required: ["es"] },
      );
      await tx.insert(contentSuggestionJobs).values({
        id: jobId,
        runId: randomUUID(),
        position: 1,
        state: "done",
        sent: { [`product:${productId}`]: { missing: [language], source: "{}" } },
        runTotal: 1,
        total: 1,
        done: 1,
        released: true,
        finishedAt: "2026-10-14T10:00:00.000Z",
      });
      await tx.insert(contentSuggestions).values({
        jobId,
        kind: "product",
        itemId: productId,
        language,
        text: "CLIENT-en Bread",
        expected: suggestionEvidence(cells[0]!, language),
      });
    });
    try {
      const response = await fetch(`http://127.0.0.1:${httpPort()}/management-api/alerts`, {
        headers: { cookie },
      });
      expect(response.status).toBe(200);
      const body = (await response.json()) as { alerts: { area: string }[] };
      expect(body.alerts.filter((alert) => alert.area === "content")).toEqual([
        {
          key: "content.suggestions_ready",
          kind: "ongoing",
          area: "content",
          code: "content.suggestions_ready",
          params: { count: 1, failed: 0 },
          severity: "notice",
          since: "2026-10-14T10:00:00.000Z",
          screen: "translations",
        },
      ]);
    } finally {
      await liveFixture(httpPort(), async (tx) => {
        await tx.delete(contentSuggestions);
        await tx.delete(contentSuggestionJobs);
        await tx.delete(products).where(eq(products.id, productId));
      });
    }
  }, 60_000);

  it("gives the archive routes and the bucket-copy routes one queue: switching the bucket copy off waits behind a held archive write", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const handed = backupQueue.handed;
    const started = backupQueue.started;
    backupQueue.gate = gate;
    try {
      // Switching archives off, not a key change: a key change is refused before the queue over
      // this plain-HTTP listener.
      const rotation = fetch(`http://127.0.0.1:${httpPort()}/api/backup/disable`, {
        method: "POST",
        headers: { cookie, origin: ORIGIN, "content-type": "application/json" },
        body: "{}",
      });
      await vi.waitFor(() => expect(backupQueue.started).toBe(started + 1), {
        timeout: POLL_TRIES * POLL_INTERVAL_MS,
      });

      const switchOff = fetch(`http://127.0.0.1:${httpPort()}/api/backup/stream`, {
        method: "DELETE",
        headers: { cookie, origin: ORIGIN },
      });
      await vi.waitFor(() => expect(backupQueue.handed).toBe(handed + 2), {
        timeout: POLL_TRIES * POLL_INTERVAL_MS,
      });
      await delay(POLL_INTERVAL_MS);
      expect(backupQueue.started).toBe(started + 1);

      backupQueue.gate = undefined;
      release();
      const rotationResponse = await rotation;
      expect(rotationResponse.status).toBe(409);
      expect(await rotationResponse.json()).toEqual({
        error: { code: "backup.not_configured", params: {} },
      });
      const switchOffResponse = await switchOff;
      expect(backupQueue.started).toBe(started + 2);
      expect(switchOffResponse.status).toBe(200);
      expect(await switchOffResponse.json()).toMatchObject({ configured: false });
    } finally {
      release();
      backupQueue.gate = undefined;
    }
  }, 60_000);
});
