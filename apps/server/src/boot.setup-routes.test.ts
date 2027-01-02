import { createServiceZone } from "@waitron/venue-service";
import { firstPageText } from "./testing/pack-first-page.js";
import { readRecoveryPackPdf } from "@waitron/recovery-pack/src/read-pack-pdf.js";
import { createHash, randomUUID } from "node:crypto";
import { SETUP_RECEIVE_LIMITS } from "./request-receive-limits.js";
import { listener } from "./testing/ephemeral-listener.js";
import { saveSmtpForTest } from "./testing/saved-smtp.js";
import { seedBusinessDay, seedVenueSettings } from "@waitron/db/testing/seed.js";
import { ensureStreamId } from "@waitron/db";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { publishRestoreFlow } from "./restore-flow.js";
import { ownContactUrl } from "./box-name.js";
import type { BoxHostClient, BoxHostRequests } from "./box-host-client.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { nodeDumpEntry } from "./testing/node-copy.js";
import { spawn, spawnSync } from "node:child_process";
import { ownedHourSetup } from "../test/owned-hour-setup.js";
import { hashPassword, hashPin, persons, startManagementSession } from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import type { Hono } from "hono";
import { createServer } from "node:net";
import { createServer as createHttpServer } from "node:http";
import {
  createServer as createHttpsServer,
  get as httpsGet,
  Server as HttpsServer,
} from "node:https";
import type { AddressInfo } from "node:net";
import { chmod, cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  deviceProfiles,
  openVenueDatabase,
  readDeploymentEnvironment,
  stampDeployment,
  nodes,
  taxpayer,
  withTransaction,
  type Database,
  type VenueDatabase,
} from "@waitron/db";
import {
  backupKey,
  loadKeyRing,
  makeMasterKey,
  masterKeyId,
  sealingPublicKey,
} from "@waitron/credentials";
import { applyMigrations, manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { enabledModules, parseModuleConfig } from "@waitron/module";
import { savePrivacyContact } from "@waitron/provisioning";
import { decodeMasterKeyCode, encodeMasterKeyCode } from "@waitron/shared";
import { readStagedConfigurationImport } from "./configuration-import.js";
import { NOT_SET_UP_WORDS } from "./i18n/trust-page.js";
import { parseEnvFile } from "./env-file.js";
import { BACKUP_ENV_FILE, SETUP_BOX_NAME_FILE, SETUP_CLOCK_STEP_FILE } from "@waitron/store";
import {
  assignMenuToVenue,
  createMenu,
  createCategory,
  createProduct,
  readContentLanguages,
  writeContentLanguages,
} from "@waitron/menu";
import type { StartedServer, StartServerSeams } from "./boot.js";
import { lookupBoxName, type MdnsQuerySocket } from "./box-lookup.js";
import { ephemeralServerFixture } from "./testing/ephemeral-server-fixture.js";
import { retainHttpListener } from "./testing/retained-http-listener.js";
import { adoptRetainedListeners } from "./testing/retained-http-adoption.mjs";
import { fakeMdnsSocket } from "./testing/fake-mdns-socket.js";
import { ALL_MODULES } from "./modules.js";
import { schemaVersionsByModule } from "./backup-manifest.js";
import { packArchive } from "./backup-archive.js";
import { heldBackupKey } from "./testing/backup-key.js";
import { WRONG_MASTER_KEY } from "./testing/master-key.js";
import { masterKeyArchiveBytes, packSealedArchive } from "./testing/master-key-archive.js";
import {
  buildConfigurationBundle,
  decodeConfigurationBundle,
  encodeConfigurationBundle,
} from "./configuration-transfer.js";
import { provisionAllocatedTestVenue as provisionVenue } from "./testing/allocated-provision.js";
import { venueModuleConfig } from "./provision.js";
import { readModuleConfig } from "./module-config.js";
import { ensureBoxSecrets } from "./box-secrets.js";
import { writeStreamSettings } from "./stream-host.js";
import { endorseKey, generateNodeKeyPair } from "@waitron/membership";
import { mintSelfSignedServerCert } from "./self-signed-cert.js";
import { signPointer } from "@waitron/stream";
import { TEST_MASTER_KEY, bucketRecovery } from "../test/bucket-restore-command.js";
import { loadNodeIdentity } from "./node-config.js";
import type { TradingContext } from "./trading-context.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import { DEVICE_COOKIE } from "./device-session.js";
import { loadBoxEnv } from "./box-env.js";
import { offerProducts } from "./testing/zone-offers.js";
import { freePort, freePorts } from "./testing/free-ports.js";
import {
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
  withCapturedStdout,
  withMockedKill,
  provisionVenueBody,
  parseEnvLines,
  waitForEvent,
  startFakeSmtp,
  seedTradingVenue,
  fetchHealthOk,
} from "./testing/boot-harness.js";
import { createHourTestClock, type HourTestClock } from "./testing/hour-test-clock.js";
import { clockServiceAnswer, synchronisedBoxHost } from "./testing/synchronised-box-host.js";
import { useTestProducer } from "./testing/test-producer.js";
import * as bootHarness from "./testing/boot-harness.js";
import { mainBoxJoinRoutes, type SetupPageSend } from "./testing/setup-join.js";
import type { MirrorBundle } from "./mirror-bundle.js";
import { PAIR_BUNDLE_FIELDS } from "./testing/pair-bundle.js";
import { backupArchiveKey } from "./backup-keys.js";
import { stageRestoreRequest } from "./restore-request.js";
import { createCloudConnection } from "./cloud-client.js";

vi.mock("./restore-request.js", { spy: true });
vi.mock("./cloud-client.js", { spy: true });

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

const receiveTiming = vi.hoisted(() => ({ scaleOrdinary: 1 }));
vi.mock("./request-receive-limits.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./request-receive-limits.js")>();
  return {
    ...actual,
    attachRequestReceiveLimits: (
      server: HttpsServer,
      overrides?: Partial<typeof actual.SETUP_RECEIVE_LIMITS>,
    ) => {
      if (receiveTiming.scaleOrdinary === 1)
        return actual.attachRequestReceiveLimits(server, overrides);
      return actual.attachRequestReceiveLimits(server, {
        ...overrides,
        ordinaryMs:
          (overrides?.ordinaryMs ?? actual.SETUP_RECEIVE_LIMITS.ordinaryMs) *
          receiveTiming.scaleOrdinary,
        checkMs: 5,
      });
    },
  };
});

const MAIN_NODE_ID = "44444444-4444-4444-8444-444444444444";
const SEALING_MASTER_KEY = makeMasterKey();
const SEALING_MASTER_KEY_TEXT = encodeMasterKeyCode(SEALING_MASTER_KEY);
/** A backup file of a lone, empty manifest, made under {@link SEALING_MASTER_KEY}. */
const sealedManifestOnly = () =>
  new Uint8Array(
    masterKeyArchiveBytes(
      packArchive([{ name: "manifest.json", bytes: Buffer.from("{}") }]),
      SEALING_MASTER_KEY,
    ),
  );

/** A main box's answer to an adopt, with the parts a test varies given. */
function bundleFor(overrides: {
  boxCaPem: string;
  boxCaKeyPem: string;
  endorsement: unknown;
  moduleOverrides: Record<string, boolean>;
  primaryPublicKey: string;
}) {
  const { endorsement, ...rest } = overrides;
  return {
    designated: { nodeId: MAIN_NODE_ID },
    taxpayer: { country: "ES", taxId: "80000001K" },
    primaryNode: { name: "Till 1", filingModule: "fiscal-verifactu", taxModule: null },
    environment: "preproduction",
    boxHostname: "waitron.local",
    ...PAIR_BUNDLE_FIELDS,

    reservedIdentity: { modules: {}, series: [], endorsement },
    credentialsRing: { key: Buffer.alloc(32, 8).toString("base64"), version: 1 },
    backupSettings: null,
    ...rest,
  };
}

/** {@link joinThenFinish} through a setup start's `post`. */
function joinOn(post: (path: string, init: RequestInit) => Promise<Response>): SetupPageSend {
  return (path, { method = "POST", body, handle }) =>
    post(path, {
      method,
      headers: {
        "content-type": "application/json",
        ...(handle === undefined ? {} : { "x-waitron-join-handle": handle }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
}

const { beforeServerStarts, startServer, httpPort, startConfiguredServer } =
  ephemeralServerFixture();

// The setup refusal needs a stamp written after boot; its fixture shares the server's write queue.
vi.mock("./setup-api.js", async (original) => {
  const actual = await original<typeof import("./setup-api.js")>();
  return {
    ...actual,
    mountSetup: (...args: Parameters<typeof actual.mountSetup>) => {
      const [app, deps] = args;
      app.post("/__test/stamp-deployment", async (c) => {
        await withTransaction(deps.db!, () => stampDeployment(deps.db!, "production"));
        return c.body(null, 204);
      });
      return actual.mountSetup(...args);
    },
  };
});

/** The options boot hands the setup start's restore preparation. */
const recovery = vi.hoisted(() => ({
  options: undefined as
    | Parameters<typeof import("./recovery-preparation.js").createSetupRecoveryPreparation>[0]
    | undefined,
}));
vi.mock("./recovery-preparation.js", async (original) => {
  const actual = await original<typeof import("./recovery-preparation.js")>();
  return {
    ...actual,
    createSetupRecoveryPreparation: (
      options: Parameters<typeof actual.createSetupRecoveryPreparation>[0],
    ) => {
      recovery.options = options;
      return actual.createSetupRecoveryPreparation(options);
    },
  };
});

/**
 * `undici`'s `fetch` rejects here as it does in `boot.test.ts`, so no boot in this file reaches the
 * network through it; `Agent` passes through untouched. The global `fetch` this file uses against its
 * own server is Node's built-in one, which this mock does not replace.
 */
vi.mock("undici", async (importOriginal) => {
  const actual = await importOriginal<typeof import("undici")>();
  return {
    ...actual,
    fetch: vi.fn(() =>
      Promise.reject(
        new Error(
          "undici fetch disabled in boot.setup-routes.test.ts — see the comment above this mock",
        ),
      ),
    ),
  };
});

/**
 * Every bucket call the setup routes make is wrapped by `boundObjectStore`. This passes through to
 * the real wrapper, shortening its bound only while a test sets `bucketBound.timeoutMs`, so a test
 * can point a route at a bucket that never answers and see the route give up.
 */
const bucketBound = vi.hoisted(() => ({ timeoutMs: undefined as number | undefined }));
vi.mock("./bounded-store.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./bounded-store.js")>();
  return {
    ...actual,
    boundObjectStore: (store: Parameters<typeof actual.boundObjectStore>[0], timeoutMs?: number) =>
      actual.boundObjectStore(store, bucketBound.timeoutMs ?? timeoutMs),
  };
});

/**
 * Passes through to the real `mountManagementApi`, keeping the app the latest boot mounted it on so a
 * test can send it a request in-process.
 */
const managementMount = vi.hoisted(() => ({ app: undefined as Hono | undefined }));
vi.mock("./management-api.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./management-api.js")>();
  return {
    ...actual,
    mountManagementApi: (...args: Parameters<typeof actual.mountManagementApi>) => {
      managementMount.app = args[0];
      return actual.mountManagementApi(...args);
    },
  };
});

/**
 * Passes through to the real credential reads, holding a read of the mail settings inside its
 * transaction for `delayMs` while a test sets it.
 */
const mailSettingsRead = vi.hoisted(() => ({ delayMs: undefined as number | undefined }));
vi.mock("@waitron/credentials", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@waitron/credentials")>();
  return {
    ...actual,
    tryGetCredential: async (...args: Parameters<typeof actual.tryGetCredential>) => {
      const delayMs = mailSettingsRead.delayMs;
      if (delayMs !== undefined && args[2].purpose === "email.smtp") {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      return actual.tryGetCredential(...args);
    },
  };
});

/**
 * The shared, migrated venue directory every boot below points `WAITRON_VENUE_DIR` at, plus the
 * suite's own open handle on it. The suite migrates it, not boot, because the identity rows have to
 * exist before boot reads them.
 */
let migrationsRoot: string;
let sharedVenueDir: string;
let sharedStore: VenueDatabase;
let sharedDb: Database;

beforeAll(async () => {
  sharedVenueDir = await mkdtemp(join(tmpdir(), "waitron-boot-venue-"));
  await applyMigrations(sharedVenueDir, migrationOptionsFor(manifestSets(), null));
  sharedStore = await openVenueDatabase(sharedVenueDir);
  sharedDb = sharedStore.venue;
  await seedSharedVenue(sharedDb);
  migrationsRoot = await mkdtemp(join(tmpdir(), "waitron-boot-migrations-"));
  await copyMigrationsRoot(migrationsRoot);
}, 180_000);

// A `beforeAll` that threw before a `mkdtemp` returned must not add an `rm(undefined)` failure beside
// the real one.
afterAll(async () => {
  if (sharedStore !== undefined) await sharedStore.close();
  if (sharedVenueDir !== undefined) await rm(sharedVenueDir, { recursive: true, force: true });
  if (migrationsRoot !== undefined) await rm(migrationsRoot, { recursive: true, force: true });
  await rm(TRADING_STATE_DIR, { recursive: true, force: true });
});

describe("startServer — background listeners and sinks that fail or close", () => {
  it("serves the plain-HTTP landing page beside a trading boot that holds a minted leaf, and closes it with the server", async () => {
    const main = await retainHttpListener();
    const landing = await retainHttpListener();
    const port = main.port,
      landingPort = landing.port;
    const adoption = adoptRetainedListeners([main, landing]);
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-landing-"));

    await ensureBoxSecrets({
      stateDir,
      hostnames: ["waitron.local", "localhost"],
      now: () => new Date(),
    });
    const server = await startConfiguredServer({
      ...KEY_ENV,
      WAITRON_STATE_DIR: stateDir,
      WAITRON_VENUE_DIR: sharedVenueDir,
      WAITRON_HTTP_PORT: String(port),
      WAITRON_HTTP_HOST: "127.0.0.1",
      WAITRON_HTTP_LANDING_PORT: String(landingPort),
      WAITRON_MIGRATIONS_DIR: migrationsRoot,
      WAITRON_ENV: "preproduction",
    }).catch(async (error: unknown) => {
      adoption.restore();
      if (main.server.listening) await main.close();
      if (landing.server.listening) await landing.close();
      throw error;
    });
    try {
      await adoption.bound;
      await awaitListening(landingPort);
      const page = await fetch(`http://127.0.0.1:${landingPort}/`);
      expect(page.status).toBe(200);
      expect(page.headers.get("content-type")).toMatch(/^text\/html/);
      const pageHtml = await page.text();
      expect(pageHtml).toContain("/ca.crt");
      expect(pageHtml).not.toContain(NOT_SET_UP_WORDS.en);
      // The listener reads the boot's own state directory: it hands out the CA minted above.
      const ca = await fetch(`http://127.0.0.1:${landingPort}/ca.crt`);
      expect(ca.status).toBe(200);
      expect(await ca.text()).toBe(await readFile(join(stateDir, "tls", "ca.crt"), "utf8"));
    } finally {
      adoption.restore();
      await server.close();
      try {
        await expect(fetch(`http://127.0.0.1:${landingPort}/`)).rejects.toThrow();
      } finally {
        if (main.server.listening) await main.close();
        if (landing.server.listening) await landing.close();
        await rm(stateDir, { recursive: true, force: true });
      }
    }
  }, 60_000);

  it("warns once on stdout when the log directory cannot be written, and keeps serving", async () => {
    await withCapturedStdout(async (lines) => {
      const port = await freePort();
      const server = await startServer({
        ...KEY_ENV,
        WAITRON_VENUE_DIR: sharedVenueDir,
        WAITRON_HTTP_PORT: String(port),
        WAITRON_MIGRATIONS_DIR: migrationsRoot,
        WAITRON_ENV: "preproduction",
        // Under a non-directory, so the sink's directory can never be created.
        WAITRON_LOG_DIR: "/dev/null/waitron-logs",
      });
      try {
        await awaitListening(httpPort());
        expect(await waitForEvent(lines, "log.file_unavailable")).toMatchObject({
          level: "warn",
        });
        expect((await fetch(`http://127.0.0.1:${httpPort()}/api/node`)).status).toBe(200);
        expect(
          lines.filter((line) => line.includes('"event":"log.file_unavailable"')),
        ).toHaveLength(1);
      } finally {
        await server.close();
      }
    });
  }, 60_000);

  it("queues an answered reset before close and sends it after the next start", async () => {
    const smtp = await startFakeSmtp();
    beforeServerStarts();
    const venue = await freshVenue();
    try {
      const db = venue.store.venue;
      await seedTradingVenue(db);
      await seedPersons(db, {
        displayName: "Reset Person",
        pinHash: hashPin("1234"),
        passwordHash: hashPassword("resetPass123"),
        email: "reset-person@example.test",
        role: "staff",
      });
      await withTransaction(db, (tx) =>
        saveSmtpForTest(tx, loadKeyRing(KEY_ENV), {
          url: `smtp://127.0.0.1:${smtp.port}`,
          from: "Waitron <no-reply@example.test>",
        }),
      );
      const port = await freePort();
      const serverEnv = {
        ...KEY_ENV,
        WAITRON_VENUE_DIR: venue.directory,
        WAITRON_HTTP_PORT: String(port),
        WAITRON_MIGRATIONS_DIR: migrationsRoot,
        WAITRON_ENV: "preproduction",
      };
      let server = await startServer(serverEnv);
      try {
        await awaitListening(httpPort());
        mailSettingsRead.delayMs = 50;
        // In-process, so close() starts before the reset's work does.
        const response = await managementMount.app!.request("/management-api/password-reset", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: "reset-person@example.test" }),
        });
        expect(response.status).toBe(202);
        await server.close();
        expect(db.all(sql`select status from outgoing_mail`)).toEqual([{ status: "pending" }]);
        expect(smtp.messages).toEqual([]);
        mailSettingsRead.delayMs = undefined;
        server = await startServer(serverEnv);
        await vi.waitFor(() => expect(smtp.messages).toHaveLength(1), {
          timeout: POLL_TRIES * POLL_INTERVAL_MS,
        });
        expect(smtp.messages[0]).toMatch(/^To: reset-person@example\.test$/m);
      } finally {
        mailSettingsRead.delayMs = undefined;
        await server.close();
      }
    } finally {
      await smtp.close();
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  }, 60_000);
});

