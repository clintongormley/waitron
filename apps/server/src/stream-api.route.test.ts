import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { createCipheriv, randomBytes } from "node:crypto";
import { Hono } from "hono";
import { beforeAll, describe, expect, it, vi, type Mock } from "vitest";
import { eq, sql } from "drizzle-orm";
import {
  readActivityForSubject,
  readSettings,
  saveSettings,
  saveVenueFields,
  readStreamId,
  nodes,
  setNodePublicKey,
  withNodeTransaction,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  deleteCredential,
  deletePairLinkTx,
  loadKeyRing,
  putCredential,
  venueCredentials,
  tryGetCredential,
  writePairLinkTx,
  type KeyRing,
} from "@waitron/credentials";
import { generateNodeKeyPair } from "@waitron/membership";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { hashPassword, hashPin } from "@waitron/identity";
import { applyHistoricalTestVenue as applyVenue } from "@waitron/provisioning/testing/allocated-venue";
import { planVenue } from "@waitron/provisioning";
import { AppError } from "@waitron/shared";
import {
  type BucketConfig,
  type ProbeFailure,
  type ProbeResult,
  type StreamStatus,
} from "@waitron/stream";
import { ARCHIVE_PURPOSE, readArchiveSettings, writeArchiveSettings } from "./archive-settings.js";
import { keyFingerprint } from "./backup-supervisor.js";
import { createTurns, type Turns } from "./backup-turns.js";
import { mountManagementApi } from "./management-api.js";
import { ALL_MODULES } from "./modules.js";
import { mountStreamApi, type StreamApiDeps } from "./stream-api.js";
import {
  readStreamSettings,
  STREAM_PURPOSE,
  writeStreamSettings,
  deleteStreamSettings,
  type StreamSettings,
} from "./stream-host.js";
import { storeArchivePart } from "./testing/backup-settings.js";
import { BACKUP_SETTINGS } from "./backup-settings-document.js";
import { omitStoredStreamField } from "./testing/old-stream-credential.js";
import { TOTP_KEY_RING } from "./testing/authenticator.js";

const credentialWrites = vi.hoisted(() => ({
  onPut: (): void => {},
  afterGet: async (): Promise<void> => {},
}));
vi.mock("@waitron/credentials", async (importOriginal) => {
  const real = await importOriginal<typeof import("@waitron/credentials")>();
  return {
    ...real,
    putCredential: (...args: Parameters<typeof real.putCredential>) => {
      credentialWrites.onPut();
      return real.putCredential(...args);
    },
    tryGetCredential: async (...args: Parameters<typeof real.tryGetCredential>) => {
      const value = await real.tryGetCredential(...args);
      await credentialWrites.afterGet();
      return value;
    },
  };
});

const RING_KEY = Buffer.alloc(32, 7);
const RING: KeyRing = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: RING_KEY.toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});
const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
});

const LOCALE = "es-ES";
const PASSWORD = "correct horse";
const MANAGER_EMAIL = "manager@x.com";
const HELD_KEY = "recovery-key-one-strong";
const VENUE_ID = "c0000000-0000-4000-8000-000000000002";
const BUCKET: BucketConfig = {
  endpoint: "https://s3.example.net",
  region: "eu-west-1",
  bucket: "venue-copy",
  prefix: "",
  accessKeyId: "AKIAEXAMPLE",
  secretAccessKey: "not-a-real-secret-0123456789",
};
const BODY = { ...BUCKET };
const ARCHIVES = {
  enabled: false,
  destinations: [{ kind: "local-fs" as const, id: "primary", dir: "/tmp/archives" }],
  schedule: { kind: "interval" as const, ms: 3_600_000 },
  retention: { count: 7, days: 30 },
  destinationTimeoutMs: 900_000,
};
const STREAMING: StreamStatus = {
  state: "streaming",
  generation: "gen-0-n-20260923T101500Z",
  reason: null,
  stateSince: "2026-09-23T10:15:30.000Z",
  bucketProblem: null,
  lagMs: 0,
  lastConfirmedUploadAt: "2026-09-23T10:16:00.000Z",
};

let nifCounter = 0;
function nextNif(): string {
  nifCounter += 1;
  return `${String(77_000_000 + nifCounter).padStart(8, "0")}K`;
}

async function setupVenue(): Promise<void> {
  await applyVenue(
    planVenue(
      {
        country: "ES",
        taxId: nextNif(),
        legalName: "Deli Test SL",
        name: "Main room",
        fiscalTerritory: "ES-common",
        invoiceLocales: [LOCALE],
        addressLine1: "Calle Mayor 1",
        addressLine2: null,
        postalCode: "28013",
        city: "Madrid",
        province: "Madrid",
        timeZone: "Europe/Madrid",
        dayCutover: "05:00",
        seriesCode: "A",
        correctiveSeriesCode: "R",
        admin: {
          displayName: "Administrator",
          pinHash: hashPin("1234"),
          passwordHash: hashPassword("dashPass123"),
          email: "admin@x.com",
        },
      },
      ALL_MODULES,
    ),
    { db: suite.db, modules: ALL_MODULES },
  );
  await withTransaction(suite.db, async (tx) => {
    await seedPersons(tx, {
      displayName: "The Manager",
      email: MANAGER_EMAIL,
      pinHash: hashPin("1234"),
      passwordHash: hashPassword(PASSWORD),
      role: "manager",
    });
  });
}

async function login(app: Hono): Promise<string> {
  const res = await app.request("/management-api/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: MANAGER_EMAIL, password: PASSWORD }),
  });
  expect(res.status).toBe(200);
  const cookie = res.headers.get("set-cookie")!.split(";")[0];
  await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, cookie));
  return cookie;
}

let nodeId: string;
let publicKey: string;

beforeAll(async () => {
  await setupVenue();
  await withTransaction(suite.db, (tx) => saveVenueFields(tx, { streamId: VENUE_ID }, null));
  const [node] = await withTransaction(suite.db, (tx) =>
    tx.select({ id: nodes.id }).from(nodes).limit(1),
  );
  nodeId = node!.id;
  publicKey = generateNodeKeyPair().publicKey;
  await setNodePublicKey(suite.db, nodeId, publicKey);
}, 180_000);

interface Harness {
  app: Hono;
  deps: StreamApiDeps;
  reload: Mock<() => Promise<void>>;
  key: { value: string | undefined };
  order: string[];
  /** The stored settings each reload found, read from inside the reload. */
  seenByReload: (StreamSettings | null)[];
}

