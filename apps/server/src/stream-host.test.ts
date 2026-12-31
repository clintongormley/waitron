import { liveCopy } from "./live-copy.js";
import { savedBackupConfirmation } from "./backup-confirmation.js";
import { StreamAccessRefused } from "./cloud-stream.js";
import { randomUUID } from "node:crypto";
import { installationFixture } from "../test/cloud-installation-fixture.js";
import { createCloudBootConnection } from "./cloud-boot-connection.js";
import { createTurns } from "./backup-turns.js";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { createServer as createHttpServer, request as httpRequest, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  loadKeyRing,
  putCredential,
  deleteCredential,
  sealNodeSigningKeyTx,
  writePairLinkTx,
  type KeyRing,
} from "@waitron/credentials";
import { NODE_MIGRATIONS } from "@waitron/node-db";
import { AppError } from "@waitron/shared";
import {
  CORE_MIGRATIONS,
  nodes,
  createVenueSettings,
  ensureStreamId,
  saveCloudVenueId,
  VENUE_SETTINGS,
  readSettings,
  readNodeMembership,
  withNodeTransaction,
  withTransaction,
  writeNodeMembership,
  type Database,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { buildNextMembershipDocument, generateNodeKeyPair, endorseKey } from "@waitron/membership";
import {
  generationPrefix,
  pointerKey,
  signPointer,
  readPointer,
  verifyPointer,
  type SpawnFn,
  type StreamStatus,
} from "@waitron/stream";
import * as stream from "@waitron/stream";
import { ManualClock } from "@waitron/stream/testing/manual-clock.js";
import { FakeLitestream, FakeChild } from "@waitron/stream/testing/fake-litestream.js";
import { SwitchableStore } from "@waitron/stream/testing/switchable-store.js";
import {
  deleteStreamSettings,
  readStreamSettings,
  readNewerBucketMain,
  readStartupBucket,
  STREAM_PURPOSE,
  StreamHost,
  streamService,
  writeStreamSettings,
  type StreamHostDeps,
} from "./stream-host.js";
import { readUpgradeTargets } from "./upgrade-backup.js";
import { readArchiveSettings, writeArchiveSettings } from "./archive-settings.js";
import { BACKUP_SETTINGS } from "./backup-settings-document.js";
import { LiveEvents } from "./live-api.js";
import {
  STREAM_DIR,
  STREAM_SENT_POINTERS_FILE,
  TLS_CLIENT_CERT_FILE,
  TLS_CLIENT_KEY_FILE,
  TLS_DIR,
} from "@waitron/store";
import { caCertPath } from "./box-secrets.js";
import {
  issueClientCert,
  mintSelfSignedServerCert,
  reissueServerLeaf,
  type SelfSignedMaterial,
} from "./self-signed-cert.js";
import * as sparePipe from "./spare-pipe.js";
import { startStoreListener, type StoreListener } from "./spare-pipe.js";
import { omitStoredStreamField } from "./testing/old-stream-credential.js";
import { pauseListingPrefix } from "./testing/stream-pause-scenario.js";
import { backupAlertSource } from "./alert-sources.js";
import { deriveStreamKey } from "./stream-key.js";

const RING: KeyRing = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 0xd).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});
const NODE_ID = "node-a";
const AT = new Date("2026-09-15T11:00:00.000Z");
const RECOVERY_KEY = {
  key: "backup-key-for-test-0123456789",
  numbered: { keyNumber: 2, masterKeyId: "0123456789abcdef" },
};
const SETTINGS = {
  endpoint: undefined,
  region: "eu-south-2",
  bucket: "venue-copies",
  prefix: "",
  accessKeyId: "AKIAEXAMPLE",
  secretAccessKey: "secret-example",
};

function confirmOpening(spawn: SpawnFn): SpawnFn {
  let opened = false;
  return (bin, args, env, options) => {
    if (opened || args[0] !== "sync") return spawn(bin, args, env, options);
    opened = true;
    const reply = { db_path: args.at(-1), txid: 1, replica_txid: 1 };
    const child = new FakeChild(args, env, JSON.stringify(reply), []);
    child.exit(0);
    return child;
  };
}

const generationOf = (view: ReturnType<StreamHost["status"]>): string =>
  (view as StreamStatus).generation ?? "";

