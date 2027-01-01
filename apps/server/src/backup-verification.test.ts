import * as placement from "./backup-data-placement.js";
import * as compression from "./backup-compression.js";
import { AppError } from "@waitron/shared";
import { seedModuleSettings } from "../test/module-settings.js";
import { nodeDumpEntry } from "./testing/node-copy.js";
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { appendFile, cp, mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import * as fs from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ALL_MODULES } from "@waitron/composition";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { modulesWithSets, orderedMigrationSets } from "@waitron/module";
import * as store from "@waitron/store";
import { useVenueDb, type VenueDb } from "@waitron/db/testing/venue-db.js";
import { readCurrentMasterKey, withNodeTransaction } from "@waitron/db";
import {
  establishNodeSigningKey,
  loadKeyRing,
  sealingPublicKey,
  sealNodeSigningKeyTx,
} from "@waitron/credentials";
import { mintSelfSignedServerCert } from "./self-signed-cert.js";
import { buildManifest } from "./backup-manifest.js";
import { packArchive, type ArchiveEntry } from "./backup-archive.js";
import { encryptArtifactAsync } from "./artifact-cipher.js";
import { buildBackupVerificationTarget } from "./backup-verification-target.js";
import {
  backupVerificationRequestDigest,
  readBackupVerificationResult,
  type BackupVerificationRequest,
} from "./backup-verification-protocol.js";
import * as entry from "./backup-verification-entry.js";
import * as archiveReaders from "./backup-verification-archive.js";
import { mintMasterKey } from "./testing/master-key.js";
import { remarked } from "./testing/backup-mark.js";
import { HELD_BACKUP_FRAME, HELD_MASTER_KEY } from "./testing/recovery-key.js";
import { sealNodeState } from "./sealed-state.js";

vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof import("node:fs/promises")>();
  return { ...real, rm: vi.fn(real.rm) };
});
const realFs = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");