/** The same venue `provisionVenueBody` describes, with the admin secrets already hashed — the
 * shape `provisionVenue` takes behind the endpoint. */
function hashedVenueRequest(taxId: string) {
  const { admin, ...venue } = provisionVenueBody(taxId);
  return {
    ...venue,
    admin: {
      displayName: admin.displayName,
      pinHash: hashPin(admin.pin),
      passwordHash: hashPassword(admin.password),
      email: admin.email,
    },
  };
}

describe("startServer — setup-mode routes that hand work to the boot's own wiring", () => {
  const SETUP_CLOCK_MS = Date.parse("2026-10-16T11:40:00Z");
  const MAIN_AUTHORITY = mintSelfSignedServerCert({
    hostnames: ["waitron.local"],
    ipAddresses: [],
    now: new Date(SETUP_CLOCK_MS),
  });

  /** A restore without recovery details is refused unless the real environment names this file;
   * these cases test what happens after that check. */
  const OPERATION_FILE_BASE = {
    WAITRON_RECOVERY_OPERATION_FILE: join(tmpdir(), "waitron-unread-recovery-operation.json"),
  };
  const ES_MODULE_CONFIG = venueModuleConfig(parseModuleConfig({}, ALL_MODULES), "ES-common");

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.mocked(stageRestoreRequest).mockReset();
  });
  async function withSetupBoot(
    directory: string,
    env: Record<string, string>,
    use: (ctx: {
      post: (path: string, init: RequestInit) => Promise<Response>;
      get: (path: string) => Promise<Response>;
      kills: { pid: number; signal: string | number | undefined }[];
      stateDir: string;
      extraPorts: number[];
      /** The server's clock, unless `seams` brings its own. */
      testClock: HourTestClock;
    }) => Promise<void>,
    {
      extraPortCount = 0,
      beforeStart,
      onStarted,
      seams = {},
      base = {},
    }: {
      extraPortCount?: number;
      beforeStart?: (stateDir: string) => Promise<void>;
      onStarted?: (server: StartedServer, close: () => Promise<void>) => void;
      seams?: StartServerSeams;
      /** The real environment, which `startServer` takes beside the merged one. */
      base?: NodeJS.ProcessEnv;
    } = {},
  ): Promise<void> {
    const [configuredPort, ...drawn] = await freePorts(1 + extraPortCount);
    const held = extraPortCount > 0 ? await retainHttpListener() : undefined;
    const port = held?.port ?? configuredPort;
    let adoption: ReturnType<typeof adoptRetainedListeners> | undefined;
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-setup-routes-"));
    vi.useFakeTimers({ toFake: ["Date"], now: SETUP_CLOCK_MS });
    const clockStart = performance.now();
    vi.spyOn(Date, "now").mockImplementation(
      () => SETUP_CLOCK_MS + Math.trunc(performance.now() - clockStart),
    );
    const release = await import("@waitron/fiscal-verifactu/src/hour-release.js");
    const releaseSpy = vi.spyOn(release, "readHourRelease").mockReturnValue({
      instantMs: Date.parse("2026-10-15T00:00:00Z"),
      committedAt: "2026-10-15T00:00:00.000Z",
      sourceCommit: "a".repeat(40),
      generator: "scripts/generate-hour-release.mjs:v1",
      generatorSha256: "b".repeat(64),
    });
    const testClock = createHourTestClock(SETUP_CLOCK_MS);
    const internet = await import("@waitron/fiscal-verifactu/src/hour-clock-time-service.js");
    const internetSpy = vi
      .spyOn(internet, "observeTimeServiceHourClock")
      .mockImplementation(async () => ({
        source: "internet",
        result: "usable",
        instantMs: testClock.wall(),
        uncertaintyMs: 500,
        wallStartedMs: testClock.wall(),
        wallFinishedMs: testClock.wall(),
        monotonicStartedMs: testClock.monotonic(),
        monotonicFinishedMs: testClock.monotonic(),
      }));
    try {
      await beforeStart?.(stateDir);
      await withMockedKill(async (kills) => {
        if (held !== undefined) adoption = adoptRetainedListeners([held]);
        const start = extraPortCount > 0 ? startConfiguredServer : startServer;
        const server = await start(
          {
            WAITRON_VENUE_DIR: directory,
            WAITRON_HTTP_PORT: String(port),
            WAITRON_MIGRATIONS_DIR: migrationsRoot,
            WAITRON_STATE_DIR: stateDir,
            WAITRON_ENV: "preproduction",
            WAITRON_HTTP_LANDING_PORT: "0",
            ...env,
          },
          base,
          { testClock, ...seams },
        );
        let closing: Promise<void> | undefined;
        const close = () => (closing ??= server.close());
        onStarted?.(server, close);
        let closeTls: (() => Promise<void>) | undefined;
        try {
          await adoption?.bound;
          if (extraPortCount > 0) await awaitListening(port!);
          const { via, close } = httpsVia(await readFile(join(stateDir, "tls", "ca.crt")));
          closeTls = close;
          await use({
            post: async (path, init) => {
              if (path === "/setup-api/provision" && typeof init.body === "string") {
                const body = JSON.parse(init.body);
                if (body.mode === "live") {
                  const owned = await ownedHourSetup(
                    (input, options) => fetch(input, { ...options, ...via }),
                    `https://127.0.0.1:${httpPort()}`,
                    body.venue,
                    body.venue.admin.password,
                    body.configurationImport === true
                      ? { configurationImport: true, newTaxpayer: body.newTaxpayer === true }
                      : undefined,
                    testClock,
                  );
                  const {
                    venue: _,
                    configurationImport: __,
                    newTaxpayer: ___,
                    ...publication
                  } = body;
                  void _;
                  void __;
                  void ___;
                  const headers = new Headers(init.headers);
                  for (const [name, value] of Object.entries(owned.headers))
                    headers.set(name, value);
                  init = { ...init, headers, body: JSON.stringify(publication) };
                }
              }
              return fetch(`https://127.0.0.1:${httpPort()}${path}`, {
                ...via,
                method: "POST",
                ...init,
              });
            },
            get: (path) => fetch(`https://127.0.0.1:${httpPort()}${path}`, via),
            kills,
            stateDir,
            extraPorts: drawn,
            testClock,
          });
        } finally {
          try {
            await closeTls?.();
          } finally {
            await close();
          }
        }
      });
    } finally {
      adoption?.restore();
      if (held?.server.listening) await held.close();
      internetSpy.mockRestore();
      releaseSpy.mockRestore();
      vi.useRealTimers();
      await rm(stateDir, { recursive: true, force: true });
    }
  }

  it("the box display shows its own address only on the box and follows a restore", async () => {
    const venue = await freshVenue();
    await venue.store.close();
    let local = true;
    await withSetupBoot(
      venue.directory,
      { WAITRON_HTTP_HOST: "127.0.0.1", WAITRON_BOX_ADDRESSES: "192.168.1.20" },
      async ({ get, stateDir }) => {
        const page = await get("/box-screen");
        expect(page.status).toBe(200);
        expect(await page.text()).toContain("192.168.1.20");
        expect(page.headers.get("cache-control")).toBe("no-store");
        const refresh = () => get("/box-screen?refresh");
        const { createSetupOperationStore } = await import("./setup-operation.js");
        await expect(
          createSetupOperationStore(stateDir).run("restore", "hash", async () => {
            expect(await (await refresh()).text()).toContain("This box is being set up");
            throw new Error("cancel restore");
          }),
        ).rejects.toThrow("cancel restore");
        expect(await (await refresh()).text()).toContain(
          "Set up this box from a phone or computer",
        );
        local = false;
        expect((await get("/box-screen")).status).toBe(404);
        expect((await refresh()).status).toBe(404);
      },
      { seams: { requestProvenFromBox: () => local } },
    );
  }, 60_000);

  it("warns on the plain-HTTP landing and connection pages that the box is not set up yet", async () => {
    const venue = await freshVenue();
    const directory = venue.directory;
    await venue.store.close();
    const landing = await retainHttpListener();
    const adoption = adoptRetainedListeners([landing]);
    try {
      await withSetupBoot(
        directory,
        { WAITRON_HTTP_HOST: "127.0.0.1", WAITRON_HTTP_LANDING_PORT: String(landing.port) },
        async () => {
          await adoption.bound;
          await awaitListening(landing.port);
          const page = await fetch(`http://127.0.0.1:${landing.port}/`);
          expect(page.status).toBe(200);
          expect(await page.text()).toContain(NOT_SET_UP_WORDS.en);
          const connection = await fetch(
            `http://127.0.0.1:${landing.port}/setup/connection?lang=es&app=app`,
          );
          expect(connection.status).toBe(200);
          expect(await connection.text()).toContain(NOT_SET_UP_WORDS.es);
        },
        // A configured start keeps the landing port rather than drawing an ephemeral one.
        { extraPortCount: 1 },
      );
    } finally {
      adoption.restore();
      if (landing.server.listening) await landing.close();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("while setup mode runs, another process cannot take the venue lock", async () => {
    const venue = await freshVenue();
    const directory = venue.directory;
    await venue.store.close();
    try {
      await withSetupBoot(directory, {}, async () => {
        const child = spawnSync(
          process.execPath,
          [
            "--import",
            "tsx",
            "--input-type=module",
            "-e",
            `
          import { lockVenueDirectory, VenueInUseError } from ${JSON.stringify(new URL("../../../packages/store/src/venue-lock.ts", import.meta.url).href)};
          try {
            const hold = await lockVenueDirectory(process.argv[1]);
            hold.release();
            process.stdout.write("acquired");
          } catch (error) {
            if (!(error instanceof VenueInUseError)) throw error;
            process.stdout.write("refused");
          }
        `,
            directory,
          ],
          { encoding: "utf8", timeout: 30_000 },
        );
        expect(child.status, child.stderr).toBe(0);
        expect(child.stdout).toBe("refused");
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("A1251 closes the setup server when listener readiness refuses", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    const refused = new Error("setup listener readiness refused");
    const ready = bootHarness.awaitListening;
    const readiness = vi.spyOn(bootHarness, "awaitListening").mockImplementation(async (port) => {
      await ready(port);
      throw refused;
    });
    let server: StartedServer | undefined;
    const use = vi.fn();
    try {
      await expect(
        withSetupBoot(venue.directory, {}, use, {
          extraPortCount: 1,
          onStarted: (started) => {
            server = started;
          },
        }),
      ).rejects.toBe(refused);
      expect(use).not.toHaveBeenCalled();
      expect(() => beforeServerStarts()).not.toThrow();
    } finally {
      readiness.mockRestore();
      try {
        await server?.close();
      } finally {
        await venue.store.close();
        await rm(venue.directory, { recursive: true, force: true });
      }
    }
  });

  it("the setup and restore pages set the box's clock through the setup start's own setter", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    const boxHost = { ...synchronisedBoxHost(), setClock: vi.fn() };
    try {
      await withSetupBoot(
        venue.directory,
        {},
        async ({ post, stateDir }) => {
          const json = { "content-type": "application/json" };
          const claimed = await post("/setup-api/first-setup/claim", {
            headers: json,
            body: JSON.stringify({ venue: provisionVenueBody("60000010W") }),
          });
          expect(claimed.status).toBe(200);
          const claim = await claimed.json();
          const headers = {
            ...json,
            "X-Waitron-Setup-Owner": claim.capability,
            "X-Waitron-Setup-Attempt": claim.state.attemptId,
            "X-Waitron-Setup-Revision": String(claim.state.revision),
            "X-Waitron-Setup-Generation": String(claim.state.ownerGeneration),
          };
          const prepare = async (proposal: unknown) =>
            (
              await (
                await post("/setup-api/first-setup/preparation", {
                  headers,
                  body: JSON.stringify({ module: "fiscal-verifactu", proposal }),
                })
              ).json()
            ).preparation;
          const challenge = await prepare({ action: "clock-challenge" });
          // Only the setter answers `synchronised`: the module alone answers host_unavailable.
          expect(
            await prepare({
              action: "set-clock",
              browser: { challengeId: challenge.id, instantMs: Date.now() + 3_600_000 },
            }),
          ).toEqual({ status: "refused", reason: "synchronised" });
          // Only the setter answers `stale`, here for a reading taken at the epoch.
          expect(
            await recovery.options!.setBoxClock!(
              {
                offsetMs: 3_600_000,
                agreesWithinMs: 30_000,
                measuredAt: { wallMs: 0, monoMs: 0 },
                reading: { boxAt: "", witnessAt: "", uncertaintyMs: 0 },
              },
              async () => null,
            ),
          ).toEqual({ status: "refused", reason: "stale" });
          expect(boxHost.setClock).not.toHaveBeenCalled();
          await expect(readFile(join(stateDir, SETUP_CLOCK_STEP_FILE))).rejects.toMatchObject({
            code: "ENOENT",
          });
        },
        { seams: { boxHost, requestFromBox: () => false } },
      );
    } finally {
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  });

  it("refuses to finish a restore while a clock step's note cannot be written, and writes it on the next try", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    const clock = createHourTestClock(SETUP_CLOCK_MS);
    const boxHost = {
      clockStatus: async () => clockServiceAnswer(false),
      setClock: async ({ targetMs }: { targetMs: number }) => {
        const beforeMs = clock.wall();
        clock.set(targetMs);
        return { available: true as const, beforeMs, afterMs: clock.wall() };
      },
    };
    const drive = await driveHolding(sealedManifestOnly());
    const restore = (post: (path: string, init: RequestInit) => Promise<Response>) =>
      post("/setup-api/restore", driveRestore(drive, WRONG_MASTER_KEY));
    try {
      await withSetupBoot(
        venue.directory,
        {},
        async ({ post, kills, stateDir }) => {
          const notePath = join(stateDir, SETUP_CLOCK_STEP_FILE);
          // A folder where the note goes, so writing it fails.
          await mkdir(notePath);
          expect(
            await recovery.options!.setBoxClock!(
              {
                offsetMs: 3_600_000,
                agreesWithinMs: 30_000,
                measuredAt: { wallMs: clock.wall(), monoMs: clock.monotonic() },
                reading: { boxAt: "", witnessAt: "", uncertaintyMs: 0 },
              },
              async () => null,
            ),
          ).toEqual({ status: "set" });

          const refused = await restore(post);
          expect(refused.status).toBe(500);
          expect(((await refused.json()) as { error?: { code: string } }).error?.code).toBe(
            "setup.clock_step_unsaved",
          );
          expect(kills).toEqual([]);

          await rm(notePath, { recursive: true });
          const retried = await restore(post);
          // Past the note, the restore goes on to refuse the copy for its own reason.
          expect(((await retried.json()) as { error?: { code: string } }).error?.code).toBe(
            "promotion.break_glass_invalid",
          );
          const entries = JSON.parse(await readFile(notePath, "utf8")) as {
            params: { stepMs: number; source: string };
          }[];
          expect(entries).toHaveLength(1);
          expect(entries[0]!.params.source).toBe("setup");
          expect(kills).toEqual([]);
        },
        {
          seams: { boxHost, testClock: clock, requestFromBox: () => false, drivesRoot: drive.root },
          base: OPERATION_FILE_BASE,
        },
      );
    } finally {
      await rm(drive.root, { recursive: true, force: true });
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  }, 60_000);

  it("refuses to finish a live first setup while a clock step's note cannot be written, and writes it on the next try", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    const server: { clock?: HourTestClock } = {};
    const boxHost = {
      clockStatus: async () => clockServiceAnswer(false),
      setClock: async ({ targetMs }: { targetMs: number }) => {
        const beforeMs = server.clock!.wall();
        server.clock!.set(targetMs);
        return { available: true as const, beforeMs, afterMs: server.clock!.wall() };
      },
    };
    const sent = vi.spyOn(globalThis, "fetch");
    try {
      await withSetupBoot(
        venue.directory,
        // A development box, so a live setup needs no tax agency certificate.
        { WAITRON_ENV: "dev" },
        async ({ post, kills, stateDir, testClock }) => {
          server.clock = testClock;
          const notePath = join(stateDir, SETUP_CLOCK_STEP_FILE);
          await mkdir(notePath);
          // A step a little over a second, so the hour setup's own clocks still agree.
          expect(
            await recovery.options!.setBoxClock!(
              {
                offsetMs: 1_500,
                agreesWithinMs: 0,
                measuredAt: { wallMs: testClock.wall(), monoMs: testClock.monotonic() },
                reading: { boxAt: "", witnessAt: "", uncertaintyMs: 0 },
              },
              async () => null,
            ),
          ).toEqual({ status: "set" });

          const refused = await post("/setup-api/provision", {
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ mode: "live", venue: provisionVenueBody("60000014Y") }),
          });
          expect(refused.status, await refused.clone().text()).toBe(500);
          expect(((await refused.json()) as { error?: { code: string } }).error?.code).toBe(
            "setup.clock_step_unsaved",
          );
          expect(kills).toEqual([]);

          await rm(notePath, { recursive: true });
          const [url, init] = sent.mock.calls
            .filter(([input]) => String(input).endsWith("/setup-api/provision"))
            .at(-1)!;
          const retried = await fetch(url, init);
          expect(retried.status, await retried.clone().text()).toBe(200);
          await poll(() => (kills.length > 0 ? kills.length : undefined));
          const entries = JSON.parse(await readFile(notePath, "utf8")) as {
            params: { source: string };
          }[];
          expect(entries).toHaveLength(1);
          expect(entries[0]!.params.source).toBe("setup");
        },
        { seams: { boxHost, requestFromBox: () => false } },
      );
    } finally {
      sent.mockRestore();
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  }, 120_000);

  it("the setup start's ask timer stops when the server closes", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    let asks = 0;
    const querySocket = (): MdnsQuerySocket => {
      let onError: ((err: Error) => void) | undefined;
      return {
        on: ((event: string, handler: (err: Error) => void) => {
          if (event === "error") onError = handler;
        }) as MdnsQuerySocket["on"],
        query: () => {
          asks += 1;
          queueMicrotask(() => onError?.(new Error("bind EADDRINUSE 0.0.0.0:5353")));
        },
        destroy: (cb) => cb?.(),
      };
    };
    const mdns = fakeMdnsSocket();
    const random = vi.fn(() => 0);
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");
    try {
      await withSetupBoot(
        venue.directory,
        { WAITRON_HTTP_HOST: "0.0.0.0" },
        async () => {
          await vi.waitFor(() => expect(random).toHaveBeenCalledTimes(1));
          // The ask failed, so the box cannot know nobody else holds the name.
          mdns.query("waitron.local");
          expect(mdns.answers()).toEqual([]);
        },
        {
          seams: {
            mdnsQuerySocket: querySocket,
            mdnsSocket: () => mdns.socket,
            venueNameAskRandom: random,
          },
        },
      );
      const scheduled = setTimeoutSpy.mock.calls.findIndex(([, ms]) => ms === 30_000);
      expect(scheduled).toBeGreaterThanOrEqual(0);
      expect(clearTimeoutSpy).toHaveBeenCalledWith(setTimeoutSpy.mock.results[scheduled]!.value);
      expect(asks).toBe(1);
    } finally {
      setTimeoutSpy.mockRestore();
      clearTimeoutSpy.mockRestore();
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  }, 120_000);

  it("the setup start takes an answer from its configured box address for its own", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    const configured = "203.0.113.7";
    const querySocket = (): MdnsQuerySocket => {
      const handlers: {
        response?: (r: { answers: { name: string; type: string; data: unknown }[] }) => void;
        error?: (err: Error) => void;
      } = {};
      return {
        on: ((event: "response" | "error", handler: never) => {
          handlers[event] = handler;
        }) as MdnsQuerySocket["on"],
        query: () => {
          queueMicrotask(() => {
            handlers.response?.({
              answers: [{ name: "waitron.local", type: "A", data: configured }],
            });
          });
        },
        destroy: (cb) => cb?.(),
      };
    };
    const mdns = fakeMdnsSocket();
    const random = vi.fn(() => 0);
    try {
      await withSetupBoot(
        venue.directory,
        { WAITRON_HTTP_HOST: "0.0.0.0", WAITRON_BOX_ADDRESSES: configured },
        async () => {
          // The ask ends at its two-second limit.
          await vi.waitFor(() => expect(random).toHaveBeenCalledTimes(1), { timeout: 10_000 });
          mdns.query("waitron.local");
          expect(mdns.answers().map(({ name, data }) => ({ name, data }))).toEqual([
            { name: "waitron.local", data: configured },
          ]);
          // So does every later call this box makes to another box by name.
          await expect(
            lookupBoxName("waitron.local", { timeoutMs: 20, makeSocket: querySocket }),
          ).rejects.toMatchObject({ code: "mirror.peer_unresolved" });
        },
        {
          seams: {
            mdnsQuerySocket: querySocket,
            mdnsSocket: () => mdns.socket,
            venueNameAskRandom: random,
          },
        },
      );
    } finally {
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  }, 120_000);

  it("finishes a provision whose venue had already committed, re-using that venue rather than minting another", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    const precommittedStateDir = await mkdtemp(join(tmpdir(), "waitron-boot-precommitted-"));
    try {
      const committed = await provisionVenue(
        {
          ownerDb: venue.store.venue,
          moduleConfig: ES_MODULE_CONFIG,
          database: venue.directory,
          stateDir: precommittedStateDir,
        },
        { environment: "preproduction", venue: hashedVenueRequest("60000010W") },
      );

      const env = { WAITRON_MANAGEMENT_ORIGIN: "https://waitron.local" };
      await withSetupBoot(venue.directory, env, async ({ post, kills, stateDir }) => {
        const response = await post("/setup-api/provision", {
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ mode: "demo", venue: provisionVenueBody("60000010W") }),
        });
        expect(response.status).toBe(200);
        const reply = (await response.json()) as {
          masterKey: string;
          masterKeyName: string;
          recoveryPackPdf: string;
        };
        expect(reply).toEqual({
          provisioned: true,
          restarting: true,
          contactUrl: ownContactUrl("https://waitron.local", committed.nodeId),
          masterKey: expect.stringMatching(/^[2-9A-HJKMNP-Z]{4}( [2-9A-HJKMNP-Z]{4}){6}$/),
          masterKeyName: expect.stringMatching(/^\d{4}-\d{2}-\d{2} · [2-9A-HJKMNP-Z]{4}$/),
          recoveryPackPdf: expect.stringMatching(/^[A-Za-z0-9+/]+={0,2}$/),
        });
        expect(decodeMasterKeyCode(reply.masterKey)).toHaveLength(16);
        expect(Buffer.from(reply.recoveryPackPdf, "base64").subarray(0, 4).toString("latin1")).toBe(
          "%PDF",
        );
        const trading = parseEnvLines(await readFile(join(stateDir, "trading.env"), "utf8"));
        expect(trading.WAITRON_NODE_ID).toBe(committed.nodeId);
        expect(trading).not.toHaveProperty("WAITRON_TILL_TILL_ID");
        const shown = decodeMasterKeyCode(reply.masterKey);
        expect(parseEnvFile(await readFile(join(stateDir, BACKUP_ENV_FILE), "utf8"))).toEqual({
          WAITRON_BACKUP_RECOVERY_KEY: backupKey(shown, 1).toString("base64url"),
          WAITRON_BACKUP_KEY_NUMBER: "1",
          WAITRON_BACKUP_MASTER_KEY_ID: masterKeyId(sealingPublicKey(shown)).toString("hex"),
          WAITRON_BACKUP_MASTER_KEY_DAY: reply.masterKeyName.slice(0, 10),
        });
        await poll(() => (kills.length > 0 ? kills.length : undefined));
        expect(kills).toEqual([{ pid: process.pid, signal: "SIGTERM" }]);
      });
      const nodeCount = await venue.store.venue.execute<{ n: number }>(
        sql`select cast(count(*) as int) as n from nodes`,
      );
      expect(nodeCount.rows[0]!.n).toBe(1);
    } finally {
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
      await rm(precommittedStateDir, { recursive: true, force: true });
    }
  }, 60_000);

  it("provisions no till, and the trading start that follows sells from a paired device with no WAITRON_TILL_TILL_ID", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    const keptStateDir = await mkdtemp(join(tmpdir(), "waitron-boot-no-till-state-"));
    try {
      let trading: Record<string, string> = {};
      let closeSetup: () => Promise<void>;
      let shuttingDown: Promise<void> | undefined;
      await withSetupBoot(
        venue.directory,
        {},
        async ({ post, stateDir }) => {
          const response = await post("/setup-api/provision", {
            headers: { "content-type": "application/json", "X-Waitron-Recovery-Pack-Locale": "en" },
            body: JSON.stringify({
              mode: "prepare",
              venue: provisionVenueBody("60000011A"),
              email: {
                server: "smtp.example.test",
                port: 587,
                encryption: "starttls",
                from: "venue@example.test",
              },
            }),
          });
          expect(response.status, await response.clone().text()).toBe(200);
          const provision = (await response.json()) as {
            recoveryPackPdf: string;
            masterKeyName: string;
          };
          expect(typeof provision.recoveryPackPdf).toBe("string");
          const pack = await readRecoveryPackPdf(Buffer.from(provision.recoveryPackPdf, "base64"));
          expect(pack.masterKeyName).toBe(provision.masterKeyName);
          expect(await firstPageText(Buffer.from(provision.recoveryPackPdf, "base64"))).toContain(
            "Preparation",
          );
          await poll(() => (shuttingDown === undefined ? undefined : true));
          await shuttingDown;
          // The setup boot's state folder holds the keys the venue was sealed with; it is removed
          // when the setup boot closes, so the trading start runs from a copy.
          await cp(stateDir, keptStateDir, { recursive: true });
          trading = parseEnvLines(await readFile(join(stateDir, "trading.env"), "utf8"));
        },
        {
          onStarted: (_server, close) => {
            closeSetup = close;
          },
          seams: {
            restart: () => {
              shuttingDown = closeSetup();
            },
          },
        },
      );
      expect(trading).not.toHaveProperty("WAITRON_TILL_TILL_ID");
      const deviceRows = await venue.store.venue.execute<{ n: number }>(
        sql`select cast(count(*) as int) as n from devices`,
      );
      expect(deviceRows.rows[0]!.n).toBe(0);

      const cfg: TradingContext = {
        locale: "es-ES",
        ...loadNodeIdentity(trading),
        simplifiedInvoiceLimit: null,
      };
      const [profile] = await venue.store.venue
        .select({ id: deviceProfiles.id })
        .from(deviceProfiles)
        .where(eq(deviceProfiles.starter, "counter"));
      const paired = await enrolDeviceForTest(venue.store.venue, cfg, {
        name: "Bar",
        profileId: profile!.id,
      });
      const [waiterProfile] = await venue.store.venue
        .select({ id: deviceProfiles.id })
        .from(deviceProfiles)
        .where(eq(deviceProfiles.starter, "waiter"));
      expect(waiterProfile).toBeDefined();
      const waiterDevice = await enrolDeviceForTest(venue.store.venue, cfg, {
        name: "Waiter phone",
        profileId: waiterProfile!.id,
      });
      const [admin] = await venue.store.venue
        .select({ id: persons.id })
        .from(persons)
        .where(eq(persons.email, "admin@waitron.dev"));
      const offer = await withTransaction(venue.store.venue, async (tx) => {
        const menu = await createMenu(tx, {
          name: `Boot setup routes menu`,
        });
        const drinks = await createCategory(tx, { name: "Drinks" });
        const water = await createProduct(tx, {
          categoryId: drinks.id,
          name: "Water",
          pricingUnit: "each",
          unitPrice: "1.50",
        });
        await assignMenuToVenue(tx, menu.id);
        const offers = await offerProducts(tx);
        return offers.offerFor(water.id);
      });

      const port = await freePort();
      const server = await startServer(
        await loadBoxEnv(
          {
            WAITRON_STATE_DIR: keptStateDir,
            WAITRON_VENUE_DIR: venue.directory,
            WAITRON_MIGRATIONS_DIR: migrationsRoot,
            WAITRON_HTTP_PORT: String(port),
            WAITRON_HTTP_LANDING_PORT: "0",
          },
          keptStateDir,
        ),
      );
      const { via, close } = httpsVia(await readFile(join(keptStateDir, "tls", "ca.crt")));
      try {
        const base = `https://127.0.0.1:${httpPort()}`;
        async function signIn(device: typeof paired): Promise<string> {
          const deviceCookie = `${DEVICE_COOKIE}=${device.deviceId}.${device.token}`;
          const login = await fetch(`${base}/api/session`, {
            ...via,
            method: "POST",
            headers: { "content-type": "application/json", cookie: deviceCookie },
            body: JSON.stringify({ personId: admin!.id, pin: "1234" }),
          });
          expect(login.status, await login.clone().text()).toBe(200);
          return `${login.headers.get("set-cookie")!.split(";")[0]!}; ${deviceCookie}`;
        }
        const waiterCookie = await signIn(waiterDevice);
        const waiterZones = await fetch(`${base}/api/device/zones`, {
          ...via,
          headers: { cookie: waiterCookie },
        });
        expect(waiterZones.status, await waiterZones.clone().text()).toBe(200);
        const snapshot = await waiterZones.json();
        expect(snapshot).toMatchObject({
          startingZoneFrom: "profile",
          zones: [{ serviceMode: "prepay" }],
        });
        expect(snapshot.selectedZoneIds).toEqual([snapshot.zones[0].id]);
        expect(snapshot.startingZoneId).toBe(snapshot.zones[0].id);
        const room = await withTransaction(venue.store.venue, (tx) =>
          createServiceZone(tx, {
            name: "Dining room",
            departmentId: snapshot.zones[0].departmentId,
          }),
        );
        const after = await fetch(`${base}/api/device/zones`, {
          ...via,
          headers: { cookie: waiterCookie },
        });
        expect(after.status).toBe(200);
        const expanded = await after.json();
        expect(expanded.selectedZoneIds.toSorted()).toEqual(
          [snapshot.startingZoneId, room.id].sort(),
        );
        expect(expanded.startingZoneId).toBe(snapshot.startingZoneId);
        expect(expanded.startingZoneFrom).toBe("profile");
        const cookies = await signIn(paired);
        const billId = randomUUID();
        const sale = await fetch(`${base}/api/working-orders/${billId}/payments`, {
          ...via,
          method: "POST",
          headers: { "content-type": "application/json", cookie: cookies },
          body: JSON.stringify({
            dining: "eat_in",
            submissionId: billId,
            kind: "share",
            shareOf: 1,
            method: "cash",
            tendered: "2.00",
            basket: { lines: [{ menuItemId: offer, quantity: "1" }] },
          }),
        });
        expect(sale.status, await sale.clone().text()).toBe(200);
        const recorded = await venue.store.venue.execute<{ source: string; device_id: string }>(
          sql`select source, device_id from sales`,
        );
        expect(recorded.rows).toEqual([{ source: "device", device_id: paired.deviceId }]);
      } finally {
        await close();
        await server.close();
      }
    } finally {
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
      await rm(keptStateDir, { recursive: true, force: true });
    }
  }, 120_000);

  function expectThrowawayVenue(db: Database, taxId: string): void {
    expect(db.all(sql`select numero_instalacion from verifactu_identities`)).toEqual([
      { numero_instalacion: "0CNNW" },
    ]);
    expect(
      db.all(
        sql`select nif as taxpayer_nif, environment, allocation_key from verifactu_identities where event_key is not null`,
      ),
    ).toEqual([
      {
        taxpayer_nif: taxId,
        environment: "preproduction",
        allocation_key: expect.stringMatching(/^throwaway-/),
      },
    ]);
    expect(db.all(sql`select code, purpose from invoice_series order by code`)).toEqual([
      { code: "A-0CNNW", purpose: "standard" },
      { code: "FF-0CNNW", purpose: "full" },
      { code: "FR-0CNNW", purpose: "full_corrective" },
      { code: "R-0CNNW", purpose: "corrective" },
    ]);
    expect(db.all(sql`select environment from deployment`)).toEqual([
      { environment: "preproduction" },
    ]);
  }

  it("sets up Demo on a preproduction box with no supplied allocation, and the box restarts into trading", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    const keptStateDir = await mkdtemp(join(tmpdir(), "waitron-boot-throwaway-state-"));
    try {
      await withSetupBoot(
        venue.directory,
        { WAITRON_ENV: "preproduction" },
        async ({ post, kills, stateDir }) => {
          const response = await post("/setup-api/provision", {
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              mode: "demo",
              venue: {
                ...provisionVenueBody("60000012G"),
                staffLanguage: "en",
                admin: { ...provisionVenueBody("60000012G").admin, locale: "es-ES" },
              },
            }),
          });
          expect(response.status, await response.clone().text()).toBe(200);
          const reply = (await response.json()) as { masterKey: string; recoveryPackPdf: string };
          expect(reply).toEqual({
            provisioned: true,
            restarting: true,
            masterKey: expect.stringMatching(/^[2-9A-HJKMNP-Z]{4}( [2-9A-HJKMNP-Z]{4}){6}$/),
            masterKeyName: expect.stringMatching(/^\d{4}-\d{2}-\d{2} · [2-9A-HJKMNP-Z]{4}$/),
            recoveryPackPdf: expect.stringMatching(/^[A-Za-z0-9+/]+={0,2}$/),
          });
          expect(decodeMasterKeyCode(reply.masterKey)).toHaveLength(16);
          expect(
            Buffer.from(reply.recoveryPackPdf, "base64").subarray(0, 4).toString("latin1"),
          ).toBe("%PDF");
          await poll(() => (kills.length > 0 ? kills.length : undefined));
          expect(kills).toEqual([{ pid: process.pid, signal: "SIGTERM" }]);
          await cp(stateDir, keptStateDir, { recursive: true });
        },
      );
      expectThrowawayVenue(venue.store.venue, "60000012G");
      expect(
        venue.store.venue.all(sql`
        select name from kitchen_courses where starter_key = 'mains'
      `),
      ).toEqual([{ name: "Mains" }]);
      expect(
        venue.store.venue.all(sql`
        select name, kitchen_name from products where json_extract(customer_name, '$.en') = 'Ham croquettes'
      `),
      ).toEqual([{ name: "Croquettes", kitchen_name: "HAM CROQUETTES · TAPAS" }]);

      const port = await freePort();
      const server = await startServer(
        await loadBoxEnv(
          {
            WAITRON_STATE_DIR: keptStateDir,
            WAITRON_VENUE_DIR: venue.directory,
            WAITRON_MIGRATIONS_DIR: migrationsRoot,
            WAITRON_HTTP_PORT: String(port),
            WAITRON_HTTP_LANDING_PORT: "0",
          },
          keptStateDir,
        ),
      );
      const { via, close } = httpsVia(await readFile(join(keptStateDir, "tls", "ca.crt")));
      try {
        await fetchHealthOk(`https://127.0.0.1:${httpPort()}/health`, via);
        // A trading boot does not mount the setup surface: the path falls through to a non-JSON
        // answer rather than setup's status.
        const status = await fetch(`https://127.0.0.1:${httpPort()}/setup-api/status`, via);
        expect(status.headers.get("content-type") ?? "").not.toContain("application/json");
      } finally {
        await close();
        await server.close();
      }
      expectThrowawayVenue(venue.store.venue, "60000012G");
    } finally {
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
      await rm(keptStateDir, { recursive: true, force: true });
    }
  }, 120_000);

  it.each([
    ["", "copy", false],
    ["production", "production", false],
    ["preproduction", "preproduction", false],
    ["preproduction", "preproduction", true],
  ] as const)("Cloud restore %s as %s, rehearsal %s", async (setting, expected, rehearsal) => {
    beforeServerStarts();
    const venue = await freshVenue();
    const runtime = await import("./backup-verification-target.js");
    const { recoveryVerificationTarget } =
      await import("./testing/recovery-verification-target.js");
    const target = vi
      .spyOn(runtime, "currentBackupVerificationTarget")
      .mockImplementation(recoveryVerificationTarget);
    const fetchLocal = globalThis.fetch;
    const sent = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation((input, init) =>
        String(input).startsWith("https://cloud.example.test/")
          ? Promise.resolve(new Response(null, { status: 503 }))
          : fetchLocal(input, init),
      );
    try {
      await withSetupBoot(
        venue.directory,
        {
          WAITRON_ENV: setting,
          WAITRON_MANAGEMENT_RP_ID: "dashboard.example.com",
          WAITRON_MANAGEMENT_ORIGIN: "https://dashboard.example.com",
          WAITRON_CLOUD_ORIGIN: "https://cloud.example.test",
        },
        async ({ post, stateDir }) => {
          const reply = await post("/setup-api/cloud-recovery/start", { method: "POST" });
          expect(reply.status).toBe(503);
          const saved = JSON.parse(await readFile(join(stateDir, "cloud/recovery.json"), "utf8"));
          expect(saved.environment).toBe(expected);
          if (rehearsal) expect(saved.live).toBeNull();
          else expect(saved).not.toHaveProperty("live");
        },
        { seams: rehearsal ? { stream: { cloud: true } } : {} },
      );
    } finally {
      sent.mockRestore();
      target.mockRestore();
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  });

  it("gives setup's Cloud connection the box's own address", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    try {
      vi.mocked(createCloudConnection).mockClear();
      await withSetupBoot(
        venue.directory,
        {
          WAITRON_MANAGEMENT_ORIGIN: "https://waitron.local",
          WAITRON_CLOUD_ORIGIN: "https://cloud.example.test",
        },
        async () => {
          expect(createCloudConnection).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
              origin: "https://cloud.example.test",
              managementOrigin: "https://waitron.local",
            }),
          );
        },
      );
    } finally {
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  }, 120_000);

  it("saves a practice venue under the name its setup page showed, on the label too", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    try {
      await withSetupBoot(
        venue.directory,
        {
          WAITRON_MANAGEMENT_ORIGIN: "https://waitron.local",
          WAITRON_CLOUD_ORIGIN: "https://cloud.example.test",
        },
        async ({ post, stateDir }) => {
          const ca = await readFile(join(stateDir, "tls", "ca.crt"));
          // `fetch` replaces the Host header, which says which page is asking.
          const reply = await new Promise<string>((resolve, reject) => {
            httpsGet(
              {
                host: "127.0.0.1",
                port: httpPort(),
                path: "/setup-api/status",
                headers: { host: "waitron.local", "sec-fetch-site": "same-origin" },
                ca,
              },
              (response) => {
                response.setEncoding("utf8");
                let text = "";
                response.on("data", (chunk: string) => (text += chunk));
                response.on("end", () => resolve(text));
              },
            ).on("error", reject);
          });
          const { boxName } = JSON.parse(reply) as { boxName: string };
          expect(boxName).toMatch(/^box-[0-9a-f]{4}$/);
          const file = join(stateDir, SETUP_BOX_NAME_FILE);
          expect(await readFile(file, "utf8")).toBe(boxName.slice(4));

          const response = await post("/setup-api/provision", {
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ mode: "demo", venue: provisionVenueBody("60000012G") }),
          });
          expect(response.status, await response.clone().text()).toBe(200);
          expect(await response.json()).toMatchObject({
            contactUrl: `https://${boxName}.waitron.local`,
          });
          const saved = venue.store.venue.all(sql`select id from nodes`) as { id: string }[];
          expect(saved).toHaveLength(1);
          expect(`box-${saved[0]!.id.slice(0, 4)}`).toBe(boxName);
          await expect(readFile(file)).rejects.toMatchObject({ code: "ENOENT" });
        },
      );
    } finally {
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  }, 120_000);

  it("the setup HTTPS listener gives an ordinary request the ordinary receive window", async () => {
    beforeServerStarts();
    receiveTiming.scaleOrdinary = 1 / 1000;
    const venue = await freshVenue();
    try {
      await withSetupBoot(venue.directory, {}, async ({ get, post }) => {
        const raw = listener.current;
        expect(raw).toBeInstanceOf(HttpsServer);
        // Node's own limit is the upload's 12 hours; the ordinary one is ours.
        expect((raw as import("node:https").Server).requestTimeout).toBe(43_200_000);
        expect((raw as import("node:https").Server).headersTimeout).toBe(60_000);
        expect(SETUP_RECEIVE_LIMITS).toEqual({
          ordinaryMs: 300_000,
          uploadMs: 43_200_000,
          headersMs: 60_000,
          idleMs: 120_000,
          checkMs: 1000,
          minProgressBytes: 65_536,
        });
        expect((await get("/setup-api/status")).status).toBe(200);
        const body = new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode("{"));
          },
        });
        const response = await post("/setup-api/email-test", {
          headers: { "Content-Type": "application/json" },
          body,
          duplex: "half",
          signal: AbortSignal.timeout(2000),
        } as RequestInit);
        expect(response.status).toBe(408);
        await response.arrayBuffer();
      });
    } finally {
      receiveTiming.scaleOrdinary = 1;
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  });

  it("reports the process USB origin in fresh setup status", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    try {
      await withSetupBoot(
        venue.directory,
        { WAITRON_INSTALLATION_ORIGIN: "usb" },
        async ({ get }) => {
          const status = await get("/setup-api/status");
          expect(status.status).toBe(200);
          expect(await status.json()).toMatchObject({
            provisioned: false,
            installationOrigin: "usb",
          });
        },
      );
    } finally {
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  }, 120_000);

  it("the restore page's host asks the setup start's own box host, afresh at each reading", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    let synchronised = true;
    const boxHost: BoxHostClient = {
      clockStatus: vi.fn(async () => clockServiceAnswer(synchronised)),
      setClock: async () => ({ available: false, reason: "missing" }),
    };
    try {
      await withSetupBoot(
        venue.directory,
        {},
        async () => {
          const read = recovery.options!.timeServiceSynchronised!;
          const asked = vi.mocked(boxHost.clockStatus).mock.calls.length;
          expect(await read()).toBe(true);
          synchronised = false;
          expect(await read()).toBe(false);
          expect(vi.mocked(boxHost.clockStatus).mock.calls.length).toBe(asked + 2);
        },
        { seams: { boxHost } },
      );
    } finally {
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  }, 120_000);

  it("refuses Demo with no supplied allocation on a WAITRON_ENV=production box, writing nothing and staying in setup", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    try {
      await withSetupBoot(
        venue.directory,
        {
          WAITRON_ENV: "production",
          WAITRON_MANAGEMENT_RP_ID: "dashboard.example.com",
          WAITRON_MANAGEMENT_ORIGIN: "https://dashboard.example.com",
        },
        async ({ post, get, kills, stateDir }) => {
          const response = await post("/setup-api/provision", {
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ mode: "demo", venue: provisionVenueBody("60000013M") }),
          });
          expect(response.status).toBe(400);
          expect(await response.json()).toEqual({
            error: {
              code: "setup.mode_not_allowed",
              params: { environment: "production" },
            },
          });
          const status = await get("/setup-api/status");
          expect(status.status).toBe(200);
          expect(await status.json()).toMatchObject({
            provisioned: false,
            environment: "production",
            needs: ["venue"],
          });
          await expect(readFile(join(stateDir, "trading.env"))).rejects.toMatchObject({
            code: "ENOENT",
          });
          expect(kills).toEqual([]);
        },
      );
      for (const table of [
        "deployment",
        "taxpayer",
        "nodes",
        "verifactu_identities",
        "invoice_series",
      ]) {
        expect(venue.store.venue.all(sql.raw(`select * from ${table}`)), table).toEqual([]);
      }
    } finally {
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  }, 60_000);

  it("validates a restore artifact before staging it, refusing one the master key does not open", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    const drive = await driveHolding(sealedManifestOnly());
    try {
      await withSetupBoot(
        venue.directory,
        {},
        async ({ post, kills, stateDir }) => {
          const send = (masterKey: string) =>
            post("/setup-api/restore", driveRestore(drive, masterKey));
          const wrongKey = await send(WRONG_MASTER_KEY);
          expect(wrongKey.status).toBe(400);
          expect(((await wrongKey.json()) as { error?: { code: string } }).error?.code).toBe(
            "promotion.break_glass_invalid",
          );
          // The master key that made the file opens it, and validation refuses the copy inside.
          const response = await send(SEALING_MASTER_KEY_TEXT);
          const body = (await response.json()) as { error?: { code: string } };
          expect(response.status).toBe(422);
          expect(body.error?.code).toBe("restore.manifest_invalid");
          await expect(readFile(join(stateDir, "flows/restore/record.json"))).rejects.toMatchObject(
            {
              code: "ENOENT",
            },
          );
          expect(kills).toEqual([]);
        },
        { base: OPERATION_FILE_BASE, seams: { drivesRoot: drive.root } },
      );
    } finally {
      await rm(drive.root, { recursive: true, force: true });
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  }, 60_000);

  it("refuses a restore without recovery details unless the real environment names an operation file", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    const drive = await driveHolding(sealedManifestOnly());
    const restore = (post: (path: string, init: RequestInit) => Promise<Response>) =>
      post("/setup-api/restore", driveRestore(drive, WRONG_MASTER_KEY));
    const operationFile = OPERATION_FILE_BASE.WAITRON_RECOVERY_OPERATION_FILE;
    try {
      await withSetupBoot(
        venue.directory,
        { WAITRON_RECOVERY_OPERATION_FILE: operationFile },
        async ({ post, kills, stateDir }) => {
          const response = await restore(post);
          expect(response.status).toBe(400);
          expect(await response.json()).toEqual({
            error: { code: "setup.request_invalid", params: { field: "recoveryOperation" } },
          });
          await expect(readFile(join(stateDir, "flows/restore/record.json"))).rejects.toMatchObject(
            { code: "ENOENT" },
          );
          expect(kills).toEqual([]);
        },
        { seams: { drivesRoot: drive.root } },
      );
      await withSetupBoot(
        venue.directory,
        {},
        async ({ post, kills }) => {
          const response = await restore(post);
          expect(response.status).toBe(400);
          expect(((await response.json()) as { error?: { code: string } }).error?.code).toBe(
            "promotion.break_glass_invalid",
          );
          expect(kills).toEqual([]);
        },
        {
          base: { WAITRON_RECOVERY_OPERATION_FILE: operationFile },
          seams: { drivesRoot: drive.root },
        },
      );
    } finally {
      await rm(drive.root, { recursive: true, force: true });
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  }, 60_000);

  it("removes a decrypted copy a restore page left staged before the box stopped", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    const leftover = (stateDir: string) =>
      join(stateDir, "scratch/restore", "staged-recovery", "archive-validate-left");
    try {
      await withSetupBoot(
        venue.directory,
        {},
        async ({ stateDir }) => {
          await expect(readdir(dirname(leftover(stateDir)))).rejects.toMatchObject({
            code: "ENOENT",
          });
        },
        {
          beforeStart: async (stateDir) => {
            await mkdir(leftover(stateDir), { recursive: true });
            await writeFile(join(leftover(stateDir), "venue.db"), "decrypted venue");
          },
        },
      );
    } finally {
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  }, 60_000);

  it("removes the working folder a killed bucket restore left in the state folder", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    const leftover = (stateDir: string) => join(stateDir, "scratch", "stream-restore-left");
    try {
      await withSetupBoot(
        venue.directory,
        {},
        async ({ stateDir }) => {
          await expect(readdir(leftover(stateDir))).rejects.toMatchObject({ code: "ENOENT" });
        },
        {
          beforeStart: async (stateDir) => {
            await mkdir(leftover(stateDir), { recursive: true });
            await writeFile(join(leftover(stateDir), "venue.db"), "downloaded venue");
          },
        },
      );
    } finally {
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  }, 60_000);

  it("leaves a staged decrypted copy for the next start when this one fails before holding the venue folder", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-staged-early-"));
    const leftover = join(stateDir, "scratch/restore", "staged-recovery", "archive-validate-left");
    try {
      await mkdir(leftover, { recursive: true });
      await writeFile(join(leftover, "venue.db"), "decrypted venue");
      await expect(
        startServer(
          {
            WAITRON_VENUE_DIR: join(stateDir, "venue"),
            WAITRON_STATE_DIR: stateDir,
            WAITRON_MIGRATIONS_DIR: migrationsRoot,
            WAITRON_ENV: "preproduction",
            WAITRON_HTTP_PORT: String(await freePort()),
            WAITRON_HTTP_LANDING_PORT: "0",
            WAITRON_SETUP_APP_DIR: join(stateDir, "no-such-app"),
          },
          {},
        ),
      ).rejects.toMatchObject({
        code: "server.config_invalid",
        params: { variable: "WAITRON_SETUP_APP_DIR" },
      });
      expect(await readdir(dirname(leftover))).toEqual(["archive-validate-left"]);
    } finally {
      await rm(stateDir, { recursive: true, force: true });
    }
  });

  const FIRST_STEP_RESTORE = JSON.stringify({
    version: 1,
    id: "stopped-restore",
    kind: "restore",
    requestHash: "stopped-request",
    phase: "started",
    data: {},
    updatedAt: "2026-10-16T11:40:00.000Z",
  });
  async function leaveNote(stateDir: string, raw: string): Promise<string> {
    const note = join(stateDir, "flows/setup/operation.json");
    await mkdir(dirname(note), { recursive: true });
    await writeFile(note, raw);
    return note;
  }

  it("leaves a running process's staged copy and restore note alone when a second start is refused the venue folder", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-staged-second-"));
    const venueDir = join(stateDir, "venue");
    const staged = join(stateDir, "scratch/restore", "staged-recovery", "live-staged-copy");
    await mkdir(venueDir, { recursive: true });
    await mkdir(staged, { recursive: true });
    await writeFile(join(staged, "venue.db"), "decrypted venue in use by the first process");
    const note = await leaveNote(stateDir, FIRST_STEP_RESTORE);
    const holder = spawn(
      process.execPath,
      [
        "-e",
        `const {DatabaseSync}=require("node:sqlite");const c=new DatabaseSync(${JSON.stringify(join(venueDir, "venue.lock"))});c.exec("begin immediate");process.stdout.write("held\\n");setInterval(()=>{},1000);`,
      ],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    try {
      await new Promise<void>((resolve) => holder.stdout!.once("data", () => resolve()));
      await expect(
        startServer(
          {
            WAITRON_VENUE_DIR: venueDir,
            WAITRON_STATE_DIR: stateDir,
            WAITRON_MIGRATIONS_DIR: migrationsRoot,
            WAITRON_ENV: "preproduction",
            WAITRON_HTTP_PORT: String(await freePort()),
            WAITRON_HTTP_LANDING_PORT: "0",
          },
          {},
        ),
      ).rejects.toMatchObject({ code: "provisioning.database_in_use" });
      expect(await readdir(dirname(staged))).toEqual(["live-staged-copy"]);
      expect(await readFile(note, "utf8")).toBe(FIRST_STEP_RESTORE);
    } finally {
      holder.kill("SIGKILL");
      await rm(stateDir, { recursive: true, force: true });
    }
  }, 60_000);

  it("replaces a waiting restore and deletes setup validation's plaintext copy", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    const source = await freshVenue();
    await seedPersons(source.store.venue, {
      displayName: "Backup administrator",
      role: "admin",
      passwordHash: hashPassword("fixture-restore-password"),
    });
    const dumpDir = await mkdtemp(join(tmpdir(), "waitron-boot-validation-copy-"));
    let drive: Awaited<ReturnType<typeof driveHolding>> | undefined;
    try {
      const dump = join(dumpDir, "venue.db");
      await source.store.venue.archiveTo(dump);
      const artifact = masterKeyArchiveBytes(
        packSealedArchive(
          [
            {
              name: "manifest.json",
              bytes: Buffer.from(
                JSON.stringify({
                  manifestVersion: 1,
                  createdAt: "2026-10-12T00:00:00.000Z",
                  environment: "preproduction",
                  modules: {},
                }),
              ),
            },
            { name: "db.dump", bytes: await readFile(dump) },
            await nodeDumpEntry(source.store.node, dumpDir),
            {
              name: "secrets/trading.env",
              bytes: Buffer.from(
                ["WAITRON_NODE_ID=c0000000-0000-4000-8000-000000000008", ""].join("\n"),
              ),
            },
          ],
          SEALING_MASTER_KEY,
        ),
        SEALING_MASTER_KEY,
      );
      drive = await driveHolding(artifact);
      const held = drive;
      await withSetupBoot(
        venue.directory,
        {},
        async ({ post, stateDir, kills }) => {
          await publishRestoreFlow(
            stateDir,
            { version: 1, phase: "staged", request: { version: 1, environment: "preproduction" } },
            async (dir) => {
              await writeFile(join(dir, "artifact"), "earlier archive");
              await writeFile(join(dir, "key"), "earlier key");
            },
          );
          const response = await post(
            "/setup-api/restore",
            driveRestore(held, SEALING_MASTER_KEY_TEXT, { oldBoxGone: "1" }),
          );
          expect(response.status).toBe(202);
          expect(await response.json()).toEqual({ restoreStaged: true, restarting: true });
          expect(await readdir(join(stateDir, "scratch/restore"))).toEqual([]);
          expect(await readFile(join(stateDir, "flows/restore/artifact"))).toEqual(artifact);
          expect(await readFile(join(stateDir, "flows/restore/key"), "utf8")).toBe(
            heldBackupKey(SEALING_MASTER_KEY).key,
          );
          await poll(() => (kills.length > 0 ? kills.length : undefined));
          expect(kills).toEqual([{ pid: process.pid, signal: "SIGTERM" }]);
        },
        {
          base: OPERATION_FILE_BASE,
          seams: { drivesRoot: drive.root, boxHostRequests: noRelease },
        },
      );
    } finally {
      if (drive) await rm(drive.root, { recursive: true, force: true });
      await venue.store.close();
      await source.store.close();
      await rm(venue.directory, { recursive: true, force: true });
      await rm(source.directory, { recursive: true, force: true });
      await rm(dumpDir, { recursive: true, force: true });
    }
  }, 60_000);

  it("a drive restore with no environment stages the copy's own", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    const source = await freshVenue();
    await seedPersons(source.store.venue, {
      displayName: "Backup administrator",
      role: "admin",
      passwordHash: hashPassword("fixture-restore-password"),
    });
    const dumpDir = await mkdtemp(join(tmpdir(), "waitron-boot-copy-environment-"));
    let drive: Awaited<ReturnType<typeof driveHolding>> | undefined;
    try {
      const dump = join(dumpDir, "venue.db");
      await source.store.venue.archiveTo(dump);
      const artifact = masterKeyArchiveBytes(
        packSealedArchive(
          [
            {
              name: "manifest.json",
              bytes: Buffer.from(
                JSON.stringify({
                  manifestVersion: 1,
                  createdAt: "2026-10-12T00:00:00.000Z",
                  environment: "production",
                  modules: {},
                }),
              ),
            },
            { name: "db.dump", bytes: await readFile(dump) },
            await nodeDumpEntry(source.store.node, dumpDir),
            {
              name: "secrets/trading.env",
              bytes: Buffer.from(
                ["WAITRON_NODE_ID=c0000000-0000-4000-8000-000000000008", ""].join("\n"),
              ),
            },
          ],
          SEALING_MASTER_KEY,
        ),
        SEALING_MASTER_KEY,
      );
      drive = await driveHolding(artifact);
      const { file, sourceId } = drive;
      // A preproduction box and a production copy, so the record cannot hold the box's environment.
      await withSetupBoot(
        venue.directory,
        {},
        async ({ post, stateDir, kills }) => {
          const response = await post("/setup-api/restore", {
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              file,
              masterKey: SEALING_MASTER_KEY_TEXT,
              selectedSourceId: sourceId,
              oldBoxGone: "1",
            }),
          });
          expect(response.status).toBe(202);
          const record = JSON.parse(
            await readFile(join(stateDir, "flows/restore/record.json"), "utf8"),
          ) as { request: { environment: string } };
          expect(record.request.environment).toBe("production");
          await poll(() => (kills.length > 0 ? kills.length : undefined));
        },
        {
          base: OPERATION_FILE_BASE,
          seams: { drivesRoot: drive.root, boxHostRequests: noRelease },
        },
      );
    } finally {
      if (drive) await rm(drive.root, { recursive: true, force: true });
      await venue.store.close();
      await source.store.close();
      await rm(venue.directory, { recursive: true, force: true });
      await rm(source.directory, { recursive: true, force: true });
      await rm(dumpDir, { recursive: true, force: true });
    }
  }, 60_000);

  it("a drive restore is refused when the file changed after review, and stages the file reviewed", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    const source = await freshVenue();
    await seedPersons(source.store.venue, {
      displayName: "Backup administrator",
      role: "admin",
      passwordHash: hashPassword("fixture-restore-password"),
    });
    const dumpDir = await mkdtemp(join(tmpdir(), "waitron-boot-copy-changed-"));
    let drive: Awaited<ReturnType<typeof driveHolding>> | undefined;
    try {
      const dump = join(dumpDir, "venue.db");
      await source.store.venue.archiveTo(dump);
      const copyFor = async (environment: string) =>
        masterKeyArchiveBytes(
          packSealedArchive(
            [
              {
                name: "manifest.json",
                bytes: Buffer.from(
                  JSON.stringify({
                    manifestVersion: 1,
                    createdAt: "2026-10-12T00:00:00.000Z",
                    environment,
                    modules: {},
                  }),
                ),
              },
              { name: "db.dump", bytes: await readFile(dump) },
              await nodeDumpEntry(source.store.node, dumpDir),
              {
                name: "secrets/trading.env",
                bytes: Buffer.from(
                  ["WAITRON_NODE_ID=c0000000-0000-4000-8000-000000000008", ""].join("\n"),
                ),
              },
            ],
            SEALING_MASTER_KEY,
          ),
          SEALING_MASTER_KEY,
        );
      const reviewed = await copyFor("preproduction");
      const swapped = await copyFor("production");
      drive = await driveHolding(reviewed);
      const reviewedDrive = drive;
      await withSetupBoot(
        venue.directory,
        {},
        async ({ post, stateDir, kills }) => {
          // The same drive path, now holding a Live copy the same master key opens.
          await writeFile(reviewedDrive.at, swapped);
          const refused = await post(
            "/setup-api/restore",
            driveRestore(reviewedDrive, SEALING_MASTER_KEY_TEXT, { oldBoxGone: "1" }),
          );
          expect(refused.status).toBe(409);
          expect(await refused.json()).toMatchObject({ error: { code: "restore.copy_changed" } });
          await expect(readFile(join(stateDir, "flows/restore/record.json"))).rejects.toMatchObject(
            { code: "ENOENT" },
          );
          expect(kills).toEqual([]);

          const restored = await post(
            "/setup-api/restore",
            driveRestore(reviewedDrive, SEALING_MASTER_KEY_TEXT, {
              oldBoxGone: "1",
              selectedSourceId: createHash("sha256").update(swapped).digest("hex"),
            }),
          );
          expect(restored.status).toBe(202);
          const record = JSON.parse(
            await readFile(join(stateDir, "flows/restore/record.json"), "utf8"),
          ) as { request: { environment: string } };
          expect(record.request.environment).toBe("production");
          expect(await readFile(join(stateDir, "flows/restore/artifact"))).toEqual(swapped);
          await poll(() => (kills.length > 0 ? kills.length : undefined));
        },
        {
          base: OPERATION_FILE_BASE,
          seams: { drivesRoot: drive.root, boxHostRequests: noRelease },
        },
      );
    } finally {
      if (drive) await rm(drive.root, { recursive: true, force: true });
      await venue.store.close();
      await source.store.close();
      await rm(venue.directory, { recursive: true, force: true });
      await rm(source.directory, { recursive: true, force: true });
      await rm(dumpDir, { recursive: true, force: true });
    }
  }, 60_000);

  /** A drives folder holding `bytes` as a backup file on drive sda1, that file's name, and the
   * `sourceId` Review backup reports for it (its SHA-256). */
  async function driveHolding(
    bytes: Uint8Array,
  ): Promise<{ root: string; file: object; at: string; sourceId: string }> {
    const root = await mkdtemp(join(tmpdir(), "waitron-boot-drives-"));
    const name = backupArchiveKey(new Date("2026-10-12T00:00:00Z"), { nodeId: MAIN_NODE_ID });
    await mkdir(join(root, "sda1", "backups"), { recursive: true });
    await writeFile(join(root, "sda1", "backups", name), bytes);
    return {
      root,
      file: { drive: "sda1", path: `backups/${name}` },
      at: join(root, "sda1", "backups", name),
      sourceId: createHash("sha256").update(bytes).digest("hex"),
    };
  }

  /** The page's restore of `drive`'s file as reviewed, with `fields` beside its master key. */
  function driveRestore(
    drive: { file: object; sourceId: string },
    masterKey: string,
    fields: Record<string, string> = {},
  ): RequestInit {
    return {
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        file: drive.file,
        masterKey,
        selectedSourceId: drive.sourceId,
        ...fields,
      }),
    };
  }

  /** A box host that releases no drives, for a restore that stages and so releases them. */
  const noRelease = {
    storageRelease: async () => ({ available: true, released: 0 }),
  } as unknown as BoxHostRequests;

  it("a restore from the drive stages a copy, leaves the stick's file and releases the drives after staging, before the restart", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    const source = await freshVenue();
    await seedPersons(source.store.venue, {
      displayName: "Backup administrator",
      role: "admin",
      passwordHash: hashPassword("fixture-restore-password"),
    });
    const dumpDir = await mkdtemp(join(tmpdir(), "waitron-boot-drive-restore-"));
    const stage = vi.mocked(stageRestoreRequest);
    stage.mockReset();
    const order: string[] = [];
    try {
      const dump = join(dumpDir, "venue.db");
      await source.store.venue.archiveTo(dump);
      const artifact = masterKeyArchiveBytes(
        packSealedArchive(
          [
            {
              name: "manifest.json",
              bytes: Buffer.from(
                JSON.stringify({
                  manifestVersion: 1,
                  createdAt: "2026-10-12T00:00:00.000Z",
                  environment: "preproduction",
                  modules: {},
                }),
              ),
            },
            { name: "db.dump", bytes: await readFile(dump) },
            await nodeDumpEntry(source.store.node, dumpDir),
            {
              name: "secrets/trading.env",
              bytes: Buffer.from(
                ["WAITRON_NODE_ID=c0000000-0000-4000-8000-000000000008", ""].join("\n"),
              ),
            },
          ],
          SEALING_MASTER_KEY,
        ),
        SEALING_MASTER_KEY,
      );
      const drive = await driveHolding(artifact);
      let observed: { stateDir: string; kills: unknown[] } | undefined;
      let atRelease: { staged: boolean; kills: unknown[] } | undefined;
      const storageRelease = vi.fn(async () => {
        order.push("released");
        // Staged: the restore's record is written. Not yet restarting: nothing has been signalled.
        atRelease = {
          staged: await readFile(join(observed!.stateDir, "flows/restore/record.json")).then(
            () => true,
            () => false,
          ),
          kills: [...observed!.kills],
        };
        return { available: true as const, released: 1 };
      });
      stage.mockImplementationOnce(async (...args) => {
        const actual =
          await vi.importActual<typeof import("./restore-request.js")>("./restore-request.js");
        await actual.stageRestoreRequest(...args);
        order.push("staged");
      });
      try {
        await withSetupBoot(
          venue.directory,
          {},
          async ({ post, stateDir, kills }) => {
            observed = { stateDir, kills };
            const response = await post("/setup-api/restore", {
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                file: drive.file,
                masterKey: SEALING_MASTER_KEY_TEXT,
                selectedSourceId: drive.sourceId,
                oldBoxGone: "1",
              }),
            });
            expect(response.status).toBe(202);
            expect(await response.json()).toEqual({ restoreStaged: true, restarting: true });
            const staged = stage.mock.calls[0]![1] as { artifactPath: string };
            expect(staged.artifactPath).not.toBe(drive.at);
            expect(
              staged.artifactPath.startsWith(join(stateDir, "scratch/restore", "drive-")),
            ).toBe(true);
            expect(await readFile(drive.at)).toEqual(artifact);
            expect(await readFile(join(stateDir, "flows/restore/artifact"))).toEqual(artifact);
            expect(await readdir(join(stateDir, "scratch/restore"))).toEqual([]);
            await poll(() => (kills.length > 0 ? kills.length : undefined));
            order.push("restart");
            expect(kills).toEqual([{ pid: process.pid, signal: "SIGTERM" }]);
          },
          {
            base: OPERATION_FILE_BASE,
            seams: {
              drivesRoot: drive.root,
              boxHostRequests: { storageRelease } as unknown as BoxHostRequests,
            },
          },
        );
      } finally {
        await rm(drive.root, { recursive: true, force: true });
      }
      expect(order).toEqual(["staged", "released", "restart"]);
      expect(storageRelease).toHaveBeenCalledOnce();
      expect(atRelease).toEqual({ staged: true, kills: [] });
    } finally {
      await venue.store.close();
      await source.store.close();
      await rm(venue.directory, { recursive: true, force: true });
      await rm(source.directory, { recursive: true, force: true });
      await rm(dumpDir, { recursive: true, force: true });
    }
  }, 60_000);

  it("a JSON restore carries its recovery details", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    const stage = vi.mocked(stageRestoreRequest);
    stage.mockReset();
    stage.mockImplementationOnce(async () => {});
    const operation = {
      binding: {
        module: "test-regime",
        action: "restore",
        eventId: "paper-event-42",
        sourceId: "selected-copy-digest",
        targetNodeId: "d0000000-0000-4000-8000-000000000001",
      },
      input: { outsideAllocation: "opaque-signed-envelope" },
    };
    const drive = await driveHolding(sealedManifestOnly());
    try {
      // No operation file in the real environment, so a restore that read no recovery details is
      // refused.
      await withSetupBoot(
        venue.directory,
        {},
        async ({ post, kills }) => {
          const response = await post("/setup-api/restore", {
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              file: drive.file,
              masterKey: SEALING_MASTER_KEY_TEXT,
              selectedSourceId: drive.sourceId,
              recoveryOperation: operation,
              nodeRecoverySecret: "node-paper-key",
            }),
          });
          expect(response.status).toBe(202);
          expect(stage).toHaveBeenCalledOnce();
          expect(stage.mock.calls[0]![1]).toMatchObject({
            kind: "archive-file",
            environment: "copy",
            recoveryOperation: operation,
            nodeRecoverySecret: "node-paper-key",
          });
          await poll(() => (kills.length > 0 ? kills.length : undefined));
        },
        {
          seams: {
            drivesRoot: drive.root,
            boxHostRequests: {
              storageRelease: async () => ({ available: true, released: 0 }),
            } as unknown as BoxHostRequests,
          },
        },
      );
    } finally {
      await rm(drive.root, { recursive: true, force: true });
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  }, 60_000);

  it("restores the same copy, reviewed again, after the box stopped at a restore's first step", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    const drive = await driveHolding(sealedManifestOnly());
    const stage = vi.mocked(stageRestoreRequest);
    // Every Review gives the same copy a new event id.
    const restoreAs = (eventId: string): RequestInit => ({
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        file: drive.file,
        masterKey: SEALING_MASTER_KEY_TEXT,
        selectedSourceId: drive.sourceId,
        recoveryOperation: {
          binding: {
            module: "test-regime",
            action: "restore",
            eventId,
            sourceId: "selected-copy-digest",
            targetNodeId: "d0000000-0000-4000-8000-000000000001",
          },
          input: { outsideAllocation: "opaque-signed-envelope" },
        },
        nodeRecoverySecret: "node-paper-key",
      }),
    });
    const seams = { drivesRoot: drive.root, boxHostRequests: noRelease };
    let atStop = "";
    try {
      await withSetupBoot(
        venue.directory,
        {},
        async ({ post, stateDir, kills }) => {
          stage.mockImplementationOnce(async () => {
            atStop = await readFile(join(stateDir, "flows/setup/operation.json"), "utf8");
          });
          expect((await post("/setup-api/restore", restoreAs("first-review"))).status).toBe(202);
          await poll(() => (kills.length > 0 ? kills.length : undefined));
        },
        { seams },
      );
      expect(JSON.parse(atStop)).toMatchObject({ kind: "restore", phase: "started" });

      await withSetupBoot(
        venue.directory,
        {},
        async ({ post, kills }) => {
          stage.mockImplementationOnce(async () => {});
          const again = await post("/setup-api/restore", restoreAs("second-review"));
          expect({ status: again.status, body: await again.json() }).toEqual({
            status: 202,
            body: { restoreStaged: true, restarting: true },
          });
          await poll(() => (kills.length > 0 ? kills.length : undefined));
        },
        { seams, beforeStart: async (stateDir) => void (await leaveNote(stateDir, atStop)) },
      );
    } finally {
      await rm(drive.root, { recursive: true, force: true });
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  }, 120_000);

  it("sets up a new venue after the box stopped at a restore's first step", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    try {
      await withSetupBoot(
        venue.directory,
        {},
        async ({ post }) => {
          const claimed = await post("/setup-api/first-setup/claim", {
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ venue: provisionVenueBody("60000011A") }),
          });
          expect(claimed.status, await claimed.clone().text()).toBe(200);
        },
        { beforeStart: async (stateDir) => void (await leaveNote(stateDir, FIRST_STEP_RESTORE)) },
      );
    } finally {
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  }, 60_000);

  it("logs that it dropped the note a stopped restore left", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    try {
      await withCapturedStdout((lines) =>
        withSetupBoot(
          venue.directory,
          {},
          async ({ stateDir }) => {
            expect(await waitForEvent(lines, "setup.leftover_restore_dropped")).toMatchObject({
              level: "info",
            });
            await expect(
              readFile(join(stateDir, "flows/setup/operation.json")),
            ).rejects.toMatchObject({ code: "ENOENT" });
          },
          { beforeStart: async (stateDir) => void (await leaveNote(stateDir, FIRST_STEP_RESTORE)) },
        ),
      );
    } finally {
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  }, 60_000);

  it("starts, and says so, when the note a stopped restore left cannot be deleted", async () => {
    beforeServerStarts();
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-note-kept-"));
    const venueDir = join(stateDir, "venue");
    await mkdir(venueDir);
    const note = await leaveNote(stateDir, FIRST_STEP_RESTORE);
    await chmod(dirname(note), 0o500);
    try {
      await withCapturedStdout(async (lines) => {
        const server = await startServer(
          {
            WAITRON_VENUE_DIR: venueDir,
            WAITRON_STATE_DIR: stateDir,
            WAITRON_MIGRATIONS_DIR: migrationsRoot,
            WAITRON_ENV: "preproduction",
            WAITRON_HTTP_PORT: String(await freePort()),
            WAITRON_HTTP_LANDING_PORT: "0",
          },
          {},
        );
        try {
          expect(await waitForEvent(lines, "setup.leftover_restore_cleanup_failed")).toMatchObject({
            level: "warn",
            errorCode: "unknown",
            errno: "EACCES",
          });
          expect(lines.join("\n")).not.toContain("setup.leftover_restore_dropped");
          expect(await readFile(note, "utf8")).toBe(FIRST_STEP_RESTORE);
        } finally {
          await server.close();
        }
      });
    } finally {
      await chmod(dirname(note), 0o700);
      await rm(stateDir, { recursive: true, force: true });
    }
  }, 60_000);

  /** A bucket address that accepts connections and never answers. */
  async function withSilentBucket(use: (endpoint: string) => Promise<void>): Promise<void> {
    const sockets = new Set<import("node:net").Socket>();
    const silent = createServer((socket) => sockets.add(socket));
    await new Promise<void>((resolve) => silent.listen(0, "127.0.0.1", resolve));
    bucketBound.timeoutMs = 300;
    try {
      await use(`http://127.0.0.1:${(silent.address() as AddressInfo).port}`);
    } finally {
      bucketBound.timeoutMs = undefined;
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => silent.close(resolve));
    }
  }

  const SILENT_BUCKET = {
    region: "eu-west-1",
    bucket: "venue-copy",
    prefix: "",
    accessKeyId: "AKIA",
    secretAccessKey: "secret-0123456789",
  };

  it("refuses a missing bucket name, and gives up on a bucket that never answers, staging nothing", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    try {
      await withSilentBucket(async (endpoint) => {
        await withSetupBoot(
          venue.directory,
          {},
          async ({ post, kills, stateDir }) => {
            const unreadable = await post("/setup-api/restore-bucket", {
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                bucket: { ...SILENT_BUCKET, bucket: "" },
                masterKey: TEST_MASTER_KEY,
              }),
            });
            expect(unreadable.status).toBe(400);
            expect(await unreadable.json()).toEqual({
              error: { code: "setup.request_invalid", params: { field: "bucket" } },
            });
            const response = await post("/setup-api/restore-bucket", {
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                bucket: { ...SILENT_BUCKET, endpoint },
                masterKey: TEST_MASTER_KEY,
                selectedSourceId: "stream:reviewed-copy",
              }),
              signal: AbortSignal.timeout(20_000),
            });
            expect(response.status).toBe(502);
            expect(await response.json()).toMatchObject({
              error: { code: "backup.stream_request_failed", params: { name: "TimedOut" } },
            });
            await expect(
              readFile(join(stateDir, "flows/restore/record.json")),
            ).rejects.toMatchObject({
              code: "ENOENT",
            });
            expect(kills).toEqual([]);
          },
          { base: OPERATION_FILE_BASE },
        );
      });
    } finally {
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  }, 60_000);

  it("keeps a refusing bucket's own error name out of the answer and the log unless it is listed", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    const logDir = await mkdtemp(join(tmpdir(), "waitron-boot-bucket-name-logs-"));
    // XML-escaped on the wire; the client decodes it back to the markup.
    let refusal = "";
    const bucket = createHttpServer((_request, response) => {
      response.writeHead(403, { "content-type": "application/xml" });
      response.end(
        `<?xml version="1.0" encoding="UTF-8"?><Error><Code>${refusal}</Code><Message>no</Message></Error>`,
      );
    });
    await new Promise<void>((resolve) => bucket.listen(0, "127.0.0.1", resolve));
    const endpoint = `http://127.0.0.1:${(bucket.address() as AddressInfo).port}`;
    try {
      await withCapturedStdout(async (lines) => {
        await withSetupBoot(
          venue.directory,
          { WAITRON_LOG_DIR: logDir },
          async ({ post, kills, stateDir }) => {
            const restore = async (code: string) => {
              refusal = code;
              const response = await post("/setup-api/restore-bucket", {
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  bucket: { ...SILENT_BUCKET, endpoint },
                  masterKey: TEST_MASTER_KEY,
                  selectedSourceId: "stream:reviewed-copy",
                }),
              });
              expect(response.status).toBe(502);
              return response.text();
            };
            for (const code of [
              "ProviderSpecificRefusal",
              "sk_live_0123456789abcdefSECRET",
              "&lt;script&gt;alert(1)&lt;/script&gt;",
            ]) {
              const body = await restore(code);
              expect(JSON.parse(body)).toMatchObject({
                error: {
                  code: "backup.stream_request_failed",
                  params: { status: 403, name: "other" },
                },
              });
              for (const raw of ["ProviderSpecificRefusal", "sk_live_", "script"]) {
                expect(body).not.toContain(raw);
              }
            }
            expect(JSON.parse(await restore("AccessDenied"))).toMatchObject({
              error: { params: { status: 403, name: "AccessDenied" } },
            });
            await expect(
              readFile(join(stateDir, "flows/restore/record.json")),
            ).rejects.toMatchObject({
              code: "ENOENT",
            });
            expect(kills).toEqual([]);
          },
          { base: OPERATION_FILE_BASE },
        );
        const logged = [lines.join("\n"), await readFile(join(logDir, "waitron.log"), "utf8")];
        for (const text of logged) {
          const refusals = text
            .split("\n")
            .filter((line) => line.includes('"event":"backup.stream_request_failed"'));
          expect(refusals.map((line) => (JSON.parse(line) as { name: string }).name)).toEqual([
            "other",
            "other",
            "other",
            "AccessDenied",
          ]);
          for (const raw of ["ProviderSpecificRefusal", "sk_live_", "script"]) {
            expect(text).not.toContain(raw);
          }
        }
      });
    } finally {
      await new Promise((resolve) => bucket.close(resolve));
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
      await rm(logDir, { recursive: true, force: true });
    }
  }, 60_000);

  it("keeps a key the bucket lists outside the folder asked for out of the answer and the log", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    const logDir = await mkdtemp(join(tmpdir(), "waitron-boot-bucket-key-logs-"));
    const streamId = "c0000000-0000-4000-8000-000000000002";
    const nodeId = "d0000000-0000-4000-8000-000000000003";
    const signer = generateNodeKeyPair();
    const pointer = JSON.stringify(
      signPointer(
        {
          streamId,
          term: 0,
          nodeId,
          generation: `gen-0-${nodeId}-20260923T090000Z`,
          writtenAt: "2026-09-23T09:00:05.000Z",
          recovery: bucketRecovery(signer.publicKey),
        },
        signer.privateKey,
      ),
    );
    let stray = "";
    const bucket = createHttpServer((request, response) => {
      const url = new URL(request.url ?? "/", "http://bucket");
      if (url.searchParams.get("list-type") === "2") {
        response.writeHead(200, { "content-type": "application/xml" });
        response.end(
          `<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>${stray}</Key><LastModified>2026-09-23T10:00:00.000Z</LastModified></Contents></ListBucketResult>`,
        );
      } else if (url.pathname.endsWith("/current.json")) {
        response.writeHead(200, { "content-type": "application/json", etag: '"p1"' });
        response.end(pointer);
      } else {
        response.writeHead(404, { "content-type": "application/xml" });
        response.end(
          `<?xml version="1.0" encoding="UTF-8"?><Error><Code>NoSuchKey</Code><Message>no</Message></Error>`,
        );
      }
    });
    await new Promise<void>((resolve) => bucket.listen(0, "127.0.0.1", resolve));
    const endpoint = `http://127.0.0.1:${(bucket.address() as AddressInfo).port}`;
    const raws = ["StrayProviderFolder", "sk_live_", "script"];
    try {
      await withCapturedStdout(async (lines) => {
        await withSetupBoot(
          venue.directory,
          { WAITRON_LOG_DIR: logDir },
          async ({ post, kills, stateDir }) => {
            for (const key of [
              "elsewhere/StrayProviderFolder/a.ltx",
              "elsewhere/sk_live_0123456789abcdefSECRET",
              // XML-escaped on the wire; the client decodes it back to the markup.
              "elsewhere/&lt;script&gt;alert(1)&lt;/script&gt;",
            ]) {
              stray = key;
              const response = await post("/setup-api/restore-bucket", {
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  bucket: { ...SILENT_BUCKET, endpoint },
                  masterKey: TEST_MASTER_KEY,
                  selectedSourceId: "stream:reviewed-copy",
                }),
              });
              expect(response.status).toBe(400);
              const body = await response.text();
              expect(JSON.parse(body)).toEqual({
                error: {
                  code: "backup.stream_name_invalid",
                  params: { field: "listedKey", value: "other" },
                },
              });
              for (const raw of [...raws, "elsewhere"]) expect(body).not.toContain(raw);
            }
            await expect(
              readFile(join(stateDir, "flows/restore/record.json")),
            ).rejects.toMatchObject({
              code: "ENOENT",
            });
            expect(kills).toEqual([]);
          },
          { base: OPERATION_FILE_BASE },
        );
        const logged = [lines.join("\n"), await readFile(join(logDir, "waitron.log"), "utf8")];
        for (const text of logged) {
          const refusals = text
            .split("\n")
            .filter((line) => line.includes('"event":"backup.stream_name_invalid"'));
          expect(
            refusals
              .map((line) => JSON.parse(line) as { field: string; value: string })
              .map(({ field, value }) => ({ field, value })),
          ).toEqual([
            { field: "listedKey", value: "other" },
            { field: "listedKey", value: "other" },
            { field: "listedKey", value: "other" },
          ]);
          for (const raw of [...raws, "elsewhere"]) expect(text).not.toContain(raw);
        }
      });
    } finally {
      await new Promise((resolve) => bucket.close(resolve));
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
      await rm(logDir, { recursive: true, force: true });
    }
  }, 60_000);

  // An archive whose database holds bucket settings may be a copy of a server still selling, so
  // staging it checks that server's bucket first.
  it("asks the same questions of a backup file on a stick and of the same file uploaded, staging nothing", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    const source = await freshVenue();
    const vaultKey = Buffer.alloc(32, 5).toString("base64");
    try {
      await withSilentBucket(async (endpoint) => {
        await seedVenueSettings(source.store.venue, {
          name: "Archive source",
          invoiceLocales: ["es"],
        });
        await source.store.venue
          .insert(taxpayer)
          .values({ id: 1, country: "ES", taxId: "89890001K", legalName: "Archive source SL" });
        await seedBusinessDay(source.store.venue, {});
        await source.store.venue
          .insert(nodes)
          .values({ id: "c0000000-0000-4000-8000-000000000008", name: "Old box" });
        await withTransaction(source.store.venue, ensureStreamId);
        await withTransaction(source.store.venue, (tx) =>
          writeStreamSettings(
            tx,
            loadKeyRing({
              WAITRON_CREDENTIALS_KEY: vaultKey,
              WAITRON_CREDENTIALS_KEY_VERSION: "1",
            }),
            { ...SILENT_BUCKET, endpoint },
            null,
          ),
        );
        const dump = join(await mkdtemp(join(tmpdir(), "waitron-boot-archive-")), "venue.db");
        await source.store.venue.archiveTo(dump);
        const artifact = masterKeyArchiveBytes(
          packSealedArchive(
            [
              {
                name: "manifest.json",
                bytes: Buffer.from(
                  JSON.stringify({
                    manifestVersion: 1,
                    createdAt: "2026-09-23T09:00:00.000Z",
                    environment: "preproduction",
                    modules: {},
                  }),
                ),
              },
              { name: "db.dump", bytes: await readFile(dump) },
              await nodeDumpEntry(source.store.node, dirname(dump)),
              {
                name: "secrets/secrets.env",
                bytes: Buffer.from(
                  `WAITRON_CREDENTIALS_KEY=${vaultKey}\nWAITRON_CREDENTIALS_KEY_VERSION=1\n`,
                ),
              },
              {
                name: "secrets/trading.env",
                bytes: Buffer.from(
                  ["WAITRON_NODE_ID=c0000000-0000-4000-8000-000000000008", ""].join("\n"),
                ),
              },
            ],
            SEALING_MASTER_KEY,
          ),
          SEALING_MASTER_KEY,
        );
        await rm(dirname(dump), { recursive: true, force: true });
        const drive = await driveHolding(artifact);
        onTestFinished(() => rm(drive.root, { recursive: true, force: true }));
        await withSetupBoot(
          venue.directory,
          {},
          async ({ post, kills, stateDir }) => {
            const sent = await post("/setup-api/recovery/upload?name=renamed.enc", {
              method: "POST",
              headers: { "content-type": "application/octet-stream" },
              body: Uint8Array.from(artifact),
            });
            const { id } = (await sent.json()) as { id: string };
            const uploaded = { file: { uploaded: id }, sourceId: drive.sourceId };
            const ask = async (path: string, body: object) => {
              const response = await post(path, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify(body),
                signal: AbortSignal.timeout(20_000),
              });
              return [response.status, await response.json()] as [number, { stagedId?: string }];
            };
            const answersFor = async ({ file, sourceId }: { file: object; sourceId: string }) => {
              const masterKey = SEALING_MASTER_KEY_TEXT;
              const stage = (typed: string) =>
                ask("/setup-api/recovery/stage", {
                  file,
                  request: {
                    eventId: "interactive-restore",
                    source: { kind: "archive", masterKey: typed },
                  },
                });
              const restore = (body: object) => ask("/setup-api/restore", { file, ...body });
              const [stagedStatus, { stagedId }] = await stage(masterKey);
              return {
                review: await ask("/setup-api/restore/preview", { file, masterKey }),
                wrongKeyAtReview: await ask("/setup-api/restore/preview", {
                  file,
                  masterKey: WRONG_MASTER_KEY,
                }),
                wrongKeyAtCheckPage: await stage(WRONG_MASTER_KEY),
                stagedStatus,
                oldBoxAtCheckPage: await ask("/setup-api/recovery/source-check", {
                  source: { kind: "staged", stagedId },
                }),
                oldBoxAtRestore: await restore({ masterKey, selectedSourceId: sourceId }),
                anotherCopyReviewed: await restore({
                  masterKey,
                  selectedSourceId: "another",
                  oldBoxGone: "1",
                }),
              };
            };
            const unchecked = [
              409,
              {
                error: { code: "restore.stream_source_unchecked", params: { reason: "bucket" } },
              },
            ];
            const wrongKey = [
              400,
              { error: expect.objectContaining({ code: "promotion.break_glass_invalid" }) },
            ];
            const stick = await answersFor(drive);
            expect(stick).toEqual({
              review: [
                200,
                expect.objectContaining({
                  sourceId: drive.sourceId,
                  createdAt: "2026-09-23T09:00:00.000Z",
                  venueName: "Archive source",
                }),
              ],
              wrongKeyAtReview: wrongKey,
              wrongKeyAtCheckPage: wrongKey,
              stagedStatus: 200,
              oldBoxAtCheckPage: unchecked,
              oldBoxAtRestore: unchecked,
              anotherCopyReviewed: [409, { error: { code: "restore.copy_changed", params: {} } }],
            });
            expect(await answersFor(uploaded)).toEqual(stick);
            await expect(
              readFile(join(stateDir, "flows/restore/record.json")),
            ).rejects.toMatchObject({
              code: "ENOENT",
            });
            // The uploaded file and the check page's own copy; each request's folder is gone.
            const left = await readdir(join(stateDir, "scratch/restore"));
            expect(left.map((name) => name.split("-")[0]).sort()).toEqual(["staged", "upload"]);
            expect(kills).toEqual([]);
          },
          { base: OPERATION_FILE_BASE, seams: { drivesRoot: drive.root } },
        );
      });
    } finally {
      await venue.store.close();
      await source.store.close();
      await rm(venue.directory, { recursive: true, force: true });
      await rm(source.directory, { recursive: true, force: true });
    }
  }, 60_000);

  it("refuses to join a primary it cannot reach", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    try {
      await withSetupBoot(
        venue.directory,
        {},
        async ({ post, kills, extraPorts: [unreachable] }) => {
          const response = await post("/setup-api/join/start", {
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ primaryUrl: `http://127.0.0.1:${unreachable}` }),
          });
          const body = (await response.json()) as { error?: { code: string } };
          expect(response.status).toBe(502);
          expect(body.error?.code).toBe("mirror.bundle_fetch_failed");
          expect(kills).toEqual([]);
        },
        { extraPortCount: 1 },
      );
    } finally {
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  }, 60_000);

  it("stages the reset of an adopt that stopped partway and requests a restart", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    const operationId = "44444444-4444-4444-8444-444444444444";
    try {
      await withSetupBoot(venue.directory, {}, async ({ post, kills, stateDir }) => {
        await mkdir(dirname(join(stateDir, "flows/setup/operation.json")), { recursive: true });
        await writeFile(
          join(stateDir, "flows/setup/operation.json"),
          JSON.stringify({
            version: 1,
            id: operationId,
            kind: "adopt",
            requestHash: "a-request",
            phase: "venue_committed",
            data: { environment: "preproduction" },
            updatedAt: "2026-09-26T00:00:00.000Z",
          }),
        );
        const response = await post("/setup-api/reset-incomplete-adopt", {});
        expect(response.status).toBe(202);
        expect(await response.json()).toEqual({ resetStaged: true, restarting: true });
        expect(JSON.parse(await readFile(join(stateDir, "reset-request.json"), "utf8"))).toEqual({
          version: 1,
          operationId,
        });
        await poll(() => (kills.length > 0 ? kills.length : undefined));
        expect(kills).toEqual([{ pid: process.pid, signal: "SIGTERM" }]);
      });
    } finally {
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  }, 60_000);

  it("an adopt in the setup start restarts through the seam, not by signalling the process", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    const main = await mainBoxJoinRoutes({
      nodeId: MAIN_NODE_ID,
      bundleFor: (standby) =>
        bundleFor({
          boxCaPem: MAIN_AUTHORITY.caCertPem,
          boxCaKeyPem: MAIN_AUTHORITY.caKeyPem,
          endorsement: endorseKey(
            standby.nodeId,
            standby.publicKey,
            MAIN_NODE_ID,
            primaryKeys.privateKey,
          ),
          moduleOverrides: { "fiscal-verifactu": false },
          primaryPublicKey: primaryKeys.publicKey,
        }) as MirrorBundle,
    });
    const primaryKeys = main.keys;
    const primary = createHttpServer(main.listener);
    await new Promise<void>((resolve) => primary.listen(0, "127.0.0.1", resolve));
    const primaryUrl = `http://127.0.0.1:${(primary.address() as AddressInfo).port}`;
    let restarts = 0;
    try {
      await withSetupBoot(
        venue.directory,
        {},
        async ({ post, kills }) => {
          const response = await main.join(joinOn(post), primaryUrl);
          expect(response.status).toBe(200);
          await poll(() => (restarts > 0 ? restarts : undefined));
          expect(restarts).toBe(1);
          expect(kills).toEqual([]);
        },
        { seams: { restart: () => (restarts += 1) } },
      );
    } finally {
      await new Promise((resolve) => primary.close(resolve));
      await main.close();
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  }, 60_000);

  // The setup page has words for neither code on Finish joining.
  it("Finish joining asks the main box nothing, so neither its clock check nor its name check can refuse it", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    const main = await mainBoxJoinRoutes({
      nodeId: MAIN_NODE_ID,
      bundleFor: (standby) =>
        bundleFor({
          boxCaPem: MAIN_AUTHORITY.caCertPem,
          boxCaKeyPem: MAIN_AUTHORITY.caKeyPem,
          endorsement: endorseKey(
            standby.nodeId,
            standby.publicKey,
            MAIN_NODE_ID,
            primaryKeys.privateKey,
          ),
          moduleOverrides: { "fiscal-verifactu": false },
          primaryPublicKey: primaryKeys.publicKey,
        }) as MirrorBundle,
    });
    const primaryKeys = main.keys;
    // Once the join is approved, the main box refuses every request as its hello would.
    let refusing = false;
    const refused: string[] = [];
    const primary = createHttpServer((req, res) => {
      if (!refusing) return main.listener(req, res);
      refused.push(req.url ?? "");
      const code =
        req.url === "/api/node/join/hello" ? "mirror.standby_name_taken" : "mirror.clocks_apart";
      res.writeHead(409, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { code, params: {} } }));
    });
    await new Promise<void>((resolve) => primary.listen(0, "127.0.0.1", resolve));
    const primaryUrl = `http://127.0.0.1:${(primary.address() as AddressInfo).port}`;
    try {
      await withSetupBoot(
        venue.directory,
        {},
        async ({ post }) => {
          const send = joinOn(post);
          const response = await main.join((path, init) => {
            if (path === "/setup-api/adopt") refusing = true;
            return send(path, init);
          }, primaryUrl);
          expect(response.status, await response.clone().text()).toBe(200);
          expect(refused).toEqual([]);
        },
        { seams: { restart: () => {} } },
      );
    } finally {
      await new Promise((resolve) => primary.close(resolve));
      await main.close();
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  }, 60_000);

  it("refuses a join with mirror.vault_key_differs when the real environment sets a vault key the main box's ring does not hold", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    const main = await mainBoxJoinRoutes({
      nodeId: MAIN_NODE_ID,
      bundleFor: (standby) =>
        bundleFor({
          boxCaPem: MAIN_AUTHORITY.caCertPem,
          boxCaKeyPem: MAIN_AUTHORITY.caKeyPem,
          endorsement: endorseKey(
            standby.nodeId,
            standby.publicKey,
            MAIN_NODE_ID,
            primaryKeys.privateKey,
          ),
          moduleOverrides: { "fiscal-verifactu": false },
          primaryPublicKey: primaryKeys.publicKey,
        }) as MirrorBundle,
    });
    const primaryKeys = main.keys;
    const primary = createHttpServer(main.listener);
    await new Promise<void>((resolve) => primary.listen(0, "127.0.0.1", resolve));
    const primaryUrl = `http://127.0.0.1:${(primary.address() as AddressInfo).port}`;
    let restarts = 0;
    try {
      await withSetupBoot(
        venue.directory,
        {},
        async ({ post, kills, stateDir }) => {
          // A join writes its marker and the main box's authority under `tls/`, and its ring to `secrets.env`.
          const written = async () => ({
            tls: await readdir(join(stateDir, "tls")),
            caCert: await readFile(join(stateDir, "tls/ca.crt"), "utf8"),
            secrets: await readFile(join(stateDir, "secrets.env"), "utf8"),
          });
          const before = await written();
          const response = await main.join(joinOn(post), primaryUrl);
          expect(response.status).toBe(409);
          expect(((await response.json()) as { error?: { code: string } }).error?.code).toBe(
            "mirror.vault_key_differs",
          );
          expect(await written()).toEqual(before);
          expect(await readDeploymentEnvironment(venue.store.venue)).toBeNull();
          expect(restarts).toBe(0);
          expect(kills).toEqual([]);
        },
        {
          seams: { restart: () => (restarts += 1) },
          base: { WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64") },
        },
      );
    } finally {
      await new Promise((resolve) => primary.close(resolve));
      await main.close();
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  }, 60_000);

  it("a setup start's Join reaches the main box through the injected lookup and sends the box's configured addresses", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    // Inside the name space the box authority permits, so the hello's connection is checked.
    const name = "nothing-else-resolves-this.waitron.local";
    const served = mintSelfSignedServerCert({
      hostnames: [name],
      ipAddresses: [],
      // Valid at the setup start's clock, which reads 16 October 2026.
      now: new Date("2026-10-15T00:00:00Z"),
    });
    const hellos: { addresses?: unknown }[] = [];
    const main = createHttpsServer(
      { cert: served.serverCertPem, key: served.serverKeyPem },
      (req, res) => {
        if (req.url === "/ca.crt") {
          res.writeHead(200, { "content-type": "application/x-pem-file" });
          res.end(served.caCertPem);
          return;
        }
        if (req.url !== "/api/node/join/hello") {
          res.writeHead(404).end();
          return;
        }
        let body = "";
        req.on("data", (chunk: Buffer) => (body += chunk.toString("utf8")));
        req.on("end", () => {
          hellos.push(JSON.parse(body) as { addresses?: unknown });
          res.writeHead(409, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: { code: "mirror.join_address_mismatch", params: {} } }));
        });
      },
    );
    await new Promise<void>((resolve) => main.listen(0, "127.0.0.1", resolve));
    const port = (main.address() as AddressInfo).port;
    const asked: string[] = [];
    try {
      await withSetupBoot(
        venue.directory,
        { WAITRON_BOX_ADDRESSES: "10.20.30.40,10.20.30.41" },
        async ({ post }) => {
          const response = await post("/setup-api/join/start", {
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ primaryUrl: `https://${name}:${port}` }),
          });
          expect(response.status, JSON.stringify({ asked, hellos })).toBe(409);
          expect(await response.json()).toEqual({
            error: { code: "mirror.join_address_mismatch", params: {} },
          });
          expect(hellos.map((hello) => hello.addresses)).toEqual([["10.20.30.40", "10.20.30.41"]]);
          expect(new Set(asked)).toEqual(new Set([name]));
        },
        {
          seams: {
            boxLookup: async (hostname) => {
              asked.push(hostname);
              return { addresses: ["127.0.0.1"], remembered: false };
            },
          },
        },
      );
    } finally {
      await new Promise((resolve) => main.close(resolve));
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  }, 60_000);

  it("refuses an adopt into a database stamped for another environment without locking setup", async () => {
    beforeServerStarts();
    const venue = await freshVenue();
    const main = await mainBoxJoinRoutes({
      nodeId: MAIN_NODE_ID,
      bundleFor: (standby) =>
        bundleFor({
          boxCaPem: MAIN_AUTHORITY.caCertPem,
          boxCaKeyPem: MAIN_AUTHORITY.caKeyPem,
          endorsement: endorseKey(
            standby.nodeId,
            standby.publicKey,
            MAIN_NODE_ID,
            primaryKeys.privateKey,
          ),
          moduleOverrides: {},
          primaryPublicKey: primaryKeys.publicKey,
        }) as MirrorBundle,
    });
    const primaryKeys = main.keys;
    const primary = createHttpServer(main.listener);
    await new Promise<void>((resolve) => primary.listen(0, "127.0.0.1", resolve));
    const primaryUrl = `http://127.0.0.1:${(primary.address() as AddressInfo).port}`;
    try {
      await withSetupBoot(venue.directory, {}, async ({ post, kills }) => {
        const stamped = await post("/__test/stamp-deployment", {});
        expect(stamped.status).toBe(204);
        const expected = {
          error: {
            code: "deployment.already_stamped",
            params: { stamped: "production", requested: "preproduction" },
          },
        };
        const send = joinOn(post);
        let handle: string | undefined;
        const first = await main.join((path, init) => {
          if (path === "/setup-api/adopt") handle = init.handle;
          return send(path, init);
        }, primaryUrl);
        const again = await send("/setup-api/adopt", { body: {}, handle });
        for (const response of [first, again]) {
          expect(response.status).toBe(409);
          expect(await response.json()).toEqual(expected);
        }
        expect(kills).toEqual([]);
      });
    } finally {
      await new Promise((resolve) => primary.close(resolve));
      await main.close();
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
    }
  }, 60_000);

  it("stages a prepared configuration and imports it into the venue a live provision mints", async () => {
    const TAX_ID = "60000011A";
    const PASSPHRASE = "a long enough export passphrase";
    const modules = enabledModules(ALL_MODULES, ES_MODULE_CONFIG);
    const source = await freshVenue();
    const target = await freshVenue();
    const sourceStateDir = await mkdtemp(join(tmpdir(), "waitron-boot-config-source-"));
    try {
      const sourceIds = await provisionVenue(
        {
          ownerDb: source.store.venue,
          moduleConfig: ES_MODULE_CONFIG,
          database: source.directory,
          stateDir: sourceStateDir,
        },
        { environment: "preproduction", venue: hashedVenueRequest(TAX_ID) },
      );
      await withTransaction(source.store.venue, async (tx) => {
        await writeContentLanguages(tx, { defaultLanguage: "es", languages: ["es", "fr"] });
        await savePrivacyContact(
          tx,
          {
            privacyNoticeUrl: "https://example.com/privacy",
            privacyEmail: "privacy@example.com",
          },
          null,
        );
      });
      const [exporter] = await source.store.venue.select({ id: persons.id }).from(persons);
      const artifact = encodeConfigurationBundle(
        await buildConfigurationBundle(
          source.store.venue,
          { ...sourceIds, sourceOperatorId: exporter!.id },
          modules,
          new Date(),
          await schemaVersionsByModule(source.store, modules),
        ),
        PASSPHRASE,
      );
      const live = (taxId: string) =>
        JSON.stringify({
          mode: "live",
          configurationImport: true,
          venue: provisionVenueBody(taxId),
        });

      await withSetupBoot(target.directory, { WAITRON_ENV: "dev" }, async ({ post, kills }) => {
        const json = { "content-type": "application/json" };
        const unstaged = await post("/setup-api/first-setup/claim", {
          headers: json,
          body: JSON.stringify({
            venue: provisionVenueBody(TAX_ID),
            configurationImport: true,
          }),
        });
        expect(unstaged.status).toBe(400);
        expect(await unstaged.json()).toEqual({
          error: { code: "setup.request_invalid", params: { field: "configurationImport" } },
        });

        const staged = await post("/setup-api/configuration", {
          headers: {
            "content-type": "application/octet-stream",
            "x-waitron-export-passphrase": PASSPHRASE,
          },
          body: new Uint8Array(artifact),
        });
        expect(staged.status).toBe(200);
        expect(((await staged.json()) as { venue: { taxId: string } }).venue.taxId).toBe(TAX_ID);

        const otherBusiness = await post("/setup-api/first-setup/claim", {
          headers: json,
          body: JSON.stringify({
            venue: provisionVenueBody("60000012G"),
            configurationImport: true,
          }),
        });
        expect(otherBusiness.status).toBe(400);
        expect(await otherBusiness.json()).toEqual({
          error: { code: "setup.request_invalid", params: { field: "configurationImport" } },
        });

        const provisioned = await post("/setup-api/provision", {
          headers: json,
          body: live(TAX_ID),
        });
        expect(await provisioned.json()).toEqual({
          provisioned: true,
          masterKey: expect.any(String),
          masterKeyName: expect.any(String),
          recoveryPackPdf: expect.any(String),
          restarting: true,
        });
        await poll(() => (kills.length > 0 ? kills.length : undefined));
        expect(kills).toEqual([{ pid: process.pid, signal: "SIGTERM" }]);
      });

      const imported = await withTransaction(target.store.venue, (tx) =>
        readContentLanguages(tx, "es"),
      );
      expect(imported).toEqual({ defaultLanguage: "es", languages: ["es", "fr"] });
      expect(
        target.store.venue.all(
          sql`select json_extract(doc, '$.privacyNoticeUrl') as privacy_notice_url, json_extract(doc, '$.privacyEmail') as privacy_email from settings where module = 'venue'`,
        ),
      ).toEqual([
        { privacy_notice_url: "https://example.com/privacy", privacy_email: "privacy@example.com" },
      ]);
    } finally {
      await source.store.close();
      await target.store.close();
      await rm(source.directory, { recursive: true, force: true });
      await rm(target.directory, { recursive: true, force: true });
      await rm(sourceStateDir, { recursive: true, force: true });
    }
  }, 120_000);

  it("seals a staged configuration under the ring a trading start loads when the environment sets the vault key", async () => {
    const TAX_ID = "60000013M";
    const PASSPHRASE = "a long enough export passphrase";
    const modules = enabledModules(ALL_MODULES, ES_MODULE_CONFIG);
    const source = await freshVenue();
    const target = await freshVenue();
    const sourceStateDir = await mkdtemp(join(tmpdir(), "waitron-boot-config-source-"));
    const base = {
      WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 21).toString("base64"),
      WAITRON_CREDENTIALS_KEY_VERSION: "4",
    };
    try {
      const sourceIds = await provisionVenue(
        {
          ownerDb: source.store.venue,
          moduleConfig: ES_MODULE_CONFIG,
          database: source.directory,
          stateDir: sourceStateDir,
        },
        { environment: "preproduction", venue: hashedVenueRequest(TAX_ID) },
      );
      const [exporter] = await source.store.venue.select({ id: persons.id }).from(persons);
      const artifact = encodeConfigurationBundle(
        await buildConfigurationBundle(
          source.store.venue,
          { ...sourceIds, sourceOperatorId: exporter!.id },
          modules,
          new Date(),
          await schemaVersionsByModule(source.store, modules),
        ),
        PASSPHRASE,
      );
      await withSetupBoot(
        target.directory,
        { WAITRON_ENV: "dev", ...base },
        async ({ post, stateDir }) => {
          const staged = await post("/setup-api/configuration", {
            headers: {
              "content-type": "application/octet-stream",
              "x-waitron-export-passphrase": PASSPHRASE,
            },
            body: new Uint8Array(artifact),
          });
          expect(staged.status).toBe(200);
          const tradingRing = loadKeyRing(await loadBoxEnv(base, stateDir));
          const read = await readStagedConfigurationImport(stateDir, tradingRing);
          expect(read?.passphrase).toBe(PASSPHRASE);
          expect(read?.bundle.venue.taxId).toBe(TAX_ID);
        },
        { base },
      );
    } finally {
      await source.store.close();
      await target.store.close();
      await rm(source.directory, { recursive: true, force: true });
      await rm(target.directory, { recursive: true, force: true });
      await rm(sourceStateDir, { recursive: true, force: true });
    }
  }, 120_000);

  it.each([
    [
      "stages the export a running Spanish box's own export route hands out",
      () => ES_MODULE_CONFIG,
      200,
      { venue: { taxId: "60000011A" } },
    ],
    [
      "imports an export with workforce-es off, leaving it on",
      () =>
        venueModuleConfig(
          parseModuleConfig({ modules: { "workforce-es": false } }, ALL_MODULES),
          "ES-common",
        ),
      200,
      { venue: { taxId: "60000011A" } },
    ],
  ] as const)(
    "%s",
    async (_label, sourceModules, status, answer) => {
      const TAX_ID = "60000011A";
      const PASSPHRASE = "a long enough export passphrase";
      const source = await freshVenue();
      const target = await freshVenue();
      const sourceStateDir = await mkdtemp(join(tmpdir(), "waitron-boot-config-route-source-"));
      let server: StartedServer | undefined;
      try {
        const sourceIds = await provisionVenue(
          {
            ownerDb: source.store.venue,
            moduleConfig: sourceModules(),
            database: source.directory,
            stateDir: sourceStateDir,
          },
          { environment: "preproduction", venue: hashedVenueRequest(TAX_ID) },
        );
        const [admin] = await source.store.venue
          .select({ id: persons.id })
          .from(persons)
          .where(eq(persons.email, "admin@waitron.dev"));
        const session = await withTransaction(source.store.venue, async (tx) => {
          const session = await startManagementSession(tx, {
            method: "password",
            personId: admin!.id,
          });
          await setFreshManagementSignIn(tx, session.token);
          return session;
        });
        await source.store.close();
        beforeServerStarts();
        const port = await freePort();
        server = await startServer({
          ...KEY_ENV,
          WAITRON_STATE_DIR: sourceStateDir,
          WAITRON_VENUE_DIR: source.directory,
          WAITRON_HTTP_PORT: String(port),
          WAITRON_MIGRATIONS_DIR: migrationsRoot,
          WAITRON_NODE_ID: sourceIds.nodeId,
          WAITRON_ENV: "preproduction",
          WAITRON_ONBOARDING_INTENT: "prepare",
        });
        await awaitListening(httpPort());
        const exported = await fetch(
          `http://127.0.0.1:${httpPort()}/management-api/configuration-export`,
          {
            method: "POST",
            headers: {
              "content-type": "application/json",
              cookie: `${MANAGEMENT_COOKIE}=${session.token}`,
            },
            body: JSON.stringify({ passphrase: PASSPHRASE }),
          },
        );
        expect(exported.status, await exported.clone().text()).toBe(200);
        const artifact = new Uint8Array(await exported.arrayBuffer());
        await server.close();
        server = undefined;

        await withSetupBoot(target.directory, { WAITRON_ENV: "dev" }, async ({ post, kills }) => {
          const staged = await post("/setup-api/configuration", {
            headers: {
              "content-type": "application/octet-stream",
              "x-waitron-export-passphrase": PASSPHRASE,
            },
            body: artifact,
          });
          expect(await staged.json()).toMatchObject(answer);
          expect(staged.status).toBe(status);
          if (
            !enabledModules(ALL_MODULES, sourceModules()).some(
              (module) => module.name === "staffing",
            )
          ) {
            const provisioned = await post("/setup-api/provision", {
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                mode: "live",
                configurationImport: true,
                venue: provisionVenueBody(TAX_ID),
              }),
            });
            expect(await provisioned.json()).toMatchObject({
              provisioned: true,
              restarting: true,
            });
            expect(provisioned.status).toBe(200);
            await poll(() => (kills.length > 0 ? kills.length : undefined));
            expect(
              enabledModules(ALL_MODULES, await readModuleConfig(target.store.venue)).map(
                (module) => module.name,
              ),
            ).toEqual(expect.arrayContaining(["workforce-es", "staffing"]));
            expect(target.store.venue.all(sql`select * from staff_roles`)).toEqual([]);
            expect(target.store.venue.all(sql`select * from staffing_days`)).toEqual([]);
          }
        });
      } finally {
        await server?.close();
        await target.store.close();
        await rm(source.directory, { recursive: true, force: true });
        await rm(target.directory, { recursive: true, force: true });
        await rm(sourceStateDir, { recursive: true, force: true });
      }
    },
    120_000,
  );

  it("imports a configuration export into the venue of a new taxpayer, which keeps its own identity and series", async () => {
    const OLD_TAX_ID = "60000011A";
    const NEW_TAX_ID = "60000012G";
    const PASSPHRASE = "a long enough export passphrase";
    const modules = enabledModules(ALL_MODULES, ES_MODULE_CONFIG);
    const source = await freshVenue();
    const target = await freshVenue();
    const sourceStateDir = await mkdtemp(join(tmpdir(), "waitron-boot-new-taxpayer-source-"));
    try {
      const sourceIds = await provisionVenue(
        {
          ownerDb: source.store.venue,
          moduleConfig: ES_MODULE_CONFIG,
          database: source.directory,
          stateDir: sourceStateDir,
        },
        { environment: "preproduction", venue: hashedVenueRequest(OLD_TAX_ID) },
      );
      await withTransaction(source.store.venue, async (tx) => {
        await writeContentLanguages(tx, { defaultLanguage: "es", languages: ["es", "fr"] });
        await savePrivacyContact(
          tx,
          {
            privacyNoticeUrl: "https://example.com/privacy",
            privacyEmail: "privacy@example.com",
          },
          null,
        );
      });
      await source.store.venue.execute(
        sql`update settings set doc = json_set(doc, '$.invoiceLocales', json('["es-ES","en-GB"]')) where module = 'venue'`,
      );
      const [exporter] = await source.store.venue.select({ id: persons.id }).from(persons);
      const artifact = encodeConfigurationBundle(
        await buildConfigurationBundle(
          source.store.venue,
          { ...sourceIds, sourceOperatorId: exporter!.id },
          modules,
          new Date(),
          await schemaVersionsByModule(source.store, modules),
        ),
        PASSPHRASE,
      );
      const newTaxpayer = (taxId: string) => {
        const body = provisionVenueBody(taxId);
        return JSON.stringify({
          mode: "live",
          configurationImport: true,
          newTaxpayer: true,
          venue: {
            ...body,
            legalName: "New Company SL",
            taxpayerDomicile: "Calle Nueva 3, 28013 Madrid",

            seriesCode: "B",
            fullSeriesCode: "FB",
            correctiveSeriesCode: "RB",
            fullCorrectiveSeriesCode: "RFB",
          },
        });
      };

      await withSetupBoot(target.directory, { WAITRON_ENV: "dev" }, async ({ post, kills }) => {
        const json = { "content-type": "application/json" };
        const staged = await post("/setup-api/configuration", {
          headers: {
            "content-type": "application/octet-stream",
            "x-waitron-export-passphrase": PASSPHRASE,
          },
          body: new Uint8Array(artifact),
        });
        expect(staged.status).toBe(200);

        // Typed in lower case with a hyphen, the old tax ID still normalises to the bundle's.
        const sameTaxId = await post("/setup-api/first-setup/claim", {
          headers: json,
          body: JSON.stringify({
            ...JSON.parse(newTaxpayer("60000011-a")),
            mode: undefined,
          }),
        });
        expect(sameTaxId.status).toBe(400);
        expect(await sameTaxId.json()).toEqual({
          error: { code: "setup.request_invalid", params: { field: "taxId" } },
        });

        const provisioned = await post("/setup-api/provision", {
          headers: json,
          body: newTaxpayer(NEW_TAX_ID),
        });
        expect(provisioned.status, await provisioned.clone().text()).toBe(200);
        await poll(() => (kills.length > 0 ? kills.length : undefined));
        expect(kills).toEqual([{ pid: process.pid, signal: "SIGTERM" }]);
      });

      expect(
        target.store.venue.all(
          sql`select country, tax_id, legal_name, taxpayer_domicile from taxpayer`,
        ),
      ).toEqual([
        {
          country: "ES",
          tax_id: NEW_TAX_ID,
          legal_name: "New Company SL",
          taxpayer_domicile: "Calle Nueva 3, 28013 Madrid",
        },
      ]);
      expect(
        target.store.venue.all(
          sql`select json_extract(doc, '$.privacyNoticeUrl') as privacy_notice_url, json_extract(doc, '$.privacyEmail') as privacy_email from settings where module = 'venue'`,
        ),
      ).toEqual([
        { privacy_notice_url: "https://example.com/privacy", privacy_email: "privacy@example.com" },
      ]);
      expect(
        target.store.venue.all(
          sql`select code from invoice_series where retired_at is null order by code`,
        ),
      ).toEqual([
        { code: "B-0CNNY" },
        { code: "FB-0CNNY" },
        { code: "RB-0CNNY" },
        { code: "RFB-0CNNY" },
      ]);
      expect(
        target.store.venue.all(
          sql`select json_extract(doc, '$.invoiceLocales') as invoice_locales from settings where settings.module = 'venue'`,
        ),
      ).toEqual([{ invoice_locales: '["es-ES"]' }]);
      const imported = await withTransaction(target.store.venue, (tx) =>
        readContentLanguages(tx, "es"),
      );
      expect(imported).toEqual({ defaultLanguage: "es", languages: ["es", "fr"] });
    } finally {
      await source.store.close();
      await target.store.close();
      await rm(source.directory, { recursive: true, force: true });
      await rm(target.directory, { recursive: true, force: true });
      await rm(sourceStateDir, { recursive: true, force: true });
    }
  }, 120_000);

  it.each(["demo", "prepare"] as const)(
    "a configuration staged in Live is not imported when the person switches to %s, and is gone once setup finishes",
    async (mode) => {
      const TAX_ID = "60000011A";
      const PASSPHRASE = "a long enough export passphrase";
      const modules = enabledModules(ALL_MODULES, ES_MODULE_CONFIG);
      const source = await freshVenue();
      const target = await freshVenue();
      const sourceStateDir = await mkdtemp(join(tmpdir(), "waitron-boot-config-switch-"));
      try {
        const sourceIds = await provisionVenue(
          {
            ownerDb: source.store.venue,
            moduleConfig: ES_MODULE_CONFIG,
            database: source.directory,
            stateDir: sourceStateDir,
          },
          { environment: "preproduction", venue: hashedVenueRequest(TAX_ID) },
        );
        await withTransaction(source.store.venue, async (tx) => {
          await writeContentLanguages(tx, { defaultLanguage: "es", languages: ["es", "fr"] });
          await savePrivacyContact(
            tx,
            {
              privacyNoticeUrl: "https://example.com/privacy",
              privacyEmail: "privacy@example.com",
            },
            null,
          );
        });
        const [exporter] = await source.store.venue.select({ id: persons.id }).from(persons);
        const artifact = encodeConfigurationBundle(
          await buildConfigurationBundle(
            source.store.venue,
            { ...sourceIds, sourceOperatorId: exporter!.id },
            modules,
            new Date(),
            await schemaVersionsByModule(source.store, modules),
          ),
          PASSPHRASE,
        );

        await withSetupBoot(
          target.directory,
          { WAITRON_ENV: "dev" },
          async ({ post, kills, stateDir }) => {
            const staged = await post("/setup-api/configuration", {
              headers: {
                "content-type": "application/octet-stream",
                "x-waitron-export-passphrase": PASSPHRASE,
              },
              body: new Uint8Array(artifact),
            });
            expect(staged.status).toBe(200);
            const marker = join(stateDir, "flows/setup/import/marker.json");
            await readFile(marker);

            const provisioned = await post("/setup-api/provision", {
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ mode, venue: provisionVenueBody(TAX_ID) }),
            });
            expect(provisioned.status, await provisioned.clone().text()).toBe(200);
            await poll(() => (kills.length > 0 ? kills.length : undefined));
            expect(kills).toEqual([{ pid: process.pid, signal: "SIGTERM" }]);
            expect(await readdir(join(stateDir, "flows/setup/import"))).toEqual([]);
          },
        );

        const languages = await withTransaction(target.store.venue, (tx) =>
          readContentLanguages(tx, "es"),
        );
        expect(languages.languages).not.toContain("fr");
        expect(
          target.store.venue.all(
            sql`select json_extract(doc, '$.privacyEmail') as privacy_email from settings where module = 'venue'`,
          ),
        ).not.toContainEqual({ privacy_email: "privacy@example.com" });
      } finally {
        await source.store.close();
        await target.store.close();
        await rm(source.directory, { recursive: true, force: true });
        await rm(target.directory, { recursive: true, force: true });
        await rm(sourceStateDir, { recursive: true, force: true });
      }
    },
    120_000,
  );

  it("a Live first setup left claimed refuses Demo and Prepare until it is abandoned, and its tax ID never reaches the venue", async () => {
    const LIVE_TAX_ID = "60000011A";
    const PREPARE_TAX_ID = "60000012G";
    const target = await freshVenue();
    try {
      await withSetupBoot(
        target.directory,
        { WAITRON_ENV: "dev" },
        async ({ post, kills, stateDir }) => {
          const json = { "content-type": "application/json" };
          const claimed = await post("/setup-api/first-setup/claim", {
            headers: json,
            body: JSON.stringify({ venue: provisionVenueBody(LIVE_TAX_ID) }),
          });
          expect(claimed.status, await claimed.clone().text()).toBe(200);
          const owner = (await claimed.json()) as {
            capability: string;
            state: { attemptId: string; revision: number; ownerGeneration: number };
          };

          for (const [mode, taxId] of [
            ["demo", "B00000000"],
            ["prepare", PREPARE_TAX_ID],
          ] as const) {
            const refused = await post("/setup-api/provision", {
              headers: json,
              body: JSON.stringify({ mode, venue: provisionVenueBody(taxId) }),
            });
            expect({ mode, status: refused.status, body: await refused.json() }).toEqual({
              mode,
              status: 409,
              body: { error: { code: "setup.attempt_conflict", params: {} } },
            });
          }
          expect(await target.store.venue.select().from(taxpayer)).toEqual([]);

          const abandoned = await post("/setup-api/first-setup/abandon", {
            headers: {
              ...json,
              "X-Waitron-Setup-Owner": owner.capability,
              "X-Waitron-Setup-Attempt": owner.state.attemptId,
              "X-Waitron-Setup-Revision": String(owner.state.revision),
              "X-Waitron-Setup-Generation": String(owner.state.ownerGeneration),
            },
            body: JSON.stringify({}),
          });
          expect(abandoned.status, await abandoned.clone().text()).toBe(200);

          const prepared = await post("/setup-api/provision", {
            headers: json,
            body: JSON.stringify({ mode: "prepare", venue: provisionVenueBody(PREPARE_TAX_ID) }),
          });
          expect(prepared.status, await prepared.clone().text()).toBe(200);
          await poll(() => (kills.length > 0 ? kills.length : undefined));
          expect(kills).toEqual([{ pid: process.pid, signal: "SIGTERM" }]);
          const kept = JSON.parse(
            await readFile(join(stateDir, "flows/setup/record.json"), "utf8"),
          ) as { attempt: { status: string; frozen: { request: { taxId: string } } } };
          expect({ status: kept.attempt.status, taxId: kept.attempt.frozen.request.taxId }).toEqual(
            {
              status: "abandoned",
              taxId: LIVE_TAX_ID,
            },
          );
        },
      );
      expect((await target.store.venue.select().from(taxpayer)).map(({ taxId }) => taxId)).toEqual([
        PREPARE_TAX_ID,
      ]);
    } finally {
      await target.store.close();
      await rm(target.directory, { recursive: true, force: true });
    }
  }, 120_000);
});

