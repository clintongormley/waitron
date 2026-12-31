import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { TLSSocket } from "node:tls";
import { eq, sql } from "drizzle-orm";
import type { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadKeyRing, nodeSigningPublicKey, type KeyRing } from "@waitron/credentials";
import {
  insertReservedNodeTx,
  nodes,
  readNodeMembership,
  readTaxpayer,
  stampDeployment,
  withTransaction,
  writeNodeMembership,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPassword, hashPin } from "@waitron/identity";
import { openManagementSession } from "@waitron/identity/test/fixtures.js";
import { endorseKey } from "@waitron/membership";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { emptyDrainResult } from "@waitron/fiscal";
import { seedNamedFixtureSif } from "@waitron/fiscal-verifactu/test/sif-fixture.js";
import { enabledModules } from "@waitron/module";
import { readNodeMode, readPairLink } from "@waitron/node-db";
import { planVenue } from "@waitron/provisioning";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { nodeId } from "@waitron/shared";
import { applyAllocatedTestVenue } from "@waitron/provisioning/testing/allocated-venue";
import { adoptFromPrimary } from "./adopt.js";
import type { StartedServer } from "./boot.js";
import { readPendingAdoption } from "./finish-adoption.js";
import { boxExchange, CheckedAddresses } from "./mirror-bundle-fetch.js";
import { holdRecoveryKey } from "./testing/recovery-key.js";
import { readModuleConfig, writeModuleConfig } from "./module-config.js";
import { ALL_MODULES } from "./modules.js";
import { establishNodeIdentity, readNodeIdentityKey } from "./node-identity.js";
import { mintSelfSignedServerCert } from "./self-signed-cert.js";
import { ephemeralServerFixture } from "./testing/ephemeral-server-fixture.js";
import { freePort } from "./testing/free-ports.js";
import {
  retainHttpListener,
  startWithRetainedListeners,
  type RetainedHttpListener,
} from "./testing/retained-http-listener.js";
import { signedMembershipDoc } from "./testing/membership-doc-fixture.js";
import { firstRowIn, seedCounterTill } from "./testing/spare-join-scenario.js";
import { synchronisedBoxHost } from "./testing/synchronised-box-host.js";
import { collectJoin, mirrorBundleApp } from "./testing/veri-factu-join.js";

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

// The fiscal drain files nothing; these cases look only at how the box starts.
vi.mock("@waitron/module", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@waitron/module")>();
  return {
    ...actual,
    fiscalSlot: (...args: Parameters<typeof actual.fiscalSlot>) => ({
      ...actual.fiscalSlot(...args),
      drain: () => Promise.resolve(emptyDrainResult()),
    }),
  };
});

const latch = vi.hoisted(() => ({ dropJoining: false }));

// The control case leaves the joining field out of every mount, as the start did before D19.
vi.mock("./peer-status-api.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./peer-status-api.js")>();
  return {
    ...actual,
    mountPeerStatusApi: (...[app, deps, log]: Parameters<typeof actual.mountPeerStatusApi>) => {
      actual.mountPeerStatusApi(
        app,
        latch.dropJoining ? { ...deps, joining: undefined } : deps,
        log,
      );
    },
  };
});

const { startServer, startConfiguredServer } = ephemeralServerFixture();

const KEY_ENV = {
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 0x7).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
};
const RING: KeyRing = loadKeyRing(KEY_ENV);
const MAIN_URL = "https://main.test";
const PASSWORD = "correct horse";

const migrations = migrationOptionsFor(manifestSets(), null);
const mainBox = useVenueDb({ migrations, timeoutMs: 60_000 });
const spareBox = useVenueDb({ migrations, timeoutMs: 60_000 });

let mainState: string;
let spareState: string;
let migrationsRoot: string;
let fakeStoreDir: string;
const running: StartedServer[] = [];
const retained: RetainedHttpListener[] = [];