/** The backup key setup writes; `null` starts a box with none. */
function harness(
  overrides: Partial<StreamApiDeps> = {},
  startKey: string | null = HELD_KEY,
): Harness {
  const key = { value: startKey ?? undefined };
  const order: string[] = [];
  const seenByReload: (StreamSettings | null)[] = [];
  credentialWrites.onPut = () => order.push("put-credential");
  // The real host reads the settings at the start of each reload. Run inside the credential's
  // transaction, that read is refused: "write lock: a body asked for the lock it is already
  // holding".
  const reload = vi.fn(async () => {
    order.push("reload");
    seenByReload.push(await readStreamSettings(suite.db, RING));
  });
  const stream = {
    reload,
    status: () => STREAMING,
  };
  const deps: StreamApiDeps = {
    db: suite.db,
    node: suite.node,
    nodeId,
    ring: RING,
    stream,
    isPrimary: () => true,

    readRecoveryKey: async () => key.value,
    sealedState: {
      refresh: vi.fn(async () => {
        order.push("refresh");
        return "sealed" as const;
      }),
    },
    probe: vi.fn(async () => ({ ok: true as const })),
    prepareEncryption: vi.fn(async () => ({ ok: true as const })),
    turns: createTurns(),
    ...overrides,
  };
  const app = new Hono();
  mountManagementApi(
    app,
    {
      db: suite.db,
      cfg: { nodeId },
      secureCookies: false,
      rpId: "localhost",
      origin: "http://localhost",
      credentialKeyRing: TOTP_KEY_RING,
    },
    () => {},
  );
  mountStreamApi(app, deps, () => {});
  return { app, deps, reload, key, order, seenByReload };
}

async function clearBucket(): Promise<void> {
  await withTransaction(suite.db, (tx) => deleteStreamSettings(tx, null));
}

async function storedBucket(): Promise<Record<string, string> | null> {
  return withTransaction(suite.db, (tx) =>
    tryGetCredential(tx, RING, { purpose: "backup.stream" }),
  );
}

const json = (cookie: string, body: unknown) => ({
  headers: { cookie, "content-type": "application/json" },
  body: JSON.stringify(body),
});