describe("the live copy's wiring", () => {
  const suite = useVenueDb({
    migrations: [CORE_MIGRATIONS, NODE_MIGRATIONS],
    timeoutMs: 60_000,
  });
  let db: Database;
  let stateDir: string | undefined;
  const keys = generateNodeKeyPair();
  let logs: string[] = [];

  const runtime = (overrides: Partial<StreamHostDeps> = {}) =>
    new StreamHost({
      db,
      node: suite.node,
      ring: RING,
      nodeId: NODE_ID,
      venueDir: stateDir!,
      stateDir: stateDir!,
      litestreamBin: "litestream",
      log: (_level, event) => logs.push(event),
      now: () => new Date(),
      isPrimary: () => true,
      readRecoveryKey: async () => RECOVERY_KEY,
      refreshSealedState: async () => "sealed",
      ...overrides,
    });

  beforeAll(async () => {
    db = suite.db;
    stateDir = await mkdtemp(join(tmpdir(), "waitron-stream-host-"));
  });

  // useVenueDb empties the migrated tables after each case, so their rows are written per case.
  beforeEach(async () => {
    await withTransaction(db, (tx) =>
      createVenueSettings(
        tx,
        {
          ...VENUE_SETTINGS.defaults(),
          name: "Stream venue",
          streamId: "c0000000-0000-4000-8000-000000000002",
        },
        null,
      ),
    );
    await withNodeTransaction(suite.node, (tx) =>
      sealNodeSigningKeyTx(tx, RING, NODE_ID, keys.privateKey),
    );
  });

  afterAll(async () => {
    if (stateDir !== undefined) await rm(stateDir, { recursive: true, force: true });
  });

  it("keeps the upgrade confirmation when a regular check reports an earlier copy", async () => {
    const dir = await mkdtemp(join(stateDir!, "upgrade-"));
    await mkdir(join(dir, STREAM_DIR));
    const copy = liveCopy(dir, NODE_ID, "venue");
    const upgrade = "2026-01-02T10:00:00.000Z";
    const earlier = "2026-01-02T09:59:00.000Z";
    await copy.save(upgrade);
    await copy.save(earlier);
    expect(await copy.read()).toBe(upgrade);

    await copy.save("2099-01-02T10:00:00.000Z");
    await copy.save(earlier);
    expect(await copy.read()).toBe(earlier);

    const other = liveCopy(dir, NODE_ID, "other");
    await other.save("2026-01-02T09:58:00.000Z");
    expect(await other.read()).toBe("2026-01-02T09:58:00.000Z");
  });

  describe("evidence from the backup pointer", () => {
    const spareKeys = generateNodeKeyPair();
    const store = () => new SwitchableStore(() => AT);
    const deps = (bucket: SwitchableStore) => ({
      db,
      node: suite.node,
      ring: RING,
      nodeId: NODE_ID,
      store: bucket,
    });
    async function configure(
      options: {
        term?: number;
        solo?: boolean;
        ownStanding?: "serving-primary" | "sell-only";
        standing?: "serving-secondary" | "evicted";
        endorsement?: "missing" | "forged";
      } = {},
    ) {
      await db
        .insert(nodes)
        .values({ id: NODE_ID, name: "Main", publicKey: keys.publicKey })
        .onConflictDoNothing();
      await withTransaction(db, (tx) => writeStreamSettings(tx, RING, SETTINGS, null));
      const endorsement = endorseKey(
        "node-b",
        spareKeys.publicKey,
        NODE_ID,
        options.endorsement === "forged" ? spareKeys.privateKey : keys.privateKey,
      );
      await writeNodeMembership(
        db,
        buildNextMembershipDocument({
          heldDocument: null,
          minTerm: options.term ?? 1,
          nodes: [
            {
              nodeId: NODE_ID,
              contactUrl: "https://old.example",
              standing: options.ownStanding ?? "serving-primary",
            },
            ...(options.solo
              ? []
              : [
                  {
                    nodeId: "node-b",
                    contactUrl: "https://new.example",
                    standing: options.standing ?? "serving-secondary",
                  },
                ]),
          ],
          signerNodeId: NODE_ID,
          signerPrivateKey: keys.privateKey,
          endorsements: options.endorsement === "missing" ? [] : [endorsement],
        }),
      );
    }
    async function publish(
      bucket: SwitchableStore,
      term = 2,
      nodeId = "node-b",
      privateKey = spareKeys.privateKey,
    ) {
      const pointer = signPointer(
        {
          streamId: "c0000000-0000-4000-8000-000000000002",
          nodeId,
          term,
          generation: `gen-${term}-${nodeId}-20260915T110000Z`,
          writtenAt: AT.toISOString(),
        },
        privateKey,
      );
      await bucket.put(pointerKey(), new TextEncoder().encode(JSON.stringify(pointer)));
    }
    it("recognises only another enrolled box's newer signed pointer", async () => {
      await configure();
      const bucket = store();
      await publish(bucket);
      expect(await readNewerBucketMain(deps(bucket))).toEqual({
        successorNodeId: "node-b",
        membershipTerm: 2,
        contactUrl: "https://new.example",
      });
      await configure({ endorsement: "forged" });
      expect(await readNewerBucketMain(deps(bucket))).toBeNull();
    });
    it("checks the replacement's backup even behind the local list only at emergency takeover", async () => {
      await configure({ term: 4 });
      const bucket = store();
      const retake = { ...deps(bucket), emergencySuccessorId: "node-b" };
      await publish(bucket, 2);
      expect(await readNewerBucketMain(deps(bucket))).toBeNull();
      expect(await readNewerBucketMain(retake)).toMatchObject({
        successorNodeId: "node-b",
        membershipTerm: 2,
      });
      await publish(bucket, 4);
      expect(await readNewerBucketMain(retake)).toMatchObject({ membershipTerm: 4 });
      await publish(bucket, 2, "node-b", keys.privateKey);
      expect(await readNewerBucketMain(retake)).toBeNull();
    });
    it("distinguishes an unconfigured bucket from a reachable one with no pointer", async () => {
      const bucket = store();
      await configure({ solo: true });
      const read = () => readStartupBucket(deps(bucket), new AbortController().signal);
      expect(await read()).toBe("clear");
      bucket.down = true;
      expect(await read()).toBe("silent");
      await withTransaction(db, (tx) => tx.run(sql`delete from venue_credentials`));
      expect(await read()).toBe("silent");
      await withTransaction(db, (tx) => deleteStreamSettings(tx, null));
      expect(await read()).toBe("unconfigured");
    });
    it("only treats its own signed pointer as an answer at startup", async () => {
      const bucket = store();
      await configure({ solo: true, term: 2 });
      const read = () => readStartupBucket(deps(bucket), new AbortController().signal);
      await publish(bucket, 1);
      expect(await read()).toBe("silent");
      await publish(bucket, 3, NODE_ID, spareKeys.privateKey);
      expect(await read()).toBe("silent");
      await publish(bucket, 2, NODE_ID, keys.privateKey);
      expect(await read()).toBe("clear");
      await publish(bucket, 3, NODE_ID, keys.privateKey);
      expect(await read()).toEqual({
        streamId: "c0000000-0000-4000-8000-000000000002",
        term: 3,
        nodeId: NODE_ID,
      });
      await configure({ term: 2 });
      expect(await readStartupBucket(deps(bucket), new AbortController().signal)).toBe("silent");
    });
    it("checks the chart after the bucket answers during startup", async () => {
      const bucket = store();
      await configure({ solo: true, term: 2 });
      await publish(bucket, 3, NODE_ID, keys.privateKey);
      const get = bucket.get.bind(bucket);
      vi.spyOn(bucket, "get").mockImplementationOnce(async (...args) => {
        const pointer = await get(...args);
        await configure({ term: 3 });
        return pointer;
      });
      expect(await readStartupBucket(deps(bucket), new AbortController().signal)).toBe("clear");
    });
    it.each(["equal term", "wrong key", "joined peer", "an old primary"])(
      "ignores a replacement pointer with %s",
      async (caseName) => {
        await configure({
          solo: caseName !== "joined peer",
          ownStanding: caseName === "an old primary" ? "sell-only" : undefined,
        });
        const bucket = store();
        await publish(
          bucket,
          caseName === "equal term" ? 1 : 2,
          NODE_ID,
          caseName === "wrong key" ? spareKeys.privateKey : keys.privateKey,
        );
        const reads = vi.spyOn(bucket, "get");
        const stop = vi.fn(async () => {});
        const rt = runtime({ store: bucket, mainCheckIntervalMs: 5 });
        rt.observeReplacement(stop);
        try {
          await vi.waitFor(() => expect(reads.mock.calls.length).toBeGreaterThanOrEqual(2));
        } finally {
          await rt.stop();
        }
        expect(stop).not.toHaveBeenCalled();
      },
    );
    it.each([
      "equal",
      "older",
      "self",
      "unknown",
      "bad-signature",
      "evicted",
      "missing-endorsement",
      "missing-pointer",
      "malformed",
      "unavailable",
      "unconfigured",
    ])("does not stop on %s evidence", async (kind) => {
      await configure({
        standing: kind === "evicted" ? "evicted" : undefined,
        endorsement: kind === "missing-endorsement" ? "missing" : undefined,
      });
      const bucket = store();
      if (kind === "self") {
        const chart = (await readNodeMembership(db))!;
        await writeNodeMembership(db, {
          ...chart,
          endorsements: [
            ...chart.endorsements,
            endorseKey(NODE_ID, keys.publicKey, NODE_ID, keys.privateKey),
          ],
        });
      }
      if (kind !== "missing-pointer")
        await publish(
          bucket,
          kind === "equal" ? 1 : kind === "older" ? 0 : 2,
          kind === "self" ? NODE_ID : kind === "unknown" ? "stranger" : "node-b",
          kind === "bad-signature" || kind === "self" ? keys.privateKey : spareKeys.privateKey,
        );
      if (kind === "malformed") await bucket.put(pointerKey(), new TextEncoder().encode("{}"));
      if (kind === "unavailable") bucket.down = true;
      if (kind === "unconfigured")
        await withTransaction(db, (tx) => tx.run(sql`delete from venue_credentials`));
      expect(await readNewerBucketMain(deps(bucket))).toBeNull();
    });
    it("retries a failed stop instead of leaving the old main trading", async () => {
      await configure();
      const bucket = store();
      await publish(bucket);
      let attempts = 0;
      const rt = runtime({ store: bucket });
      try {
        rt.observeNewerMain(async () => {
          if (++attempts === 1) throw new Error("node read failed");
        }, 5);
        await vi.waitFor(() => expect(attempts).toBe(2));
      } finally {
        await rt.stop();
      }
    });
    it("reuses its bucket client until saved settings change", async () => {
      await configure();
      const bucket = store();
      const opened = vi.spyOn(stream, "createS3ObjectStore").mockReturnValue(bucket);
      const reads = vi.spyOn(bucket, "get");
      const rt = runtime();
      try {
        rt.observeNewerMain(async () => {}, 5);
        await vi.waitFor(() => expect(reads.mock.calls.length).toBeGreaterThanOrEqual(3));
        expect(opened).toHaveBeenCalledTimes(1);
        await withTransaction(db, (tx) =>
          writeStreamSettings(
            tx,
            RING,
            { ...SETTINGS, secretAccessKey: "replacement-secret" },
            null,
          ),
        );
        await vi.waitFor(() => expect(opened).toHaveBeenCalledTimes(2));
        expect(opened.mock.calls[1]![0].secretAccessKey).toBe("replacement-secret");
      } finally {
        await rt.stop();
        opened.mockRestore();
      }
    });
    it("checks the current chart after a slow bucket answer", async () => {
      await configure();
      const bucket = store();
      await publish(bucket);
      const get = bucket.get.bind(bucket);
      let release!: () => void;
      const hold = new Promise<void>((resolve) => {
        release = resolve;
      });
      const entered = vi.fn();
      vi.spyOn(bucket, "get").mockImplementation(async (...args) => {
        entered();
        await hold;
        return get(...args);
      });
      const reading = readNewerBucketMain(deps(bucket));
      await vi.waitFor(() => expect(entered).toHaveBeenCalledOnce());
      await configure({ term: 3 });
      release();
      expect(await reading).toBeNull();
    });
    it("aborts and settles an observer waiting on a silent bucket during shutdown", async () => {
      await configure();
      const bucket = store();
      bucket.hang = true;
      const reading = vi.spyOn(bucket, "get");
      const stopped = vi.fn(async () => {});
      const rt = runtime({ store: bucket });
      rt.observeNewerMain(stopped, 5);
      await vi.waitFor(() => expect(reading).toHaveBeenCalledOnce());
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const prompt = await Promise.race([
          rt.stop().then(() => true),
          new Promise<boolean>((done) => {
            timer = setTimeout(() => done(false), 5_000);
          }),
        ]);
        expect(prompt).toBe(true);
        expect(stopped).not.toHaveBeenCalled();
      } finally {
        clearTimeout(timer);
        await rt.stop();
      }
    });
    it("stops the child before a held observer finishes and shares the final stop", async () => {
      await configure();
      const bucket = store();
      const binary = new FakeLitestream();
      const rt = runtime({ store: bucket, spawn: binary.spawn });
      await rt.start();
      await vi.waitFor(() => expect(binary.running()).toBeDefined());
      const child = binary.running()!;
      let release!: () => void;
      const held = new Promise<void>((done) => {
        release = done;
      });
      let entered!: () => void;
      const reading = new Promise<void>((done) => {
        entered = done;
      });
      const get = bucket.get.bind(bucket);
      vi.spyOn(bucket, "get").mockImplementation(async (...args) => {
        entered();
        await held;
        return get(...args);
      });
      rt.observeNewerMain(async () => {});
      let stopping: Promise<void> | undefined;
      try {
        await reading;
        stopping = rt.stop();
        await vi.waitFor(() => expect(child.killed).toBe(true));
        expect(rt.stop()).toBe(stopping);
        release();
        await stopping;
        await rt.reload();
        expect(binary.replicas()).toHaveLength(1);
      } finally {
        release();
        await stopping;
        await rt.stop();
      }
    });
    it("settles an in-flight read before shutdown and ignores its late evidence", async () => {
      await configure();
      const bucket = store();
      await publish(bucket);
      const get = bucket.get.bind(bucket);
      let release!: () => void;
      let entered!: () => void;
      const held = new Promise<void>((done) => {
        release = done;
      });
      const reading = new Promise<void>((done) => {
        entered = done;
      });
      vi.spyOn(bucket, "get").mockImplementation(async (key) => {
        entered();
        await held;
        return get(key);
      });
      const stop = vi.fn(async () => {});
      const rt = runtime({ store: bucket });
      let settled = false;
      try {
        rt.observeNewerMain(stop, 5);
        await reading;
        const closing = rt.stop().then(() => {
          settled = true;
        });
        await new Promise<void>((done) => setImmediate(done));
        expect(settled).toBe(false);
        release();
        await closing;
        expect(stop).not.toHaveBeenCalled();
      } finally {
        release();
        await rt.stop();
      }
    });
    it("observes later evidence even while copying is off, and stops observing on shutdown", async () => {
      await configure();
      const bucket = store();
      const stopped = vi.fn(async () => {});
      const rt = runtime({ store: bucket, isPrimary: () => false });
      await rt.start();
      const duplicate = vi.fn(async () => {});
      rt.observeNewerMain(stopped, 5);
      rt.observeNewerMain(duplicate, 5);
      await publish(bucket);
      await vi.waitFor(() =>
        expect(stopped).toHaveBeenCalledWith({
          successorNodeId: "node-b",
          membershipTerm: 2,
          contactUrl: "https://new.example",
        }),
      );
      await rt.stop();
      expect(stopped).toHaveBeenCalledTimes(1);
      expect(duplicate).not.toHaveBeenCalled();
      expect(rt.status()).toEqual({ state: "off" });
    });
  });

  it("reads no settings, and starts nothing, when no bucket is stored", async () => {
    logs = [];
    expect(await readStreamSettings(db, RING)).toBeNull();
    const litestream = new FakeLitestream();
    const rt = runtime({ spawn: litestream.spawn });
    await rt.start();
    expect(rt.status()).toEqual({ state: "off" });
    expect(litestream.children).toHaveLength(0);
    expect(logs).toContain("stream.not_configured");
  });

  it("refuses bucket keys saved without their stream settings", async () => {
    await withTransaction(db, (tx) =>
      putCredential(tx, RING, {
        purpose: STREAM_PURPOSE,
        personId: null,
        value: { accessKeyId: "AKIAEXAMPLE", secretAccessKey: "secret-example" },
      }),
    );
    await expect(readStreamSettings(db, RING)).rejects.toMatchObject({
      code: "credentials.unusable",
      params: { purpose: "backup.stream", field: "stream" },
    });
  });

  // With nothing set up there is no copy to hold, so the log and the status say "not set up".
  it("reads plain off, not held, when no bucket is stored and a restore's first start is unfinished", async () => {
    logs = [];
    const rt = runtime({ spawn: new FakeLitestream().spawn, mayStream: () => false });
    await rt.start();
    expect(rt.status()).toEqual({ state: "off" });
    expect(logs).toContain("stream.not_configured");
    expect(logs).not.toContain("stream.first_start_pending");
  });

  it("stores an absent endpoint as null and an empty prefix as itself", async () => {
    const settings = {
      streamId: "c0000000-0000-4000-8000-000000000002",
      bucket: {
        region: "eu-south-2",
        bucket: "b",
        prefix: "",
        accessKeyId: "A",
        secretAccessKey: "S",
      },
    };
    await withTransaction(db, (tx) => writeStreamSettings(tx, RING, settings.bucket, null));
    expect((await readSettings(db, BACKUP_SETTINGS)).doc.stream).toEqual({
      endpoint: null,
      region: "eu-south-2",
      bucket: "b",
      prefix: "",
    });
    await withTransaction(db, (tx) =>
      writeStreamSettings(
        tx,
        RING,
        { ...settings.bucket, endpoint: "https://e", prefix: "p/" },
        null,
      ),
    );
    expect((await readSettings(db, BACKUP_SETTINGS)).doc.stream).toMatchObject({
      endpoint: "https://e",
      prefix: "p/",
    });
  });

  it("refuses a prefix of a single hyphen, naming the field", async () => {
    await expect(
      withTransaction(db, (tx) =>
        writeStreamSettings(
          tx,
          RING,
          {
            region: "eu-south-2",
            bucket: "b",
            prefix: "-",
            accessKeyId: "A",
            secretAccessKey: "S",
          },
          null,
        ),
      ),
    ).rejects.toMatchObject({ code: "backup.request_invalid", params: { field: "prefix" } });
  });

  it("describes an unconfigured stream service without claiming it is running", async () => {
    const rt = runtime();
    const service = streamService(rt, () => true);
    try {
      await service.start();
      expect(service.describe()).toEqual({ running: false, reason: "not_configured" });
      expect(service.applies()).toBe(true);
    } finally {
      await service.stop();
    }
  });

  describe("with a bucket stored", () => {
    beforeEach(async () => {
      await withTransaction(db, (tx) => writeStreamSettings(tx, RING, SETTINGS, null));
    });

    it("reads the stored settings with absent endpoint and empty prefix", async () => {
      expect(await readStreamSettings(db, RING)).toEqual({
        streamId: "c0000000-0000-4000-8000-000000000002",
        bucket: {
          endpoint: undefined,
          region: "eu-south-2",
          bucket: "venue-copies",
          prefix: "",
          accessKeyId: "AKIAEXAMPLE",
          secretAccessKey: "secret-example",
        },
      });
    });

    it("reads a stored endpoint and prefix back as themselves", async () => {
      await withTransaction(db, (tx) =>
        writeStreamSettings(
          tx,
          RING,
          { ...SETTINGS, endpoint: "https://s3.example", prefix: "copies/" },
          null,
        ),
      );
      expect((await readStreamSettings(db, RING))?.bucket).toMatchObject({
        endpoint: "https://s3.example",
        prefix: "copies/",
      });
    });

    it.each(["endpoint", "region", "bucket", "prefix", "accessKeyId", "secretAccessKey"])(
      "refuses stored bucket settings missing %s",
      async (field) => {
        await omitStoredStreamField(db, RING, field);
        await expect(readStreamSettings(db, RING)).rejects.toMatchObject({
          code: "credentials.unusable",
          params: { purpose: "backup.stream", field },
        });
      },
    );

    it("starts nothing on a node that is not the primary", async () => {
      logs = [];
      const litestream = new FakeLitestream();
      const rt = runtime({ spawn: litestream.spawn, isPrimary: () => false });
      await rt.start();
      expect(rt.status()).toEqual({ state: "off" });
      expect(litestream.children).toHaveLength(0);
      expect(logs).toContain("stream.not_primary");
    });

    // The generation name and the pointer carry the membership term, so without a document there is
    // no term to stream under.
    // Off, but not "not set up": the settings are stored, so the reason reaches the alerts.
    it("starts nothing, and says so, before this node holds a membership document", async () => {
      logs = [];
      const litestream = new FakeLitestream();
      let resealed = false;
      const rt = runtime({
        spawn: litestream.spawn,
        store: new SwitchableStore(() => new Date()),
        now: () => AT,
        refreshSealedState: async () => {
          resealed = true;
          return "sealed";
        },
      });
      await rt.start();
      expect(rt.status()).toEqual({
        state: "off",
        reason: "no_membership",
        stateSince: AT.toISOString(),
      });
      expect(litestream.children).toHaveLength(0);
      expect(logs).toContain("stream.no_membership");
      expect(resealed).toBe(false);
    });

    // Nothing external may block the box: a vault this box cannot open is logged and reads off.
    it("never throws: settings it cannot read are logged, and the copy reads off", async () => {
      logs = [];
      const otherRing = loadKeyRing({
        WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 0xe).toString("base64"),
        WAITRON_CREDENTIALS_KEY_VERSION: "1",
      });
      const rt = runtime({ ring: otherRing, spawn: new FakeLitestream().spawn, now: () => AT });
      await expect(rt.start()).resolves.toBeUndefined();
      expect(rt.status()).toEqual({
        state: "off",
        reason: "start_failed",
        stateSince: AT.toISOString(),
      });
      expect(logs).toContain("stream.start_failed");
    });

    it("forgets why it could not start once a later start has nothing to start", async () => {
      let primary = true;
      const otherRing = loadKeyRing({
        WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 0xe).toString("base64"),
        WAITRON_CREDENTIALS_KEY_VERSION: "1",
      });
      const rt = runtime({
        ring: otherRing,
        spawn: new FakeLitestream().spawn,
        isPrimary: () => primary,
      });
      await rt.start();
      expect(rt.status()).toMatchObject({ state: "off", reason: "start_failed" });
      primary = false;
      await rt.reload();
      expect(rt.status()).toEqual({ state: "off" });
    });

    describe("and a membership document", () => {
      beforeEach(async () => {
        await writeNodeMembership(
          db,
          buildNextMembershipDocument({
            heldDocument: null,
            nodes: [{ nodeId: NODE_ID, contactUrl: "https://a", standing: "serving-primary" }],
            signerNodeId: NODE_ID,
            signerPrivateKey: keys.privateKey,
          }),
        );
      });

      async function enableCloud() {
        await withTransaction(db, (tx) =>
          writeArchiveSettings(
            tx,
            RING,
            {
              enabled: true,
              cloud: true,
              destinations: [],
              schedule: { kind: "wall-clock", days: "daily", at: "auto" },
              retention: { count: 7, days: 30 },
              destinationTimeoutMs: 900_000,
            },
            null,
          ),
        );
      }

      async function cloudOnly() {
        await enableCloud();
        await withTransaction(db, (tx) => deleteStreamSettings(tx, null));
      }

      it("uses the new registration after reconnecting through the boot connection", async () => {
        await cloudOnly();
        const grants: string[] = [];
        let deny = true;
        const f = await installationFixture(async (_v, saved, _req, res) => {
          if (deny) {
            res.writeHead(403).end(JSON.stringify({ error: "permission_denied" }));
            return;
          }
          const { registration } = saved.view as {
            registration: { installationId: string; venueId: string };
          };
          grants.push(registration.installationId);
          res.end(
            JSON.stringify({
              ...registration,
              sourceNodeId: NODE_ID,
              streamId: f.venueId,
              configurationRevision: 0,
              bucket: {
                ...SETTINGS,
                endpoint: "https://storage.test",
                prefix: "streams/" + f.venueId + "/",
                sessionToken: "token",
                expiresAt: new Date(Date.now() + 900000).toISOString(),
              },
            }),
          );
        });
        const peer = { db, node: suite.node, nodeId: NODE_ID, log: vi.fn(), ring: RING };
        const turns = createTurns();
        const client = createCloudBootConnection(
          {
            stateDir: f.stateDir,
            environment: "preproduction",
            managementOrigin: "https://venue.test",
            tunnelControlDir: f.stateDir,
          },
          f.options.origin,
          f.options,
          undefined,
          undefined,
          peer,
          peer,
          () => true,
          { turns, reload: async () => {}, reconnectStream: () => rt.reconnectCloud() },
        )!;
        const binary = new FakeLitestream();
        const rt: StreamHost = runtime({
          configureCloud: client.configureStream,
          spawn: binary.spawn,
          store: new SwitchableStore(() => new Date()),
        });
        try {
          await rt.start();
          await vi.waitFor(() =>
            expect(rt.status()).toMatchObject({ bucketProblem: { reason: "access_denied" } }),
          );
          expect(rt.status().toCloud).toBe(true);
          expect(streamService(rt, () => true).describe()).toMatchObject({
            running: false,
            reason: "access_denied",
          });
          deny = false;
          await rt.reload();
          await vi.waitFor(() => expect(binary.running()).toBeDefined(), { timeout: 10000 });
          const old = binary.running();
          f.revoke();
          await client.refresh();
          f.acceptAgain();
          const request = await client.start(false, async () => {});
          f.approve();
          await client.check();
          const { venueId, organisationId, legalBusinessId } = f;
          const installationId = randomUUID();
          f.patchReply({
            registration: { venueId, installationId, organisationId, legalBusinessId },
          });
          await client.complete(
            { requestId: request.requestId!, organisationId, legalBusinessId },
            async () => {},
          );
          await turns(async () => {});
          await vi.waitFor(() => expect(grants).toEqual([f.installationId, installationId]), {
            timeout: 5000,
          });
          await vi.waitFor(() => expect(binary.running()).toBeDefined(), { timeout: 10000 });
          expect(binary.running()).not.toBe(old);
        } finally {
          await rt.stop();
          await f.close();
        }
      });

      it("shows only this venue's confirmed Cloud time after a clean stop and offline start", async () => {
        await cloudOnly();
        const streamId = "c0000000-0000-4000-8000-000000000003";
        await withTransaction(db, (tx) => saveCloudVenueId(tx, streamId));
        const store = new SwitchableStore(() => new Date());
        const rt = runtime({
          spawn: confirmOpening(new FakeLitestream().spawn),
          store,
          configureCloud: async () => ({ streamId, bucket: SETTINGS }),
        });
        let copiedAt: string | null;
        try {
          await rt.start();
          await vi.waitFor(() => expect(generationOf(rt.status())).not.toBe(""));
          store.upload(generationOf(rt.status()) + "/0000/0000000000000001-0000000000000001.ltx");
          await vi.waitFor(
            () => expect(rt.status()).toMatchObject({ lastConfirmedUploadAt: expect.any(String) }),
            { timeout: 10000 },
          );
          copiedAt = (rt.status() as StreamStatus).lastConfirmedUploadAt;
          await vi.waitFor(async () =>
            expect(
              JSON.parse(await readFile(join(stateDir!, STREAM_DIR, "cloud-upload.json"), "utf8")),
            ).toEqual({ place: [NODE_ID, streamId, "cloud"], at: copiedAt }),
          );
          expect(await savedBackupConfirmation(stateDir!)).toBeNull();
        } finally {
          await rt.stop();
        }

        async function offline(error = new Error("offline"), reason = "start_failed") {
          const host = runtime({ configureCloud: vi.fn().mockRejectedValue(error) });
          try {
            await host.start();
            expect(host.status()).toMatchObject({ toCloud: true, reason });
            expect(host.keepVenueLog()).toBe(false);
            return host.status();
          } finally {
            await host.stop();
          }
        }
        const refused = await offline(new StreamAccessRefused(), "access_denied");
        expect(refused).toMatchObject({ lastConfirmedUploadAt: copiedAt });
        expect(await offline()).toMatchObject({ lastConfirmedUploadAt: copiedAt });
        await withTransaction(db, (tx) =>
          saveCloudVenueId(tx, "c0000000-0000-4000-8000-000000000004"),
        );
        expect(await offline()).not.toHaveProperty("lastConfirmedUploadAt");
      });

      it("reads the saved upgrade targets and refuses a stale archive configuration", async () => {
        const rt = runtime({});
        const signal = new AbortController().signal;
        const read = (revision: string | null) =>
          readUpgradeTargets(db, RING, rt, revision, async () => true);
        try {
          const bucket = await read(null);
          expect(await bucket.live?.(signal)).toBe(false);
          expect(bucket.scheduled).toBeUndefined();
          await withTransaction(db, (tx) => deleteStreamSettings(tx, null));
          expect(await read(null)).toEqual({ live: undefined, scheduled: undefined });
          await enableCloud();
          await expect(read(null)).rejects.toThrow();
          const saved = await readArchiveSettings(db, RING);
          const cloud = await read(saved!.revision);
          expect(await cloud.live?.(signal)).toBe(false);
          expect(await cloud.scheduled?.(signal)).toBe(true);
        } finally {
          await rt.stop();
        }
      });

      it("confirms the Cloud copy for an upgrade only at the live position", async () => {
        await cloudOnly();
        const store = new SwitchableStore(() => new Date());
        const litestream = new FakeLitestream();
        const rt = runtime({
          store,
          configureCloud: async () => ({ streamId: "cloud-venue", bucket: SETTINGS }),
          spawn: (bin, args, env) => {
            if (args[0] !== "sync") return litestream.spawn(bin, args, env);
            const child = new FakeChild(
              args,
              env,
              JSON.stringify({
                db_path: args.at(-1),
                txid: 6,
                replica_txid: 6,
                duration_ms: 1,
              }),
              [],
            );
            setImmediate(() => child.exit(0));
            return child;
          },
        });
        const signal = new AbortController().signal;
        try {
          await rt.start();
          await vi.waitFor(() => expect(litestream.running()).toBeDefined(), { timeout: 10000 });
          expect(await rt.checkCloudUpload(signal)).toBe(false);
          store.upload(generationOf(rt.status()) + "/0000/0000000000000001-0000000000000001.ltx");
          await vi.waitFor(() => expect(rt.status().state).toBe("streaming"), { timeout: 10000 });
          const start = Date.now();
          expect(await rt.checkCloudUpload(signal)).toBe(true);
          expect(
            JSON.parse(await readFile(join(stateDir!, STREAM_DIR, "cloud-upload.json"), "utf8")),
          ).toEqual({
            place: [NODE_ID, "cloud-venue", "cloud"],
            at: await savedBackupConfirmation(stateDir!),
          });
          expect(Date.parse((await savedBackupConfirmation(stateDir!))!)).toBeGreaterThanOrEqual(
            start,
          );
        } finally {
          await rt.stop();
        }
      });

      it("tries again a minute after Cloud was offline at startup", async () => {
        await cloudOnly();
        let release!: () => void;
        const configureCloud = vi.fn(async () => {
          if (release)
            await new Promise<void>((done) => {
              release = done;
            });
          throw new Error("offline");
        });
        const rt = runtime({ configureCloud });
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        try {
          await rt.start();
          expect(rt.status()).toMatchObject({ reason: "start_failed" });
          expect(rt.status()).toMatchObject({ toCloud: true });
          const failure = rt.status();
          release = () => {};
          await vi.advanceTimersByTimeAsync(59999);
          expect(configureCloud).toHaveBeenCalledTimes(1);
          await vi.advanceTimersByTimeAsync(1);
          await vi.waitFor(() => expect(configureCloud).toHaveBeenCalledTimes(2));
          expect(rt.status()).toEqual(failure);
          release();
          await vi.advanceTimersByTimeAsync(0);
          expect(rt.status()).toEqual(failure);
          await rt.suspend();
          await vi.advanceTimersByTimeAsync(60000);
          expect(configureCloud).toHaveBeenCalledTimes(2);
        } finally {
          vi.useRealTimers();
          await rt.stop();
        }
      });

      it("keeps Cloud as the destination through a deferred start and restart", async () => {
        await cloudOnly();
        let ready = false;
        const configureCloud = vi.fn().mockRejectedValue(new Error("offline"));
        const rt = runtime({ mayStream: () => ready, configureCloud });
        try {
          await rt.start();
          expect(rt.status()).toMatchObject({ toCloud: true, reason: "first_start_pending" });
          ready = true;
          await rt.reload(async () => {
            expect(rt.status()).toMatchObject({ toCloud: true, state: "opening" });
          });
          expect(rt.status()).toMatchObject({ toCloud: true, reason: "start_failed" });
        } finally {
          await rt.stop();
        }
      });

      async function addSpare() {
        await writeNodeMembership(
          db,
          buildNextMembershipDocument({
            heldDocument: await readNodeMembership(db),
            nodes: [
              { nodeId: NODE_ID, contactUrl: "https://a", standing: "serving-primary" },
              { nodeId: "node-b", contactUrl: "https://b", standing: "serving-secondary" },
            ],
            signerNodeId: NODE_ID,
            signerPrivateKey: keys.privateKey,
          }),
        );
      }

      it("drops the Cloud destination when a spare joins before the retry", async () => {
        await cloudOnly();
        const configureCloud = vi.fn().mockRejectedValue(new Error("offline"));
        const rt = runtime({ configureCloud });
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        try {
          await rt.start();
          expect(rt.copyingToCloud()).toBe(true);
          await addSpare();
          await vi.advanceTimersByTimeAsync(60000);
          await vi.waitFor(() => expect(rt.status()).toEqual({ state: "off" }));
          expect(rt.copyingToCloud()).toBe(false);
        } finally {
          vi.useRealTimers();
          await rt.stop();
        }
      });

      it("does not ask Cloud for access when the chart includes a spare", async () => {
        await cloudOnly();
        await addSpare();
        const configureCloud = vi.fn();
        const rt = runtime({ configureCloud });
        try {
          await rt.start();
          expect(await rt.cloudAvailable()).toBe(false);
          expect(configureCloud).not.toHaveBeenCalled();
        } finally {
          await rt.stop();
        }
      });

      it.each(["suspend", "step down"])("ignores late Cloud access after %s", async (action) => {
        await cloudOnly();
        let release!: () => void;
        const gate = new Promise<void>((done) => {
          release = done;
        });
        let primary = true;
        const configureCloud = vi.fn(async () => {
          await gate;
          return { streamId: "cloud-venue", bucket: SETTINGS };
        });
        const rt = runtime({
          configureCloud,
          isPrimary: () => primary,
          store: new SwitchableStore(() => new Date()),
          spawn: new FakeLitestream().spawn,
        });
        try {
          await rt.start();
          expect(configureCloud).toHaveBeenCalledOnce();
          expect(rt.status()).toMatchObject({ state: "opening", toCloud: true });
          if (action === "suspend") await rt.suspend();
          else primary = false;
          release();
          await configureCloud.mock.results[0]!.value;
          expect(rt.status()).toEqual({ state: "off" });
        } finally {
          await rt.stop();
        }
      });

      it.each(["disabled", "refused", "superseded"])(
        "keeps personal storage running when Cloud is %s",
        async (why) => {
          if (why !== "disabled") await enableCloud();
          const litestream = new FakeLitestream();
          const configureCloud = vi.fn(async () => {
            if (why === "refused") throw new AppError("cloud.unavailable", {});
            await addSpare();
            return { streamId: "cloud-venue", bucket: SETTINGS };
          });
          const rt = runtime({
            spawn: litestream.spawn,
            store: new SwitchableStore(() => new Date()),
            configureCloud,
          });
          try {
            await rt.start();
            await vi.waitFor(() => expect(litestream.running()).toBeDefined(), { timeout: 10000 });
            const writer = litestream.running();
            await expect(
              rt.reload(() => withTransaction(db, (tx) => deleteStreamSettings(tx, null)), "cloud"),
            ).rejects.toMatchObject({ code: "cloud.unavailable" });
            expect(litestream.running()).toBe(writer);
            expect((await readStreamSettings(db, RING))?.bucket.bucket).toBe("venue-copies");
            expect(configureCloud).toHaveBeenCalledTimes(why === "disabled" ? 0 : 1);
          } finally {
            await rt.stop();
          }
        },
      );

      it("uses Cloud only after personal storage is removed and signs for the Cloud venue", async () => {
        await enableCloud();
        const store = new SwitchableStore(() => new Date());
        const litestream = new FakeLitestream();
        let now = Date.now();
        const streamId = "cloud-venue";
        const configureCloud = vi.fn(async () => ({
          streamId,
          bucket: { ...SETTINGS, bucket: "cloud-backups" },
        }));
        const rt = runtime({
          spawn: litestream.spawn,
          store,
          configureCloud,
          now: () => new Date(now),
        });
        try {
          await rt.start();
          await vi.waitFor(() => expect(litestream.running()).toBeDefined(), { timeout: 10000 });
          expect(await readFile(litestream.running()!.args[2]!, "utf8")).toContain(
            "s3://venue-copies/",
          );
          expect(rt.copyingToCloud()).toBe(false);
          const personal = litestream.running();
          await rt.reconnectCloud();
          expect(litestream.running()).toBe(personal);
          expect(await rt.cloudAvailable()).toBe(true);
          expect(configureCloud).not.toHaveBeenCalled();
          now += 2000;
          await rt.reload(
            () => withTransaction(db, (tx) => deleteStreamSettings(tx, null)),
            "cloud",
          );
          await vi.waitFor(() => expect(litestream.running()).toBeDefined(), { timeout: 10000 });
          expect(configureCloud).toHaveBeenCalledOnce();
          expect(configureCloud).toHaveBeenCalledWith({
            sourceNodeId: NODE_ID,
            pointerSignerPublicKey: keys.publicKey,
          });
          expect(await readFile(litestream.running()!.args[2]!, "utf8")).toContain(
            "s3://cloud-backups/",
          );
          store.upload(generationOf(rt.status()) + "/0000/0000000000000001-0000000000000001.ltx");
          await vi.waitFor(() => expect(rt.status().state).toBe("streaming"), { timeout: 10000 });
          expect(rt.keepVenueLog()).toBe(true);
          expect(rt.status()).toMatchObject({ toCloud: true });
          const signed = (await readPointer(store, streamId))!.pointer;
          expect(verifyPointer(signed, keys.publicKey)).toBe(true);
          expect(signed.body.streamId).toBe(streamId);
          const meta = join(stateDir!, ".venue.db-litestream", "ltx", "0");
          await mkdir(meta, { recursive: true });
          await writeFile(join(meta, "0000000000000001-0000000000000001.ltx"), "state");
          now += 2000;
          const previous = litestream.running();
          await rt.reconnectCloud();
          await vi.waitFor(() => expect(litestream.running()).toBeDefined(), { timeout: 10000 });
          expect(litestream.running()).not.toBe(previous);
          expect(configureCloud).toHaveBeenCalledTimes(2);
          expect(generationOf(rt.status())).toBe(signed.body.generation);
          expect(rt.status()).toMatchObject({ state: "streaming", lastConfirmedUploadAt: null });
          now += 2000;
          await rt.reload();
          await vi.waitFor(() => expect(litestream.running()).toBeDefined(), { timeout: 10000 });
          expect(generationOf(rt.status())).not.toBe(signed.body.generation);
        } finally {
          await rt.stop();
        }
      });

      // The real reseal answers no_key for an unnumbered key: such a key names no master key.
      it("tells the owner to change an unnumbered key before writing to their bucket", async () => {
        const litestream = new FakeLitestream();
        const store = new SwitchableStore(() => AT);
        let resealed = false;
        const rt = runtime({
          spawn: litestream.spawn,
          store,
          readRecoveryKey: async () => ({ key: "unnumbered-backup-key-for-test" }),
          refreshSealedState: async () => {
            resealed = true;
            return "no_key";
          },
        });
        try {
          await rt.start();
          expect(rt.status()).toMatchObject({ state: "off", reason: "numbered_key_required" });
          expect(litestream.children).toHaveLength(0);
          expect(store.events).toEqual([]);
          expect(resealed).toBe(false);
        } finally {
          await rt.stop();
        }
      });

      it("keeps the answer of a start that crossed a key change while it read the old key", async () => {
        let releaseKey!: () => void;
        const oldKey = new Promise<void>((resolve) => {
          releaseKey = resolve;
        });
        let keyRead!: () => void;
        const reading = new Promise<void>((resolve) => {
          keyRead = resolve;
        });
        let reads = 0;
        let sealed: "sealed" | "failed" = "sealed";
        const rt = runtime({
          spawn: new FakeLitestream().spawn,
          store: new SwitchableStore(() => AT),
          refreshSealedState: async () => sealed,
          readRecoveryKey: async () => {
            if (++reads > 1) return RECOVERY_KEY;
            keyRead();
            await oldKey;
            return { key: "unnumbered-backup-key-for-test" };
          },
        });
        const started = rt.start();
        try {
          await reading;
          await rt.reload(async () => {
            sealed = "failed";
          });
          expect(rt.status()).toMatchObject({ state: "off", reason: "reseal_required" });
          releaseKey();
          await started;
          expect(rt.status()).toMatchObject({ state: "off", reason: "reseal_required" });
        } finally {
          releaseKey();
          await started;
          await rt.stop();
        }
      });

      it("keeps the answer of a start that crossed a key change while it resealed", async () => {
        let releaseReseal!: () => void;
        const oldReseal = new Promise<void>((resolve) => {
          releaseReseal = resolve;
        });
        let resealing!: () => void;
        const reseal = new Promise<void>((resolve) => {
          resealing = resolve;
        });
        let key: { key: string; numbered?: typeof RECOVERY_KEY.numbered } = RECOVERY_KEY;
        let reseals = 0;
        const rt = runtime({
          spawn: new FakeLitestream().spawn,
          store: new SwitchableStore(() => AT),
          readRecoveryKey: async () => key,
          refreshSealedState: async () => {
            if (++reseals > 1) return "no_key";
            resealing();
            await oldReseal;
            return "failed";
          },
        });
        const started = rt.start();
        try {
          await reseal;
          await rt.reload(async () => {
            key = { key: "unnumbered-backup-key-for-test" };
          });
          expect(rt.status()).toMatchObject({ state: "off", reason: "numbered_key_required" });
          releaseReseal();
          await started;
          expect(rt.status()).toMatchObject({ state: "off", reason: "numbered_key_required" });
        } finally {
          releaseReseal();
          await started;
          await rt.stop();
        }
      });

      it("asks for a reseal, not a new key, when the reseal finds no key at all", async () => {
        const litestream = new FakeLitestream();
        const rt = runtime({
          spawn: litestream.spawn,
          store: new SwitchableStore(() => AT),
          readRecoveryKey: async () => undefined,
          refreshSealedState: async () => "no_key",
        });
        try {
          await rt.start();
          expect(rt.status()).toMatchObject({ state: "off", reason: "reseal_required" });
          expect(litestream.children).toHaveLength(0);
        } finally {
          await rt.stop();
        }
      });

      it("still reseals, and asks for a reseal, when the backup key cannot be read", async () => {
        const litestream = new FakeLitestream();
        const store = new SwitchableStore(() => AT);
        let resealed = false;
        const rt = runtime({
          spawn: litestream.spawn,
          store,
          readRecoveryKey: async () => {
            throw new AppError("backup.recovery_key_too_short", { min: 12 });
          },
          refreshSealedState: async () => {
            resealed = true;
            return "failed";
          },
        });
        try {
          await rt.start();
          expect(rt.status()).toMatchObject({ state: "off", reason: "reseal_required" });
          expect(resealed).toBe(true);
          expect(litestream.children).toHaveLength(0);
          expect(store.events).toEqual([]);
        } finally {
          await rt.stop();
        }
      });

      it("does not start a copy whose backup key cannot be read after a reseal that sealed", async () => {
        const litestream = new FakeLitestream();
        const rt = runtime({
          spawn: litestream.spawn,
          store: new SwitchableStore(() => AT),
          readRecoveryKey: async () => {
            throw new AppError("backup.recovery_key_too_short", { min: 12 });
          },
          refreshSealedState: async () => "sealed",
        });
        try {
          await rt.start();
          expect(rt.status()).toMatchObject({ state: "off", reason: "start_failed" });
          expect(litestream.children).toHaveLength(0);
        } finally {
          await rt.stop();
        }
      });

      it("publishes bucket copy state transitions to open dashboards", async () => {
        const bus = new LiveEvents();
        const states: string[] = [];
        const rt = runtime({
          bus,
          spawn: new FakeLitestream().spawn,
          store: new SwitchableStore(() => new Date()),
        });
        bus.subscribe((event) => {
          if (event.kind === "change") {
            expect(event.change).toEqual({ resources: [{ type: "backup_status" }] });
            states.push(rt.status().state);
          }
        });
        try {
          await rt.start();
          await vi.waitFor(() => expect(rt.status().state).toBe("opening"), { timeout: 10_000 });
          expect(states).toContain("opening");
        } finally {
          await rt.stop();
        }
        expect(states.at(-1)).toBe("off");
      });

      it.each(["failed", "no_key"] as const)(
        "starts no child until resealing succeeds: %s",
        async (outcome) => {
          let sealed: "sealed" | "failed" | "no_key" = outcome;
          const litestream = new FakeLitestream();
          const rt = runtime({
            spawn: litestream.spawn,
            store: new SwitchableStore(() => new Date()),
            refreshSealedState: async () => sealed,
          });
          try {
            await rt.start();
            expect(rt.status()).toMatchObject({ state: "off", reason: "reseal_required" });
            expect(litestream.children).toHaveLength(0);
            sealed = "sealed";
            await rt.start();
            await vi.waitFor(() => expect(litestream.running()).toBeDefined());
            expect(litestream.running()!.env.WAITRON_STREAM_ENCRYPTION_KEY).toBe(
              "55OllgSkca2LtVvPZy6+4Lliqv3aCEHx9RWNW9CX89k=",
            );
            expect(Object.values(litestream.running()!.env)).not.toContain(
              "backup-key-for-test-0123456789",
            );
          } finally {
            await rt.stop();
          }
        },
      );

      it.each([false, true])(
        "discards a pending start crossing a key change, including a failed reseal: %s",
        async (fails) => {
          const litestream = new FakeLitestream();
          let rawKey = "backup-key-for-test-0123456789";
          let failReseal = false;
          let readCount = 0;
          let keyRead!: () => void;
          const reading = new Promise<void>((resolve) => {
            keyRead = resolve;
          });
          let releaseKey!: (key: string) => void;
          const oldKey = new Promise<string>((resolve) => {
            releaseKey = resolve;
          });
          let writing!: () => void;
          const writeStarted = new Promise<void>((resolve) => {
            writing = resolve;
          });
          let releaseWrite!: () => void;
          const writeHeld = new Promise<void>((resolve) => {
            releaseWrite = resolve;
          });
          const rt = runtime({
            spawn: litestream.spawn,
            store: new SwitchableStore(() => new Date()),
            refreshSealedState: async () => (failReseal ? "failed" : "sealed"),
            readRecoveryKey: async () => {
              if (++readCount === 1) {
                keyRead();
                return { ...RECOVERY_KEY, key: await oldKey };
              }
              return { ...RECOVERY_KEY, key: rawKey };
            },
          });
          const started = rt.start();
          let reloading: Promise<void> | undefined;
          try {
            await reading;
            reloading = rt.reload(async () => {
              rawKey = "replacement-backup-key-0123456789";
              failReseal = fails;
              writing();
              await writeHeld;
            });
            await writeStarted;
            if (!fails) {
              releaseKey("backup-key-for-test-0123456789");
              await started;
              expect(litestream.children).toHaveLength(0);
            }
            releaseWrite();
            await reloading;
            if (fails) {
              releaseKey("backup-key-for-test-0123456789");
              await started;
              expect(rt.status()).toMatchObject({ state: "off", reason: "reseal_required" });
              expect(litestream.children).toHaveLength(0);
              failReseal = false;
              await rt.start();
            }
            await vi.waitFor(() => expect(litestream.running()).toBeDefined(), { timeout: 10_000 });
            expect(litestream.running()!.env.WAITRON_STREAM_ENCRYPTION_KEY).not.toBe(
              "55OllgSkca2LtVvPZy6+4Lliqv3aCEHx9RWNW9CX89k=",
            );
          } finally {
            releaseKey("backup-key-for-test-0123456789");
            releaseWrite();
            await started;
            await reloading;
            await rt.stop();
          }
        },
      );

      it("stops the old child before the key write and restarts on the old key when that write fails", async () => {
        const litestream = new FakeLitestream();
        const rt = runtime({
          spawn: litestream.spawn,
          store: new SwitchableStore(() => new Date()),
        });
        try {
          await rt.start();
          await vi.waitFor(() => expect(litestream.running()).toBeDefined());
          const old = litestream.running()!;
          let stoppedAtWrite = false;
          let childrenAtWrite = 0;
          const failure = new Error("key file refused");
          await expect(
            rt.reload(async () => {
              stoppedAtWrite = old.done;
              await rt.start();
              childrenAtWrite = litestream.children.length;
              throw failure;
            }),
          ).rejects.toBe(failure);
          expect(stoppedAtWrite).toBe(true);
          expect(childrenAtWrite).toBe(2);
          await vi.waitFor(() => expect(litestream.replicas()).toHaveLength(2), {
            timeout: 10_000,
          });
          expect(litestream.running()!.env.WAITRON_STREAM_ENCRYPTION_KEY).toBe(
            old.env.WAITRON_STREAM_ENCRYPTION_KEY,
          );
        } finally {
          await rt.stop();
        }
      });

      it("reloads by stopping the running Litestream before starting the next, so two never stream at once", async () => {
        const events: string[] = [];
        const store = new SwitchableStore(() => new Date(), events);
        const litestream = new FakeLitestream(events);
        const rt = runtime({ spawn: litestream.spawn, store });
        try {
          await rt.start();
          await vi.waitFor(() => expect(litestream.running()).toBeDefined(), { timeout: 10_000 });
          await rt.reload();
          await vi.waitFor(() => expect(litestream.replicas()).toHaveLength(2), {
            timeout: 10_000,
          });
          const replicas = events.filter(
            (event) => event === "spawn replicate" || event === "kill replicate",
          );
          expect(replicas).toEqual(["spawn replicate", "kill replicate", "spawn replicate"]);
        } finally {
          await rt.stop();
        }
      });

      describe("the last copy's time while a copy is not started", () => {
        /** Runs a copy until the bucket shows one, then reloads it under `bucket` so it cannot start. */
        async function failsUnder(bucket: typeof SETTINGS) {
          const store = new SwitchableStore(() => new Date());
          let sealed: "sealed" | "failed" = "sealed";
          const rt = runtime({
            spawn: confirmOpening(new FakeLitestream().spawn),
            store,
            refreshSealedState: async () => sealed,
          });
          try {
            await rt.start();
            await vi.waitFor(() => expect(generationOf(rt.status())).not.toBe(""));
            store.upload(
              `${generationPrefix(generationOf(rt.status()))}0000/0000000000000001-0000000000000001.ltx`,
            );
            await vi.waitFor(
              () =>
                expect(rt.status()).toMatchObject({ lastConfirmedUploadAt: expect.any(String) }),
              { timeout: 10_000 },
            );
            const { lastConfirmedUploadAt: copiedAt } = rt.status() as StreamStatus;
            await vi.waitFor(async () =>
              expect(
                JSON.parse(await readFile(join(stateDir!, STREAM_DIR, "live-copy.json"), "utf8")),
              ).toEqual({
                place: [
                  NODE_ID,
                  "c0000000-0000-4000-8000-000000000002",
                  "storage",
                  null,
                  SETTINGS.region,
                  SETTINGS.bucket,
                  SETTINGS.prefix,
                ],
                at: copiedAt,
              }),
            );
            sealed = "failed";
            await rt.reload(() =>
              withTransaction(db, (tx) => writeStreamSettings(tx, RING, bucket, null)),
            );
            const first = rt.status();
            await rt.reload();
            expect(rt.status()).toEqual({ ...first, stateSince: expect.any(String) });
            return { first, copiedAt };
          } finally {
            await rt.stop();
          }
        }
        const stopped = {
          state: "off",
          reason: "reseal_required",
          stateSince: expect.any(String),
        };

        it("a copy that fails to start again keeps the time of its last copy", async () => {
          const { first, copiedAt } = await failsUnder({
            ...SETTINGS,
            secretAccessKey: "replaced",
          });
          expect(first).toEqual({ ...stopped, lastConfirmedUploadAt: copiedAt });
        });

        it("a new location starts with no last copy", async () => {
          const { first } = await failsUnder({ ...SETTINGS, prefix: "moved" });
          expect(first).toEqual(stopped);
        });
      });

      // A restored box whose first start has not finished holds a term that may not have moved
      // (rebuild-first-start.ts), and a settings save reloads the host, so start AND reload hold it.
      it("starts nothing, on a start or a reload, while a restore's first start is unfinished", async () => {
        logs = [];
        let mayStream = false;
        const litestream = new FakeLitestream();
        const rt = runtime({
          spawn: litestream.spawn,
          store: new SwitchableStore(() => new Date()),
          mayStream: () => mayStream,
        });
        try {
          await rt.start();
          await rt.reload();
          expect(rt.status()).toEqual({
            state: "off",
            reason: "first_start_pending",
            stateSince: expect.any(String),
          });
          expect(litestream.children).toHaveLength(0);
          expect(logs.filter((event) => event === "stream.first_start_pending")).toHaveLength(2);
          mayStream = true;
          await rt.reload();
          await vi.waitFor(() => expect(litestream.running()).toBeDefined(), { timeout: 10_000 });
        } finally {
          await rt.stop();
        }
      });

      it("refuses a second reload while one is running, rather than interleaving them", async () => {
        const rt = runtime({
          spawn: new FakeLitestream().spawn,
          store: new SwitchableStore(() => new Date()),
        });
        try {
          const first = rt.reload();
          await expect(rt.reload()).rejects.toMatchObject({ code: "backup.reload_in_progress" });
          await first;
        } finally {
          await rt.stop();
        }
      });

      it("starts one supervisor when two starts overlap", async () => {
        const litestream = new FakeLitestream();
        const rt = runtime({
          spawn: litestream.spawn,
          store: new SwitchableStore(() => new Date()),
        });
        try {
          await Promise.all([rt.start(), rt.start()]);
          await vi.waitFor(() => expect(litestream.running()).toBeDefined(), { timeout: 10_000 });
          // A second supervisor would have probed the binary too.
          await new Promise((resolve) => setTimeout(resolve, 200));
          expect(litestream.children.filter((child) => child.args[0] === "version")).toHaveLength(
            1,
          );
        } finally {
          await rt.stop();
        }
      });

      it("suspends the stream service, starts it on promotion, and stops it for good", async () => {
        let primary = true;
        let now = AT;
        const litestream = new FakeLitestream();
        const rt = runtime({
          spawn: litestream.spawn,
          store: new SwitchableStore(() => now),
          now: () => now,
        });
        const service = streamService(rt, () => primary);
        try {
          await service.start();
          await vi.waitFor(() => expect(litestream.running()).toBeDefined());
          expect(service.describe()).toEqual({ running: true, reason: null });
          primary = false;
          expect(service.applies()).toBe(false);
          await service.suspend();
          expect(litestream.running()).toBeUndefined();
          expect(rt.status()).toEqual({ state: "off" });
          primary = true;
          now = new Date(AT.getTime() + 1_000);
          await service.start();
          await vi.waitFor(() => expect(litestream.running()).toBeDefined());
          expect(litestream.replicas()).toHaveLength(2);
          await service.stop();
          await service.start();
          expect(litestream.running()).toBeUndefined();
          expect(litestream.replicas()).toHaveLength(2);
        } finally {
          await service.stop();
        }
      });

      it("starts nothing after stop, so a shutdown is final", async () => {
        const litestream = new FakeLitestream();
        const rt = runtime({
          spawn: litestream.spawn,
          store: new SwitchableStore(() => new Date()),
        });
        await rt.start();
        await vi.waitFor(() => expect(litestream.running()).toBeDefined(), { timeout: 10_000 });
        await rt.stop();
        await rt.reload();
        await rt.start();
        expect(rt.status()).toEqual({ state: "off" });
        expect(litestream.replicas()).toHaveLength(1);
      });

      // The server's close() closes the store once this stop() settles, so Litestream must be gone
      // by then even when a reload had already begun stopping it.
      /** A Litestream that takes 800 ms to exit after it is killed. */
      const slowToDie =
        (litestream: FakeLitestream): SpawnFn =>
        (bin, args, env) => {
          const child = litestream.spawn(bin, args, env) as FakeChild;
          if (args[0] === "replicate") {
            const kill = child.kill.bind(child);
            child.kill = () => {
              setTimeout(kill, 800);
            };
          }
          return child;
        };

      it("waits, on stop, for the old Litestream a running reload is still stopping", async () => {
        const litestream = new FakeLitestream();
        const rt = runtime({
          spawn: slowToDie(litestream),
          store: new SwitchableStore(() => new Date()),
        });
        await rt.start();
        await vi.waitFor(() => expect(litestream.running()).toBeDefined(), { timeout: 10_000 });
        const old = litestream.running()!;
        const reloading = rt.reload();
        await rt.stop();
        expect(old.done).toBe(true);
        await reloading;
        expect(litestream.running()).toBeUndefined();
        expect(rt.status()).toEqual({ state: "off" });
      });

      it("starts no second Litestream while a reload is still stopping the first", async () => {
        const events: string[] = [];
        const litestream = new FakeLitestream(events);
        const rt = runtime({
          spawn: slowToDie(litestream),
          store: new SwitchableStore(() => new Date(), events),
        });
        try {
          await rt.start();
          await vi.waitFor(() => expect(litestream.running()).toBeDefined(), { timeout: 10_000 });
          await Promise.all([rt.reload(), rt.start()]);
          await vi.waitFor(() => expect(litestream.replicas()).toHaveLength(2), {
            timeout: 10_000,
          });
          // The next supervisor checks the binary first, so its `version` marks when it began.
          const children = events.filter((event) => /^(spawn|kill) /.test(event));
          expect(children).toEqual([
            "spawn version",
            "spawn replicate",
            "kill replicate",
            "spawn version",
            "spawn replicate",
          ]);
        } finally {
          await rt.stop();
        }
      });

      // start() reads the vault before it builds the supervisor, so a shutdown can land in between.
      it("starts nothing when stop lands while start is still reading the settings", async () => {
        const litestream = new FakeLitestream();
        const rt = runtime({
          spawn: litestream.spawn,
          store: new SwitchableStore(() => new Date()),
        });
        const started = rt.start();
        await rt.stop();
        await started;
        await new Promise((resolve) => setTimeout(resolve, 200));
        expect(rt.status()).toEqual({ state: "off" });
        expect(litestream.children).toHaveLength(0);
      });

      it.each(["unchanged", "new credentials", "changed during check", "retired"] as const)(
        "confirms only the running direct bucket target (%s)",
        async (change) => {
          const store = new SwitchableStore(() => new Date());
          const litestream = new FakeLitestream();
          let command: FakeChild | undefined;
          const spawn: SpawnFn = (bin, args, env) => {
            if (args[0] !== "sync") return litestream.spawn(bin, args, env);
            command = new FakeChild(
              args,
              env,
              JSON.stringify({ db_path: args.at(-1), txid: 6, replica_txid: 6, duration_ms: 1 }),
              [],
            );
            return command;
          };
          const rt = runtime({ spawn: confirmOpening(spawn), store });
          const signal = new AbortController().signal;
          const updateCredentials = () =>
            withTransaction(db, (tx) =>
              writeStreamSettings(tx, RING, { ...SETTINGS, secretAccessKey: "new-secret" }, null),
            );
          try {
            const settings = (await readStreamSettings(db, RING))!;
            expect(await rt.checkDirectShutdownUpload(settings, signal)).toBe(false);
            await rt.start();
            await vi.waitFor(() => expect(litestream.running()).toBeDefined());
            store.upload(`${generationOf(rt.status())}/0000/0000000000000001-0000000000000001.ltx`);
            await vi.waitFor(() => expect(rt.status().state).toBe("streaming"), {
              timeout: 10_000,
            });
            if (change === "new credentials") {
              await updateCredentials();
              const requested = (await readStreamSettings(db, RING))!;
              expect(await rt.checkDirectShutdownUpload(requested, signal)).toBe(false);
              expect(await rt.checkDirectShutdownUpload(settings, signal)).toBe(false);
              expect(command).toBeUndefined();
              return;
            }
            const check = rt.checkDirectShutdownUpload(settings, signal);
            await vi.waitFor(() => expect(command).toBeDefined());
            if (change === "changed during check") await updateCredentials();
            if (change === "retired") await rt.reload();
            command!.exit(0);
            expect(await check).toBe(change === "unchanged");
          } finally {
            command?.exit(1);
            await rt.stop();
          }
        },
      );

      it.each(["", "another/"])(
        "streams at this node's term and signs the pointer with this node's membership key at prefix %s",
        async (prefix) => {
          if (prefix)
            await withTransaction(db, async (tx) => {
              await deleteCredential(tx, { personId: null, purpose: STREAM_PURPOSE });
              await ensureStreamId(tx);
              await writeStreamSettings(tx, RING, { ...SETTINGS, prefix }, null);
            });
          const store = new SwitchableStore(() => new Date());
          const litestream = new FakeLitestream();
          const rt = runtime({ spawn: litestream.spawn, store });
          try {
            await rt.start();
            await vi.waitFor(() => expect(litestream.running()).toBeDefined(), { timeout: 10_000 });
            const generation = generationOf(rt.status());
            expect(generation).toMatch(/^gen-0-node-a-\d{8}T\d{6}Z$/);
            expect(await readFile(litestream.running()!.args[2]!, "utf8")).toContain(
              `s3://venue-copies/${prefix}${generation}`,
            );
            store.upload(`${generation}/0000/0000000000000001-0000000000000001.ltx`);
            await vi.waitFor(() => expect(rt.status().state).toBe("streaming"), {
              timeout: 10_000,
            });
            const pointer = await readPointer(store, "c0000000-0000-4000-8000-000000000002");
            expect(verifyPointer(pointer!.pointer, keys.publicKey)).toBe(true);
            expect(pointer!.pointer.body).toMatchObject({
              streamId: "c0000000-0000-4000-8000-000000000002",
              nodeId: NODE_ID,
              recovery: {
                signerPublicKey: keys.publicKey,
                keyNumber: 2,
                masterKeyId: "0123456789abcdef",
              },
            });
          } finally {
            await rt.stop();
          }
        },
      );

      it.each(["malformed", "unwritable"])(
        "streams with %s local pointer history",
        async (problem) => {
          logs = [];
          const file = join(stateDir!, STREAM_SENT_POINTERS_FILE);
          await mkdir(join(stateDir!, STREAM_DIR), { recursive: true });
          await rm(file, { recursive: true, force: true });
          if (problem === "malformed") await writeFile(file, "not json");
          else await mkdir(file);
          const store = new SwitchableStore(() => new Date());
          const litestream = new FakeLitestream();
          const rt = runtime({ spawn: litestream.spawn, store });
          try {
            await rt.start();
            await vi.waitFor(() => expect(litestream.running()).toBeDefined(), { timeout: 10_000 });
            store.upload(`${generationOf(rt.status())}/0000/0000000000000001-0000000000000001.ltx`);
            await vi.waitFor(() => expect(rt.status().state).toBe("streaming"), {
              timeout: 10_000,
            });
            expect(logs).toContain("stream.pointer_history_load_failed");
            if (problem === "unwritable")
              expect(logs).toContain("stream.pointer_history_save_failed");
          } finally {
            await rt.stop();
            await rm(file, { recursive: true, force: true });
          }
        },
      );

      // The old supervisor's pointer write is held in flight through the reload and lands just after
      // the next supervisor has read the pointer, so the next one's conditional write is refused.
      it.each(["reload", "fresh host"])("recognises a late pointer after %s", async (restart) => {
        const store = new SwitchableStore(() => new Date());
        const put = store.put.bind(store);
        const get = store.get.bind(store);
        const key = pointerKey();
        let release: (() => void) | undefined;
        let reloaded = false;
        store.put = async (k, body, cond) => {
          if (k === key && release === undefined) {
            await new Promise<void>((resolve) => (release = resolve));
          }
          return put(k, body, cond);
        };
        store.get = async (k) => {
          const answer = await get(k);
          if (k === key && reloaded) release?.();
          return answer;
        };
        const litestream = new FakeLitestream();
        let recoveryKey = "backup-key-for-test-0123456789";
        let rt = runtime({
          spawn: litestream.spawn,
          store,
          readRecoveryKey: async () => ({ ...RECOVERY_KEY, key: recoveryKey }),
        });
        try {
          await rt.start();
          await vi.waitFor(() => expect(litestream.running()).toBeDefined(), { timeout: 10_000 });
          const first = generationOf(rt.status());
          store.upload(`${first}/0000/0000000000000001-0000000000000001.ltx`);
          await vi.waitFor(() => expect(release).toBeDefined(), { timeout: 10_000 });
          const oldKey = litestream.running()!.env.WAITRON_STREAM_ENCRYPTION_KEY;
          reloaded = true;
          recoveryKey = "replacement-backup-key-0123456789";
          if (restart === "reload") await rt.reload();
          else {
            await rt.stop();
            rt = runtime({
              spawn: litestream.spawn,
              store,
              readRecoveryKey: async () => ({ ...RECOVERY_KEY, key: recoveryKey }),
            });
            await rt.start();
          }
          // The status names the next generation only once it is claimed and Litestream started,
          // which can trail the old write landing.
          await vi.waitFor(
            () => {
              expect(store.has(key)).toBe(true);
              expect(generationOf(rt.status())).not.toBe("");
            },
            { timeout: 10_000 },
          );
          await vi.waitFor(() => expect(litestream.replicas()).toHaveLength(2), {
            timeout: 10_000,
          });
          expect(litestream.running()!.env.WAITRON_STREAM_ENCRYPTION_KEY).not.toBe(oldKey);
          const second = generationOf(rt.status());
          expect(second).not.toBe(first);
          expect(
            (await readPointer(store, "c0000000-0000-4000-8000-000000000002"))!.pointer.body
              .generation,
          ).toBe(first);
          store.upload(`${second}/0000/0000000000000001-0000000000000001.ltx`);
          await vi.waitFor(() => expect(["streaming", "refused"]).toContain(rt.status().state), {
            timeout: 10_000,
          });
          expect(rt.status()).toMatchObject({ state: "streaming", generation: second });
          expect(
            (await readPointer(store, "c0000000-0000-4000-8000-000000000002"))!.pointer.body
              .generation,
          ).toBe(second);
        } finally {
          await rt.stop();
        }
      });

      // The limit is read from `<venueDir>/venue.db-wal`, and the fold-back runs on the venue store.
      it("measures this venue's side file and folds it back through the venue store", async () => {
        const venueDir = await mkdtemp(join(tmpdir(), "waitron-stream-host-venue-"));
        await writeFile(join(venueDir, "venue.db-wal"), Buffer.alloc(64));
        const foldBack = vi.spyOn(db, "checkpointTruncate");
        const litestream = new FakeLitestream();
        const rt = runtime({
          venueDir,
          spawn: litestream.spawn,
          store: new SwitchableStore(() => new Date()),
          walLimitBytes: 64,
        });
        try {
          await rt.start();
          await vi.waitFor(() => expect(foldBack).toHaveBeenCalled(), { timeout: 10_000 });
          expect(rt.status()).toMatchObject({ state: "paused", reason: "side_file_limit" });
        } finally {
          await rt.stop();
          foldBack.mockRestore();
          await rm(venueDir, { recursive: true, force: true });
        }
      });

      // Taken at this level: no case hands `startServer`'s `stream.store` seam a store.
      it("asks the store it was given whether the bucket answers, listing the level-0 folder the pause scenario names", async () => {
        const venueDir = await mkdtemp(join(tmpdir(), "waitron-stream-host-venue-"));
        const wal = join(venueDir, "venue.db-wal");
        await writeFile(wal, Buffer.alloc(64));
        const foldBack = vi.spyOn(db, "checkpointTruncate").mockImplementation(async () => {
          await writeFile(wal, "");
          return { reclaimed: true };
        });
        const store = new SwitchableStore(() => new Date());
        // Each listing asked while the stream reads paused, with the generation it is paused in.
        const whilePaused: { prefix: string; generation: string }[] = [];
        const list = store.list.bind(store);
        store.list = async (prefix, call) => {
          // Called only once `rt` below has started it.
          const view = rt.status();
          if (view.state === "paused") whilePaused.push({ prefix, generation: generationOf(view) });
          return list(prefix, call);
        };
        const rt = runtime({
          venueDir,
          spawn: new FakeLitestream().spawn,
          store,
          walLimitBytes: 64,
        });
        try {
          await rt.start();
          await vi.waitFor(() => expect(whilePaused).not.toHaveLength(0), { timeout: 10_000 });
          const [{ prefix, generation }] = whilePaused as [(typeof whilePaused)[number]];
          expect(generation).not.toBe("");
          expect(prefix).toBe(pauseListingPrefix({ prefix: "" }, generation));
        } finally {
          await rt.stop();
          foldBack.mockRestore();
          await rm(venueDir, { recursive: true, force: true });
        }
      });

      // A side file that cannot be measured is never read as an empty one. A link to itself fails
      // `stat` alone: the folder beside it stays usable.
      it("treats a side file it cannot measure as a failure, not as empty", async () => {
        const venueDir = await mkdtemp(join(tmpdir(), "waitron-stream-host-loop-"));
        await symlink("venue.db-wal", join(venueDir, "venue.db-wal"));
        logs = [];
        const litestream = new FakeLitestream();
        const rt = runtime({
          venueDir,
          spawn: litestream.spawn,
          store: new SwitchableStore(() => new Date()),
        });
        try {
          await rt.start();
          await vi.waitFor(() => expect(logs).toContain("stream.open_failed"), { timeout: 10_000 });
          await vi.waitFor(() => expect(rt.status().state).toBe("opening"), { timeout: 10_000 });
        } finally {
          await rt.stop();
          await rm(venueDir, { recursive: true, force: true });
        }
      });

      // Starting never waits for a bucket that never answers, and every commit still reaches the
      // supervisor. The fake Litestream puts nothing on the commit path, so this does NOT show a sale
      // keeping its normal time against the real binary. The 1,000 ms bound catches a write that
      // takes a second or more; one that never finishes is caught by the test's timeout instead.
      it("returns from start() at once while the bucket never answers, and hears every commit", async () => {
        db.run(sql`create table if not exists stream_probe (n integer)`);
        const store = new SwitchableStore(() => new Date());
        store.hang = true;
        const rt = runtime({ spawn: new FakeLitestream().spawn, store });
        try {
          await rt.start();
          await vi.waitFor(() => expect(rt.status().state).toBe("opening"), { timeout: 10_000 });
          const durations: number[] = [];
          for (let i = 0; i < 200; i += 1) {
            const started = performance.now();
            await withTransaction(db, (tx) =>
              tx.run(sql`insert into stream_probe (n) values (${i})`),
            );
            durations.push(performance.now() - started);
          }
          expect(db.get(sql`select count(*) as n from stream_probe`)).toEqual({ n: 200 });
          expect(Math.max(...durations)).toBeLessThan(1_000);
          // The commits reached the supervisor: they wait, because nothing reached the bucket.
          await vi.waitFor(() => expect((rt.status() as StreamStatus).lagMs).toBeGreaterThan(0));
        } finally {
          await rt.stop();
        }
      });
    });
  });

  describe("paired with a spare", () => {
    const MAIN_NAME = "box-7f3a.waitron.local";
    const SPARE_NAME = "box-5c21.waitron.local";
    const PAIR = { accessKeyId: "pair-access-key", secretAccessKey: "pair-secret-key" };
    let venue: SelfSignedMaterial;
    let certDir: string;
    let upstream: Server;
    const reached: string[] = [];
    let spare: StoreListener | undefined;

    beforeAll(async () => {
      const at = new Date();
      venue = mintSelfSignedServerCert({ hostnames: ["waitron.local"], ipAddresses: [], now: at });
      const other = mintSelfSignedServerCert({
        hostnames: ["waitron.local"],
        ipAddresses: [],
        now: at,
      });
      certDir = await mkdtemp(join(tmpdir(), "waitron-stream-host-spare-"));
      for (const [file, authority] of [
        ["spare.pem", venue],
        ["stranger.pem", other],
      ] as const) {
        const leaf = reissueServerLeaf({
          caCertPem: authority.caCertPem,
          caKeyPem: authority.caKeyPem,
          hostnames: [SPARE_NAME],
          ipAddresses: [],
          now: at,
        });
        await writeFile(join(certDir, file), leaf.serverCertPem + leaf.serverKeyPem);
      }
      await writeFile(join(certDir, "ca.crt"), venue.caCertPem);
      const client = issueClientCert({
        caCertPem: venue.caCertPem,
        caKeyPem: venue.caKeyPem,
        hostname: MAIN_NAME,
        now: at,
      });
      await mkdir(join(stateDir!, TLS_DIR), { recursive: true });
      await writeFile(caCertPath(stateDir!), venue.caCertPem);
      await writeFile(join(stateDir!, TLS_CLIENT_CERT_FILE), client.clientCertPem);
      await writeFile(join(stateDir!, TLS_CLIENT_KEY_FILE), client.clientKeyPem);
      upstream = createHttpServer((req, res) => {
        reached.push(req.url ?? "");
        res.end("stored");
      });
      await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
    });

    beforeEach(async () => {
      reached.length = 0;
      await writeNodeMembership(
        db,
        buildNextMembershipDocument({
          heldDocument: null,
          nodes: [{ nodeId: NODE_ID, contactUrl: "https://a", standing: "serving-primary" }],
          signerNodeId: NODE_ID,
          signerPrivateKey: keys.privateKey,
        }),
      );
    });

    afterEach(async () => {
      await spare?.close();
      spare = undefined;
    });

    afterAll(async () => {
      await new Promise<void>((resolve) => upstream.close(() => resolve()));
      await rm(certDir, { recursive: true, force: true });
    });

    async function startSpare(leafFile: string, peerHostname = MAIN_NAME): Promise<string> {
      spare = await startStoreListener({
        port: 0,
        host: "127.0.0.1",
        certFile: join(certDir, leafFile),
        keyFile: join(certDir, leafFile),
        caFile: join(certDir, "ca.crt"),
        peerHostname,
        upstreamPort: (upstream.address() as AddressInfo).port,
        log: () => {},
      });
      return `https://${SPARE_NAME}:${spare.port}`;
    }

    async function pair(storeUrl: string) {
      await withNodeTransaction(suite.node, (tx) =>
        writePairLinkTx(tx, RING, NODE_ID, {
          role: "streams",
          state: "streaming",
          peerNodeId: "node-b",
          peerPublicKey: "spare-public-key",
          storeUrl,
          venueId: "venue-7",
          ...PAIR,
        }),
      );
    }

    const pairedRuntime = (
      litestream: FakeLitestream,
      store = new SwitchableStore(() => new Date()),
      overrides: Partial<Pick<StreamHostDeps, "spawn" | "isPrimary">> = {},
    ) =>
      runtime({
        spawn: litestream.spawn,
        ...overrides,
        store,
        storeLookup: async (hostname) => {
          expect(hostname).toBe(SPARE_NAME);
          return { addresses: ["127.0.0.1"], remembered: false };
        },
      });

    const replicaUrl = async () =>
      (await readFile(join(stateDir!, STREAM_DIR, "litestream.yml"), "utf8")).match(
        /url: "([^"]+)"/,
      )![1]!;

    /** A request through the address Litestream is given, as Litestream sends one. */
    function getThrough(endpoint: string): Promise<string> {
      return new Promise((resolve) => {
        const req = httpRequest(`${endpoint}/waitron/probe`, { agent: false }, (res) => {
          let body = "";
          res.on("data", (chunk: Buffer) => (body += chunk.toString()));
          res.on("end", () => resolve(`${res.statusCode} ${body}`));
        });
        req.on("error", (error: NodeJS.ErrnoException) => resolve(error.code ?? error.message));
        req.end();
      });
    }

    it.each([
      "unchanged",
      "other spare",
      "link replaced",
      "process replaced",
      "term changed",
      "no longer primary",
    ] as const)("checks the upload only for the running pair target (%s)", async (change) => {
      await withTransaction(db, (tx) => writeStreamSettings(tx, RING, SETTINGS, null));
      const url = await startSpare("spare.pem");
      await pair(url);
      const litestream = new FakeLitestream();
      const store = new SwitchableStore(() => new Date());
      let command: FakeChild | undefined;
      // Use the normal pipe and store wiring; only the Litestream process is a fake.
      const spawn: SpawnFn = (bin, args, env) => {
        if (args[0] !== "sync") return litestream.spawn(bin, args, env);
        command = new FakeChild(
          args,
          env,
          JSON.stringify({
            db_path: args.at(-1),
            txid: 6,
            replica_txid: 6,
            duration_ms: 1,
          }),
          [],
        );
        return command;
      };
      let primary = true;
      const rt = pairedRuntime(litestream, store, {
        spawn: confirmOpening(spawn),
        isPrimary: () => primary,
      });
      try {
        await rt.start();
        await vi.waitFor(
          () =>
            expect(
              litestream.running(),
              JSON.stringify({ status: rt.status(), logs }),
            ).toBeDefined(),
          { timeout: 10_000 },
        );
        const generation = generationOf(rt.status());
        store.upload(`${generation}/0000/0000000000000001-0000000000000001.ltx`);
        await vi.waitFor(() => expect(rt.status().state).toBe("streaming"), { timeout: 10_000 });
        const signal = new AbortController().signal;
        const check = rt.checkShutdownUpload(
          change === "other spare" ? "node-c" : "node-b",
          signal,
        );
        if (change === "other spare") {
          await expect(check).resolves.toBe(false);
          expect(command).toBeUndefined();
          return;
        }
        expect(command).toBeDefined();
        if (change === "link replaced") await pair(`${url}/replaced`);
        if (change === "no longer primary") primary = false;
        if (change === "term changed") {
          const chart = (await readNodeMembership(db))!;
          await writeNodeMembership(
            db,
            buildNextMembershipDocument({
              heldDocument: chart,
              nodes: chart.body.nodes,
              signerNodeId: NODE_ID,
              signerPrivateKey: keys.privateKey,
            }),
          );
        }
        if (change === "process replaced") {
          litestream.running()!.exit(1);
          await vi.waitFor(() => expect(litestream.replicas()).toHaveLength(2), {
            timeout: 5_000,
          });
          expect(generationOf(rt.status())).toBe(generation);
        }
        command!.exit(0);
        await expect(check).resolves.toBe(change === "unchanged");
      } finally {
        command?.exit(1);
        await rt.stop();
      }
    });

    it("streams to the spare's store when the pair link says streaming", async () => {
      await withTransaction(db, (tx) => writeStreamSettings(tx, RING, SETTINGS, null));
      await pair(await startSpare("spare.pem"));
      const litestream = new FakeLitestream();
      const store = new SwitchableStore(() => new Date());
      const rt = pairedRuntime(litestream, store);
      try {
        await rt.start();
        await vi.waitFor(() => expect(litestream.running()).toBeDefined(), { timeout: 10_000 });

        const url = new URL(await replicaUrl());
        expect(url.host).toBe("waitron");
        expect(url.pathname).toMatch(/^\/gen-0-node-a-\d{8}T\d{6}Z$/);
        const generation = generationOf(rt.status());
        store.upload(`${generation}/0000/0000000000000001-0000000000000001.ltx`);
        await vi.waitFor(() => expect(rt.status().state).toBe("streaming"), { timeout: 10_000 });
        const pointer = await readPointer(store, "venue-7");
        expect(pointer!.pointer.body.streamId).toBe("venue-7");
        expect(pointer!.pointer.body.recovery).toBeUndefined();
        expect(url.searchParams.get("region")).toBe("us-east-1");
        const endpoint = url.searchParams.get("endpoint")!;
        expect(endpoint).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
        expect(litestream.running()!.env).toMatchObject({
          WAITRON_STREAM_ACCESS_KEY_ID: PAIR.accessKeyId,
          WAITRON_STREAM_SECRET_ACCESS_KEY: PAIR.secretAccessKey,
          WAITRON_STREAM_ENCRYPTION_KEY: deriveStreamKey(
            "backup-key-for-test-0123456789",
            "venue-7",
          ),
        });
        expect(await getThrough(endpoint)).toBe("200 stored");
        expect(reached).toEqual(["/waitron/probe"]);
        expect(rt.status()).toMatchObject({ bucketProblem: null, toSpare: true });
      } finally {
        await rt.stop();
      }
    });

    it("a copy to the spare that could not start says it was going to the spare", async () => {
      await pair(await startSpare("spare.pem"));
      const notSealed = runtime({ refreshSealedState: async () => "failed" });
      try {
        await notSealed.start();
        expect(notSealed.status()).toEqual({
          state: "off",
          reason: "reseal_required",
          stateSince: expect.any(String),
          toSpare: true,
        });
      } finally {
        await notSealed.stop();
      }
      // Only a bucket copy asks for a numbered key; a spare's stops for the reseal instead.
      const unnumbered = runtime({
        readRecoveryKey: async () => ({ key: "unnumbered-backup-key-for-test" }),
        refreshSealedState: async () => "no_key",
      });
      try {
        await unnumbered.start();
        expect(unnumbered.status()).toEqual({
          state: "off",
          reason: "reseal_required",
          stateSince: expect.any(String),
          toSpare: true,
        });
      } finally {
        await unnumbered.stop();
      }
      // An address the pipe cannot parse: its start throws, after the target was read.
      await pair("not a store address");
      const broken = pairedRuntime(new FakeLitestream());
      try {
        await broken.start();
        expect(broken.status()).toEqual({
          state: "off",
          reason: "start_failed",
          stateSince: expect.any(String),
          toSpare: true,
        });
      } finally {
        await broken.stop();
      }
    });

    it("streams to the bucket when there is no pair link", async () => {
      await withTransaction(db, (tx) =>
        writeStreamSettings(tx, RING, { ...SETTINGS, endpoint: "https://s3.example.test" }, null),
      );
      const litestream = new FakeLitestream();
      const rt = pairedRuntime(litestream);
      try {
        await rt.start();
        await vi.waitFor(() => expect(litestream.running()).toBeDefined(), { timeout: 10_000 });

        const url = new URL(await replicaUrl());
        expect(url.host).toBe("venue-copies");
        expect(url.pathname).toMatch(/^\/gen-0-node-a-\d{8}T\d{6}Z$/);
        expect(url.searchParams.get("endpoint")).toBe("https://s3.example.test");
        expect(litestream.running()!.env).toMatchObject({
          WAITRON_STREAM_ACCESS_KEY_ID: SETTINGS.accessKeyId,
          WAITRON_STREAM_SECRET_ACCESS_KEY: SETTINGS.secretAccessKey,
        });
        expect(rt.status()).not.toHaveProperty("toSpare");
      } finally {
        await rt.stop();
      }
    });

    it("a pipe refused by the spare's certificate puts the stream's bucket problem in its status", async () => {
      await pair(await startSpare("stranger.pem"));
      const litestream = new FakeLitestream();
      const rt = pairedRuntime(litestream);
      try {
        await rt.start();
        await vi.waitFor(() => expect(litestream.running()).toBeDefined(), { timeout: 10_000 });
        expect(rt.status()).toMatchObject({ bucketProblem: null });

        const endpoint = new URL(await replicaUrl()).searchParams.get("endpoint")!;
        expect(await getThrough(endpoint)).not.toBe("200 stored");

        expect(rt.status()).toMatchObject({
          bucketProblem: { reason: "UNABLE_TO_GET_ISSUER_CERT_LOCALLY", since: expect.any(String) },
        });
        expect(reached).toEqual([]);
      } finally {
        await rt.stop();
      }
    });

    it("a pipe refused by the spare's store (wrong client certificate) puts the stream's bucket problem in its status", async () => {
      await pair(await startSpare("spare.pem", "box-9e0d.waitron.local"));
      const litestream = new FakeLitestream();
      const rt = pairedRuntime(litestream);
      try {
        await rt.start();
        await vi.waitFor(() => expect(litestream.running()).toBeDefined(), { timeout: 10_000 });
        expect(rt.status()).toMatchObject({ bucketProblem: null });

        const endpoint = new URL(await replicaUrl()).searchParams.get("endpoint")!;
        expect(await getThrough(endpoint)).not.toBe("200 stored");

        await vi.waitFor(() =>
          expect((rt.status() as StreamStatus).bucketProblem?.reason).toMatch(
            /^(ECONNRESET|store_closed_before_answer)$/,
          ),
        );
        expect(reached).toEqual([]);
      } finally {
        await rt.stop();
      }
    });

    it.each([false, true])(
      "preserves native refusal time only for a paired target (%s)",
      async (paired) => {
        if (paired) await pair(await startSpare("spare.pem"));
        else await withTransaction(db, (tx) => writeStreamSettings(tx, RING, SETTINGS, null));
        const clock = new ManualClock("2026-11-14T12:00:00.000Z");
        const opened = vi.spyOn(sparePipe, "startStorePipe");
        const Supervisor = stream.StreamSupervisor;
        let native!: InstanceType<typeof Supervisor>;
        const started = vi.spyOn(stream, "StreamSupervisor").mockImplementation(function (deps) {
          native = new Supervisor({ ...deps, sleep: clock.sleep, monotonic: clock.monotonic });
          return native;
        });
        const store = new SwitchableStore(clock.now);
        store.honoursConditions = false;
        const rt = runtime({ now: clock.now, store, spawn: new FakeLitestream().spawn });
        try {
          await rt.start();
          await clock.until(() => native.status().bucketProblem?.reason === "create_only_ignored");
          const pipe = paired ? await opened.mock.results.at(-1)!.value : undefined;
          if (paired) expect(pipe?.problem()).toBeNull();
          const first = native.status().bucketProblem!.since;
          store.denied = true;
          await clock.until(() => native.status().bucketProblem?.reason === "access_denied");
          if (paired) expect(pipe?.problem()).toBeNull();
          const changed = (rt.status() as StreamStatus).bucketProblem!.since;
          expect(changed).toBe(native.status().bucketProblem!.since);
          if (paired) expect(changed).toBe(first);
          else expect(changed).not.toBe(first);
          store.denied = false;
          store.honoursConditions = true;
          await clock.until(() => (rt.status() as StreamStatus).bucketProblem === null);
        } finally {
          await rt.stop();
          started.mockRestore();
          opened.mockRestore();
        }
      },
    );

    it("keeps the earlier active pipe outage when a later native refusal appears", async () => {
      await pair(await startSpare("spare.pem"));
      const opened = vi.spyOn(sparePipe, "startStorePipe");
      const rt = pairedRuntime(new FakeLitestream(), new SwitchableStore(() => new Date()));
      let restoreNative: (() => void) | undefined, restoreTransport: (() => void) | undefined;
      const first = "2026-11-14T12:00:00.000Z",
        later = "2026-11-14T12:01:00.000Z";
      try {
        await rt.start();
        const pipe = await opened.mock.results[0]!.value;
        const transport = vi
          .spyOn(pipe, "problem")
          .mockReturnValue({ reason: "ECONNREFUSED", since: first });
        const view: StreamStatus = {
          state: "streaming",
          reason: null,
          generation: "gen-0-node-a-20261114T120000Z",
          stateSince: first,
          lagMs: 0,
          lastConfirmedUploadAt: first,
          bucketProblem: null,
        };
        const native = vi
          .spyOn(stream.StreamSupervisor.prototype, "status")
          .mockImplementation(() => view);
        restoreNative = () => native.mockRestore();
        restoreTransport = () => transport.mockRestore();
        let observedAt = new Date("2026-11-14T12:02:00.000Z");
        const source = backupAlertSource({
          listStatus: async () => ({ configured: true, destinations: [] }),
          outcomes: { failed: new Map() },
          now: () => observedAt,
          readStream: () => rt.status(),
        });
        const alertCodes = async () =>
          (await source.read({ tx: {} as never, now: observedAt })).map((a) => a.code);
        expect(rt.status()).toMatchObject({
          bucketProblem: { reason: "ECONNREFUSED", since: first },
        });
        expect(await alertCodes()).toEqual(["backup.stream_bucket_unusable"]);
        view.bucketProblem = { reason: "access_denied", since: later };
        const merged = rt.status(),
          after = await alertCodes();
        expect((merged as StreamStatus).bucketProblem?.reason).toBe("access_denied");
        expect(after).toEqual(["backup.stream_bucket_unusable"]);
        expect(merged).toMatchObject({ bucketProblem: { reason: "access_denied", since: first } });
        transport.mockReturnValue(null);
        observedAt = new Date("2026-11-14T12:02:30.000Z");
        expect(await alertCodes()).toEqual(["backup.stream_bucket_unusable"]);
        expect(rt.status()).toMatchObject({
          bucketProblem: { reason: "access_denied", since: first },
        });
        view.bucketProblem = null;
        expect(rt.status()).toMatchObject({ bucketProblem: null });
        expect(await alertCodes()).toEqual([]);
        view.bucketProblem = { reason: "access_denied", since: observedAt.toISOString() };
        expect(rt.status()).toMatchObject({ bucketProblem: { since: "2026-11-14T12:02:30.000Z" } });
        expect(await alertCodes()).toEqual([]);
        view.bucketProblem = { reason: "access_denied", since: "2026-11-14T12:03:00.000Z" };
        await rt.reload();
        expect(rt.status()).toMatchObject({ bucketProblem: { since: "2026-11-14T12:03:00.000Z" } });
      } finally {
        restoreNative?.();
        restoreTransport?.();
        opened.mockRestore();
        await rt.stop();
      }
    });

    it("keeps the supervisor's own bucket problem over the pipe's", async () => {
      await pair(await startSpare("stranger.pem"));
      const opened = vi.spyOn(sparePipe, "startStorePipe");
      const store = new SwitchableStore(() => new Date());
      store.denied = true;
      const rt = runtime({
        spawn: new FakeLitestream().spawn,
        store,
        storeLookup: async () => ({ addresses: ["127.0.0.1"], remembered: false }),
      });
      try {
        await rt.start();
        await vi.waitFor(() => expect((rt.status() as StreamStatus).bucketProblem).not.toBeNull(), {
          timeout: 10_000,
        });
        const outageSince = (rt.status() as StreamStatus).bucketProblem!.since;
        const pipe = await opened.mock.results[0]!.value;
        expect(await getThrough(pipe.loopbackUrl)).not.toBe("200 stored");
        expect(pipe.problem()).toMatchObject({ reason: "UNABLE_TO_GET_ISSUER_CERT_LOCALLY" });

        expect(rt.status()).toMatchObject({ bucketProblem: { reason: "access_denied" } });
        expect((rt.status() as StreamStatus).bucketProblem!.since).toBe(outageSince);
      } finally {
        opened.mockRestore();
        await rt.stop();
      }
    });

    it("closes the pipe when the stream stops", async () => {
      await pair(await startSpare("spare.pem"));
      const litestream = new FakeLitestream();
      const rt = pairedRuntime(litestream);
      await rt.start();
      await vi.waitFor(() => expect(litestream.running()).toBeDefined(), { timeout: 10_000 });
      const endpoint = new URL(await replicaUrl()).searchParams.get("endpoint")!;

      await rt.stop();

      expect(await getThrough(endpoint)).toBe("ECONNREFUSED");
    });
  });
});