beforeEach(async () => {
  latch.dropJoining = false;
  mainState = await mkdtemp(join(tmpdir(), "joining-spare-main-"));
  spareState = await mkdtemp(join(tmpdir(), "joining-spare-spare-"));
  migrationsRoot = await mkdtemp(join(tmpdir(), "joining-spare-migrations-"));
  fakeStoreDir = await mkdtemp(join(tmpdir(), "joining-spare-versitygw-"));
  for (const [index, set] of manifestSets().entries())
    await cp(migrations[index]!.migrationsFolder, join(migrationsRoot, set.name), {
      recursive: true,
    });
});
afterEach(async () => {
  try {
    while (running.length > 0) await running.pop()!.close();
  } finally {
    for (const held of retained.splice(0)) if (held.server.listening) await held.close();
    for (const dir of [mainState, spareState, migrationsRoot, fakeStoreDir])
      await rm(dir, { recursive: true, force: true });
  }
});

/** A stand-in for the spare store's versitygw, which the latch start runs: it waits to be stopped. */
function fakeVersitygw(): string {
  const bin = join(fakeStoreDir, "versitygw");
  writeFileSync(bin, "#!/bin/sh\nexec sleep 60\n", { mode: 0o700 });
  return bin;
}

/** Starts from the real join bundle. A recorded spare counts as a peer on the main box's restart. */
async function joinedPair({ recordSpare = true } = {}) {
  await writeModuleConfig(mainBox.db, { overrides: new Map([["fiscal-verifactu", false]]) }, null);
  const modules = enabledModules(ALL_MODULES, await readModuleConfig(mainBox.db));
  const venue = await applyAllocatedTestVenue(
    planVenue(
      {
        country: "ES",
        taxId: "50000000R",
        legalName: "Two Boxes SL",
        name: "Main box",
        fiscalTerritory: "ES-common",
        invoiceLocales: ["es-ES"],
        addressLine1: "Calle Mayor 1",
        addressLine2: null,
        postalCode: "28013",
        city: "Madrid",
        province: "Madrid",
        timeZone: "Europe/Madrid",
        dayCutover: "05:00",
        seriesCode: "FA",
        correctiveSeriesCode: "RF",
        admin: {
          displayName: "Owner",
          pinHash: hashPin("1234"),
          passwordHash: hashPassword(PASSWORD),
          email: "owner@example.test",
        },
      },
      modules,
    ),
    { db: mainBox.db, modules },
  );
  await stampDeployment(mainBox.db, "preproduction");
  await mkdir(join(mainState, "tls"), { recursive: true });
  const authority = mintSelfSignedServerCert({
    hostnames: ["waitron.local"],
    ipAddresses: [],
    now: new Date(),
  });
  await writeFile(join(mainState, "tls", "ca.crt"), authority.caCertPem);
  await writeFile(join(mainState, "tls", "ca.key"), authority.caKeyPem);
  await holdRecoveryKey(mainState);
  const mainId: string = venue.nodeId;
  const mainListener = recordSpare ? undefined : await retainHttpListener();
  if (mainListener !== undefined) retained.push(mainListener);
  const mainUrl = mainListener === undefined ? MAIN_URL : `http://127.0.0.1:${mainListener.port}`;
  await establishNodeIdentity({ ownerDb: mainBox.db, node: mainBox.node, ring: RING }, mainId);
  const mainKey = await readNodeIdentityKey(mainBox.node, RING, mainId);
  await writeNodeMembership(
    mainBox.db,
    signedMembershipDoc(1, {
      signerNodeId: mainId,
      keyPair: { publicKey: nodeSigningPublicKey(mainKey), privateKey: mainKey },
      nodes: [{ nodeId: mainId, contactUrl: mainUrl, standing: "serving-primary" }],
    }),
  );
  const session = await openManagementSession(mainBox.db, "admin");
  const [{ email: adminEmail }] = (
    await mainBox.db.execute<{ email: string }>(
      sql`select email from persons where id = ${session.personId}`,
    )
  ).rows as [{ email: string }];
  await withTransaction(mainBox.db, (tx) => setFreshManagementSignIn(tx, session.token));
  const bundleApp = mirrorBundleApp(
    { db: mainBox.db, node: mainBox.node, stateDir: mainState, ring: RING },
    mainId,
    mainUrl,
  );

  // The spare's chart entry names its own box name at a fixed port; its leaf covers that name,
  // under the venue authority the join copied to it.
  const spareListener = await retainHttpListener();
  retained.push(spareListener);
  const storeListener = await retainHttpListener();
  retained.push(storeListener);
  const sparePort = spareListener.port;
  const storePort = storeListener.port;
  const loopbackPort = await freePort();
  let spareId!: string;
  const joined = await collectJoin(
    { bundleApp, email: adminEmail },
    { spareUrl: `https://waitron.local:${sparePort}`, storePort },
  );
  const standby = { nodeId: joined.identity.nodeId, publicKey: joined.identity.publicKey };
  await adoptFromPrimary(
    {
      ownerDb: spareBox.db,
      ownerNode: spareBox.node,
      environmentKeys: {},
      ring: RING,
      persistCredentialsRing: async () => {},
      assertStartsWith: () => {},
      environment: "preproduction",
      persistTrading: async (args) => {
        spareId = args.nodeId;
      },
      persistBackupSettings: async () => {},
      persistModuleConfig: async (config) => {
        await writeModuleConfig(spareBox.db, config, null);
      },
      stateDir: spareState,
      database: "spare",
      listIpv4: () => [],
      now: () => new Date(),
    },
    joined,
    { beforeFirstWrite: async () => {} },
  );
  expect((await readNodeMode(spareBox.node, spareId)).mode).toBe("mirror");
  const spareUrl = (await readNodeMembership(mainBox.db))!.body.nodes.find(
    (n) => n.nodeId === spareId,
  )!.contactUrl;
  expect(await readPendingAdoption(spareState)).not.toBeNull();

  if (recordSpare) {
    const [main] = await mainBox.db.select().from(nodes).where(eq(nodes.id, mainId));
    await withTransaction(mainBox.db, (tx) =>
      insertReservedNodeTx(tx, {
        id: spareId,
        name: `${main!.name} (standby)`,
        filingModule: main!.filingModule,
        taxModule: main!.taxModule,
        publicKey: standby.publicKey,
        endorsement: endorseKey(spareId, standby.publicKey, mainId, mainKey),
      }),
    );
  }

  // The main box starts under the filing module its node was set up with, as
  // `boot.start-check.test.ts`'s main box does.
  await writeModuleConfig(mainBox.db, { overrides: new Map([["fiscal-none", false]]) }, null);

  const venueDirOf = (db: typeof mainBox.db) =>
    dirname(db.all<{ file: string }>(sql`pragma database_list`)[0]!.file);
  const mainVenueDir = venueDirOf(mainBox.db);
  const versitygw = fakeVersitygw();

  const restartSpare = vi.fn();
  let spareApp: Hono;
  /** The spare's real start over its files: `pending-adoption.json` makes it the latch start. */
  const startSpare = async ({
    restarting = false,
    membershipIntervalMs,
    managementOrigin,
  }: { restarting?: boolean; membershipIntervalMs?: number; managementOrigin?: string } = {}) => {
    const listeners = restarting
      ? ([await retainHttpListener(spareListener.host, undefined, sparePort)] as const)
      : ([spareListener, storeListener] as const);
    if (restarting) retained.push(...listeners);
    const server = await startWithRetainedListeners(listeners, () =>
      startConfiguredServer(
        {
          ...KEY_ENV,
          WAITRON_VENUE_DIR: venueDirOf(spareBox.db),
          WAITRON_STATE_DIR: spareState,
          WAITRON_LOG_DIR: join(spareState, "logs"),
          WAITRON_MIGRATIONS_DIR: migrationsRoot,
          WAITRON_HTTP_PORT: String(sparePort),
          WAITRON_HTTP_LANDING_PORT: "0",
          WAITRON_MANAGEMENT_ORIGIN: managementOrigin,
          WAITRON_NODE_ID: spareId,
          WAITRON_ENV: "preproduction",
          WAITRON_VERSITYGW_BIN: versitygw,
          WAITRON_SPARE_STORE_LOOPBACK_PORT: String(loopbackPort),
          WAITRON_SPARE_STORE_PORT: String(storePort),
        },
        undefined,
        {
          spareCopy: { membershipIntervalMs },
          restart: restartSpare,
          observeApp: (app) => {
            spareApp = app;
          },
        },
      ),
    );
    running.push(server);
    if (!restarting) expect(await spareStatus()).toEqual({ adoption: "pending", copy: "waiting" });
    return server;
  };

  async function startAgain(choice: string, origin: string | null = spareUrl, secure = true) {
    const socket = secure ? new TLSSocket(new Socket()) : new Socket();
    try {
      return await spareApp.request(
        new URL("/join-ended/start-again", spareUrl),
        {
          method: "POST",
          body: new URLSearchParams({ choice }),
          headers: origin === null ? {} : { Origin: origin },
        },
        { incoming: { socket } },
      );
    } finally {
      socket.destroy();
    }
  }

  const spareRequest = async (path: string) => {
    // The main box reaches the spare's box name at loopback, under the venue authority, and keeps
    // that address in its state folder, as it would after reaching it on the venue's network.
    const checked = new CheckedAddresses();
    const letGo = await checked.rememberIn(mainState, (error) => {
      throw error;
    });
    try {
      const status = await boxExchange(new URL(path, spareUrl), {
        method: "GET",
        trust: {
          ca: await readFile(join(mainState, "tls", "ca.crt"), "utf8"),
          rejectUnauthorized: true,
        },
        signal: AbortSignal.timeout(5000),
        checked,
        lookup: async () => ({ addresses: ["127.0.0.1"], remembered: false }),
      });
      return status;
    } finally {
      await letGo();
    }
  };

  const spareStatus = async () => {
    const response = await spareRequest("/api/box/status");
    expect(response.status).toBe(200);
    return JSON.parse(response.text) as unknown;
  };

  /** The main box's real start; returns it and its `handover.start_check` lines. */
  const startMain = async (seams?: Parameters<typeof startServer>[2]) => {
    const env = {
      ...KEY_ENV,
      WAITRON_HTTP_LANDING_PORT: "0",
      WAITRON_MANAGEMENT_ORIGIN: "https://dashboard.example",
      WAITRON_STATE_DIR: mainState,
      WAITRON_VENUE_DIR: mainVenueDir,
      WAITRON_LOG_DIR: join(mainState, "logs"),
      WAITRON_NODE_ID: mainId,
      WAITRON_MIGRATIONS_DIR: migrationsRoot,
      WAITRON_ENV: "preproduction",
      WAITRON_CLOUD_ORIGIN: "https://cloud.example",
      WAITRON_MAX_TICK_MS: "600000",
      WAITRON_FISCAL_TEST_SUBMISSIONS: "enabled",
    };
    const lines: Record<string, unknown>[] = [];
    const original = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: unknown, ...rest: unknown[]) => {
      for (const line of String(chunk).split("\n").filter(Boolean)) {
        try {
          lines.push(JSON.parse(line) as Record<string, unknown>);
        } catch {
          // Not a log line.
        }
      }
      return (original as (...args: unknown[]) => boolean)(chunk, ...rest);
    }) as typeof process.stdout.write;
    let server: StartedServer;
    try {
      server =
        mainListener === undefined
          ? await startServer(env, env, seams)
          : await startWithRetainedListeners([mainListener], () =>
              startConfiguredServer(
                { ...env, WAITRON_HTTP_PORT: String(mainListener.port) },
                env,
                seams,
              ),
            );
      running.push(server);
    } finally {
      process.stdout.write = original;
    }
    const checks = lines
      .filter((l) => l.event === "handover.start_check")
      .map(({ result, peers }) => ({ result, peers }));
    return { server, checks };
  };

  const closeBox = async (server: StartedServer) => {
    running.splice(running.indexOf(server), 1);
    await server.close();
  };

  return {
    mainId,
    spareId,
    mainVenueDir,
    startSpare,
    startMain,
    closeBox,
    spareStatus,
    spareRequest,
    startAgain,
    restartSpare,
    mainUrl,
    managerCookie: `${MANAGEMENT_COOKIE}=${session.token}`,
  };
}

