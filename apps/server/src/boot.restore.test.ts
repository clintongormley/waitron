import { readNodeModeRow } from "@waitron/node-db";
import { failedTradingPage, reportAndPage } from "./testing/start-failure-report.js";
import { fixturePasswordHash, fixturePinHash } from "./testing/known-secret-hashes.js";
import { seedModuleSettings } from "../test/module-settings.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import * as atomic from "./fs-atomic.js";
import { startManagementSession } from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { X509Certificate } from "node:crypto";
import { connect as tlsConnect } from "node:tls";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { DatabaseSync } from "node:sqlite";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  incidents,
  nodeSealedState,
  openVenueDatabase,
  readNodeEndorsement,
  readNodeMembership,
  writeNodeMembership,
  stampDeployment,
  withTransaction,
  type Database,
  type VenueDatabase,
} from "@waitron/db";
import { setNodeMode, writeMirrorLink } from "@waitron/node-db";
import { loadKeyRing, makeMasterKey } from "@waitron/credentials";
import { backupKeyEnv, heldBackupKey } from "./testing/backup-key.js";
import { mintMasterKey } from "./testing/master-key.js";
import { SwitchableStore } from "@waitron/stream/testing/switchable-store.js";
import { applyMigrations, manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { StartedServer } from "./boot.js";
import { ephemeralServerFixture } from "./testing/ephemeral-server-fixture.js";
import { ensureBoxSecrets } from "./box-secrets.js";
import { seedTermZeroMembership } from "./membership-seed.js";
import { establishNodeIdentity } from "./node-identity.js";
import { readSealedStateRow, unsealNodeState } from "./sealed-state.js";
import { writeStreamSettings } from "./stream-host.js";
import { RECOVERY_FILES } from "./state-secrets.js";
import { freePort, freePorts } from "./testing/free-ports.js";
import { readRecoveryState } from "./recovery-state.js";
import {
  TILL_ENV,
  TRADING_STATE_DIR,
  KEY_ENV,
  seedSharedVenue,
  copyMigrationsRoot,
  freshVenue,
  awaitListening,
  httpsVia,
  fetchHealthOk,
  type LogLine,
  withCapturedStdout,
  withMockedKill,
  waitForEvent,
  seedTradingVenue,
} from "./testing/boot-harness.js";

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

const { beforeServerStarts, startServer, httpPort } = ephemeralServerFixture();

// Tampering must reach the live watch; the fixture route queues on the server's own handle.
vi.mock("./management-api.js", async (original) => {
  const actual = await original<typeof import("./management-api.js")>();
  return {
    ...actual,
    mountManagementApi: (...args: Parameters<typeof actual.mountManagementApi>) => {
      const [app, deps] = args;
      app.post("/__test/tamper", async (c) => {
        const statements = await c.req.json<string[]>();
        await withTransaction(deps.db, (tx) => {
          for (const statement of statements) tx.run(sql.raw(statement));
        });
        return c.body(null, 204);
      });
      return actual.mountManagementApi(...args);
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
          "undici fetch disabled in boot.restore.test.ts — see the comment above this mock",
        ),
      ),
    ),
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

/** The certificate the listener on `port` presents to a client that trusts `ca`. */
async function servedCertificate(port: number, ca: Buffer): Promise<X509Certificate> {
  return new Promise((resolve, reject) => {
    const socket = tlsConnect({ port, host: "127.0.0.1", ca, servername: "localhost" }, () => {
      const certificate = socket.getPeerX509Certificate();
      socket.destroy();
      if (certificate === undefined) reject(new Error("no certificate presented"));
      else resolve(certificate);
    });
    socket.once("error", reject);
  });
}

describe("startServer, against a migrated venue directory", () => {
  it("locks this node's state files into the venue database at a trading start", async () => {
    const port = await freePort();
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-sealed-"));
    const key = makeMasterKey();
    await mintMasterKey(sharedDb, { bytes: key });
    await establishNodeIdentity(
      { ownerDb: sharedDb, node: sharedStore.node, ring: loadKeyRing(KEY_ENV) },
      TILL_ENV.WAITRON_NODE_ID,
    );
    await ensureBoxSecrets({
      stateDir,
      hostnames: ["waitron.local", "localhost"],
      now: () => new Date(),
    });
    // The one required file `ensureBoxSecrets` does not write; only its presence matters here.
    await writeFile(join(stateDir, "trading.env"), "WAITRON_NODE_ID=boot-sealed\n");
    const server = await startServer(
      {
        ...KEY_ENV,
        WAITRON_STATE_DIR: stateDir,
        WAITRON_VENUE_DIR: sharedVenueDir,
        WAITRON_HTTP_PORT: String(port),
        WAITRON_MIGRATIONS_DIR: migrationsRoot,
        WAITRON_ENV: "preproduction",
      },
      // The raw process env, which boot merges over the state files when it reads the key.
      backupKeyEnv(heldBackupKey(key)),
    );
    const { via, close } = httpsVia(await readFile(join(stateDir, "tls", "ca.crt")));
    try {
      await fetchHealthOk(`https://127.0.0.1:${httpPort()}/health`, via);
      const rows = await sharedDb
        .select({ sealed: nodeSealedState.sealed })
        .from(nodeSealedState)
        .where(eq(nodeSealedState.nodeId, TILL_ENV.WAITRON_NODE_ID));
      expect(rows).toHaveLength(1);
      const entries = unsealNodeState(rows[0]!.sealed, key);
      expect(entries.map((e) => e.name)).toEqual([
        "manifest.json",
        "node.dump",
        ...RECOVERY_FILES.map((rel) => `secrets/${rel}`),
      ]);
    } finally {
      await server.close();
      await close();
      await sharedDb.delete(nodeSealedState);
      await rm(stateDir, { recursive: true, force: true });
    }
  }, 60_000);

  it.each(["missing", "empty"])(
    "keeps the previous encrypted settings through start and close when node.db is %s",
    async (loss) => {
      const { directory, store } = await freshVenue();
      const stateDir = join(directory, "state");
      const nodeId = TILL_ENV.WAITRON_NODE_ID;
      const key = makeMasterKey();
      const readCopy = async () => {
        const reader = await openVenueDatabase(directory);
        try {
          return await withTransaction(reader.venue, (tx) => readSealedStateRow(tx, nodeId));
        } finally {
          await reader.close();
        }
      };
      try {
        try {
          await seedSharedVenue(store.venue);
          await establishNodeIdentity(
            { ownerDb: store.venue, node: store.node, ring: loadKeyRing(KEY_ENV) },
            nodeId,
          );
          await mintMasterKey(store.venue, { bytes: key });
        } finally {
          await store.close();
        }
        await ensureBoxSecrets({
          stateDir,
          hostnames: ["waitron.local", "localhost"],
          now: () => new Date(),
        });
        await writeFile(join(stateDir, "trading.env"), `WAITRON_NODE_ID=${nodeId}\n`);
        const start = async () => {
          beforeServerStarts();
          return startServer(
            {
              ...KEY_ENV,
              WAITRON_STATE_DIR: stateDir,
              WAITRON_VENUE_DIR: directory,
              WAITRON_HTTP_PORT: String(await freePort()),
              WAITRON_MIGRATIONS_DIR: migrationsRoot,
              WAITRON_ENV: "preproduction",
            },
            backupKeyEnv(heldBackupKey(key)),
          );
        };
        await (await start()).close();
        const good = await readCopy();
        const dump = unsealNodeState(good!, key).find((entry) => entry.name === "node.dump")!;
        const file = join(directory, "saved.db");
        await writeFile(file, dump.bytes);
        const copy = new DatabaseSync(file, { readOnly: true });
        try {
          expect(
            copy.prepare("select node_id from box where signing_key_ciphertext is not null").get(),
          ).toMatchObject({ node_id: nodeId });
        } finally {
          copy.close();
        }
        const local = join(directory, "node.db");
        if (loss === "missing") await rm(local);
        else await writeFile(local, "");
        const restarted = await start();
        try {
          expect(Buffer.from((await readCopy())!).equals(good!)).toBe(true);
        } finally {
          await restarted.close();
        }
        expect(Buffer.from((await readCopy())!).equals(good!)).toBe(true);
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    },
    60000,
  );

  it("raises the sealed-state alert when the start's refresh of that row fails", async () => {
    const venue = await freshVenue();
    const db = venue.store.venue;
    await seedTradingVenue(db);
    const [admin] = await seedPersons(db, {
      displayName: "Sealed Admin",
      pinHash: fixturePinHash("1234"),
      passwordHash: fixturePasswordHash("dashPass123"),
      email: "sealed-admin@example.test",
      role: "admin",
    });
    const session = await withTransaction(db, (tx) =>
      startManagementSession(tx, { method: "password", personId: admin!.id }),
    );
    const port = await freePort();
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-sealed-failed-"));
    const masterKey = makeMasterKey();
    await mintMasterKey(db, { bytes: masterKey });
    await establishNodeIdentity(
      { ownerDb: db, node: venue.store.node, ring: loadKeyRing(KEY_ENV) },
      TILL_ENV.WAITRON_NODE_ID,
    );
    await ensureBoxSecrets({
      stateDir,
      hostnames: ["waitron.local", "localhost"],
      now: () => new Date(),
    });
    // No `trading.env`: one of the files the row must carry is missing, so the refresh fails.
    const server = await startServer(
      {
        ...KEY_ENV,
        WAITRON_STATE_DIR: stateDir,
        WAITRON_VENUE_DIR: venue.directory,
        WAITRON_HTTP_PORT: String(port),
        WAITRON_MIGRATIONS_DIR: migrationsRoot,
        WAITRON_ENV: "preproduction",
      },
      backupKeyEnv(heldBackupKey(masterKey)),
    );
    const { via, close } = httpsVia(await readFile(join(stateDir, "tls", "ca.crt")));
    try {
      await fetchHealthOk(`https://127.0.0.1:${httpPort()}/health`, via);
      const response = await fetch(`https://127.0.0.1:${httpPort()}/management-api/alerts`, {
        ...via,
        headers: { cookie: `${MANAGEMENT_COOKIE}=${session.token}` },
      });
      expect(response.status).toBe(200);
      const body = (await response.json()) as { alerts: { code: string }[] };
      expect(body.alerts.map((alert) => alert.code)).toContain("backup.sealed_state_failed");
    } finally {
      await server.close();
      await close();
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
      await rm(stateDir, { recursive: true, force: true });
    }
  }, 60_000);

  // Boot's wiring of the first start after a restore (rebuild-first-start.ts): the listener must
  // read the certificate AFTER the first start re-issues it, and the contact address must be this
  // machine's advertised origin.
  it("finishes a restore at its first trading start: it serves a certificate for this machine's addresses and signs the next term", async () => {
    const venue = await freshVenue();
    const db = venue.store.venue;
    await seedTradingVenue(db);
    await stampDeployment(db, "preproduction");
    const ring = loadKeyRing(KEY_ENV);
    await establishNodeIdentity(
      { ownerDb: db, node: venue.store.node, ring },
      TILL_ENV.WAITRON_NODE_ID,
    );
    await seedTermZeroMembership(
      { db, node: venue.store.node, ring },
      TILL_ENV.WAITRON_NODE_ID,
      "https://old-box.example",
    );
    expect(await readNodeEndorsement(db, TILL_ENV.WAITRON_NODE_ID)).toBeNull();
    const port = await freePort();
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-first-start-"));
    await ensureBoxSecrets({
      stateDir,
      hostnames: ["waitron.local", "localhost"],
      now: () => new Date(),
      listIpv4: () => ["192.168.1.10"],
    });
    await mkdir(join(stateDir, "flows/restore"), { recursive: true });
    await writeFile(
      join(stateDir, "flows/restore/record.json"),
      JSON.stringify({ version: 1, phase: "first-start", firstStart: { source: "archive" } }),
    );
    const server = await startServer(
      {
        ...KEY_ENV,
        WAITRON_STATE_DIR: stateDir,
        WAITRON_VENUE_DIR: venue.directory,
        WAITRON_HTTP_PORT: String(port),
        WAITRON_MIGRATIONS_DIR: migrationsRoot,
        WAITRON_ENV: "preproduction",
        WAITRON_BOX_ADDRESSES: "10.1.2.3",
        WAITRON_MANAGEMENT_ORIGIN: "https://box.example.test",
      },
      {},
      { previousStop: { restart: false, heartbeatAt: "2026-10-22T09:31:00.000Z" } },
    );
    try {
      await awaitListening(httpPort());
      const served = await servedCertificate(
        httpPort(),
        await readFile(join(stateDir, "tls", "ca.crt")),
      );
      expect(served.subjectAltName).toContain("IP Address:10.1.2.3");
      expect(served.subjectAltName).not.toContain("192.168.1.10");
      expect(existsSync(join(stateDir, "flows/restore/record.json"))).toBe(false);
      expect(
        await db.select().from(incidents).where(eq(incidents.code, "start.unplanned_stop")),
      ).toEqual([]);
      const held = await readNodeMembership(db);
      expect(held!.body.term).toBe(1);
      expect(held!.endorsements).toEqual([]);
      expect(held!.body.nodes).toEqual([
        {
          nodeId: TILL_ENV.WAITRON_NODE_ID,
          contactUrl: "https://box.example.test",
          standing: "serving-primary",
        },
      ]);
      expect(await readNodeModeRow(venue.store.node, TILL_ENV.WAITRON_NODE_ID)).toBeNull();
      await server.close();
      const app = await failedTradingPage({ stateDir, venueDir: venue.directory }, TILL_ENV);
      expect((await reportAndPage(app)).page.body).toContain("&amp;safe=");
    } finally {
      await server.close();
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
      await rm(stateDir, { recursive: true, force: true });
    }
  }, 60_000);

  // The marker is written here rather than by a real restore: both restores leave the same file
  // through `writeValidated` (restore.ts), differing only in `source`.
  it.each(["archive", "stream"] as const)(
    "refuses to start after a %s restore whose membership document no longer matches its signature",
    async (source) => {
      const venue = await freshVenue();
      const db = venue.store.venue;
      await seedTradingVenue(db);
      const ring = loadKeyRing(KEY_ENV);
      await establishNodeIdentity(
        { ownerDb: db, node: venue.store.node, ring },
        TILL_ENV.WAITRON_NODE_ID,
      );
      await seedTermZeroMembership(
        { db, node: venue.store.node, ring },
        TILL_ENV.WAITRON_NODE_ID,
        "https://old-box.example",
      );
      const held = (await readNodeMembership(db))!;
      const intruder = {
        nodeId: "c0000000-0000-4000-8000-00000000000f",
        contactUrl: "https://intruder.example",
        standing: "serving-secondary" as const,
      };
      await writeNodeMembership(db, {
        ...held,
        body: { ...held.body, nodes: [...held.body.nodes, intruder] },
      });
      const tampered = await readNodeMembership(db);
      const port = await freePort();
      const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-first-start-refused-"));
      await ensureBoxSecrets({
        stateDir,
        hostnames: ["waitron.local", "localhost"],
        now: () => new Date(),
        listIpv4: () => ["192.168.1.10"],
      });
      const leafBefore = await readFile(join(stateDir, "tls", "server.pem"));
      await mkdir(join(stateDir, "flows/restore"), { recursive: true });
      await writeFile(
        join(stateDir, "flows/restore/record.json"),
        JSON.stringify({ version: 1, phase: "first-start", firstStart: { source } }),
      );
      try {
        await expect(
          startServer({
            ...KEY_ENV,
            WAITRON_STATE_DIR: stateDir,
            WAITRON_VENUE_DIR: venue.directory,
            WAITRON_HTTP_PORT: String(port),
            WAITRON_MIGRATIONS_DIR: migrationsRoot,
            WAITRON_ENV: "preproduction",
            WAITRON_BOX_ADDRESSES: "10.1.2.3",
          }),
        ).rejects.toMatchObject({
          code: "restore.membership_invalid",
          params: { reason: "bad_signature" },
        });
        expect(await readNodeMembership(db)).toEqual(tampered);
        expect(await readFile(join(stateDir, "tls", "server.pem"))).toEqual(leafBefore);
        expect(existsSync(join(stateDir, "flows/restore/record.json"))).toBe(true);
      } finally {
        await venue.store.close();
        await rm(venue.directory, { recursive: true, force: true });
        await rm(stateDir, { recursive: true, force: true });
      }
    },
    60_000,
  );

  // Damage rather than a wrong signature: the stored text is not JSON, or it is JSON that is not a
  // document. With a peer configured, the held document is also read before the peer is asked. The
  // fenced case would otherwise come up read-only and put off its restore's signature check, as a
  // mirror does.
  it.each([
    { damage: "unreadable JSON", document: "{not json", withPeer: false, asMirror: false },
    { damage: "unreadable JSON", document: "{not json", withPeer: true, asMirror: false },
    { damage: "unreadable JSON", document: "{not json", withPeer: false, asMirror: true },
    {
      damage: "unreadable JSON",
      document: "{not json",
      withPeer: false,
      asMirror: false,
      ordinaryStart: true,
    },
    {
      damage: "a machine list that is not a list",
      document: "list",
      withPeer: false,
      asMirror: false,
    },
    { damage: "the JSON value null", document: "null", withPeer: false, asMirror: false },
    {
      damage: "a fencing standing and a key no document has",
      document: "fenced",
      withPeer: false,
      asMirror: false,
    },
  ])(
    "refuses $damage with restore.membership_invalid (peer: $withPeer, mirror: $asMirror, ordinary start: $ordinaryStart)",
    async ({ document, withPeer, asMirror, ordinaryStart }) => {
      const venue = await freshVenue();
      const db = venue.store.venue;
      await seedTradingVenue(db);
      const ring = loadKeyRing(KEY_ENV);
      await establishNodeIdentity(
        { ownerDb: db, node: venue.store.node, ring },
        TILL_ENV.WAITRON_NODE_ID,
      );
      await seedTermZeroMembership(
        { db, node: venue.store.node, ring },
        TILL_ENV.WAITRON_NODE_ID,
        "https://old-box.example",
      );
      const held = (await readNodeMembership(db))!;
      const stored =
        document === "list"
          ? JSON.stringify({
              ...held,
              body: { ...held.body, nodes: { first: held.body.nodes[0] } },
            })
          : document === "fenced"
            ? JSON.stringify({
                ...held,
                body: {
                  ...held.body,
                  nodes: held.body.nodes.map((n) => ({ ...n, standing: "sell-only" })),
                },
                extra: true,
              })
            : document;
      await db.execute(sql`update node_membership set document = ${stored} where id = 1`);
      // Demoting a fenced node writes its role, and so does making one a mirror: `requireStamp`
      // refuses both on an unstamped database.
      if (document === "fenced" || asMirror) await stampDeployment(db, "preproduction");
      if (asMirror)
        await setNodeMode(
          { venue: db, node: venue.store.node },
          TILL_ENV.WAITRON_NODE_ID,
          "mirror",
          "adopt",
        );
      const [port, deadPeerPort] = await freePorts(2);
      if (withPeer) {
        await writeMirrorLink(venue.store.node, TILL_ENV.WAITRON_NODE_ID, {
          originUrl: `http://127.0.0.1:${deadPeerPort}`,
          boxHostname: "waitron.local",
          boxCaPem: "unused",
          originNodeId: TILL_ENV.WAITRON_NODE_ID,
        });
      }
      const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-first-start-damaged-"));
      await ensureBoxSecrets({
        stateDir,
        hostnames: ["waitron.local", "localhost"],
        now: () => new Date(),
        listIpv4: () => ["192.168.1.10"],
      });
      const leafBefore = await readFile(join(stateDir, "tls", "server.pem"));
      const hasMarker = !ordinaryStart;
      if (hasMarker) {
        await mkdir(join(stateDir, "flows/restore"), { recursive: true });
        await writeFile(
          join(stateDir, "flows/restore/record.json"),
          JSON.stringify({ version: 1, phase: "first-start", firstStart: { source: "stream" } }),
        );
      }
      try {
        await expect(
          startServer({
            ...KEY_ENV,
            WAITRON_STATE_DIR: stateDir,
            WAITRON_VENUE_DIR: venue.directory,
            WAITRON_HTTP_PORT: String(port),
            WAITRON_MIGRATIONS_DIR: migrationsRoot,
            WAITRON_ENV: "preproduction",
            WAITRON_BOX_ADDRESSES: "10.1.2.3",
          }),
        ).rejects.toMatchObject({
          code: "restore.membership_invalid",
          params: { reason: "malformed" },
        });
        const [row] = (
          await db.execute<{ document: string }>(
            sql`select document from node_membership where id = 1`,
          )
        ).rows;
        expect(row?.document).toBe(stored);
        expect(await readFile(join(stateDir, "tls", "server.pem"))).toEqual(leafBefore);
        expect(existsSync(join(stateDir, "flows/restore/record.json"))).toBe(hasMarker);
      } finally {
        await venue.store.close();
        await rm(venue.directory, { recursive: true, force: true });
        await rm(stateDir, { recursive: true, force: true });
      }
    },
    60_000,
  );

  it("keeps selling when a restore's first start fails, and raises restore.first_start_failed", async () => {
    const venue = await freshVenue();
    const db = venue.store.venue;
    await seedTradingVenue(db);
    const [admin] = await seedPersons(db, {
      displayName: "First Start Admin",
      pinHash: fixturePinHash("1234"),
      passwordHash: fixturePasswordHash("dashPass123"),
      email: "first-start-admin@example.test",
      role: "admin",
    });
    const session = await withTransaction(db, (tx) =>
      startManagementSession(tx, { method: "password", personId: admin!.id }),
    );
    const port = await freePort();
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-first-start-failed-"));
    await ensureBoxSecrets({
      stateDir,
      hostnames: ["waitron.local", "localhost"],
      now: () => new Date(),
    });
    await mkdir(join(stateDir, "flows/restore"), { recursive: true });
    await writeFile(
      join(stateDir, "flows/restore/record.json"),
      JSON.stringify({ version: 1, phase: "first-start", firstStart: { source: "stream" } }),
    );
    await writeFile(
      join(stateDir, "flows/restore/admin-verifiers"),
      JSON.stringify(["saved-hash"]),
    );
    // A bucket copy set up, and no membership document: a copy that tried to start would read off
    // with the reason `no_membership`, so `first_start_pending` shows it was held first.
    await withTransaction(db, (tx) =>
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
    const bucket = new SwitchableStore(() => new Date());
    const observerReads = vi.spyOn(bucket, "get");
    let disarmedBeforeServing = false;
    const [server, failed] = await withCapturedStdout(async (lines) => {
      const originalSync = atomic.syncFolderHolding;
      vi.spyOn(atomic, "syncFolderHolding").mockImplementation(async (path) => {
        if (path === join(stateDir, "flows/restore/admin-verifiers")) {
          expect(lines.some((line) => line.includes('"event":"restore.first_start_failed"'))).toBe(
            true,
          );
          expect(lines.some((line) => line.includes('"event":"server.listening"'))).toBe(false);
          expect(existsSync(path)).toBe(false);
          disarmedBeforeServing = true;
        }
        await originalSync(path);
      });
      const started = await startServer(
        {
          ...KEY_ENV,
          WAITRON_STATE_DIR: stateDir,
          WAITRON_VENUE_DIR: venue.directory,
          WAITRON_HTTP_PORT: String(port),
          WAITRON_MIGRATIONS_DIR: migrationsRoot,
          WAITRON_ENV: "preproduction",
        },
        {},
        { stream: { store: bucket, mainCheckIntervalMs: 5 } },
      );
      return [started, await waitForEvent(lines, "restore.first_start_failed")] as const;
    });
    const { via, close } = httpsVia(await readFile(join(stateDir, "tls", "ca.crt")));
    try {
      // Nothing listens on the bucket's port, so reading its pointer fails before any term is signed.
      expect(failed.errorCode).toBe("backup.stream_request_failed");
      expect(disarmedBeforeServing).toBe(true);
      expect(existsSync(join(stateDir, "flows/restore/admin-verifiers"))).toBe(false);
      const health = await fetchHealthOk(`https://127.0.0.1:${httpPort()}/health`, via);
      expect(health.status).toBe(200);
      expect(((await health.json()) as { stream: unknown }).stream).toEqual({
        state: "off",
        reason: "first_start_pending",
        stateSince: expect.any(String),
      });
      const node = await fetch(`https://127.0.0.1:${httpPort()}/api/node`, via);
      expect(node.status).toBe(200);
      expect(await node.json()).toMatchObject({
        nodeId: TILL_ENV.WAITRON_NODE_ID,
        acceptingSales: true,
      });
      const response = await fetch(`https://127.0.0.1:${httpPort()}/management-api/alerts`, {
        ...via,
        headers: { cookie: `${MANAGEMENT_COOKIE}=${session.token}` },
      });
      expect(response.status).toBe(200);
      const body = (await response.json()) as { alerts: { code: string }[] };
      expect(body.alerts.map((alert) => alert.code)).toContain("restore.first_start_failed");
      expect(body.alerts.map((alert) => alert.code)).not.toContain("backup.stream_stopped");
      expect(existsSync(join(stateDir, "flows/restore/record.json"))).toBe(true);
      await server.close();
      expect(observerReads).not.toHaveBeenCalled();
      vi.restoreAllMocks();
      await writeFile(join(stateDir, "flows/restore/record.json"), "{ torn after serving");
      const restarted = await startServer({
        ...KEY_ENV,
        WAITRON_STATE_DIR: stateDir,
        WAITRON_VENUE_DIR: venue.directory,
        WAITRON_HTTP_PORT: String(port),
        WAITRON_MIGRATIONS_DIR: migrationsRoot,
        WAITRON_ENV: "preproduction",
      });
      try {
        const node = await fetch(`https://127.0.0.1:${httpPort()}/api/node`, via);
        expect(node.status).toBe(200);
        expect(await node.json()).toMatchObject({ acceptingSales: true });
      } finally {
        await restarted.close();
      }
    } finally {
      await server.close();
      await close();
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
      await rm(stateDir, { recursive: true, force: true });
    }
  }, 60_000);

  for (const [what, drop] of [
    ["raises append_only.triggers_restored when a start put back a dropped trigger", true],
    ["raises no append_only.triggers_restored for an untouched venue", false],
  ] as const) {
    it(
      what,
      async () => {
        const venue = await freshVenue();
        const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-triggers-restored-"));
        let server: StartedServer | undefined;
        let close = async () => {};
        try {
          const db = venue.store.venue;
          await seedTradingVenue(db);
          const [admin] = await seedPersons(db, {
            displayName: "Restored Trigger Admin",
            pinHash: fixturePinHash("1234"),
            passwordHash: fixturePasswordHash("dashPass123"),
            email: "restored-trigger-admin@example.test",
            role: "admin",
          });
          const session = await withTransaction(db, (tx) =>
            startManagementSession(tx, { method: "password", personId: admin!.id }),
          );
          await venue.store.close();
          if (drop) {
            const raw = new DatabaseSync(join(venue.directory, "venue.db"), { timeout: 5000 });
            try {
              raw.exec("drop trigger sales_append_only_delete");
            } finally {
              raw.close();
            }
          }
          await ensureBoxSecrets({
            stateDir,
            hostnames: ["waitron.local", "localhost"],
            now: () => new Date(),
          });
          const port = await freePort();
          server = await startServer({
            ...KEY_ENV,
            WAITRON_STATE_DIR: stateDir,
            WAITRON_VENUE_DIR: venue.directory,
            WAITRON_HTTP_PORT: String(port),
            WAITRON_MIGRATIONS_DIR: migrationsRoot,
            WAITRON_ENV: "preproduction",
          });
          const https = httpsVia(await readFile(join(stateDir, "tls", "ca.crt")));
          close = https.close;
          await (
            await fetchHealthOk(`https://127.0.0.1:${httpPort()}/health`, https.via)
          ).body?.cancel();
          const response = await fetch(`https://127.0.0.1:${httpPort()}/management-api/alerts`, {
            ...https.via,
            headers: { cookie: `${MANAGEMENT_COOKIE}=${session.token}` },
          });
          expect(response.status).toBe(200);
          const body = (await response.json()) as { alerts: { code: string; severity: string }[] };
          const restored = body.alerts.filter(
            (alert) => alert.code === "append_only.triggers_restored",
          );
          expect(restored).toEqual(drop ? [expect.objectContaining({ severity: "warning" })] : []);
        } finally {
          await server?.close().catch(() => {});
          await close();
          await venue.store.close();
          await rm(venue.directory, { recursive: true, force: true });
          await rm(stateDir, { recursive: true, force: true });
        }
      },
      60_000,
    );
  }
});

describe("startServer — the append-only watch in trading mode", () => {
  const INTERVAL_MS = 50;
  const UPDATE = "sales_append_only_update";

  /** A seeded trading venue of its own, so a tampered trigger reaches no other test. */
  async function startWatched(paymentsOff = false) {
    beforeServerStarts();
    const venue = await freshVenue();
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-boot-append-only-state-"));
    const cleanup = async () => {
      await rm(venue.directory, { recursive: true, force: true });
      await rm(stateDir, { recursive: true, force: true });
    };
    let server: StartedServer | undefined;
    let base = "";
    let stopped = false;
    try {
      await seedTradingVenue(venue.store.venue);
      if (paymentsOff) {
        await seedModuleSettings(venue.store.venue, { "fiscal-none": false, payments: false });
      }
      await venue.store.close();
      const port = await freePort();
      server = await startServer(
        {
          ...KEY_ENV,
          WAITRON_STATE_DIR: stateDir,
          WAITRON_VENUE_DIR: venue.directory,
          WAITRON_HTTP_PORT: String(port),
          WAITRON_MIGRATIONS_DIR: migrationsRoot,
          WAITRON_ENV: "preproduction",
        },
        {},
        { appendOnlyWatch: { intervalMs: INTERVAL_MS } },
      );
      await awaitListening(httpPort());
      base = `http://127.0.0.1:${httpPort()}`;
    } catch (error) {
      // A listener that never bound rejects its close; the original error is the one to report.
      await server?.close().catch(() => {});
      await venue.store.close();
      await cleanup();
      throw error;
    }
    return {
      server: {
        ...server,
        close: async () => {
          try {
            await server.close();
          } finally {
            stopped = true;
          }
        },
      },
      stateDir,
      cleanup,
      tamper: async (statements: readonly string[]) => {
        if (!stopped) {
          const response = await fetch(`${base}/__test/tamper`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(statements),
          });
          expect(response.status).toBe(204);
          return;
        }
        beforeServerStarts();
        const raw = new DatabaseSync(join(venue.directory, "venue.db"), { timeout: 5_000 });
        try {
          raw.exec(statements.join("\n"));
        } finally {
          raw.close();
        }
      },
    };
  }

  for (const [what, statements, refusedTriggers, paymentsOff] of [
    [
      "replaced",
      [
        `drop trigger ${UPDATE};`,
        `create trigger ${UPDATE} before update on sales begin select 1; end;`,
      ],
      { missing: [], altered: [UPDATE] },
      false,
    ],
    ["dropped", [`drop trigger ${UPDATE};`], { missing: [UPDATE], altered: [] }, false],
    [
      "dropped payment guard while Payments is Off",
      ["drop trigger payments_no_delete;"],
      { missing: ["payments_no_delete"], altered: [] },
      true,
    ],
  ] as const) {
    it(`keeps an untouched box trading, then stops it and records the refusal for the next start when a trigger is ${what}`, async () => {
      await withMockedKill(async (kills) => {
        const box = await startWatched(paymentsOff);
        try {
          await vi.waitFor(() =>
            expect(box.server.health.readJobs?.()["fiscal.tamper_watch"]).toMatchObject({
              lastOkAt: expect.any(String),
            }),
          );
          expect(kills).toEqual([]);

          await box.tamper(statements);
          await vi.waitFor(() => expect(kills).toEqual([{ pid: process.pid, signal: "SIGTERM" }]), {
            timeout: 5_000,
          });
          expect(await readRecoveryState(box.stateDir)).toMatchObject({
            refused: true,
            level: "recovery",
            lastErrorCode: "append_only.triggers_changed",
            refusedTriggers,
          });
          // The file the recovery page's report reads (`resolveLogDir`, beside the state folder).
          const logged = (await readFile(join(box.stateDir, "logs", "waitron.log"), "utf8"))
            .split("\n")
            .filter(Boolean)
            .map((line) => JSON.parse(line) as LogLine & Record<string, unknown>);
          expect(logged).toContainEqual(
            expect.objectContaining({ level: "error", event: "append_only.triggers_changed" }),
          );
        } finally {
          await box.server.close();
          await box.cleanup();
        }
      });
    }, 60_000);
  }

  it("stops watching once the server is closed", async () => {
    await withMockedKill(async (kills) => {
      const box = await startWatched();
      try {
        await box.server.close();
        // A watch left running reads the closed store, which throws, so it logs and never refuses.
        const lines = await withCapturedStdout(async (captured) => {
          await box.tamper([`drop trigger ${UPDATE};`]);
          await delay(INTERVAL_MS * 5);
          return captured;
        });
        expect(kills).toEqual([]);
        expect(lines.filter((line) => line.includes('"event":"append_only.'))).toEqual([]);
      } finally {
        await box.cleanup();
      }
    });
  }, 60_000);
});