describe("stream settings routes", () => {
  it("keeps choices in the backup document and seals only keys without changing archives", async () => {
    await clearBucket();
    await withTransaction(suite.db, (tx) => writeArchiveSettings(tx, RING, ARCHIVES, null));
    const archive = (await readSettings(suite.db, BACKUP_SETTINGS)).doc.archive;
    const { app } = harness({}, "recovery-key-one-strong");
    const cookie = await login(app);
    const res = await app.request("/api/backup/stream", { method: "PUT", ...json(cookie, BODY) });
    expect(res.status).toBe(200);
    expect(await storedBucket()).toEqual({
      accessKeyId: BODY.accessKeyId,
      secretAccessKey: BODY.secretAccessKey,
    });
    expect((await readSettings(suite.db, BACKUP_SETTINGS)).doc).toEqual({
      archive,
      stream: {
        endpoint: BODY.endpoint,
        region: BODY.region,
        bucket: BODY.bucket,
        prefix: BODY.prefix,
      },
    });
    await withTransaction(suite.db, (tx) => storeArchivePart(tx, null));
    await clearBucket();
  });

  it("refuses every route without a manager session", async () => {
    const { app } = harness();
    for (const [method, path] of [
      ["GET", "/api/backup/stream"],
      ["PUT", "/api/backup/stream"],
      ["POST", "/api/backup/stream/test"],
      ["DELETE", "/api/backup/stream"],
      ["POST", "/api/backup/stream/restart"],
    ] as const) {
      const res = await app.request(path, { method });
      expect(res.status).toBe(401);
      expect(await res.json()).toMatchObject({ error: { code: "management_session.required" } });
    }
  });

  it("Test probes the bucket it was given and reports a pass", async () => {
    const { app, deps } = harness();
    const cookie = await login(app);
    const res = await app.request("/api/backup/stream/test", {
      method: "POST",
      ...json(cookie, BODY),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(deps.probe).toHaveBeenCalledWith(BUCKET, expect.any(AbortSignal));
  });

  it("Test treats a blank endpoint as an Amazon bucket", async () => {
    const { app, deps } = harness();
    const cookie = await login(app);
    await app.request("/api/backup/stream/test", {
      method: "POST",
      ...json(cookie, { ...BODY, endpoint: "" }),
    });
    const amazon = { ...BUCKET };
    delete amazon.endpoint;
    expect(deps.probe).toHaveBeenCalledWith(amazon, expect.any(AbortSignal));
  });

  // Every reason the bucket check can give reaches the screen by name, where the dashboard words
  // it; a reason this list lacks would reach the owner as a bare tag.
  it.each([
    "access_denied",
    "conditional_write_unsupported",
    "write_failed",
    "read_mismatch",
    "list_failed",
    "create_only_ignored",
    "fresh_version_refused",
    "if_match_ignored",
    "delete_failed",
    "batch_delete_refused",
  ] satisfies ProbeFailure[])(
    "Test refuses a bucket that fails with %s, naming it",
    async (reason) => {
      const { app } = harness({
        probe: vi.fn(async () => ({ ok: false as const, reason, detail: "from the store" })),
      });
      const cookie = await login(app);
      const res = await app.request("/api/backup/stream/test", {
        method: "POST",
        ...json(cookie, BODY),
      });
      expect(res.status).toBe(422);
      expect(await res.json()).toMatchObject({
        error: { code: "backup.stream_test_failed", params: { reason } },
      });
    },
  );

  it("Test reports a bucket that gives no answer at all as unreachable, not as refused", async () => {
    const { app } = harness({
      probe: vi.fn(async () => {
        throw new AppError("backup.stream_request_failed", {
          operation: "put",
          key: "k",
          status: null,
          name: "ECONNREFUSED",
        });
      }),
    });
    const cookie = await login(app);
    const res = await app.request("/api/backup/stream/test", {
      method: "POST",
      ...json(cookie, BODY),
    });
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: { code: "backup.stream_request_failed" } });
  });

  /** A bucket that never finishes answering: the check ends only when its signal aborts. */
  function stalledProbe() {
    const signals: AbortSignal[] = [];
    let started: () => void = () => {};
    const running = new Promise<void>((resolve) => (started = resolve));
    const probe = vi.fn(
      (_bucket: BucketConfig, signal: AbortSignal) =>
        new Promise<ProbeResult>((_resolve, reject) => {
          signals.push(signal);
          started();
          signal.addEventListener(
            "abort",
            () =>
              reject(
                new AppError("backup.stream_request_failed", {
                  operation: "put",
                  key: "k",
                  status: null,
                  name: "AbortError",
                }),
              ),
            { once: true },
          );
        }),
    );
    return { probe, signals, running };
  }

  it("Test ends a check that outlasts the time limit as a bucket that did not answer", async () => {
    const { probe, signals } = stalledProbe();
    const { app } = harness({ probe, probeLimitMs: 20 });
    const cookie = await login(app);
    const res = await app.request("/api/backup/stream/test", {
      method: "POST",
      ...json(cookie, BODY),
    });
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: { code: "backup.stream_request_failed" } });
    expect(signals).toHaveLength(1);
    expect(signals[0]!.aborted).toBe(true);
  });

  it("Save ends a check that outlasts the time limit and stores nothing", async () => {
    await clearBucket();
    const { probe, signals } = stalledProbe();
    const { app, deps, reload } = harness({ probe, probeLimitMs: 20 });
    const cookie = await login(app);
    const res = await app.request("/api/backup/stream", { method: "PUT", ...json(cookie, BODY) });
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: { code: "backup.stream_request_failed" } });
    expect(signals[0]!.aborted).toBe(true);
    expect(deps.prepareEncryption).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    expect(await storedBucket()).toBeNull();
  });

  it("Save ends an encryption check that outlasts the time limit and stores nothing", async () => {
    await clearBucket();
    const probe = vi.fn<StreamApiDeps["probe"]>(async () => ({ ok: true }));
    const { probe: prepareEncryption, signals } = stalledProbe();
    const { app, reload } = harness({ probe, prepareEncryption, probeLimitMs: 20 });
    const cookie = await login(app);
    const res = await app.request("/api/backup/stream", { method: "PUT", ...json(cookie, BODY) });
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: { code: "backup.stream_request_failed" } });
    expect(signals).toHaveLength(1);
    expect(signals[0]!.aborted).toBe(true);
    // One deadline for the whole of Save's wait on the bucket, not one per check.
    expect(probe.mock.calls[0]![1]).toBe(signals[0]);
    expect(reload).not.toHaveBeenCalled();
    expect(await storedBucket()).toBeNull();
  });

  it("Test stops checking the bucket when the browser drops the request", async () => {
    const { probe, signals, running } = stalledProbe();
    const { app } = harness({ probe, probeLimitMs: 3_600_000 });
    const cookie = await login(app);
    const dropped = new AbortController();
    const pending = app.request("/api/backup/stream/test", {
      method: "POST",
      ...json(cookie, BODY),
      signal: dropped.signal,
    });
    await running;
    expect(signals[0]!.aborted).toBe(false);
    dropped.abort();
    await pending;
    expect(signals[0]!.aborted).toBe(true);
  });

  it("refuses a missing required field by name, before any probe", async () => {
    const { app, deps } = harness();
    const cookie = await login(app);
    const res = await app.request("/api/backup/stream/test", {
      method: "POST",
      ...json(cookie, { ...BODY, region: "" }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { code: "backup.request_invalid", params: { field: "region" } },
    });
    expect(deps.probe).not.toHaveBeenCalled();
  });

  it("refuses an endpoint that is not an http(s) address, before any probe", async () => {
    const { app, deps } = harness();
    const cookie = await login(app);
    const res = await app.request("/api/backup/stream/test", {
      method: "POST",
      ...json(cookie, { ...BODY, endpoint: "s3.example.net" }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { code: "backup.request_invalid", params: { field: "endpoint" } },
    });
    expect(deps.probe).not.toHaveBeenCalled();
  });

  it("Save refuses an address carrying a password as the endpoint, before any probe, and stores nothing", async () => {
    const { app, deps } = harness();
    const cookie = await login(app);
    const res = await app.request("/api/backup/stream", {
      method: "PUT",
      ...json(cookie, {
        ...BODY,
        endpoint: "https://backup-user:endpoint-password@s3.example.net",
      }),
    });
    expect(res.status).toBe(400);
    const answered = await res.text();
    expect(JSON.parse(answered)).toMatchObject({
      error: { code: "backup.request_invalid", params: { field: "endpoint" } },
    });
    expect(answered).not.toContain("endpoint-password");
    expect(deps.probe).not.toHaveBeenCalled();
    expect(await storedBucket()).toBeNull();
  });

  it("refuses a prefix of a single hyphen, which would be stored as no prefix", async () => {
    const { app, deps } = harness();
    const cookie = await login(app);
    const res = await app.request("/api/backup/stream/test", {
      method: "POST",
      ...json(cookie, { ...BODY, prefix: "-" }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { code: "backup.request_invalid", params: { field: "prefix" } },
    });
    expect(deps.probe).not.toHaveBeenCalled();
  });

  // Litestream refuses these when the copy starts; Test and Save refuse them first, with no
  // bucket contacted.
  it.each([
    ["bucket", { bucket: "Venue_Copy" }],
    ["prefix", { prefix: "waitron/../other" }],
  ] as const)(
    "Test and Save refuse settings Litestream cannot use, naming the %s, before any probe",
    async (field, change) => {
      await clearBucket();
      const { app, deps } = harness();
      const cookie = await login(app);
      for (const [method, path] of [
        ["POST", "/api/backup/stream/test"],
        ["PUT", "/api/backup/stream"],
      ] as const) {
        const res = await app.request(path, { method, ...json(cookie, { ...BODY, ...change }) });
        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({
          error: { code: "backup.stream_config_unsafe", params: { field } },
        });
      }
      expect(deps.probe).not.toHaveBeenCalled();
      expect(await storedBucket()).toBeNull();
    },
  );

  it("Test names a provider block on customer keys", async () => {
    const { app } = harness({
      prepareEncryption: async () => ({
        ok: false,
        reason: "encryption_blocked",
        detail: "private provider reply",
      }),
    });
    const cookie = await login(app);
    const response = await app.request("/api/backup/stream/test", {
      method: "POST",
      ...json(cookie, BODY),
    });
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      error: { code: "backup.stream_test_failed", params: { reason: "encryption_blocked" } },
    });
  });

  it.each(["encryption_unavailable", "encryption_ignored"] as const)(
    "Save refuses %s before minting, sealing or saving anything",
    async (reason) => {
      await clearBucket();
      const { app, deps, order } = harness({
        prepareEncryption: vi.fn(async () => ({
          ok: false as const,
          reason,
          detail: "private provider reply",
        })),
      });
      const cookie = await login(app);
      const test = await app.request("/api/backup/stream/test", {
        method: "POST",
        ...json(cookie, BODY),
      });
      expect(test.status).toBe(422);
      expect(await test.json()).toEqual({
        error: { code: "backup.stream_test_failed", params: { reason } },
      });
      const res = await app.request("/api/backup/stream", { method: "PUT", ...json(cookie, BODY) });
      expect(res.status).toBe(422);
      expect(await res.json()).toEqual({
        error: { code: "backup.stream_test_failed", params: { reason } },
      });
      expect(deps.prepareEncryption).toHaveBeenCalledWith(BUCKET, expect.any(AbortSignal), "save");
      expect(order).toEqual([]);
      expect(await storedBucket()).toBeNull();
    },
  );

  it("Test uses the probe deadline in test mode without a fresh sign-in", async () => {
    const { app, deps } = harness();
    const cookie = await login(app);
    await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, cookie, false));
    const res = await app.request("/api/backup/stream/test", {
      method: "POST",
      ...json(cookie, BODY),
    });
    expect(res.status).toBe(200);
    expect(deps.prepareEncryption).toHaveBeenCalledExactlyOnceWith(
      BUCKET,
      vi.mocked(deps.probe).mock.calls[0]![1],
      "test",
    );
  });

  it("Save refuses a bucket that fails the probe and stores nothing", async () => {
    await clearBucket();
    const { app, deps, reload } = harness({
      probe: vi.fn(async () => ({
        ok: false as const,
        reason: "write_failed" as const,
        detail: "403",
      })),
    });
    const cookie = await login(app);
    const res = await app.request("/api/backup/stream", { method: "PUT", ...json(cookie, BODY) });
    expect(res.status).toBe(422);
    expect(deps.prepareEncryption).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    expect(await storedBucket()).toBeNull();
  });

  it("Save refreshes the locked row, seals the bucket, then starts streaming", async () => {
    await clearBucket();
    const { app, deps, key, order, seenByReload } = harness();
    vi.spyOn(deps.stream, "status").mockReturnValue({
      ...STREAMING,
      pruneBlockedSince: "2026-09-15T11:00:00.000Z",
    });
    const cookie = await login(app);
    const res = await app.request("/api/backup/stream", { method: "PUT", ...json(cookie, BODY) });
    expect(res.status).toBe(200);
    const events = await readActivityForSubject(suite.db, {
      kind: "credential",
      id: STREAM_PURPOSE,
    });
    const manager = suite.db.all<{ id: string }>(
      sql`select id from persons where email = ${MANAGER_EMAIL}`,
    )[0]!;
    expect(events.at(-1)).toMatchObject({
      kind: "credentials.saved",
      personId: manager.id,
      data: { keyVersion: 1 },
    });

    expect(key.value).toBe(HELD_KEY);
    // The row must be locked under the key BEFORE the first generation opens, or a rebuild from
    // that generation finds no row to unlock.
    expect(order).toEqual(["refresh", "put-credential", "reload"]);
    // The reload found the new settings committed.
    expect(seenByReload).toEqual([{ streamId: await readStreamId(suite.db), bucket: BUCKET }]);
    const view = await res.json();
    expect(view).toEqual({
      isPrimary: true,
      configured: true,
      bucket: {
        endpoint: "https://s3.example.net",
        region: "eu-west-1",
        bucket: "venue-copy",
        prefix: "",
        accessKeyId: "AKIAEXAMPLE",
      },
      status: STREAMING,
      recoveryKeySet: true,
      keyFingerprint: keyFingerprint(key.value!),
      revision: expect.stringMatching(/^[0-9a-f]{16}$/),
    });
    expect(JSON.stringify(view)).not.toContain(BODY.secretAccessKey);
    expect(await storedBucket()).toEqual({
      accessKeyId: BODY.accessKeyId,
      secretAccessKey: BODY.secretAccessKey,
    });
    expect((await readSettings(suite.db, BACKUP_SETTINGS)).doc.stream).toMatchObject({
      endpoint: "https://s3.example.net",
      prefix: "",
    });
  });

  it("keeps the document's stream id when settings are removed and saved at a different prefix", async () => {
    await clearBucket();
    await withTransaction(suite.db, (tx) => saveVenueFields(tx, { streamId: null }, null));
    const { app } = harness();
    const cookie = await login(app);
    const saved = await app.request("/api/backup/stream", { method: "PUT", ...json(cookie, BODY) });
    expect(saved.status).toBe(200);
    const id = await readStreamId(suite.db);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await storedBucket()).not.toHaveProperty("venueId");
    expect(await storedBucket()).not.toHaveProperty("streamId");
    const removed = await app.request("/api/backup/stream", {
      method: "DELETE",
      ...json(cookie, {}),
    });
    expect(removed.status).toBe(200);
    expect(await readStreamId(suite.db)).toBe(id);
    const readded = await app.request("/api/backup/stream", {
      method: "PUT",
      ...json(cookie, { ...BODY, prefix: "other/" }),
    });
    expect(readded.status).toBe(200);
    expect(await readStreamSettings(suite.db, RING)).toEqual({
      streamId: id,
      bucket: { ...BUCKET, prefix: "other/" },
    });
  });

  it("Save keeps an existing recovery key", async () => {
    const { app, key } = harness({}, "recovery-key-one-strong");
    const cookie = await login(app);
    const res = await app.request("/api/backup/stream", { method: "PUT", ...json(cookie, BODY) });
    expect(res.status).toBe(200);
    expect(key.value).toBe("recovery-key-one-strong");
  });

  it.each(["endpoint", "stream"])("repairs or removes missing %s", async (field) => {
    await withTransaction(suite.db, (tx) => writeStreamSettings(tx, RING, BUCKET, null));
    if (field === "endpoint") await omitStoredStreamField(suite.db, RING, "endpoint");
    else
      await withTransaction(suite.db, async (tx) => {
        const saved = await readSettings(tx, BACKUP_SETTINGS);
        await saveSettings(tx, BACKUP_SETTINGS, {
          doc: { ...saved.doc, stream: null },
          expectedRevision: saved.revision,
          personId: null,
        });
      });
    const { app } = harness();
    const cookie = await login(app);
    const broken = await app.request("/api/backup/stream", { headers: { cookie } });
    expect(broken.status).toBe(200);
    expect(await broken.json()).toMatchObject({ configured: true, bucket: null });

    const repaired = await app.request("/api/backup/stream", {
      method: "PUT",
      ...json(cookie, BODY),
    });
    expect(repaired.status).toBe(200);
    expect(await repaired.json()).toMatchObject({
      configured: true,
      bucket: { endpoint: BUCKET.endpoint },
    });
    const turnedOff = await app.request("/api/backup/stream", {
      method: "DELETE",
      headers: { cookie },
    });
    expect(turnedOff.status).toBe(200);
    expect(await turnedOff.json()).toMatchObject({ configured: false, bucket: null });
  });

  it.each(["decrypt", "version", "payload"])(
    "reads repairable %s credentials without exposing secrets",
    async (broken) => {
      await withTransaction(suite.db, (tx) => writeStreamSettings(tx, RING, BUCKET, null));
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", RING_KEY, iv);
      cipher.setAAD(Buffer.from(STREAM_PURPOSE, "utf8"));
      const ciphertext = Buffer.concat([cipher.update("not json", "utf8"), cipher.final()]);
      await withTransaction(suite.db, (tx) =>
        tx
          .update(venueCredentials)
          .set(
            broken === "version"
              ? { keyVersion: 99 }
              : broken === "decrypt"
                ? { ciphertext: Buffer.alloc(16) }
                : { ciphertext, iv, authTag: cipher.getAuthTag() },
          )
          .where(eq(venueCredentials.purpose, STREAM_PURPOSE)),
      );
      const { app } = harness();
      const cookie = await login(app);
      const response = await app.request("/api/backup/stream", { headers: { cookie } });
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body).toMatchObject({ configured: true, bucket: null });
      expect(body.revision).toEqual(expect.any(String));
      expect(JSON.stringify(body)).not.toContain(BUCKET.secretAccessKey);
    },
  );

  it("does not present an unexpected credential-read failure as repairable settings", async () => {
    await withTransaction(suite.db, (tx) => writeStreamSettings(tx, RING, BUCKET, null));
    const { app } = harness();
    const cookie = await login(app);
    credentialWrites.afterGet = async () => {
      throw new Error("unexpected read failure");
    };
    try {
      const response = await app.request("/api/backup/stream", { headers: { cookie } });
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: { code: "server.internal" } });
    } finally {
      credentialWrites.afterGet = async () => {};
    }
  });

  it("Save with no key held is refused, with nothing probed, sealed or stored", async () => {
    await clearBucket();
    const { app, deps, reload } = harness({}, null);
    const cookie = await login(app);
    const test = await app.request("/api/backup/stream/test", {
      method: "POST",
      ...json(cookie, BODY),
    });
    expect(test.status).toBe(409);
    expect(await test.json()).toMatchObject({ error: { code: "backup.recovery_key_missing" } });
    const res = await app.request("/api/backup/stream", { method: "PUT", ...json(cookie, BODY) });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "backup.recovery_key_missing" } });
    expect(deps.probe).not.toHaveBeenCalled();
    expect(deps.sealedState.refresh).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    expect(await storedBucket()).toBeNull();
  });

  it("two Saves at once both succeed", async () => {
    await clearBucket();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let probes = 0;
    const { app, reload } = harness({
      probe: vi.fn(async () => {
        probes += 1;
        if (probes === 2) release();
        await gate;
        return { ok: true as const };
      }),
    });
    // A reload still running when the other Save's reload arrives is refused by the real host.
    let reloading = false;
    reload.mockImplementation(async () => {
      if (reloading) throw new AppError("backup.reload_in_progress", {});
      reloading = true;
      await new Promise((resolve) => setTimeout(resolve, 20));
      reloading = false;
    });
    const cookie = await login(app);
    const [first, second] = await Promise.all([
      app.request("/api/backup/stream", { method: "PUT", ...json(cookie, BODY) }),
      app.request("/api/backup/stream", { method: "PUT", ...json(cookie, BODY) }),
    ]);
    expect([first.status, second.status]).toEqual([200, 200]);
  });

  // As `apply` and `rotate` refuse to write backup.env on such a box.

  it("Save reuses the held recovery key", async () => {
    await clearBucket();
    const { app, reload } = harness({}, "recovery-key-one-strong");
    const cookie = await login(app);
    const res = await app.request("/api/backup/stream", { method: "PUT", ...json(cookie, BODY) });
    expect(res.status).toBe(200);
    expect(reload).toHaveBeenCalledTimes(1);
    expect((await readStreamSettings(suite.db, RING))?.bucket).toMatchObject({
      bucket: BUCKET.bucket,
    });
  });

  /** A queue held shut by an earlier turn, and a promise that settles once a request joins it. */
  function heldTurns() {
    const inner = createTurns();
    let release!: () => void;
    const held = inner(() => new Promise<void>((resolve) => (release = resolve)));
    let joined!: () => void;
    const waiting = new Promise<void>((resolve) => (joined = resolve));
    const turns: Turns = (body) => {
      joined();
      return inner(body);
    };
    return { turns, waiting, release: () => (release(), held) };
  }

  it("Save is refused when this node stops being the primary while it waits its turn", async () => {
    await clearBucket();
    const queue = heldTurns();
    let primary = true;
    const { app, deps, reload } = harness(
      { isPrimary: () => primary, turns: queue.turns },
      "recovery-key-one-strong",
    );
    const cookie = await login(app);
    const pending = app.request("/api/backup/stream", { method: "PUT", ...json(cookie, BODY) });
    await Promise.race([queue.waiting, pending]);
    primary = false;
    await queue.release();
    const res = await pending;
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "backup.not_primary" } });
    expect(deps.sealedState.refresh).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    expect(await storedBucket()).toBeNull();
  });

  it("switching off is refused when this node stops being the primary while it waits its turn", async () => {
    await withTransaction(suite.db, (tx) => writeStreamSettings(tx, RING, BUCKET, null));
    const queue = heldTurns();
    let primary = true;
    const { app, reload } = harness({ isPrimary: () => primary, turns: queue.turns });
    const cookie = await login(app);
    const pending = app.request("/api/backup/stream", { method: "DELETE", headers: { cookie } });
    await Promise.race([queue.waiting, pending]);
    primary = false;
    await queue.release();
    const res = await pending;
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "backup.not_primary" } });
    expect(reload).not.toHaveBeenCalled();
    expect(await storedBucket()).not.toBeNull();
  });

  it("Save is refused on a node that is not the primary, before any probe", async () => {
    const { app, deps } = harness({ isPrimary: () => false });
    const cookie = await login(app);
    const test = await app.request("/api/backup/stream/test", {
      method: "POST",
      ...json(cookie, BODY),
    });
    expect(test.status).toBe(409);
    expect(await test.json()).toMatchObject({ error: { code: "backup.not_primary" } });
    const res = await app.request("/api/backup/stream", { method: "PUT", ...json(cookie, BODY) });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "backup.not_primary" } });
    expect(deps.probe).not.toHaveBeenCalled();
  });

  it("refuses bucket settings while a pair link exists, saving nothing", async () => {
    await clearBucket();
    await withNodeTransaction(suite.node, (tx) =>
      writePairLinkTx(tx, RING, nodeId, {
        role: "streams",
        state: "pending",
        peerNodeId: "00000000-0000-4000-8000-0000000000aa",
        peerPublicKey: "pub",
        storeUrl: "https://box-7777.waitron.local:7443",
        venueId: VENUE_ID,
        accessKeyId: "spare-access-key",
        secretAccessKey: "spare-secret-key",
      }),
    );
    try {
      const { app, deps, reload } = harness({}, "recovery-key-one-strong");
      const cookie = await login(app);
      const test = await app.request("/api/backup/stream/test", {
        method: "POST",
        ...json(cookie, BODY),
      });
      expect(test.status).toBe(409);
      expect(await test.json()).toMatchObject({ error: { code: "backup.spare_stream_active" } });
      const res = await app.request("/api/backup/stream", { method: "PUT", ...json(cookie, BODY) });
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ error: { code: "backup.spare_stream_active" } });
      expect(deps.probe).not.toHaveBeenCalled();
      expect(reload).not.toHaveBeenCalled();
      expect(await storedBucket()).toBeNull();
    } finally {
      await withNodeTransaction(suite.node, (tx) => deletePairLinkTx(tx, nodeId));
    }
  });

  it("refuses bucket settings when a pair link commits during the probe, saving nothing", async () => {
    await clearBucket();
    const { app, reload } = harness(
      {
        probe: vi.fn(async () => {
          await withNodeTransaction(suite.node, (tx) =>
            writePairLinkTx(tx, RING, nodeId, {
              role: "streams",
              state: "pending",
              peerNodeId: "00000000-0000-4000-8000-0000000000aa",
              peerPublicKey: "pub",
              storeUrl: "https://box-7777.waitron.local:7443",
              venueId: VENUE_ID,
              accessKeyId: "spare-access-key",
              secretAccessKey: "spare-secret-key",
            }),
          );
          return { ok: true as const };
        }),
      },
      "recovery-key-one-strong",
    );
    try {
      const cookie = await login(app);
      const res = await app.request("/api/backup/stream", { method: "PUT", ...json(cookie, BODY) });
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ error: { code: "backup.spare_stream_active" } });
      expect(reload).not.toHaveBeenCalled();
      expect(await storedBucket()).toBeNull();
    } finally {
      await withNodeTransaction(suite.node, (tx) => deletePairLinkTx(tx, nodeId));
    }
  });

  it("waits at its final step for a join that holds node.db's lock, then refuses the link it wrote", async () => {
    await clearBucket();
    // The join's shape: under node.db's lock it has checked for bucket settings and found none,
    // and writes its link only once released.
    let entered!: () => void;
    let release!: () => void;
    const ready = new Promise<void>((resolve) => (entered = resolve));
    const gate = new Promise<void>((resolve) => (release = resolve));
    const joining = withNodeTransaction(suite.node, async (tx) => {
      entered();
      await gate;
      await writePairLinkTx(tx, RING, nodeId, {
        role: "streams",
        state: "pending",
        peerNodeId: "00000000-0000-4000-8000-0000000000aa",
        peerPublicKey: "pub",
        storeUrl: "https://box-7777.waitron.local:7443",
        venueId: VENUE_ID,
        accessKeyId: "spare-access-key",
        secretAccessKey: "spare-secret-key",
      });
    });
    await ready;
    const { app, deps, reload } = harness({}, "recovery-key-one-strong");
    // A save that stored its settings without waiting for the lock releases the join at once, so
    // the join's link lands after them; one that waits is released by the timer.
    credentialWrites.onPut = () => release();
    try {
      const cookie = await login(app);
      const saving = app.request("/api/backup/stream", { method: "PUT", ...json(cookie, BODY) });
      await vi.waitFor(() => expect(deps.sealedState.refresh).toHaveBeenCalled());
      setTimeout(release, 50);
      const res = await saving;
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ error: { code: "backup.spare_stream_active" } });
      expect(reload).not.toHaveBeenCalled();
      expect(await storedBucket()).toBeNull();
    } finally {
      release();
      await joining;
      await withNodeTransaction(suite.node, (tx) => deletePairLinkTx(tx, nodeId));
    }
  });

  it("switching off removes the bucket and stops streaming", async () => {
    const { app, reload, seenByReload } = harness({}, "recovery-key-one-strong");
    const cookie = await login(app);
    await withTransaction(suite.db, (tx) => writeArchiveSettings(tx, RING, ARCHIVES, null));
    const archive = (await readSettings(suite.db, BACKUP_SETTINGS)).doc.archive;
    await app.request("/api/backup/stream", { method: "PUT", ...json(cookie, BODY) });
    const res = await app.request("/api/backup/stream", { method: "DELETE", headers: { cookie } });
    expect(res.status).toBe(200);
    const manager = suite.db.all<{ id: string }>(
      sql`select id from persons where email = ${MANAGER_EMAIL}`,
    )[0]!;
    expect(
      (await readActivityForSubject(suite.db, { kind: "credential", id: STREAM_PURPOSE })).at(-1),
    ).toMatchObject({ kind: "credentials.removed", personId: manager.id });

    expect(await res.json()).toMatchObject({ configured: false, bucket: null });
    expect(reload).toHaveBeenCalledTimes(2);
    // The second reload found the settings already gone.
    expect(seenByReload.at(-1)).toBeNull();
    expect(await storedBucket()).toBeNull();
    expect((await readSettings(suite.db, BACKUP_SETTINGS)).doc).toEqual({ archive, stream: null });
    await withTransaction(suite.db, (tx) => storeArchivePart(tx, null));
  });

  // A key under the archive's length floor still counts as held, as the backup routes count it.
  it("reads and switches off on a box whose recovery key is too short", async () => {
    const { app } = harness({
      readRecoveryKey: async () => {
        throw new AppError("backup.recovery_key_too_short", { min: 12 });
      },
    });
    const cookie = await login(app);
    const read = await app.request("/api/backup/stream", { headers: { cookie } });
    expect(read.status).toBe(200);
    expect(await read.json()).toMatchObject({ recoveryKeySet: true, keyFingerprint: null });
    const off = await app.request("/api/backup/stream", { method: "DELETE", headers: { cookie } });
    expect(off.status).toBe(200);
    expect(await off.json()).toMatchObject({ configured: false, recoveryKeySet: true });
  });

  it("Save on a box whose recovery key is too short is refused with that code, writing no key", async () => {
    await clearBucket();
    const { app, reload } = harness({
      readRecoveryKey: async () => {
        throw new AppError("backup.recovery_key_too_short", { min: 12 });
      },
    });
    const cookie = await login(app);
    const res = await app.request("/api/backup/stream", { method: "PUT", ...json(cookie, BODY) });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      error: { code: "backup.recovery_key_too_short", params: { min: 12 } },
    });
    expect(reload).not.toHaveBeenCalled();
    expect(await storedBucket()).toBeNull();
  });

  it("switching off is refused on a node that is not the primary", async () => {
    const { app, reload } = harness({ isPrimary: () => false });
    const cookie = await login(app);
    const res = await app.request("/api/backup/stream", { method: "DELETE", headers: { cookie } });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "backup.not_primary" } });
    expect(reload).not.toHaveBeenCalled();
  });

  it("a Save changing only a secret, bucket or prefix moves the revision, which reveals no secret or ciphertext", async () => {
    await clearBucket();
    const { app } = harness({}, "recovery-key-one-strong");
    const cookie = await login(app);
    const read = async () =>
      (await app.request("/api/backup/stream", { headers: { cookie } })).json();
    expect((await read()).revision).toBeNull();
    expect(
      (await app.request("/api/backup/stream", { method: "PUT", ...json(cookie, BODY) })).status,
    ).toBe(200);
    const first = (await read()).revision;
    expect(first).toMatch(/^[0-9a-f]{16}$/);
    const newSecret = "another-secret-9876543210abcdef";
    const res = await app.request("/api/backup/stream", {
      method: "PUT",
      ...json(cookie, { ...BODY, secretAccessKey: newSecret }),
    });
    expect(res.status).toBe(200);
    const view = await res.json();
    expect(view.revision).toMatch(/^[0-9a-f]{16}$/);
    expect(view.revision).not.toBe(first);
    const rows = await suite.db.execute<{ blob: Uint8Array }>(
      sql`select ciphertext as blob from venue_credentials where purpose = ${STREAM_PURPOSE}`,
    );
    const ciphertext = Buffer.from(rows.rows[0]!.blob);
    const text = JSON.stringify(view);
    expect(text).not.toContain(newSecret);
    expect(text).not.toContain(BODY.secretAccessKey);
    expect(text).not.toContain(ciphertext.toString("hex"));
    expect(text).not.toContain(ciphertext.toString("base64"));
    let previous = view.revision;
    for (const change of [{ bucket: "other-copy" }, { prefix: "different/" }]) {
      const saved = await app.request("/api/backup/stream", {
        method: "PUT",
        ...json(cookie, { ...BODY, secretAccessKey: newSecret, ...change }),
      });
      expect(saved.status).toBe(200);
      const next = (await saved.json()).revision;
      expect(next).not.toBe(previous);
      previous = next;
    }
  });

  it("the settings view pairs the settings it shows with their own revision, while a Save lands", async () => {
    await clearBucket();
    const { app } = harness({}, "recovery-key-one-strong");
    const cookie = await login(app);
    expect(
      (await app.request("/api/backup/stream", { method: "PUT", ...json(cookie, BODY) })).status,
    ).toBe(200);
    const before = await (await app.request("/api/backup/stream", { headers: { cookie } })).json();
    let reading!: () => void;
    const readDone = new Promise<void>((resolve) => (reading = resolve));
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    credentialWrites.afterGet = async () => {
      credentialWrites.afterGet = async () => {};
      reading();
      await gate;
    };
    let write: Promise<unknown> | undefined;
    try {
      const pending = app.request("/api/backup/stream", { headers: { cookie } });
      await readDone;
      // Started from outside the view's read, as another request's Save would be.
      write = withTransaction(suite.db, (tx) =>
        writeStreamSettings(tx, RING, { ...BUCKET, bucket: "moved-copy" }, null),
      );
      await new Promise((resolve) => setTimeout(resolve, 200));
      release();
      const shown = await (await pending).json();
      await write;
      expect(shown.bucket.bucket).toBe("venue-copy");
      expect(shown.revision).toBe(before.revision);
      // Control: the write did land, under a revision of its own.
      const after = await (await app.request("/api/backup/stream", { headers: { cookie } })).json();
      expect(after.bucket.bucket).toBe("moved-copy");
      expect(after.revision).not.toBe(before.revision);
    } finally {
      credentialWrites.afterGet = async () => {};
      release();
      await write?.catch(() => {});
      await clearBucket();
    }
  });

  describe("with archives held in a bucket", () => {
    const archiveBucket: BucketConfig = {
      ...BUCKET,
      prefix: "archives/",
      secretAccessKey: "archive-secret-0123456789",
    };

    async function holdArchive(): Promise<void> {
      await withTransaction(suite.db, (tx) =>
        writeArchiveSettings(
          tx,
          RING,
          {
            enabled: true,
            destinations: [{ kind: "s3", id: "bucket", bucket: archiveBucket }],
            schedule: { kind: "interval", ms: 3_600_000 },
            retention: { count: 7, days: 30 },
            destinationTimeoutMs: 900_000,
          },
          null,
        ),
      );
    }

    async function dropArchive(): Promise<void> {
      await withTransaction(suite.db, (tx) => storeArchivePart(tx, null));
      await withTransaction(suite.db, (tx) =>
        deleteCredential(tx, { personId: null, purpose: ARCHIVE_PURPOSE }),
      );
    }

    it("Save refuses a stream folder overlapping the held archive folder, before any probe", async () => {
      await clearBucket();
      await holdArchive();
      try {
        const { app, deps, reload } = harness({}, "recovery-key-one-strong");
        const cookie = await login(app);
        const test = await app.request("/api/backup/stream/test", {
          method: "POST",
          ...json(cookie, { ...BODY, prefix: `archives/${VENUE_ID}` }),
        });
        expect(test.status).toBe(400);
        expect(await test.json()).toMatchObject({
          error: { code: "backup.archive_namespace_overlap" },
        });
        const res = await app.request("/api/backup/stream", {
          method: "PUT",
          ...json(cookie, { ...BODY, prefix: `archives/${VENUE_ID}` }),
        });
        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({
          error: { code: "backup.archive_namespace_overlap" },
        });
        expect(deps.probe).not.toHaveBeenCalled();
        expect(deps.prepareEncryption).not.toHaveBeenCalled();
        expect(reload).not.toHaveBeenCalled();
        expect(await storedBucket()).toBeNull();

        const apart = await app.request("/api/backup/stream", {
          method: "PUT",
          ...json(cookie, { ...BODY, prefix: "stream/" }),
        });
        expect(apart.status).toBe(200);
      } finally {
        await dropArchive();
        await clearBucket();
      }
    });

    const OVERLAPPING = { ...BODY, prefix: `archives/${VENUE_ID}` };

    it("Save refuses a stream folder that an archive stored while Save tested its bucket overlaps", async () => {
      await clearBucket();
      let probing!: () => void;
      const probed = new Promise<void>((resolve) => (probing = resolve));
      let finishProbe!: () => void;
      const probeHeld = new Promise<void>((resolve) => (finishProbe = resolve));
      const { app, reload } = harness(
        {
          probe: vi.fn(async () => {
            probing();
            await probeHeld;
            return { ok: true as const };
          }),
        },
        "recovery-key-one-strong",
      );
      const cookie = await login(app);
      try {
        const pending = app.request("/api/backup/stream", {
          method: "PUT",
          ...json(cookie, OVERLAPPING),
        });
        await probed;
        await holdArchive();
        finishProbe();
        const res = await pending;
        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({
          error: { code: "backup.archive_namespace_overlap" },
        });
        expect(reload).not.toHaveBeenCalled();
        expect(await storedBucket()).toBeNull();
      } finally {
        finishProbe();
        await dropArchive();
        await clearBucket();
      }
    });

    /** Bypasses payload validation to exercise malformed sealed bucket keys. */
    async function storeRawArchive(plaintext: string): Promise<void> {
      await withTransaction(suite.db, (tx) =>
        putCredential(tx, RING, {
          personId: null,
          purpose: ARCHIVE_PURPOSE,
          value: { accessKeyId: "A", secretAccessKey: "S" },
        }),
      );
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", RING_KEY, iv);
      cipher.setAAD(Buffer.from(ARCHIVE_PURPOSE, "utf8"));
      const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
      await withTransaction(suite.db, (tx) =>
        tx
          .update(venueCredentials)
          .set({ ciphertext, iv, authTag: cipher.getAuthTag() })
          .where(eq(venueCredentials.purpose, ARCHIVE_PURPOSE)),
      );
    }

    const sealedUnder = (version: string) => async () => {
      const other = loadKeyRing({
        WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 9).toString("base64"),
        WAITRON_CREDENTIALS_KEY_VERSION: version,
      });
      await withTransaction(suite.db, (tx) =>
        putCredential(tx, other, {
          personId: null,
          purpose: ARCHIVE_PURPOSE,
          value: { accessKeyId: "A", secretAccessKey: "S" },
        }),
      );
    };

    // Each stored archive record this server cannot read, and the code a read of it answers.
    const UNREADABLE: [string, () => Promise<void>][] = [
      [
        "backup.archive_settings_invalid",
        () => withTransaction(suite.db, (tx) => storeArchivePart(tx, {})),
      ],
      ["credentials.decrypt_failed", sealedUnder("1")],
      ["credentials.key_version_unknown", sealedUnder("2")],
      ["credentials.malformed_payload", () => storeRawArchive("not json")],
      ["credentials.unusable", () => storeRawArchive("{}")],
    ];

    for (const [code, store] of UNREADABLE) {
      it(`a dashboard record that cannot be read refuses Save with the backup routes' status (${code})`, async () => {
        await clearBucket();
        await store();
        try {
          await expect(readArchiveSettings(suite.db, RING)).rejects.toMatchObject({ code });
          const { app, deps, reload } = harness({}, "recovery-key-one-strong");
          const cookie = await login(app);
          const res = await app.request("/api/backup/stream", {
            method: "PUT",
            ...json(cookie, BODY),
          });
          expect(res.status).toBe(500);
          expect(await res.json()).toMatchObject({
            error: { code: "backup.archive_settings_unreadable", params: { reason: code } },
          });
          expect(deps.probe).not.toHaveBeenCalled();
          expect(reload).not.toHaveBeenCalled();
          expect(await storedBucket()).toBeNull();
        } finally {
          await dropArchive();
          await clearBucket();
        }
      });
    }

    it("Save replaces stored bucket copy settings that cannot be read", async () => {
      await clearBucket();
      await withTransaction(suite.db, (tx) => writeStreamSettings(tx, RING, BUCKET, null));
      await withTransaction(suite.db, (tx) =>
        tx
          .update(venueCredentials)
          .set({ authTag: randomBytes(16) })
          .where(eq(venueCredentials.purpose, STREAM_PURPOSE)),
      );
      try {
        await expect(storedBucket()).rejects.toMatchObject({ code: "credentials.decrypt_failed" });
        const { app } = harness({}, "recovery-key-one-strong");
        const cookie = await login(app);
        const res = await app.request("/api/backup/stream", {
          method: "PUT",
          ...json(cookie, { ...BODY, bucket: "replacement-copy" }),
        });
        expect(res.status).toBe(200);
        expect((await readStreamSettings(suite.db, RING))?.bucket).toMatchObject({
          bucket: "replacement-copy",
        });
      } finally {
        await clearBucket();
      }
    });
  });

  describe("starting the bucket copy again", () => {
    const STOPPED: StreamStatus = { ...STREAMING, state: "off", reason: "supervisor_failed" };

    async function storeBucketSettings(): Promise<void> {
      await withTransaction(suite.db, (tx) => writeStreamSettings(tx, RING, BUCKET, null));
    }

    it("refuses without a manager session", async () => {
      const { app, reload } = harness();
      const res = await app.request("/api/backup/stream/restart", { method: "POST" });
      expect(res.status).toBe(401);
      expect(await res.json()).toMatchObject({ error: { code: "management_session.required" } });
      expect(reload).not.toHaveBeenCalled();
    });

    it("restarts a copy that stopped by itself and answers the new view", async () => {
      await storeBucketSettings();
      try {
        let status: StreamStatus = STOPPED;
        const reload = vi.fn(async () => {
          status = STREAMING;
        });
        const { app } = harness({ stream: { reload, status: () => status } });
        const cookie = await login(app);
        const res = await app.request("/api/backup/stream/restart", {
          method: "POST",
          headers: { cookie },
        });
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ status: { state: "streaming", reason: null } });
        expect(reload).toHaveBeenCalledOnce();
      } finally {
        await clearBucket();
      }
    });

    it("keeps the saved location until the writer accepts a switch to Cloud", async () => {
      await storeBucketSettings();
      try {
        const reload = vi.fn(async (write?: () => Promise<void>, destination?: "cloud") => {
          expect(destination).toBe("cloud");
          expect((await readStreamSettings(suite.db, RING))?.bucket.bucket).toBe(BUCKET.bucket);
          await write!();
        });
        const { app } = harness({ stream: { reload, status: () => STREAMING } });
        const cookie = await login(app);
        const save = () =>
          app.request("/api/backup/stream?destination=cloud", {
            method: "DELETE",
            headers: { cookie },
          });
        reload.mockRejectedValueOnce(new AppError("cloud.unavailable", {}));
        expect((await save()).status).toBe(503);
        reload.mockClear();
        expect((await save()).status).toBe(200);
        expect(reload).toHaveBeenCalledOnce();
        expect(await readStreamSettings(suite.db, RING)).toBeNull();
      } finally {
        await clearBucket();
      }
    });

    it("offers Cloud while the current copy still uses personal storage", async () => {
      await storeBucketSettings();
      try {
        const { app } = harness({
          stream: { reload: vi.fn(), status: () => STREAMING, cloudAvailable: async () => true },
        });
        const cookie = await login(app);
        const res = await app.request("/api/backup/stream", { headers: { cookie } });
        expect(await res.json()).toMatchObject({
          cloudAvailable: true,
          bucket: { bucket: BUCKET.bucket },
        });
      } finally {
        await clearBucket();
      }
    });

    it("restarts the Cloud copy without personal storage credentials", async () => {
      await clearBucket();
      const reload = vi.fn(async () => {});
      const { app } = harness({
        stream: { reload, status: () => ({ ...STOPPED, toCloud: true as const }) },
      });
      const cookie = await login(app);
      const response = await app.request("/api/backup/stream/restart", {
        method: "POST",
        headers: { cookie },
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        configured: true,
        bucket: null,
        revision: null,
        status: { toCloud: true },
      });
      expect(reload).toHaveBeenCalledOnce();
    });

    it("is refused when no bucket copy is set up", async () => {
      await clearBucket();
      const reload = vi.fn(async () => {});
      const { app } = harness({ stream: { reload, status: () => ({ state: "off" }) } });
      const cookie = await login(app);
      const res = await app.request("/api/backup/stream/restart", {
        method: "POST",
        headers: { cookie },
      });
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ error: { code: "backup.stream_not_configured" } });
      expect(reload).not.toHaveBeenCalled();
    });

    it.each(["pointer_changed", "pointer_newer_term"])(
      "will not start copying over another box's copy (%s)",
      async (reason) => {
        await storeBucketSettings();
        try {
          const reload = vi.fn(async () => {});
          const { app } = harness({
            stream: { reload, status: () => ({ ...STREAMING, state: "refused", reason }) },
          });
          const cookie = await login(app);
          const res = await app.request("/api/backup/stream/restart", {
            method: "POST",
            headers: { cookie },
          });
          expect(res.status).toBe(409);
          expect(await res.json()).toMatchObject({
            error: { code: "backup.stream_held_by_another_box" },
          });
          expect(reload).not.toHaveBeenCalled();
        } finally {
          await clearBucket();
        }
      },
    );

    it("is refused on a node that is not the primary", async () => {
      const reload = vi.fn(async () => {});
      const { app } = harness({
        isPrimary: () => false,
        stream: { reload, status: () => STOPPED },
      });
      const cookie = await login(app);
      const res = await app.request("/api/backup/stream/restart", {
        method: "POST",
        headers: { cookie },
      });
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ error: { code: "backup.not_primary" } });
      expect(reload).not.toHaveBeenCalled();
    });

    it("is refused when this node stops being the primary while it waits its turn", async () => {
      const queue = heldTurns();
      let primary = true;
      const reload = vi.fn(async () => {});
      const { app } = harness({
        isPrimary: () => primary,
        turns: queue.turns,
        stream: { reload, status: () => STOPPED },
      });
      const cookie = await login(app);
      const pending = app.request("/api/backup/stream/restart", {
        method: "POST",
        headers: { cookie },
      });
      await Promise.race([queue.waiting, pending]);
      primary = false;
      await queue.release();
      const res = await pending;
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ error: { code: "backup.not_primary" } });
      expect(reload).not.toHaveBeenCalled();
    });
  });
});

it.each(["PUT", "DELETE"])(
  "%s stream requires proof before contacting the bucket or changing settings",
  async (method) => {
    const { app, deps, order } = harness();
    const cookie = await login(app);
    await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, cookie, false));
    const response = await app.request("/api/backup/stream", {
      method,
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(BODY),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "management_session.proof_required" },
    });
    expect(deps.probe).not.toHaveBeenCalled();
    expect(order).toEqual([]);
  },
);