describe("a main box whose spare is still joining (D19)", () => {
  it("removes a joining spare before its row is recorded", async () => {
    const pair = await joinedPair({ recordSpare: false });
    await withTransaction(mainBox.db, async (tx) =>
      seedNamedFixtureSif(tx, {
        nodeId: nodeId(pair.mainId),
        taxpayerNif: (await readTaxpayer(tx))!.taxId,
        softwareId: "W1",
        installationIdentity: "1",
      }),
    );
    const till = await seedCounterTill(pair.mainVenueDir, { nodeId: pair.mainId });
    const spare = await pair.startSpare({ membershipIntervalMs: 1 });
    expect((await pair.spareRequest("/")).status).toBe(404);
    const { server: main } = await pair.startMain({
      boxHost: synchronisedBoxHost(),
      boxLookup: async () => ({ addresses: ["127.0.0.1"], remembered: false }),
    });
    const base = pair.mainUrl;
    const manager = { cookie: pair.managerCookie };
    const spareRow = () =>
      firstRowIn(pair.mainVenueDir, "select id from nodes where id = ?", pair.spareId);
    const pairLink = () => readPairLink(mainBox.node, pair.mainId);
    expect(await pairLink()).toMatchObject({ peerNodeId: pair.spareId, state: "pending" });
    expect(spareRow()).toBeUndefined();

    const cashSale = async () => {
      const id = randomUUID();
      const path = `/api/working-orders/${id}/payments`;
      const body = JSON.stringify({
        dining: "eat_in",
        submissionId: id,
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "5.00",
        basket: { zoneId: till.zoneId, lines: [{ menuItemId: till.menuItemId, quantity: "1" }] },
      });
      const sold = await fetch(`${base}${path}`, {
        method: "POST",
        body,
        headers: { "content-type": "application/json", cookie: till.cookie },
      });
      expect(sold.status, await sold.text()).toBe(200);
      expect(
        firstRowIn(pair.mainVenueDir, "select id from sales where working_order_id = ?", id),
      ).toBeDefined();
    };
    await vi.waitFor(
      async () => {
        const log = await readFile(join(mainState, "logs", "waitron.log"), "utf8");
        expect(log).toContain('"event":"spare.store_probe_refused"');
      },
      { timeout: 10_000 },
    );
    await cashSale();

    const removed = await fetch(`${base}/management-api/servers/${pair.spareId}/remove`, {
      method: "POST",
      body: "{}",
      headers: {
        ...manager,
        origin: "https://dashboard.example",
        "content-type": "application/json",
      },
    });
    expect(removed.status).toBe(200);
    const answer: unknown = await removed.json();
    expect(answer).toMatchObject({ removed: true });
    expect(await pairLink()).toBeNull();
    expect(spareRow()).toBeUndefined();
    expect(
      (await readNodeMembership(mainBox.db))?.body.nodes.find(
        ({ nodeId }) => nodeId === pair.spareId,
      )?.standing,
    ).toBe("evicted");
    await cashSale();
    const ended = { adoption: "ended", reason: "removed" };
    await vi.waitFor(async () => expect(await pair.spareStatus()).toEqual(ended), {
      timeout: 15_000,
    });
    await pair.closeBox(main);
    await pair.closeBox(spare);
    await pair.startSpare({ restarting: true, managementOrigin: "https://127.0.0.1:8443" });
    expect(await pair.spareStatus()).toEqual(ended);
    const page = await pair.spareRequest("/");
    expect(page.status).toBe(200);
    expect(page.text).toContain("<h1>The main box removed this box</h1>");
    expect(page.text).toContain(
      "<p>Someone chose &quot;Remove from venue&quot; on the main box before the first copy of the restaurant&#39;s data arrived. This box has stopped waiting and will not become the spare.</p>",
    );
    expect(page.text).toContain("<p>Open the Servers page on the main box.</p>");
    expect(page.text).toContain('<a href="/join-ended/start-again?lang=en-GB">Start again</a>');
    const confirm = await pair.spareRequest("/join-ended/start-again?lang=en-GB");
    expect(confirm.status).toBe(200);
    expect(confirm.text).toContain("<h1>Start again?</h1>");
    expect(confirm.text).toContain('formaction="/" formmethod="get">Stop</button>');
    const missingChoice = await pair.startAgain("");
    expect(missingChoice.status).toBe(400);
    expect(await missingChoice.text()).toContain('name="choice" value="reset"');
    expect((await pair.startAgain("reset", null)).status).toBe(403);
    expect((await pair.startAgain("reset", "https://another.example")).status).toBe(403);
    const insecure = await pair.startAgain("reset", undefined, false);
    expect(insecure.status).toBe(403);
    const insecurePage = await insecure.text();
    expect(insecurePage).toContain("<p>Start again requires a secure connection to this box.</p>");
    expect(insecurePage).toContain('<a href="/?lang=en-GB">Stop</a>');
    expect(insecurePage).not.toContain('href="https://127.0.0.1:8443/');
    expect(pair.restartSpare).not.toHaveBeenCalled();
    expect((await pair.startAgain("reset")).status).toBe(200);
    expect(pair.restartSpare).toHaveBeenCalledOnce();
    expect(JSON.parse(await readFile(join(spareState, "reset-request.json"), "utf8"))).toEqual({
      version: 2,
      removedSpareId: pair.spareId,
    });
  }, 120_000);

  it("a joining spare serves the guide that its join page links to", async () => {
    const pair = await joinedPair();
    await pair.startSpare();
    for (const language of ["en", "es", "gl", "ca", "ca-ES-valencia"]) {
      const guide = await pair.spareRequest(`/help/${language}/another-box`);
      expect([language, guide.status]).toEqual([language, 200]);
      expect(guide.text).toContain('id="install"');
    }
  }, 120_000);

  it("a main box restarted while its spare is still joining starts without waiting", async () => {
    const pair = await joinedPair();
    await pair.startSpare();
    const { server, checks } = await pair.startMain();
    expect(checks).toEqual([
      { result: "proceed", peers: [{ nodeId: pair.spareId, answer: "J", counted: false }] },
    ]);
    expect(server.fullyStarted).toBeUndefined();
  }, 120_000);

  it("a spare stuck in its latch start never makes the main box wait", async () => {
    const pair = await joinedPair();
    await pair.startSpare();
    for (let start = 0; start < 3; start++) {
      const { server, checks } = await pair.startMain();
      expect({ start, checks }).toEqual({
        start,
        checks: [
          { result: "proceed", peers: [{ nodeId: pair.spareId, answer: "J", counted: false }] },
        ],
      });
      expect(server.fullyStarted).toBeUndefined();
      await pair.closeBox(server);
    }
  }, 180_000);

  it("control: the same with the joining field left out of the latch start's mount waits", async () => {
    latch.dropJoining = true;
    const pair = await joinedPair();
    await pair.startSpare();
    const { server, checks } = await pair.startMain();
    expect(checks).toEqual([
      {
        result: "wait",
        peers: [{ nodeId: pair.spareId, answer: "S", counted: true, why: "no_chart" }],
      },
    ]);
    expect(server.fullyStarted).toBeDefined();
  }, 120_000);

  it("a counted spare that is switched off still makes the main box wait", async () => {
    const pair = await joinedPair();
    const spare = await pair.startSpare();
    running.splice(running.indexOf(spare), 1);
    await spare.close();
    const { server, checks } = await pair.startMain();
    expect(checks).toMatchObject([
      { result: "wait", peers: [{ nodeId: pair.spareId, answer: "S", counted: true }] },
    ]);
    expect(server.fullyStarted).toBeDefined();
  }, 120_000);
});