describe("startServer — the configuration export route in trading mode", () => {
  useTestProducer();

  it("exports a configuration from a production primary without a saved setup choice", async () => {
    const taxId = "60000011A";
    const passphrase = "a long enough export passphrase";
    beforeServerStarts();
    const venue = await freshVenue();
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-export-route-state-"));
    let server: StartedServer | undefined;
    try {
      const { nodeId } = await provisionVenue(
        {
          ownerDb: venue.store.venue,
          moduleConfig: venueModuleConfig(parseModuleConfig({}, ALL_MODULES), "ES-common"),
          database: venue.directory,
          stateDir,
        },
        { environment: "production", venue: hashedVenueRequest(taxId) },
      );
      const cookie = await withTransaction(venue.store.venue, async (tx) => {
        const [admin] = await tx.select({ id: persons.id }).from(persons);
        const session = await startManagementSession(tx, {
          method: "password",
          personId: admin!.id,
        });
        await setFreshManagementSignIn(tx, session.token);
        return `${MANAGEMENT_COOKIE}=${session.token}`;
      });
      await venue.store.close();
      server = await startServer(
        {
          ...KEY_ENV,
          WAITRON_STATE_DIR: stateDir,
          WAITRON_VENUE_DIR: venue.directory,
          WAITRON_MIGRATIONS_DIR: migrationsRoot,
          WAITRON_ENV: "production",
          WAITRON_NODE_ID: nodeId,
        },
        {},
        { boxHost: synchronisedBoxHost() },
      );
      const base = `http://127.0.0.1:${httpPort()}/management-api`;
      const exportRequest = {
        method: "POST",
        body: JSON.stringify({ passphrase }),
      };
      const unsigned = await fetch(`${base}/configuration-export`, {
        ...exportRequest,
        headers: { "content-type": "application/json" },
      });
      expect(unsigned.status).toBe(401);

      const exported = await fetch(`${base}/configuration-export`, {
        ...exportRequest,
        headers: { "content-type": "application/json", cookie },
      });
      expect(exported.status, await exported.clone().text()).toBe(200);
      const bundle = decodeConfigurationBundle(
        new Uint8Array(await exported.arrayBuffer()),
        passphrase,
      );
      expect(bundle.venue.taxId).toBe(taxId);

      const locales = await fetch(`${base}/locales`);
      expect(await locales.json()).toMatchObject({ onboardingIntent: "live" });
      const me = await fetch(`${base}/session/me`, { headers: { cookie } });
      expect(await me.json()).toMatchObject({ onboardingIntent: "live" });
    } finally {
      await server?.close();
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
      await rm(stateDir, { recursive: true, force: true });
    }
  }, 60_000);

  it.each([
    ["prepare", 401],
    ["live", 401],
    ["demo", 404],
    [undefined, 404],
  ] as const)(
    "onboarding intent %s answers the export route with %s",
    async (intent, status) => {
      beforeServerStarts();
      const venue = await freshVenue();
      const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-export-route-state-"));
      let server: StartedServer | undefined;
      try {
        await seedTradingVenue(venue.store.venue);
        await venue.store.close();

        const port = await freePort();
        server = await startServer({
          ...KEY_ENV,
          WAITRON_STATE_DIR: stateDir,
          WAITRON_VENUE_DIR: venue.directory,
          WAITRON_HTTP_PORT: String(port),
          WAITRON_MIGRATIONS_DIR: migrationsRoot,
          // A live intent is accepted only on a production or development box (`config.ts`).
          WAITRON_ENV: intent === "live" ? "dev" : "preproduction",
          ...(intent === undefined ? {} : { WAITRON_ONBOARDING_INTENT: intent }),
        });
        await awaitListening(httpPort());
        const response = await fetch(
          `http://127.0.0.1:${httpPort()}/management-api/configuration-export`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ passphrase: "a long enough export passphrase" }),
          },
        );
        expect(response.status).toBe(status);
      } finally {
        // A listener that never bound rejects its close; the original error is the one to report.
        await server?.close().catch(() => {});
        await venue.store.close();
        await rm(venue.directory, { recursive: true, force: true });
        await rm(stateDir, { recursive: true, force: true });
      }
    },
    60_000,
  );
});