const modules = ALL_MODULES.filter(
  (m) => ["core", "fiscal-none", "node"].includes(m.name) || m.tablesIn === "core",
);
const shippedSetNames = new Set(manifestSets().map((set) => set.name));
const setEntries = modules.filter((m) => shippedSetNames.has(m.name));
const sourceNodeId = "20000000-0000-4000-8000-000000000002";
const streamId = "10000000-0000-4000-8000-000000000001";
const capturedAt = "2026-10-20T08:00:00.000Z";
const runtime = { release: "test-release", revision: "a".repeat(40), fingerprint: "b".repeat(64) };
const key = "private-archive-key-sentinel";
const vault = Buffer.alloc(32, 19).toString("base64");
const tls = mintSelfSignedServerCert({
  hostnames: ["waitron.local"],
  ipAddresses: ["127.0.0.1"],
  now: new Date(capturedAt),
});
const recoveryEntries = Object.entries({
  "secrets.env": `WAITRON_CREDENTIALS_KEY=${vault}\nWAITRON_CREDENTIALS_KEY_VERSION=1\n`,
  "trading.env": `WAITRON_NODE_ID=${sourceNodeId}\nWAITRON_ENV=preproduction\n`,
  "tls/ca.crt": tls.caCertPem,
  "tls/ca.key": tls.caKeyPem,
  "tls/server.pem": tls.serverCertPem + tls.serverKeyPem,
}).map(([name, text]) => ({ name: "secrets/" + name, bytes: Buffer.from(text) }));
async function seedSource(db: VenueDb["db"]) {
  db.run(
    `insert into taxpayer (id, country, tax_id, legal_name, created_at) values (1, 'GB', 'private-tax-sentinel', 'Private company sentinel', '2026-10-20T00:00:00Z')`,
  );
  db.run(
    sql`insert into settings (module, version, revision, doc, updated_at) values ('venue', 1, 1, '{"privacyNoticeUrl":null,"privacyEmail":null,"name":"Fixture venue","addressLine1":null,"addressLine2":null,"postalCode":null,"city":null,"province":null,"invoiceLocales":["en"],"contentLanguages":null,"defaultContentLanguage":null,"holidayArea":null,"fiscalTerritory":"ES-common"}', '2026-10-20T08:00:00.000Z'), ('business_day', 1, 1, '{"timeZone":"Europe/Madrid"}', '2026-10-20T08:00:00.000Z') on conflict (module) do nothing`,
  );
  db.run(
    "insert into day_cutover_changes (effective_business_day, day_cutover) values ('2000-01-01', '06:00:00') on conflict (effective_business_day) do nothing",
  );
  await db.run(
    sql`insert into nodes (id, name, created_at) values (${sourceNodeId}, 'Source node', '2026-10-20T00:00:00Z')`,
  );
  db.run(
    `insert into deployment (id, environment, stamped_at) values (1, 'preproduction', '2026-10-20T00:00:00Z')`,
  );
}
const suite = useVenueDb({
  migrations: migrationOptionsFor(orderedMigrationSets(modules), null),
  resetPerTest: false,
  setup: seedSource,
});
const roots: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  vi.mocked(fs.rm).mockImplementation(realFs.rm);
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});
async function fixture(source = { db: suite.db, node: suite.node, modules }) {
  const root = await mkdtemp(join(tmpdir(), "a850-verifier-"));
  roots.push(root);
  const scratchRoot = join(root, "scratch");
  await mkdir(scratchRoot, { mode: 0o700 });
  const databasePath = join(root, "source.db");
  if ((await readCurrentMasterKey(source.db)) === null)
    await mintMasterKey(source.db, { bytes: HELD_MASTER_KEY });
  await establishNodeSigningKey(
    source.db,
    source.node,
    loadKeyRing({ WAITRON_CREDENTIALS_KEY: vault }),
    sourceNodeId,
  );
  await source.db.archiveTo(databasePath);
  const manifest = await buildManifest({
    db: source.db,
    node: source.node,
    modules: source.modules,
    environment: "preproduction",
    now: new Date(capturedAt),
  });
  const entries: ArchiveEntry[] = [
    { name: "manifest.json", bytes: Buffer.from(JSON.stringify(manifest)) },
    { name: "db.dump", bytes: await readFile(databasePath) },
    await nodeDumpEntry(source.node, root),
    ...recoveryEntries
      .filter((entry) => entry.name === "secrets/trading.env")
      .map((e) => ({ ...e })),
    {
      name: "sealed.wsp",
      bytes: sealNodeState(
        recoveryEntries.filter((entry) => entry.name !== "secrets/trading.env"),
        sealingPublicKey(HELD_MASTER_KEY),
      ),
    },
  ];
  const artifactPath = join(root, "input.enc");
  const target = buildBackupVerificationTarget({
    modules: source.modules,
    migrationsRoot: null,
    runtime,
  });
  const request: BackupVerificationRequest = {
    protocol: "backup-data-restore/v1",
    captureId: "capture-1",
    pointId: "capture-1",
    venueId: "venue-1",
    sourceInstallationId: "installation-1",
    sourceNodeId,
    capturedAt,
    archive: {
      sha256: "c".repeat(64),
      bytes: 1,
      manifestVersion: 1,
      environment: "preproduction",
      modules: manifest.modules,
    },
    backupKey: { version: 2, reference: "key-2" },
    target,
    verifierImage: "registry.example/waitron@sha256:" + "d".repeat(64),
    attempt: {
      jobId: "job-1",
      number: 1,
      claimId: "claim-1",
      controllerScope: "controller-1",
      childToken: "child-1",
      deadline: "2026-10-20T08:00:30.000Z",
    },
  };
  return {
    root,
    entries,
    databasePath,
    request,
    deps: {
      artifactPath,
      recoveryKey: { ...request.backupKey, secret: key },
      scratchRoot,
      modules: source.modules,
      migrationsRoot: null as string | null,
      runtime,
      signal: new AbortController().signal,
      now: () => new Date(capturedAt),
    },
  };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;
async function seal(f: Fixture) {
  const bytes = await encryptArtifactAsync(
    packArchive(remarked(f.entries, HELD_BACKUP_FRAME.backupKey)),
    key,
  );
  await writeFile(f.deps.artifactPath, bytes);
  f.request.archive.sha256 = createHash("sha256").update(bytes).digest("hex");
  f.request.archive.bytes = bytes.length;
  return bytes;
}
async function verify(f: Fixture) {
  expect(entry).toHaveProperty("verifyBackupArtifact", expect.any(Function));
  const result = await entry.verifyBackupArtifact(f.request, f.deps);
  expect(result.requestDigest).toBe(backupVerificationRequestDigest(f.request));
  expect(result.attemptToken).toBe("child-1");
  expect(result.targetDigest).toBe(f.request.target.digest);
  expect(result.policyDigest).toBe(f.request.target.policyDigest);
  expect(result.activation).toBe("not_attempted");
  expect(await readdir(f.deps.scratchRoot)).toEqual([]);
  const raw = JSON.stringify(result);
  for (const privateValue of [
    key,
    vault,
    sourceNodeId,
    streamId,
    f.root,
    "private-tax-sentinel",
    "Private company sentinel",
  ])
    expect(raw).not.toContain(privateValue);
  expect(Buffer.byteLength(raw)).toBeLessThanOrEqual(32768);
  return result;
}

describe("complete backup verification", () => {
  it("independently measures consumed encrypted bytes and completes every owner without activation", async () => {
    const f = await fixture();
    const bytes = await seal(f);
    const decode = vi.spyOn(compression, "decodeArchiveFile");
    const result = await verify(f);
    expect(decode.mock.calls[0]?.[2]?.maxBytes).toBe(20 * 1024 ** 3);
    expect(result).toEqual({
      protocol: "backup-data-restore/v1",
      requestDigest: backupVerificationRequestDigest(f.request),
      attemptToken: "child-1",
      measuredArchive: {
        sha256: createHash("sha256").update(bytes).digest("hex"),
        bytes: bytes.length,
      },
      targetDigest: f.request.target.digest,
      policyDigest: f.request.target.policyDigest,
      modules: [
        {
          name: "core",
          semanticsVersion: 1,
          status: "passed",
          checks: [{ code: "data", status: "passed" }],
        },
        {
          name: "fiscal-none",
          semanticsVersion: 1,
          status: "passed",
          checks: [{ code: "not_applicable", status: "passed" }],
        },
        {
          name: "node",
          semanticsVersion: 1,
          status: "passed",
          checks: [{ code: "data", status: "passed" }],
        },
      ],
      status: "passed",
      reason: "none",
      activation: "not_attempted",
    });
    expect(readBackupVerificationResult(JSON.stringify(result), f.request)).toEqual(result);
    expect(await readFile(f.deps.artifactPath)).toEqual(bytes);
  });
  it("passes a box whose signing key is sealed in its node copy and its public key is recorded", async () => {
    const keys = generateKeyPairSync("ed25519");
    const publicKey = keys.publicKey.export({ format: "der", type: "spki" }).toString("base64");
    const privateKey = keys.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64");
    suite.db.run(sql`update nodes set public_key = ${publicKey} where id = ${sourceNodeId}`);
    await withNodeTransaction(suite.node, (tx) =>
      sealNodeSigningKeyTx(
        tx,
        loadKeyRing({ WAITRON_CREDENTIALS_KEY: vault }),
        sourceNodeId,
        privateKey,
      ),
    );
    try {
      const f = await fixture();
      await seal(f);
      const opened: store.BackupQuery[] = [];
      const originalOpen = store.openBackupQuery;
      vi.spyOn(store, "openBackupQuery").mockImplementation(async (input) => {
        const handle = await originalOpen(input);
        if (input instanceof Uint8Array) opened.push(handle.query);
        return handle;
      });
      let shared: store.BackupQuery | null | undefined;
      f.deps.modules = modules.map((m) =>
        m.name !== "node"
          ? m
          : {
              ...m,
              backup: {
                ...m.backup,
                verification: {
                  ...m.backup!.verification!,
                  async verifyRestoredData(context) {
                    shared = (context as typeof context & { nodeCopy?: store.BackupQuery | null })
                      .nodeCopy;
                    return m.backup!.verification!.verifyRestoredData(context);
                  },
                },
              },
            },
      );
      const result = await verify(f);
      expect(opened).toHaveLength(1);
      expect(shared).toBe(opened[0]);
      await expect(shared!.rows("select 1")[Symbol.asyncIterator]().next()).rejects.toThrow();
      expect(result.modules.map((m) => [m.name, m.status])).toEqual([
        ["core", "passed"],
        ["fiscal-none", "passed"],
        ["node", "passed"],
      ]);
      expect(result.status).toBe("passed");
    } finally {
      suite.db.run(sql`update nodes set public_key = null where id = ${sourceNodeId}`);
      suite.node.run(sql`delete from box`);
    }
  });
  it.each(["sha256", "bytes"] as const)(
    "rejects an independently measured %s mismatch before parsing",
    async (field) => {
      const f = await fixture();
      await seal(f);
      if (field === "sha256") f.request.archive.sha256 = "e".repeat(64);
      else f.request.archive.bytes++;
      const result = await verify(f);
      expect(result.status).toBe("invalid");
      expect(result.reason).toBe(
        field === "sha256" ? "archive_digest_mismatch" : "archive_size_mismatch",
      );
      expect(result.measuredArchive).not.toEqual({
        sha256: f.request.archive.sha256,
        bytes: f.request.archive.bytes,
      });
      expect(result.modules).toEqual([]);
    },
  );
  it.each(["wrong", "missing", "version", "reference"])(
    "treats a %s key as unavailable rather than corruption",
    async (kind) => {
      const f = await fixture();
      await seal(f);
      if (kind === "wrong") f.deps.recoveryKey.secret = "wrong-key";
      if (kind === "missing") f.deps.recoveryKey.secret = "";
      if (kind === "version") f.deps.recoveryKey.version++;
      if (kind === "reference") f.deps.recoveryKey.reference = "different-key";
      const result = await verify(f);
      expect(result.status).toBe("unavailable");
      expect(result.reason).toBe(
        kind === "wrong" ? "decryption_unavailable" : "secret_unavailable",
      );
      expect(result.modules).toEqual([]);
      expect(result.measuredArchive === null).toBe(kind !== "wrong");
    },
  );
  it.each(["capturedAt", "sourceNodeId", "environment", "manifestVersion"])(
    "checks archive %s against the request",
    async (field) => {
      const f = await fixture();
      await seal(f);
      if (field === "capturedAt") f.request.capturedAt = "2026-10-20T07:59:59.000Z";
      if (field === "sourceNodeId") f.request.sourceNodeId = "other-node";
      if (field === "environment") f.request.archive.environment = "production";
      if (field === "manifestVersion") f.request.archive.manifestVersion = 2;
      const result = await verify(f);
      expect(result.status).toBe(field === "manifestVersion" ? "unsupported" : "invalid");
      expect(result.reason).toBe(
        field === "manifestVersion" ? "archive_format_unsupported" : "binding_mismatch",
      );
      expect(result.modules).toEqual([]);
    },
  );
  it("refuses the local runtime changing before any input is consumed", async () => {
    const f = await fixture();
    await seal(f);
    f.deps.runtime = { ...runtime, revision: "e".repeat(40) };
    const result = await verify(f);
    expect(result).toMatchObject({
      status: "unsupported",
      reason: "target_incompatible",
      measuredArchive: null,
      modules: [],
    });
  });
  it("does not invent a measurement for an unreadable input", async () => {
    const f = await fixture();
    expect(await verify(f)).toMatchObject({
      status: "unavailable",
      reason: "unexpected",
      measuredArchive: null,
      modules: [],
    });
  });
  it.each(["cancelled", "deadline"])("withholds a result when %s before work", async (reason) => {
    const f = await fixture();
    await seal(f);
    if (reason === "cancelled")
      f.deps.signal = AbortSignal.abort(new Error("private-cancel-sentinel"));
    else f.deps.now = () => new Date(f.request.attempt.deadline);
    expect(await verify(f)).toMatchObject({
      status: "unavailable",
      reason,
      measuredArchive: null,
      modules: [],
    });
  });
  describe("SQLite foreign keys", () => {
    const owners = withRequired([...modules.map((m) => m.name), "staffing", "payments"]);
    const source = useVenueDb({
      migrations: migrationOptionsFor(orderedMigrationSets(owners), null),
      resetPerTest: false,
      setup: seedSource,
    });
    const orphanSeries =
      "insert into invoice_series (id, node_id, code) values ('orphan-series', 'missing', 'ORPHAN')";
    const orphans = [
      ["core", orphanSeries],
      [
        "menu",
        "insert into sections (id, owner_menu_id, internal_name) values ('section', 'missing', 'Starters')",
      ],
      [
        "adjustments",
        "insert into adjustment_lines (id, adjustment_id, line_id, reduction, quantity) values ('a', 'missing', 'l', 1, 1)",
      ],
      [
        "venue-service",
        "insert into department_transfer_destinations (source_department_id, destination_department_id) values ('a', 'missing')",
      ],
      [
        "staffing",
        "insert into staffing_days (id, department_id, season_id, weekday) values ('d', 'missing', 's', 1)",
      ],
      [
        "payments",
        "insert into card_readers (id, provider, provider_ref, name, created_at, held_by_device_id) values ('r', 'stripe', 'ref', 'Reader', '2026-10-20T00:00:00Z', 'missing')",
      ],
    ] as const;
    function plant(file: string, statement: string) {
      const db = new DatabaseSync(file, { enableForeignKeyConstraints: false });
      try {
        db.exec(statement);
      } finally {
        db.close();
      }
    }
    const fixtureOf = () => fixture({ db: source.db, node: source.node, modules: owners });
    it("accepts the same backup with intact references", async () => {
      const f = await fixtureOf();
      await seal(f);
      expect(await verify(f)).toMatchObject({ status: "passed", reason: "none" });
    });
    it.each(orphans)("checks %s on the captured original", async (_, statement) => {
      const f = await fixtureOf();
      plant(f.databasePath, statement);
      f.entries[1] = { name: "db.dump", bytes: await readFile(f.databasePath) };
      await seal(f);
      const place = vi.spyOn(placement, "placeBackupDatabase");
      expect(await verify(f)).toMatchObject({
        status: "invalid",
        reason: "sqlite_integrity",
        modules: [],
      });
      expect(place).not.toHaveBeenCalled();
    });
    it.each(orphans)("checks %s on the placed copy independently", async (_, statement) => {
      const f = await fixtureOf();
      await seal(f);
      const place = placement.placeBackupDatabase;
      vi.spyOn(placement, "placeBackupDatabase").mockImplementation(async (...args) => {
        await place(...args);
        plant(join(args[1].venueDir, store.VENUE_FILE), statement);
      });
      expect(await verify(f)).toMatchObject({
        status: "invalid",
        reason: "sqlite_integrity",
        modules: [],
      });
    });
  });
  it("refuses an archive whose node.dump is not a database", async () => {
    const f = await fixture();
    f.entries[2] = { name: "node.dump", bytes: Buffer.from("not a database") };
    await seal(f);
    expect(await verify(f)).toMatchObject({
      status: "invalid",
      reason: "archive_invalid",
      modules: [],
    });
  });
  it("refuses unclaimed archive data through real compatibility", async () => {
    const f = await fixture();
    f.entries.push({ name: "secrets/unowned.json", bytes: Buffer.from("private-unclaimed") });
    await seal(f);
    expect(await verify(f)).toMatchObject({
      status: "unsupported",
      reason: "target_incompatible",
      modules: [],
    });
  });
  it("input path replacement cannot swap the decrypted bytes", async () => {
    const f = await fixture();
    const original = await seal(f);
    const replacement = await encryptArtifactAsync(Buffer.from("different-private-archive"), key);
    const validate = archiveReaders.validateBackupArtifactFile;
    vi.spyOn(archiveReaders, "validateBackupArtifactFile").mockImplementation(async (input) => {
      await rm(f.deps.artifactPath);
      await writeFile(f.deps.artifactPath, replacement);
      expect(input.artifactPath).not.toBe(f.deps.artifactPath);
      expect(await readFile(input.artifactPath)).toEqual(original);
      return validate(input);
    });
    const result = await verify(f);
    expect(result.status).toBe("passed");
    expect(result.measuredArchive?.bytes).toBe(original.length);
    expect(await readFile(f.deps.artifactPath)).toEqual(replacement);
  });
  it("an empty input has no invented positive measurement", async () => {
    const f = await fixture();
    await writeFile(f.deps.artifactPath, "");
    expect(await verify(f)).toMatchObject({
      status: "invalid",
      reason: "archive_size_mismatch",
      measuredArchive: null,
      modules: [],
    });
  });
  it("refuses an unsupported newer source schema without calling it corruption", async () => {
    const f = await fixture();
    const manifest = JSON.parse(Buffer.from(f.entries[0]!.bytes).toString()) as {
      modules: Record<string, number>;
    };
    manifest.modules.core!++;
    f.request.archive.modules = manifest.modules;
    f.entries[0] = { name: "manifest.json", bytes: Buffer.from(JSON.stringify(manifest)) };
    await seal(f);
    expect(await verify(f)).toMatchObject({
      status: "unsupported",
      reason: "target_incompatible",
      modules: [],
    });
  });
  it("disposes the plaintext after a malformed authenticated archive", async () => {
    const f = await fixture();
    const bytes = await encryptArtifactAsync(Buffer.from("private-invalid-plaintext"), key);
    await writeFile(f.deps.artifactPath, bytes);
    f.request.archive.bytes = bytes.length;
    f.request.archive.sha256 = createHash("sha256").update(bytes).digest("hex");
    expect(await verify(f)).toMatchObject({
      status: "invalid",
      reason: "archive_invalid",
      modules: [],
    });
  });
  it("reports the decoder capacity refusal as unavailable rather than corrupt", async () => {
    const f = await fixture();
    await seal(f);
    vi.spyOn(archiveReaders, "validateBackupArtifactFile").mockRejectedValue(
      new AppError("restore.archive_resource_limit", {}),
    );
    expect(await verify(f)).toMatchObject({
      status: "unavailable",
      reason: "resource_limit",
      modules: [],
    });
  });
  it.each([17, 64])("checks the scratch budget with %i GiB beside the archive", async (gib) => {
    const f = await fixture();
    await seal(f);
    const validate = archiveReaders.validateBackupArtifactFile;
    vi.spyOn(archiveReaders, "validateBackupArtifactFile").mockImplementation(async (input) => {
      const result = await validate(input);
      const sparse = join(input.stagingDir, "extra-copy");
      await writeFile(sparse, "");
      await fs.truncate(sparse, gib * 1024 ** 3);
      return result;
    });
    expect(await verify(f)).toMatchObject(
      gib === 17
        ? { status: "passed", reason: "none" }
        : { status: "unavailable", reason: "resource_limit" },
    );
  });
  it("refuses a sealed file past 5 GiB before copying it", async () => {
    const f = await fixture();
    await seal(f);
    const handle = await fs.open(f.deps.artifactPath, "r+");
    try {
      await handle.truncate(5 * 1024 ** 3 + 1);
    } finally {
      await handle.close();
    }
    f.request.archive.bytes = 5 * 1024 ** 3;
    expect(await verify(f)).toMatchObject({
      status: "unavailable",
      reason: "resource_limit",
      measuredArchive: null,
      modules: [],
    });
  });
  it("a close failure overrides completed checks and still removes owned scratch", async () => {
    const f = await fixture();
    await seal(f);
    const open = store.openBackupQuery;
    vi.spyOn(store, "openBackupQuery").mockImplementation(async (path) => {
      const actual = await open(path);
      return {
        query: actual.query,
        close: async () => {
          await actual.close();
          throw new Error("private-close-sentinel");
        },
      };
    });
    expect(await verify(f)).toMatchObject({ status: "unavailable", reason: "cleanup_uncertain" });
  });
  it.each(["passed", "invalid"])(
    "failed removal overrides a provisional %s verdict",
    async (provisional) => {
      const f = await fixture();
      await seal(f);
      if (provisional === "invalid") f.request.archive.sha256 = "e".repeat(64);
      const attempts: string[] = [];
      vi.mocked(fs.rm).mockImplementation(async (path, options) => {
        if (dirname(String(path)) === f.deps.scratchRoot) {
          attempts.push(String(path));
          throw new Error("private-removal-sentinel");
        }
        return realFs.rm(path, options);
      });
      const result = await entry.verifyBackupArtifact(f.request, f.deps);
      expect(result).toMatchObject({
        status: "unavailable",
        reason: "cleanup_uncertain",
        activation: "not_attempted",
      });
      expect(attempts).toHaveLength(1);
      expect(await readdir(f.deps.scratchRoot)).toHaveLength(1);
      expect(JSON.stringify(result)).not.toContain("private-removal-sentinel");
      vi.mocked(fs.rm).mockImplementation(realFs.rm);
      await rm(attempts[0]!, { recursive: true, force: true });
      expect(await readdir(f.deps.scratchRoot)).toEqual([]);
    },
  );
  it.each(["cancelled", "deadline"])(
    "rechecks %s after successful cleanup before returning",
    async (reason) => {
      const f = await fixture();
      await seal(f);
      const abort = new AbortController();
      f.deps.signal = abort.signal;
      let expired = false;
      f.deps.now = () => new Date(expired ? f.request.attempt.deadline : capturedAt);
      vi.mocked(fs.rm).mockImplementation(async (path, options) => {
        await realFs.rm(path, options);
        if (dirname(String(path)) === f.deps.scratchRoot) {
          if (reason === "cancelled") abort.abort(new Error("private-cancel-sentinel"));
          else expired = true;
        }
      });
      expect(await verify(f)).toMatchObject({ status: "unavailable", reason });
    },
  );
  it("keeps a completed real owner integrity refusal distinct from an unfinished check", async () => {
    const f = await fixture();
    const db = new DatabaseSync(f.databasePath);
    try {
      db.exec("delete from taxpayer");
    } finally {
      db.close();
    }
    f.entries[1] = { name: "db.dump", bytes: await readFile(f.databasePath) };
    await seal(f);
    const result = await verify(f);
    expect(result).toMatchObject({ status: "invalid", reason: "module_integrity" });
    expect(result.modules).toHaveLength(setEntries.length);
    expect(result.modules[0]).toEqual({
      name: "core",
      semanticsVersion: 1,
      status: "invalid",
      checks: [{ code: "data", status: "invalid" }],
    });
  });
  it("verifies an opaque vault row whose key is unavailable", async () => {
    const f = await fixture();
    const db = new DatabaseSync(f.databasePath);
    try {
      db.prepare(
        "insert into venue_credentials (purpose,ciphertext,iv,auth_tag,key_version,updated_at) values (?,?,?,?,?,?)",
      ).run(
        "payments.sumup",
        Buffer.from("private-encrypted-value"),
        Buffer.alloc(12, 1),
        Buffer.alloc(16, 2),
        99,
        capturedAt,
      );
    } finally {
      db.close();
    }
    f.entries[1] = { name: "db.dump", bytes: await readFile(f.databasePath) };
    await seal(f);
    expect(await verify(f)).toMatchObject({
      status: "passed",
      reason: "none",
    });
  });
  it.each(["empty", "semantics"])(
    "refuses %s local coverage before reading an archive",
    async (kind) => {
      const f = await fixture();
      await seal(f);
      f.deps.modules =
        kind === "empty" ? [] : modules.map((m) => (m.name === "core" ? { ...m, backup: {} } : m));
      expect(await verify(f)).toMatchObject({
        status: "unsupported",
        reason: kind === "empty" ? "module_missing" : "semantics_missing",
        measuredArchive: null,
        modules: [],
      });
    },
  );
  it("accepts a real target-only owner only after its migrated tables are empty", async () => {
    const f = await fixture();
    await seal(f);
    f.deps.modules = [...modules, ALL_MODULES.find((m) => m.name === "bookings")!];
    f.request.target = buildBackupVerificationTarget(f.deps);
    const result = await verify(f);
    expect(result.status).toBe("passed");
    expect(result.modules.find((m) => m.name === "bookings")).toEqual({
      name: "bookings",
      semanticsVersion: 1,
      status: "passed",
      checks: [{ code: "not_applicable", status: "passed" }],
    });
  });
  it("refuses a target-only owner when real migrations seed its owned table", async () => {
    const f = await fixture();
    await seal(f);
    const targetOnly = ALL_MODULES.find((module) => module.name === "bookings")!;
    f.deps.modules = [...modules, targetOnly];
    f.deps.migrationsRoot = join(f.root, "migrations");
    const migrations = migrationOptionsFor(orderedMigrationSets(f.deps.modules), null);
    for (const module of modulesWithSets(f.deps.modules)) {
      const options = migrations.find(
        (option) => option.migrationsTable === module.migrations.table,
      );
      await cp(options!.migrationsFolder, join(f.deps.migrationsRoot, module.name), {
        recursive: true,
      });
    }
    const targetOnlyRoot = join(f.deps.migrationsRoot, "bookings");
    const journal = JSON.parse(
      await readFile(join(targetOnlyRoot, "meta/_journal.json"), "utf8"),
    ) as {
      entries: { tag: string }[];
    };
    await appendFile(
      join(targetOnlyRoot, journal.entries.at(-1)!.tag + ".sql"),
      `\n--> statement-breakpoint\ninsert into persons (id, display_name, display_name_folded, created_at) values ('verification-fixture', 'Verification actor', 'verification actor', '${capturedAt}');
--> statement-breakpoint
insert into departments (id, name, trading_name, created_at) values ('verification-department', 'Verification dining', 'Dining', '${capturedAt}');
--> statement-breakpoint
insert into bookings
        (id, department_id, business_day, arrives_at, until_at, booking_date, booking_time, party_size, contact_name, created_by, created_at)
        values ('90000000-0000-4000-8000-000000000009', 'verification-department', '2026-10-20',
                '2026-10-20T20:00:00.000Z', '2026-10-20T22:00:00.000Z', '2026-10-20', '20:00', 2, 'verification-fixture', 'verification-fixture', '${capturedAt}');`,
    );
    f.request.target = buildBackupVerificationTarget(f.deps);
    expect(await verify(f)).toMatchObject({
      status: "unsupported",
      reason: "target_incompatible",
      modules: [],
    });
  });
  it("a target-only owner cannot claim an empty table its migrations did not create", async () => {
    const f = await fixture();
    await seal(f);
    const targetOnly = ALL_MODULES.find((m) => m.name === "bookings")!;
    const owner = targetOnly.backup!.verification!;
    f.deps.modules = [
      ...modules,
      {
        ...targetOnly,
        classification: [
          ...targetOnly.classification!,
          {
            table: "missing_owned_state",
            class: "state",
            reason: "Deliberately incomplete migration fixture",
          },
        ],
        backup: {
          ...targetOnly.backup,
          verification: {
            ...owner,
            data: { ...owner.data, tables: [...owner.data.tables, "missing_owned_state"] },
          },
        },
      },
    ];
    f.request.target = buildBackupVerificationTarget(f.deps);
    expect(await verify(f)).toMatchObject({
      status: "unsupported",
      reason: "target_incompatible",
      modules: [],
    });
  });
  it("passes a copy whose sealed row holds bytes nothing here can open", async () => {
    const f = await fixture();
    const db = new DatabaseSync(f.databasePath);
    try {
      db.prepare("insert into node_sealed_state (node_id,sealed,updated_at) values (?,?,?)").run(
        sourceNodeId,
        randomBytes(256),
        capturedAt,
      );
    } finally {
      db.close();
    }
    f.entries[1] = { name: "db.dump", bytes: await readFile(f.databasePath) };
    await seal(f);
    expect(await verify(f)).toMatchObject({ status: "passed", reason: "none" });
  });

  it("calls a copy holding no venue document a bad backup", async () => {
    const f = await fixture();
    const db = new DatabaseSync(f.databasePath);
    try {
      db.exec("pragma foreign_keys=off");
      db.exec("delete from settings where module='venue'");
    } finally {
      db.close();
    }
    f.entries[1] = { name: "db.dump", bytes: await readFile(f.databasePath) };
    await seal(f);
    expect(await verify(f)).toMatchObject({
      status: "invalid",
      reason: "module_integrity",
      modules: expect.arrayContaining([
        expect.objectContaining({
          name: "core",
          status: "invalid",
          checks: expect.arrayContaining([{ code: "data", status: "invalid" }]),
        }),
      ]),
    });
  });

  it("SQLite damage cannot become an unexpected successful check", async () => {
    const f = await fixture();
    f.entries[1] = { name: "db.dump", bytes: Buffer.alloc(4096, 7) };
    await seal(f);
    expect(await verify(f)).toMatchObject({
      status: "invalid",
      reason: "sqlite_integrity",
      modules: [],
    });
  });
  it.each([
    [30_001, { status: "passed", reason: "none" }],
    [1_799_999, { status: "passed", reason: "none" }],
    [1_800_000, { status: "unavailable", reason: "deadline", measuredArchive: null, modules: [] }],
  ])("checks elapsed %i ms independently of the signed clock", async (elapsed, expected) => {
    const f = await fixture();
    await seal(f);
    vi.spyOn(performance, "now")
      .mockReturnValueOnce(1)
      .mockReturnValue(1 + elapsed);
    expect(await verify(f)).toMatchObject(expected);
  });
  it("an owner cannot read another owner's private archive entry", async () => {
    const f = await fixture();
    await seal(f);
    let exposed = false;
    f.deps.modules = modules.map((m) => {
      if (m.name !== "core") return m;
      const original = m.backup!.verification!;
      return {
        ...m,
        backup: {
          ...m.backup,
          verification: {
            ...original,
            async verifyRestoredData(context) {
              expect(context.nodeCopy).toBeUndefined();
              await context.entries.read("secrets/tls/ca.key");
              exposed = true;
              return original.verifyRestoredData(context);
            },
          },
        },
      };
    });
    f.request.target = buildBackupVerificationTarget(f.deps);
    expect(await verify(f)).toMatchObject({
      status: "unsupported",
      reason: "semantics_missing",
      modules: [],
    });
    expect(exposed).toBe(false);
  });
  it("rejects a malformed request before creating scratch or consuming input", async () => {
    const f = await fixture();
    const malformed = { ...f.request, unexpected: "private-request-sentinel" };
    await expect(entry.verifyBackupArtifact(malformed, f.deps)).rejects.toMatchObject({
      name: "BackupVerificationProtocolError",
      message: "Invalid backup verification protocol",
    });
    expect(await readdir(f.deps.scratchRoot)).toEqual([]);
  });
  it("keeps the admitted binding when its caller changes the request during an await", async () => {
    const f = await fixture();
    await seal(f);
    const admitted = structuredClone(f.request);
    const attempt = entry.verifyBackupArtifact(f.request, f.deps);
    f.request.archive.sha256 = "e".repeat(64);
    f.request.attempt.childToken = "replacement-child";
    const result = await attempt;
    expect(result.status).toBe("passed");
    expect(result.requestDigest).toBe(backupVerificationRequestDigest(admitted));
    expect(readBackupVerificationResult(JSON.stringify(result), admitted)).toEqual(result);
    expect(await readdir(f.deps.scratchRoot)).toEqual([]);
  });
  it("unexpected owner failure keeps the attempt unavailable without raw diagnostics", async () => {
    const f = await fixture();
    await seal(f);
    f.deps.modules = modules.map((m) => {
      if (m.name !== "credentials") return m;
      const original = m.backup!.verification!;
      return {
        ...m,
        backup: {
          ...m.backup,
          verification: {
            ...original,
            async verifyRestoredData(context) {
              const checked = await original.verifyRestoredData(context);
              expect(checked.status).toBe("passed");
              throw new Error("private-owner-diagnostic-sentinel");
            },
          },
        },
      };
    });
    const result = await verify(f);
    expect(result).toMatchObject({ status: "unavailable", reason: "unexpected", modules: [] });
    expect(JSON.stringify(result)).not.toContain("private-owner-diagnostic-sentinel");
  });
  it.each(["needs_authority", "unsupported"] as const)(
    "an additional required source check keeps %s after real owner checks",
    async (sourceStatus) => {
      const f = await fixture();
      await seal(f);
      f.deps.modules = modules.map((m) => {
        if (m.name !== "core") return m;
        const original = m.backup!.verification!;
        return {
          ...m,
          backup: {
            ...m.backup,
            verification: {
              ...original,
              data: { ...original.data, checks: [...original.data.checks, "source"] },
              effects: [
                ...original.effects,
                { id: "additional_source_obligation", kind: "data", check: "source" },
              ],
              async verifyRestoredData(context) {
                const checked = await original.verifyRestoredData(context);
                expect(checked.status).toBe("passed");
                return {
                  status: sourceStatus,
                  checks: [...checked.checks, { code: "source", status: sourceStatus }],
                };
              },
            },
          },
        };
      });
      f.request.target = buildBackupVerificationTarget(f.deps);
      const result = await verify(f);
      expect(result.status).toBe(sourceStatus);
      expect(result.reason).toBe(
        sourceStatus === "needs_authority"
          ? "module_data_check_requires_authority"
          : "semantics_missing",
      );
      expect(result.modules).toHaveLength(setEntries.length);
      expect(result.modules[0]!.checks).toContainEqual({ code: "source", status: sourceStatus });
    },
  );
});

function withRequired(names: readonly string[]) {
  const wanted = new Set(names);
  for (let grew = true; grew;) {
    grew = false;
    for (const m of ALL_MODULES.filter((module) => wanted.has(module.name))) {
      for (const dep of Object.keys(m.requires?.modules ?? {})) {
        if (wanted.has(dep)) continue;
        wanted.add(dep);
        grew = true;
      }
    }
  }
  return ALL_MODULES.filter((m) => wanted.has(m.name));
}

describe("a venue with workforce-es on and off", () => {
  // A box can switch workforce-es off while its backup still carries the same migration sets.
  const withStaffing = withRequired([
    ...modules.map((m) => m.name),
    "workforce",
    "staffing",
    "workforce-es",
  ]);
  const off = useVenueDb({
    migrations: migrationOptionsFor(orderedMigrationSets(withStaffing), null),
    resetPerTest: false,
    setup: seedSource,
  });
  const on = useVenueDb({
    migrations: migrationOptionsFor(orderedMigrationSets(withStaffing), null),
    resetPerTest: false,
    setup: async (db) => {
      await seedSource(db);
      await db.run(
        sql`insert into staff_roles (id, name) values ('30000000-0000-4000-8000-000000000003', 'Floor')`,
      );
    },
  });

  it.each([
    ["off", off, { modules: { "workforce-es": false } }],
    ["on", on, undefined],
  ] as const)(
    "the full verifier accepts the backup with workforce-es %s",
    async (_, venue, config) => {
      if (config !== undefined) await seedModuleSettings(venue.db, config.modules);
      const f = await fixture({ db: venue.db, node: venue.node, modules: withStaffing });
      await seal(f);
      const result = await verify(f);
      expect(result.status).toBe("passed");
      expect(result.reason).toBe("none");
      expect(result.modules.map((m) => [m.name, m.status])).toEqual(
        withStaffing
          .filter((m) => shippedSetNames.has(m.name) && m.backup?.verification !== undefined)
          .map((m) => [m.name, "passed"])
          .sort(([a], [b]) => a!.localeCompare(b!)),
      );
      expect(result.modules.some((m) => m.name === "staffing")).toBe(false);
    },
  );
});
