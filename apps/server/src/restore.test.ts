import { packSealedArchive } from "./testing/master-key-archive.js";
import { HELD_MASTER_KEY_TEXT } from "./testing/recovery-key.js";
import { seedModuleSettings } from "../test/module-settings.js";
import { seedVenueSettings, seedBusinessDay } from "@waitron/db/testing/seed.js";
import { seedFixtureSif as registerSif } from "@waitron/fiscal-verifactu/test/sif-fixture.js";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import nativeFs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  rmdir,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { nodeDumpEntry } from "./testing/node-copy.js";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { applyMigrations, manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { eq, sql } from "drizzle-orm";
import {
  invoiceSeries,
  lockVenueDatabase,
  nodes,
  settings,
  stampDeployment,
  openVenueDatabase,
  readPackRecord,
  savePackRecord,
  taxpayer,
  readSettings,
  RECOVERY_PACK_SETTINGS,
  withTransaction,
  nextInvoiceNumberOf,
} from "@waitron/db";
import { nodeId as brandNodeId } from "@waitron/shared";
import { allocationFixture } from "@waitron/fiscal-verifactu/test/allocation-fixture.js";
import { mintMasterKey } from "./testing/master-key.js";
import { createRecoveryRestoreRunner } from "./recovery-module-operation.js";
import { FISCAL_RESTORE, currentSif } from "@waitron/fiscal-verifactu";
import { AppError, isAppError } from "@waitron/shared";
import { enabledModules, fiscalSlot } from "@waitron/module";
import type { RestoreHook, WaitronModule } from "@waitron/module";
import { fakeSetlessModule } from "@waitron/module/src/testing/fake-module.js";
import { formatEnvFile, parseEnvFile } from "./env-file.js";
import { readModuleConfig } from "./module-config.js";
import { BACKUP_ROOM_NOTE_FILE } from "@waitron/provisioning";
import { REPLACED_RESET_FILE } from "@waitron/store";
import { outsideInstallation } from "../test/cloud-installation-fixture.js";
import { createCloudConnection } from "./cloud-client.js";
import { ALL_MODULES } from "./modules.js";
import { finishReplacedReset } from "./replaced-reset.js";
import { type ArchiveEntry, packArchive } from "./backup-archive.js";
import { encryptArtifact } from "./artifact-cipher.js";
import type { BackupManifest } from "./backup-manifest.js";
import type { Logger } from "./logger.js";
import {
  type RestoreDeps,
  readArtifactIdentity,
  readArtifactNode,
  resolveArtifactNode,
  putIdentityBack,
  restoreFromArtifact,
  restoreSecrets,
  setAsideExistingIdentity,
  validateArtifact as validateOwnedArtifact,
  type ValidatedArtifact,
  validateDatabaseEntries,
  writeValidated,
} from "./restore.js";
import {
  clearReplacedDatabases,
  restoreDatabase as placeDatabaseFile,
} from "./restore-file-placement.js";

const RESTORE_RECORD = "flows/restore/record.json";
const ownedValidations: ValidatedArtifact[] = [];
afterEach(async () => {
  for (const validated of ownedValidations.splice(0)) await validated.discard();
});
async function validateArtifact(deps: Parameters<typeof validateOwnedArtifact>[0]) {
  const validated = await validateOwnedArtifact(deps);
  ownedValidations.push(validated);
  return validated;
}

// One real SQLite venue directory for the hook phase: these tests exercise transaction rollback and
// the series settlement, and make no concurrency claim.
const suite = useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});

const T = {
  seriesId: "c0000000-0000-4000-8000-000000000004",
  fullSeriesId: "c0000000-0000-4000-8000-000000000005",
  nodeId: "c0000000-0000-4000-8000-000000000008",
};
const TRADING_ENV = formatEnvFile({
  WAITRON_NODE_ID: T.nodeId,
  DATABASE_URL: "postgres://app@localhost/waitron",
  WAITRON_MIGRATIONS_DATABASE_URL: "postgres://owner@localhost/waitron",
  WAITRON_ENV: "preproduction",
});

beforeAll(async () => {
  // Through the table definitions, not raw SQL: every one of these tables defaults `id` and
  // `created_at` with a `$defaultFn`, which drizzle runs per insert and a hand-written INSERT does
  // not get (`packages/db/src/schema/columns.ts`).
  const db = suite.db;
  await db
    .insert(taxpayer)
    .values({ id: 1, country: "ES", taxId: "89890001K", legalName: "Waitron SL" });
  await seedVenueSettings(db, {
    name: "Local",
    invoiceLocales: ["es"],
  });
  await seedBusinessDay(db, {});
  await db.insert(nodes).values({ id: T.nodeId, name: "Node 1" });
  await resetSeries();
});

/** Restore each test's two unused series to the starting state. */
async function resetSeries(): Promise<void> {
  await withTransaction(suite.db, async (tx) => {
    await tx.delete(invoiceSeries).where(eq(invoiceSeries.nodeId, T.nodeId));
    await tx.insert(invoiceSeries).values([
      { id: T.seriesId, nodeId: T.nodeId, code: "FA" },
      { id: T.fullSeriesId, nodeId: T.nodeId, code: "FF", purpose: "full" },
    ]);
  });
}

/** The node's series as the assertions below read them, oldest code first. */
async function seriesOfNode(): Promise<{ code: string; retired: boolean; next: number }[]> {
  const rows = await suite.db
    .select({
      code: invoiceSeries.code,
      retiredAt: invoiceSeries.retiredAt,
      next: nextInvoiceNumberOf(invoiceSeries.id),
    })
    .from(invoiceSeries)
    .where(eq(invoiceSeries.nodeId, T.nodeId))
    .orderBy(invoiceSeries.code);
  // `retired_at is not null` in SQL would come back as 0/1 here; the mapping is in JavaScript so the
  // assertion reads the boolean the column means.
  return rows.map(({ code, retiredAt, next }) => ({ code, retired: retiredAt !== null, next }));
}

const openDb = async () => ({ db: suite.db, node: suite.node, close: async () => {} });

/** ALL_MODULES with every real `migrations` kept (the gate and the migrate step resolve them) and the
 * restore hooks replaced: named modules get the given hook, every other module none. */
function withHooks(hooks: Partial<Record<string, RestoreHook>>): WaitronModule[] {
  return ALL_MODULES.map((m) => ({
    ...m,
    backup: { ...m.backup, restore: hooks[m.name] },
  }));
}

const KEY = "correct horse battery staple";
const noopLog: Logger = () => {};

const MANIFEST: BackupManifest = {
  manifestVersion: 1,
  createdAt: "2026-09-05T00:00:00.000Z",
  environment: "preproduction",
  modules: {},
};

/**
 * Stands in for the archive's database entry in every case below that does not migrate it: those
 * cases inject `migrate` and `openDb`. A database with no migration journal, which the check
 * before placement reads, and a table that tells it apart from {@link NODE_BYTES}.
 */
const VENUE_BYTES = (() => {
  const venue = new DatabaseSync(":memory:");
  try {
    venue.exec("create table venue_copy (marker text)");
    return Buffer.from(venue.serialize());
  } finally {
    venue.close();
  }
})();
/** The archive's copy of node.db: an empty database. */
const NODE_BYTES = (() => {
  const empty = new DatabaseSync(":memory:");
  try {
    return Buffer.from(empty.serialize());
  } finally {
    empty.close();
  }
})();
const MEDIA = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]); // jpeg-ish binary
const SECRET = "WAITRON_VAULT_MASTER_KEY=deadbeef\n";

// Encrypting derives a slow key, and no case here compares two artifacts' bytes; each call gets its own copy.
const encryptedByContent = new Map<string, Buffer>();

function buildArtifact(
  entries: ArchiveEntry[],
  manifest: BackupManifest | "omit" = MANIFEST,
): Uint8Array {
  const all: ArchiveEntry[] = [];
  if (manifest !== "omit") {
    all.push({ name: "manifest.json", bytes: Buffer.from(JSON.stringify(manifest)) });
  }
  all.push(...entries);
  const key = packArchive(all).toString("base64");
  let encrypted = encryptedByContent.get(key);
  if (encrypted === undefined) {
    encrypted = encryptArtifact(packSealedArchive(all), KEY);
    encryptedByContent.set(key, encrypted);
  }
  return Buffer.from(encrypted);
}

const FULL_ENTRIES: ArchiveEntry[] = [
  { name: "db.dump", bytes: VENUE_BYTES },
  { name: "node.dump", bytes: NODE_BYTES },
  { name: "secrets/secrets.env", bytes: Buffer.from(SECRET) },
  { name: "secrets/trading.env", bytes: Buffer.from(TRADING_ENV) },
];

// Each describe registers its own temp-directory lifecycle while sharing these path bindings.
let stateDir: string;
let stagingDir: string;
let venueDir: string;

/** The file `openVenueStore` opens, and the working name `restoreDatabase` writes through. */
const venueFile = (): string => join(venueDir, "venue.db");
const incomingFile = (): string => `${venueFile()}.incoming`;

async function restoreDatabase(
  args: Omit<Parameters<typeof placeDatabaseFile>[0], "databasePath" | "stateDir"> & {
    dumpBytes: Uint8Array;
  },
) {
  const folder = await mkdtemp(join(stagingDir, "placement-source-"));
  const databasePath = join(folder, "venue.db");
  await writeFile(databasePath, args.dumpBytes, { mode: 0o600 });
  return placeDatabaseFile({ stateDir, ...args, databasePath });
}

async function expectVenueUntouched(): Promise<void> {
  await expect(stat(venueFile())).rejects.toMatchObject({ code: "ENOENT" });
}

/** The archive's database entry landed at `venue.db`, byte for byte, with no working file left. */
async function expectVenueRestored(bytes: Uint8Array = VENUE_BYTES): Promise<void> {
  expect(await readFile(venueFile())).toEqual(Buffer.from(bytes));
  await expect(stat(incomingFile())).rejects.toMatchObject({ code: "ENOENT" });
}

/** The box this restore replaces: its own database file, identity and secret. */
const OLD_VENUE = Buffer.from("SQLite format 3\u0000 — the box's own, never opened by this suite");
const OLD_IDENTITY = formatEnvFile({
  ...parseEnvFile(TRADING_ENV),
  WAITRON_NODE_ID: "c0000000-0000-4000-8000-0000000000aa",
});
const OLD_SECRET = "WAITRON_VAULT_MASTER_KEY=0ldbeef\n";

async function seedOldBox(): Promise<void> {
  await mkdir(venueDir, { recursive: true, mode: 0o700 });
  await writeFile(venueFile(), OLD_VENUE);
  await suite.node.archiveTo(join(venueDir, "node.db"));
  await writeFile(join(stateDir, "trading.env"), OLD_IDENTITY);
  await writeFile(join(stateDir, "secrets.env"), OLD_SECRET);
}

async function expectOldBox(): Promise<void> {
  expect(await readFile(venueFile())).toEqual(OLD_VENUE);
  expect(await readFile(join(stateDir, "trading.env"), "utf8")).toBe(OLD_IDENTITY);
  expect(await readFile(join(stateDir, "secrets.env"), "utf8")).toBe(OLD_SECRET);
  await expect(stat(join(stateDir, "trading.env.replaced"))).rejects.toMatchObject({
    code: "ENOENT",
  });
  expect(await stagedOrPrevious()).toEqual([]);
}

/** Every staged secret, its working copy, or kept previous copy under the state folder. */
async function stagedOrPrevious(): Promise<string[]> {
  const names = await readdir(stateDir, { recursive: true });
  return names.filter((name) => /\.(incoming|restore-previous)(\.tmp)?$/.test(name)).sort();
}

/** Runs `run` with `nativeFs[method]` failing with `failure` on the calls `matches` picks, and
 * returns what it threw. */
async function failingOn(
  method: "open" | "rename",
  matches: (first: string, second: string) => boolean,
  failure: Error,
  run: () => Promise<unknown>,
): Promise<unknown> {
  const real = nativeFs[method] as (...args: unknown[]) => Promise<unknown>;
  const spy = vi.spyOn(nativeFs, method).mockImplementation((async (...args: unknown[]) => {
    if (matches(String(args[0]), String(args[1]))) throw failure;
    return real(...args);
  }) as never);
  syncBuiltinESMExports();
  try {
    await run();
  } catch (error) {
    return error;
  } finally {
    spy.mockRestore();
    syncBuiltinESMExports();
  }
  throw new Error("the restore did not fail");
}

async function retryArtifact() {
  return buildArtifact([
    ...FULL_ENTRIES.filter((entry) => entry.name !== "node.dump"),
    await nodeDumpEntry(suite.node, stagingDir),
  ]);
}

function makeRestoreDeps(overrides: Partial<RestoreDeps> = {}): RestoreDeps {
  return {
    artifact: buildArtifact(FULL_ENTRIES),
    recoveryKey: KEY,
    masterKey: HELD_MASTER_KEY_TEXT,
    venueDir,
    stateDir,
    stagingDir,
    migrationsRoot: null,
    modules: withHooks({}),
    environment: "preproduction",
    openDb,
    migrate: vi.fn(async () => {}),
    log: noopLog,
    ...overrides,
  };
}

function useTempDirs(prefix: string): void {
  beforeEach(async () => {
    stateDir = await mkdtemp(join(tmpdir(), `${prefix}state-`));
    stagingDir = await mkdtemp(join(tmpdir(), `${prefix}staging-`));
    // Made by `mkdtemp` and then REMOVED, so each case starts with the venue directory absent.
    venueDir = await mkdtemp(join(tmpdir(), `${prefix}venue-`));
    await rm(venueDir, { recursive: true, force: true });
  });
  afterEach(async () => {
    for (const dir of [stateDir, stagingDir, venueDir]) {
      await rm(dir, { recursive: true, force: true });
    }
  });
}

describe("restoreFromArtifact", () => {
  useTempDirs("waitron-restore-");

  function deps(overrides: Partial<RestoreDeps> = {}): RestoreDeps {
    return makeRestoreDeps(overrides);
  }

  it("rejects filesystem image entries before restoring the database or secrets", async () => {
    const artifact = buildArtifact([...FULL_ENTRIES, { name: "media/abc123.jpg", bytes: MEDIA }]);
    await expect(restoreFromArtifact(deps({ artifact }))).rejects.toMatchObject({
      code: "restore.unexpected_entry",
      params: { name: "media/abc123.jpg" },
    });
    await expectVenueUntouched();
    await expect(stat(join(stateDir, "secrets.env"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it.each(["records/choices/1-earlier.json"])(
    "refuses a backup entry for %s and leaves the box's own file unchanged",
    async (path) => {
      const kept = Buffer.from('{"kept":"the box\'s own bytes"}');
      await mkdir(join(stateDir, path, ".."), { recursive: true });
      await writeFile(join(stateDir, path), kept);
      const artifact = buildArtifact([
        ...FULL_ENTRIES,
        { name: `secrets/${path}`, bytes: Buffer.from('{"from":"the backup"}') },
      ]);
      await expect(restoreFromArtifact(deps({ artifact }))).rejects.toMatchObject({
        code: "restore.unexpected_entry",
        params: { name: `secrets/${path}` },
      });
      expect(await readFile(join(stateDir, path))).toEqual(kept);
      await expectVenueUntouched();
      await expect(stat(join(stateDir, "secrets.env"))).rejects.toMatchObject({ code: "ENOENT" });
    },
  );

  it("refuses to replace the venue database while another process holds the folder", async () => {
    await mkdir(venueDir, { recursive: true });
    await writeFile(join(stateDir, "trading.env"), TRADING_ENV);
    const script = `import { DatabaseSync } from "node:sqlite";
const db = new DatabaseSync(process.argv[1]);
db.exec("begin immediate");
process.stdout.write("held");
setInterval(() => db, 1000);`;
    const holder = spawn(
      process.execPath,
      ["--input-type=module", "-e", script, join(venueDir, "venue.lock")],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    try {
      await new Promise<void>((resolve, reject) => {
        holder.stdout.on("data", (c: Buffer) => c.toString().includes("held") && resolve());
        holder.on("exit", (code) => reject(new Error(`holder exited early (${code})`)));
      });
      await expect(restoreFromArtifact(deps())).rejects.toMatchObject({
        code: "provisioning.database_in_use",
      });
      // Refused before anything changed: no database placed, no identity set aside or written.
      await expectVenueUntouched();
      expect(await readFile(join(stateDir, "trading.env"), "utf8")).toBe(TRADING_ENV);
      await expect(stat(join(stateDir, "trading.env.replaced"))).rejects.toMatchObject({
        code: "ENOENT",
      });
      await expect(stat(join(stateDir, "secrets.env"))).rejects.toMatchObject({ code: "ENOENT" });
    } finally {
      holder.kill("SIGKILL");
    }
  }, 20_000);

  it("stages compressed uploads and removes encrypted input independently of the validated copy", async () => {
    const bytes = encryptArtifact(
      gzipSync(
        packSealedArchive([
          { name: "manifest.json", bytes: Buffer.from(JSON.stringify(MANIFEST)) },
          ...FULL_ENTRIES,
        ]),
      ),
      KEY,
    );
    const copy = await validateArtifact(deps({ artifact: bytes }));
    expect(copy.sourceId).toBe(createHash("sha256").update(bytes).digest("hex"));
    expect(await readFile(copy.databasePath)).toEqual(VENUE_BYTES);
    expect(await readdir(stagingDir)).toEqual([basename(dirname(copy.databasePath))]);
    expect(await readdir(join(copy.databasePath, ".."))).toEqual(["node.db", "venue.db"]);
    await copy.discard();
    expect(await readdir(stagingDir)).toEqual([]);
  });
  it("switches off only outside Dashboard access when restoring on the same box", async () => {
    const hostname = "staff.example.test";
    const f = await outsideInstallation(hostname);
    try {
      const options = { ...f.options, nodeId: T.nodeId };
      const client = createCloudConnection(options);
      await client.refresh();
      await client.setRemoteAccess(true, async () => {});
      await client.setOutsideDashboard(true, async () => {});
      expect(await client.outsideHostname()).toBe(hostname);

      await restoreFromArtifact(deps({ stateDir: f.stateDir }));

      const restarted = createCloudConnection(options);
      expect(await restarted.outsideHostname()).toBeUndefined();
      expect(await restarted.status()).toMatchObject({
        state: "complete",
        remoteAccessEnabled: true,
        outsideDashboardEnabled: false,
      });
    } finally {
      await f.close();
    }
  });

  it("restores even when the local Cloud connection contains invalid JSON", async () => {
    await mkdir(join(stateDir, "cloud"), { recursive: true });
    await writeFile(join(stateDir, "cloud/connection.json"), "{", { mode: 0o600 });
    await restoreFromArtifact(deps());
    await expectVenueRestored();
  });

  it("places the archive's database at venue.db and writes the secrets", async () => {
    await restoreFromArtifact(deps());

    // The archive's database entry reached `venue.db`, byte-for-byte, with nothing left over.
    await expectVenueRestored();
    // The venue directory holds the whole database and is created for the operator alone.
    expect((await stat(venueDir)).mode & 0o777).toBe(0o700);
    expect((await stat(venueFile())).mode & 0o777).toBe(0o600);

    // Secret landed in stateDir (prefix stripped).
    expect(await readFile(join(stateDir, "secrets.env"), "utf8")).toBe(SECRET);

    expect(await readFile(join(stateDir, "trading.env"), "utf8")).toBe(TRADING_ENV);
  });

  it("awaits the durable placement mark after setting the identity aside and before moving databases", async () => {
    await seedOldBox();
    let marked = false;
    await restoreFromArtifact(
      deps({
        beforeDatabaseMove: async () => {
          expect(await readFile(join(stateDir, "trading.env.replaced"), "utf8")).toBe(OLD_IDENTITY);
          await expect(stat(join(stateDir, "trading.env"))).rejects.toMatchObject({
            code: "ENOENT",
          });
          expect(await readFile(venueFile())).toEqual(OLD_VENUE);
          await Promise.resolve();
          marked = true;
        },
      }),
    );
    expect(marked).toBe(true);
    await expectVenueRestored();
  });

  it("restores with a module that has no set of its own in the list", async () => {
    const setless = fakeSetlessModule("synthetic-setless", "core");
    await restoreFromArtifact(deps({ modules: [...withHooks({}), setless] }));
    await expectVenueRestored();
  });

  it("creates its own destination roots (staging/state/venue) when they do not yet exist", async () => {
    // Both protected roots must exist before their first path guard runs, and the venue directory
    // before the database is placed in it.
    const newStaging = join(stagingDir, "scratch/restore");
    const newState = join(stateDir, "state-store");
    const newVenue = join(venueDir, "nested", "venue");
    await restoreFromArtifact(
      deps({ stagingDir: newStaging, stateDir: newState, venueDir: newVenue }),
    );

    expect(await readFile(join(newVenue, "venue.db"))).toEqual(VENUE_BYTES); // venue dir was created
    expect(await readFile(join(newState, "secrets.env"), "utf8")).toBe(SECRET); // state dir was created
    // stagingDir, stateDir (secrets) and the venue directory (the whole database) are created 0700 —
    // a group/world-readable dir would expose the 0600 files inside by traversal.
    expect((await stat(newStaging)).mode & 0o777).toBe(0o700);
    expect((await stat(newState)).mode & 0o777).toBe(0o700);
    expect((await stat(newVenue)).mode & 0o777).toBe(0o700);
  });

  it("skips secrets when skipSecrets is true (keeps own identity), still restores the database", async () => {
    await restoreFromArtifact(deps({ skipSecrets: true }));
    // The database is restored, while the node keeps its own secrets.
    await expectVenueRestored();
    // … but the secret was NOT written — the node keeps its own identity
    await expect(stat(join(stateDir, "secrets.env"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("leaves no working file behind when the database cannot be placed", async () => {
    // A venue directory that cannot be made: its parent is a FILE, so `mkdir` fails ENOTDIR before
    // a byte is written. The whole restore fails with it, and the state dir keeps no half-restore.
    const blocker = join(stagingDir, "not-a-directory");
    await writeFile(blocker, "");
    await expect(restoreFromArtifact(deps({ venueDir: join(blocker, "venue") }))).rejects.toThrow(
      /ENOTDIR|ENOENT/,
    );
    await expect(stat(join(stateDir, "secrets.env"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("refuses an incompatible manifest BEFORE any restore or write", async () => {
    const artifact = buildArtifact(FULL_ENTRIES, { ...MANIFEST, environment: "production" });
    await expect(restoreFromArtifact(deps({ artifact }))).rejects.toMatchObject({
      code: "restore.environment_mismatch",
    });
    await expectVenueUntouched();
    await expect(stat(join(stateDir, "secrets.env"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("refuses a schema-too-new manifest via the gate (versions read from code)", async () => {
    // core's real applied version in the archive is impossibly high, so the gate — fed the target's
    // own `expectedSchemaVersion(core.migrations, null)` computed from the module list — refuses.
    const artifact = buildArtifact(FULL_ENTRIES, { ...MANIFEST, modules: { core: 99999 } });
    await expect(restoreFromArtifact(deps({ artifact }))).rejects.toMatchObject({
      code: "restore.schema_too_new",
    });
    await expectVenueUntouched();
  });

  it("refuses a traversal entry name BEFORE any restore or write", async () => {
    const evil: ArchiveEntry[] = [
      { name: "db.dump", bytes: VENUE_BYTES },
      { name: "node.dump", bytes: NODE_BYTES },
      { name: "secrets/../../evil.env", bytes: Buffer.from(SECRET) },
    ];
    await expect(
      restoreFromArtifact(deps({ artifact: buildArtifact(evil) })),
    ).rejects.toMatchObject({ code: "restore.unsafe_entry_path" });
    await expectVenueUntouched();
  });

  it("throws archive_incomplete when manifest.json is absent", async () => {
    const artifact = buildArtifact(FULL_ENTRIES, "omit");
    await expect(restoreFromArtifact(deps({ artifact }))).rejects.toMatchObject({
      code: "restore.archive_incomplete",
      params: { missing: "manifest.json" },
    });
    await expectVenueUntouched();
  });

  it("throws archive_incomplete when db.dump is absent", async () => {
    const artifact = buildArtifact([{ name: "media/abc123.jpg", bytes: MEDIA }]);
    await expect(restoreFromArtifact(deps({ artifact }))).rejects.toMatchObject({
      code: "restore.archive_incomplete",
      params: { missing: "db.dump" },
    });
    await expectVenueUntouched();
  });

  it("rejects an unrecognised top-level entry (fail-visible) BEFORE any restore or write", async () => {
    // An entry the restore does not route fails loud rather than being silently dropped.
    const artifact = buildArtifact([
      { name: "db.dump", bytes: VENUE_BYTES },
      { name: "node.dump", bytes: NODE_BYTES },
      { name: "documents/x", bytes: Buffer.from("orphan") },
    ]);
    await expect(restoreFromArtifact(deps({ artifact }))).rejects.toMatchObject({
      code: "restore.unexpected_entry",
      params: { name: "documents/x" },
    });
    await expectVenueUntouched();
    await expect(stat(join(stateDir, "secrets.env"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("stops before anything is placed when the source check refuses", async () => {
    await writeFile(join(stateDir, "trading.env"), TRADING_ENV);
    const checkSourceLive = vi.fn(async () => {
      throw new AppError("restore.stream_source_live", {
        lastChangeAt: "2026-09-23T11:58:00.000Z",
      });
    });
    await expect(restoreFromArtifact(deps({ checkSourceLive }))).rejects.toMatchObject({
      code: "restore.stream_source_live",
    });
    expect(checkSourceLive).toHaveBeenCalledOnce();
    expect(checkSourceLive).toHaveBeenCalledWith(
      expect.objectContaining({ databasePath: expect.any(String) }),
    );
    await expectVenueUntouched();
    await expect(stat(join(stateDir, RESTORE_RECORD))).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readFile(join(stateDir, "trading.env"), "utf8")).toBe(TRADING_ENV);
    await expect(stat(join(stateDir, "secrets.env"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("does not run the source check for a restore that keeps the box's own identity", async () => {
    const checkSourceLive = vi.fn(async () => {});
    await restoreFromArtifact(deps({ skipSecrets: true, checkSourceLive }));
    expect(checkSourceLive).not.toHaveBeenCalled();
    await expectVenueRestored();
  });

  it("restores once the source check lets it through", async () => {
    const checkSourceLive = vi.fn(async () => {});
    await restoreFromArtifact(deps({ checkSourceLive }));
    expect(checkSourceLive).toHaveBeenCalledOnce();
    await expectVenueRestored();
  });
});

describe("the first-start marker (rebuild-first-start.ts)", () => {
  useTempDirs("waitron-marker-");

  const boom: RestoreHook = async () => {
    throw new AppError("restore.unexpected_entry", { name: "boom" });
  };
  const noMarker = () =>
    expect(stat(join(stateDir, RESTORE_RECORD))).rejects.toMatchObject({ code: "ENOENT" });

  it("leaves the marker, naming the archive as its source", async () => {
    await restoreFromArtifact(makeRestoreDeps());
    expect(JSON.parse(await readFile(join(stateDir, RESTORE_RECORD), "utf8"))).toEqual({
      version: 1,
      phase: "first-start",
      firstStart: { source: "archive" },
    });
    expect((await stat(join(stateDir, RESTORE_RECORD))).mode & 0o777).toBe(0o600);
  });

  it("names the stream as the source when a stream restore passes it", async () => {
    await restoreFromArtifact(makeRestoreDeps({ rebuildSource: "stream" }));
    expect(JSON.parse(await readFile(join(stateDir, RESTORE_RECORD), "utf8"))).toEqual({
      version: 1,
      phase: "first-start",
      firstStart: { source: "stream" },
    });
  });

  it("leaves no marker when skipSecrets keeps the box's own identity", async () => {
    await restoreFromArtifact(makeRestoreDeps({ skipSecrets: true }));
    await noMarker();
  });

  it("disarms the first-start marker when its folder sync fails before placement", async () => {
    const failure = Object.assign(new Error("folder sync failed"), { code: "EIO" });
    const thrown = await failingOn(
      "open",
      (path) => path === join(stateDir, "flows") && existsSync(join(stateDir, RESTORE_RECORD)),
      failure,
      () => restoreFromArtifact(makeRestoreDeps()),
    );
    expect(thrown).toBe(failure);
    await noMarker();
    expect(existsSync(join(venueDir, "venue.db"))).toBe(false);
  });

  it("leaves no marker when the restore fails after it began writing", async () => {
    await expect(
      restoreFromArtifact(makeRestoreDeps({ modules: withHooks({ "fiscal-verifactu": boom }) })),
    ).rejects.toMatchObject({ code: "restore.hook_failed" });
    await noMarker();
  });

  it("leaves no marker when the venue folder is held by a running server", async () => {
    const lockVenue = async () => {
      throw new AppError("provisioning.database_in_use", { database: "venue.db" });
    };
    await expect(restoreFromArtifact(makeRestoreDeps({ lockVenue }))).rejects.toMatchObject({
      code: "provisioning.database_in_use",
    });
    await noMarker();
  });

  it("removes the marker before it releases the lock when a restore fails", async () => {
    const seen: boolean[] = [];
    const lockVenue = async () => ({
      release: () => {
        seen.push(existsSync(join(stateDir, RESTORE_RECORD)));
      },
    });
    await expect(
      restoreFromArtifact(
        makeRestoreDeps({ lockVenue, modules: withHooks({ "fiscal-verifactu": boom }) }),
      ),
    ).rejects.toMatchObject({ code: "restore.hook_failed" });
    expect(seen).toEqual([false]);
  });

  it("holds the marker while it places the restore", async () => {
    let seenDuringMigrate: boolean | undefined;
    const migrate = vi.fn(async () => {
      seenDuringMigrate = existsSync(join(stateDir, RESTORE_RECORD));
    });
    await restoreFromArtifact(makeRestoreDeps({ migrate }));
    expect(seenDuringMigrate).toBe(true);
  });

  it("leaves no marker when validation refuses the archive", async () => {
    const artifact = buildArtifact(FULL_ENTRIES, { ...MANIFEST, environment: "production" });
    await expect(restoreFromArtifact(makeRestoreDeps({ artifact }))).rejects.toMatchObject({
      code: "restore.environment_mismatch",
    });
    await noMarker();
  });

  // `validateArtifact` creates the state folder; the write does not create one it was not given.
  it("refuses before placing anything when handed a state folder validation never created", async () => {
    const validated = await validateArtifact(makeRestoreDeps());
    const migrate = vi.fn(async () => {});
    await expect(
      writeValidated(validated, makeRestoreDeps({ stateDir: join(stateDir, "absent"), migrate })),
    ).rejects.toMatchObject({ code: "ENOENT" });
    expect(existsSync(join(venueDir, "venue.db"))).toBe(false);
    expect(migrate).not.toHaveBeenCalled();
  });
});

describe("validateArtifact / writeValidated", () => {
  useTempDirs("waitron-validate-");

  function deps(overrides: Partial<RestoreDeps> = {}): RestoreDeps {
    return makeRestoreDeps(overrides);
  }

  it("validateArtifact throws on a wrong recovery key and writes NOTHING", async () => {
    await expect(validateArtifact(deps({ recoveryKey: "the-wrong-key" }))).rejects.toMatchObject({
      code: "recovery.passphrase_invalid",
    });
    await expectVenueUntouched();
    await expect(stat(join(stateDir, "secrets.env"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("validateArtifact throws on an incompatible manifest (gate) and writes NOTHING", async () => {
    const artifact = buildArtifact(FULL_ENTRIES, { ...MANIFEST, environment: "production" });
    await expect(validateArtifact(deps({ artifact }))).rejects.toMatchObject({
      code: "restore.environment_mismatch",
    });
    await expectVenueUntouched();
    await expect(stat(join(stateDir, "secrets.env"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("validateArtifact throws on a traversal entry (guard) and writes NOTHING", async () => {
    const evil: ArchiveEntry[] = [
      { name: "db.dump", bytes: VENUE_BYTES },
      { name: "node.dump", bytes: NODE_BYTES },
      { name: "secrets/../../evil.env", bytes: Buffer.from(SECRET) },
    ];
    await expect(validateArtifact(deps({ artifact: buildArtifact(evil) }))).rejects.toMatchObject({
      code: "restore.unsafe_entry_path",
    });
    await expectVenueUntouched();
    await expect(stat(join(stateDir, "secrets.env"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("borrowed database validation keeps the source when disposed and rejects a second dump", async () => {
    const databasePath = join(stagingDir, "borrowed.db");
    await writeFile(databasePath, VENUE_BYTES);
    const allEntries = [
      { name: "manifest.json", bytes: Buffer.from(JSON.stringify(MANIFEST)) },
      ...FULL_ENTRIES,
    ];
    const entries = allEntries.filter((entry) => entry.name !== "db.dump");
    const validated = await validateDatabaseEntries(entries, databasePath, deps());
    expect(validated.databasePath).toBe(databasePath);
    const nodePath = join(stagingDir, "node.db");
    expect(await readFile(nodePath)).toEqual(NODE_BYTES);
    expect((await stat(nodePath)).mode & 0o777).toBe(0o600);
    await writeFile(nodePath, "existing");
    await expect(validateDatabaseEntries(entries, databasePath, deps())).rejects.toMatchObject({
      code: "EEXIST",
    });
    expect(await readFile(nodePath, "utf8")).toBe("existing");
    await validated.discard();
    expect(await readFile(databasePath)).toEqual(VENUE_BYTES);
    await expect(validateDatabaseEntries(allEntries, databasePath, deps())).rejects.toMatchObject({
      code: "restore.unsafe_entry_path",
    });
  });

  it("validation owns one protected database file and disposal removes only its scratch", async () => {
    const validated = await validateArtifact(deps());
    expect(await readFile(validated.databasePath)).toEqual(VENUE_BYTES);
    expect((await stat(validated.databasePath)).mode & 0o777).toBe(0o600);
    const folder = validated.databasePath.slice(0, validated.databasePath.lastIndexOf("/"));
    expect((await stat(folder)).mode & 0o777).toBe(0o700);
    await validated.discard();
    await validated.discard();
    await expect(stat(folder)).rejects.toMatchObject({ code: "ENOENT" });
    await expectVenueUntouched();
  });

  it("disposal after placement keeps the placed database and secret files", async () => {
    const validated = await validateArtifact(deps());
    await writeValidated(validated, deps());
    await validated.discard();
    await validated.discard();
    await expectVenueRestored();
    expect(await readFile(join(stateDir, "secrets.env"), "utf8")).toBe(SECRET);
  });

  it("source refusal disposes validated scratch without touching the destination", async () => {
    await expect(
      restoreFromArtifact(
        deps({
          checkSourceLive: async () => {
            throw new AppError("restore.stream_source_live", {
              lastChangeAt: "2026-10-12T00:00:00Z",
            });
          },
        }),
      ),
    ).rejects.toMatchObject({ code: "restore.stream_source_live" });
    expect(await readdir(stagingDir)).toEqual([]);
    await expectVenueUntouched();
    await expect(stat(join(stateDir, "secrets.env"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("validateArtifact returns the classified pieces and writeValidated then writes them", async () => {
    const validated = await validateArtifact(deps());
    expect(await readFile(validated.databasePath)).toEqual(VENUE_BYTES);
    expect(validated.secretEntries.map((e) => e.name)).toEqual([
      "secrets/trading.env",
      "secrets/secrets.env",
      "secrets/tls/ca.crt",
      "secrets/tls/ca.key",
      "secrets/tls/server.pem",
    ]);

    await writeValidated(validated, deps());
    await expectVenueRestored();
    expect(await readFile(join(stateDir, "secrets.env"), "utf8")).toBe(SECRET);
  });
});

describe("restore steps", () => {
  useTempDirs("waitron-step-");

  it("restoreDatabase writes the archive's bytes to venue.db and returns that path", async () => {
    const placed = await restoreDatabase({ dumpBytes: VENUE_BYTES, venueDir, log: noopLog });
    expect(placed).toBe(venueFile());
    expect(await readFile(placed)).toEqual(VENUE_BYTES);
    await expect(stat(incomingFile())).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("restoreDatabase leaves the EXISTING database alone when the incoming write cannot start", async () => {
    // The bytes are written to the working file BEFORE anything is removed, so a placement that
    // never gets going leaves the box where it was rather than with no database at all.
    await mkdir(venueDir, { recursive: true });
    await writeFile(venueFile(), "THE-DATABASE-THAT-WAS-ALREADY-THERE");
    await mkdir(incomingFile(), { recursive: true });
    await expect(
      restoreDatabase({ dumpBytes: VENUE_BYTES, venueDir, log: noopLog }),
    ).rejects.toMatchObject({ code: "ERR_FS_EISDIR" });
    expect(await readFile(venueFile(), "utf8")).toBe("THE-DATABASE-THAT-WAS-ALREADY-THERE");
  });

  it("restoreSecrets guards traversal before writing", async () => {
    await expect(
      restoreSecrets({
        entries: [{ name: "secrets/../escape.env", bytes: Buffer.from(SECRET) }],
        stateDir,
        log: noopLog,
      }),
    ).rejects.toMatchObject({ code: "recovery.archive_path_unsafe", params: {} });
  });

  it("restoreSecrets catches a symlinked-parent escape", async () => {
    const outside = await mkdtemp(join(tmpdir(), "waitron-outside-"));
    try {
      await symlink(outside, join(stateDir, "sub"));
      await expect(
        restoreSecrets({
          entries: [{ name: "secrets/sub/x.env", bytes: Buffer.from(SECRET) }],
          stateDir,
          log: noopLog,
        }),
      ).rejects.toMatchObject({
        code: "recovery.archive_path_unsafe",
        params: {},
      });
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it("restoreSecrets strips the prefix and writes via unpackStateFiles", async () => {
    await restoreSecrets({
      entries: [
        { name: "secrets/secrets.env", bytes: Buffer.from(SECRET) },
        { name: "secrets/tls/ca.crt", bytes: Buffer.from("CERT") },
      ],
      stateDir,
      log: noopLog,
    });
    expect(await readFile(join(stateDir, "secrets.env"), "utf8")).toBe(SECRET);
    expect(await readFile(join(stateDir, "tls", "ca.crt"), "utf8")).toBe("CERT");
  });
});

/**
 * The two ways putting a venue file in place goes silently wrong, each against a REAL SQLite file.
 *
 * Neither is visible to a case whose writer was CLOSED rather than killed or left open: a clean
 * `close()` checkpoints the write-ahead file and deletes both sidecars, which is why these cases use
 * a killed child process and a connection deliberately left open.
 */
describe("restoreDatabase places a REAL venue file (the two silent failures)", () => {
  useTempDirs("waitron-place-");

  /** One self-contained SQLite database holding a marker row nothing else has. */
  async function archiveBytes(marker: string): Promise<Buffer> {
    const dir = await mkdtemp(join(tmpdir(), "waitron-archive-"));
    try {
      const path = join(dir, "archive.db");
      const db = new DatabaseSync(path);
      db.exec("create table marker (id integer primary key, v text)");
      db.exec(`insert into marker (v) values ('${marker}')`);
      // No write-ahead mode: the archive comes out as one file with no sidecar, which is what
      // `archiveTo`'s `VACUUM INTO` produces (`packages/store/src/archive.ts`).
      db.close();
      return await readFile(path);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  /** What the venue directory answers with, opened by the product's own opener. */
  async function markersIn(directory: string): Promise<string[]> {
    const store = await openVenueDatabase(directory);
    try {
      const rows = store.venue.all<{ v: string }>(sql`select v from marker order by id`);
      return rows.map((row) => row.v);
    } finally {
      await store.close();
    }
  }

  /**
   * A child commits a row in write-ahead mode and is SIGKILLed — a box losing power mid-service.
   * The committed row is then in `venue.db-wal` and NOT in `venue.db`, and both sidecars are left
   * behind. `-e` runs CommonJS, which is why this is `require` rather than an import.
   */
  async function killedWriter(path: string): Promise<void> {
    const script = `
      const { DatabaseSync } = require("node:sqlite");
      const db = new DatabaseSync(${JSON.stringify(path)});
      db.exec("pragma journal_mode = wal");
      db.exec("create table marker (id integer primary key, v text)");
      db.exec("insert into marker (v) values ('CRASHED-TAIL')");
      process.stdout.write("ready");
      setInterval(() => db, 1000);
    `;
    const child = spawn(process.execPath, ["-e", script], {
      stdio: ["ignore", "pipe", "inherit"],
    });
    let ready = false;
    await new Promise<void>((resolve, reject) => {
      child.stdout.on("data", (chunk: Buffer) => {
        if (chunk.toString("utf8").includes("ready")) {
          ready = true;
          resolve();
        }
      });
      child.once("error", reject);
      child.once("exit", () => {
        if (!ready) reject(new Error("the writer exited before it committed"));
      });
    });
    child.kill("SIGKILL");
    await new Promise<void>((resolve) => child.once("exit", () => resolve()));
  }

  it("removes the STALE SIDECARS a killed writer left, so its tail is not replayed over the archive", async () => {
    await mkdir(venueDir, { recursive: true });
    await killedWriter(venueFile());
    // The crashed writer's row is in the write-ahead file. Replacing `venue.db` alone leaves that
    // file to be recovered on the next open, and the archive's rows are simply absent — with no
    // error raised in either direction.
    expect((await stat(`${venueFile()}-wal`)).size).toBeGreaterThan(0);

    await restoreDatabase({
      dumpBytes: await archiveBytes("FROM-ARCHIVE"),
      venueDir,
      log: noopLog,
    });

    expect(await markersIn(venueDir)).toEqual(["FROM-ARCHIVE"]);
  });

  it("clears the previous installation's restart mark during restore placement", async () => {
    const mark = join(stateDir, "stop-mark.json");
    await writeFile(mark, '{"version":1,"mark":"restart"}');
    await restoreDatabase({ dumpBytes: VENUE_BYTES, venueDir, log: noopLog });
    await expect(stat(mark)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("removes Litestream's own folder beside the replaced database, so a stale record cannot describe it", async () => {
    const ltx = join(venueDir, ".venue.db-litestream", "ltx", "0");
    await mkdir(ltx, { recursive: true });
    await writeFile(join(ltx, "0000000000000005-0000000000000005.ltx"), "from the old database");
    await restoreDatabase({
      dumpBytes: await archiveBytes("FROM-ARCHIVE"),
      venueDir,
      log: noopLog,
    });
    await expect(stat(join(venueDir, ".venue.db-litestream"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    expect(await markersIn(venueDir)).toEqual(["FROM-ARCHIVE"]);
  });

  it("moves the side files with the venue file, so an open connection cannot undo the restore", async () => {
    const live = await openVenueDatabase(venueDir);
    live.venue.run(sql`create table marker (id integer primary key, v text)`);
    live.venue.run(sql`insert into marker (v) values ('LIVE')`);

    await restoreDatabase({
      dumpBytes: await archiveBytes("FROM-ARCHIVE"),
      venueDir,
      log: noopLog,
    });

    // The stale handle is on an orphaned inode now and can still write: `restoreDatabase` takes no
    // lock, and the hold `writeValidated` takes is shared with opens in the same process. Neither
    // its write nor the checkpoint its close performs may reach the file the next boot opens.
    live.venue.run(sql`insert into marker (v) values ('WRITTEN-AFTER-RESTORE')`);
    await live.close();

    expect(await markersIn(venueDir)).toEqual(["FROM-ARCHIVE"]);
  });
});

describe("restore hooks (identity phase)", () => {
  useTempDirs("waitron-hooks-");
  beforeEach(resetSeries);

  it("restores every series purpose through the real fiscal hook", async () => {
    await withTransaction(suite.db, async (tx) => {
      const sif = await registerSif(tx, {
        ...T,
        nodeId: brandNodeId(T.nodeId),
        nif: "89890001K",
        idSistemaInformatico: "WT",
        numeroInstalacion: "S000001",
      });
      expect(sif.numeroInstalacion).toBe("S000001");
      await tx.insert(invoiceSeries).values([
        { nodeId: T.nodeId, code: "FA-1", purpose: "corrective" },
        { nodeId: T.nodeId, code: "FR", purpose: "full_corrective" },
      ]);
    });
    await stampDeployment(suite.db, "preproduction");
    const secret = (await mintMasterKey(suite.db)).secret;
    const fixture = allocationFixture({
      node: { nodeId: brandNodeId(T.nodeId) },
      identity: "P000042",
      softwareId: "WT",
      recoveryKey: true,
      bases: [
        { code: "FA", purpose: "standard" },
        { code: "FF", purpose: "full" },
        { code: "FA-1", purpose: "corrective" },
        { code: "FR", purpose: "full_corrective" },
      ],
    });
    const held = fixture.request("restore");
    const modules = withHooks({ "fiscal-verifactu": FISCAL_RESTORE }).map((module) =>
      module.name === "fiscal-verifactu" ? { ...module, operations: held.preparation } : module,
    );
    await restoreFromArtifact(
      makeRestoreDeps({
        modules,
        withModuleOperations: createRecoveryRestoreRunner(
          modules,
          { binding: held.binding, input: held.input },
          secret,
        ),
      }),
    );
    const sif = await withTransaction(suite.db, (tx) => currentSif(tx, brandNodeId(T.nodeId)));
    const { rows } = await suite.db.execute<{ id: string; code: string; purpose: string }>(sql`
      select id, code, purpose from invoice_series where node_id = ${T.nodeId} and retired_at is null order by purpose desc
    `);
    expect(rows.map(({ code, purpose }) => ({ code, purpose }))).toEqual([
      { code: `FA-${sif.numeroInstalacion}`, purpose: "standard" },
      { code: `FR-${sif.numeroInstalacion}`, purpose: "full_corrective" },
      { code: `FF-${sif.numeroInstalacion}`, purpose: "full" },
      { code: `FA-1-${sif.numeroInstalacion}`, purpose: "corrective" },
    ]);
    expect(parseEnvFile(await readFile(join(stateDir, "trading.env"), "utf8"))).toEqual(
      parseEnvFile(TRADING_ENV),
    );
  });

  it("canonicalizes a sole identity alias before publishing it", async () => {
    const entries = FULL_ENTRIES.map((entry) =>
      entry.name === "secrets/trading.env" ? { ...entry, name: "secrets/./trading.env" } : entry,
    );
    const deps = makeRestoreDeps({
      artifact: buildArtifact(entries),
      modules: withHooks({
        "fiscal-verifactu": async () => ({
          report: "ok",
          series: [
            { code: "FA-9", purpose: "standard" },
            { code: "FF-9", purpose: "full" },
          ],
        }),
      }),
    });
    const validated = await validateArtifact(deps);
    expect(validated.secretEntries.map((entry) => entry.name)).toEqual([
      "secrets/trading.env",
      "secrets/secrets.env",
      "secrets/tls/ca.crt",
      "secrets/tls/ca.key",
      "secrets/tls/server.pem",
    ]);
    await writeValidated(validated, deps);
    const written = parseEnvFile(await readFile(join(stateDir, "trading.env"), "utf8"));
    const { rows } = await suite.db.execute<{ id: string }>(
      sql`select id from invoice_series where node_id = ${T.nodeId} and code = 'FA-9'`,
    );
    expect(rows).toHaveLength(1);
    expect(written).toEqual(parseEnvFile(TRADING_ENV));
    expect(written).not.toHaveProperty("WAITRON_TILL_SERIES_ID");
  });

  it("rejects duplicate identity destinations during validation before set-aside", async () => {
    await writeFile(join(stateDir, "trading.env"), TRADING_ENV);
    const migrate = vi.fn(async () => {});
    const deps = makeRestoreDeps({
      artifact: buildArtifact([
        ...FULL_ENTRIES,
        { name: "secrets/./trading.env", bytes: Buffer.from(TRADING_ENV) },
      ]),
      migrate,
    });
    const error = { code: "restore.unsafe_entry_path" };
    await expect(validateArtifact(deps)).rejects.toMatchObject(error);
    await expect(restoreFromArtifact(deps)).rejects.toMatchObject(error);
    await expectVenueUntouched();
    expect(migrate).not.toHaveBeenCalled();
    expect(await readFile(join(stateDir, "trading.env"), "utf8")).toBe(TRADING_ENV);
    await expect(stat(join(stateDir, "trading.env.replaced"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  describe("two secret names for one file", () => {
    const OLD_KEY = "old-key";
    const aliased = (second: string) =>
      buildArtifact([
        ...FULL_ENTRIES,
        { name: "secrets/tls/server.pem", bytes: Buffer.from("first-key") },
        { name: second, bytes: Buffer.from("second-key") },
      ]);

    it.each([
      ["through a folder link", "secrets/real-tls/server.pem"],
      ["differing only in case", "secrets/tls/SERVER.PEM"],
    ])("are refused %s before anything changes", async (_, second) => {
      await seedOldBox();
      await mkdir(join(stateDir, "real-tls"));
      await symlink(join(stateDir, "real-tls"), join(stateDir, "tls"));
      await writeFile(join(stateDir, "real-tls/server.pem"), OLD_KEY);
      const migrate = vi.fn(async () => {});
      const beforeDatabaseMove = vi.fn();
      const deps = makeRestoreDeps({ artifact: aliased(second), migrate, beforeDatabaseMove });
      const refusal = { code: "restore.unsafe_entry_path", params: { name: second } };
      await expect(validateArtifact(deps)).rejects.toMatchObject(refusal);
      await expect(restoreFromArtifact(deps)).rejects.toMatchObject(refusal);
      expect(migrate).not.toHaveBeenCalled();
      expect(beforeDatabaseMove).not.toHaveBeenCalled();
      await expectOldBox();
      expect(await readFile(join(stateDir, "real-tls/server.pem"), "utf8")).toBe(OLD_KEY);
      expect(await readdir(join(stateDir, "real-tls"))).toEqual(["server.pem"]);
      expect(existsSync(join(stateDir, RESTORE_RECORD))).toBe(false);
    });

    it("are both restored when they name two separate folders", async () => {
      await seedOldBox();
      await mkdir(join(stateDir, "real-tls"));
      await mkdir(join(stateDir, "tls"));
      await writeFile(join(stateDir, "real-tls/server.pem"), OLD_KEY);
      await restoreFromArtifact(
        makeRestoreDeps({ artifact: aliased("secrets/real-tls/server.pem") }),
      );
      expect(await readFile(join(stateDir, "tls/server.pem"), "utf8")).toBe("first-key");
      expect(await readFile(join(stateDir, "real-tls/server.pem"), "utf8")).toBe("second-key");
      expect(await stagedOrPrevious()).toEqual([]);
    });
  });

  it("a secret whose target is a folder is refused before anything changes", async () => {
    await seedOldBox();
    await mkdir(join(stateDir, "tls/server.pem"), { recursive: true });
    const migrate = vi.fn(async () => {});
    await expect(
      restoreFromArtifact(
        makeRestoreDeps({
          artifact: buildArtifact([
            ...FULL_ENTRIES,
            { name: "secrets/tls/server.pem", bytes: Buffer.from("KEY") },
          ]),
          migrate,
        }),
      ),
    ).rejects.toMatchObject({
      code: "restore.unsafe_entry_path",
      params: { name: "secrets/tls/server.pem" },
    });
    expect(migrate).not.toHaveBeenCalled();
    await expectOldBox();
  });

  it.each(["secrets/trading.env.incoming", "secrets/trading.env.replaced"])(
    "an archive entry named %s is refused before anything changes",
    async (name) => {
      await seedOldBox();
      const migrate = vi.fn(async () => {});
      const beforeDatabaseMove = vi.fn();
      const thrown = await restoreFromArtifact(
        makeRestoreDeps({
          artifact: buildArtifact([...FULL_ENTRIES, { name, bytes: Buffer.from("UNCHECKED") }]),
          migrate,
          beforeDatabaseMove,
        }),
      ).catch((error: unknown) => error);
      expect(thrown).toMatchObject({ code: "restore.unsafe_entry_path", params: { name } });
      expect(migrate).not.toHaveBeenCalled();
      await expectOldBox();
      expect(existsSync(join(stateDir, RESTORE_RECORD))).toBe(false);
      expect(beforeDatabaseMove).not.toHaveBeenCalled();
    },
  );

  it("a disk or write failure while writing the secrets leaves the box's database, identity and secrets", async () => {
    await seedOldBox();
    const migrate = vi.fn(async () => {});
    const beforeDatabaseMove = vi.fn();
    const failure = Object.assign(new Error("injected secrets write failure"), { code: "ENOSPC" });
    const thrown = await failingOn(
      "open",
      (path) => path === join(stateDir, "secrets.env.incoming.tmp"),
      failure,
      () => restoreFromArtifact(makeRestoreDeps({ migrate, beforeDatabaseMove })),
    );
    expect(thrown).toBe(failure);
    expect(migrate).not.toHaveBeenCalled();
    await expectOldBox();
    expect(existsSync(join(stateDir, RESTORE_RECORD))).toBe(false);
    expect(beforeDatabaseMove).not.toHaveBeenCalled();
  });

  it("a failed database move retains the placement mark even when put-back fails", async () => {
    await seedOldBox();
    const beforeDatabaseMove = vi.fn();
    const thrown = await failingOn(
      "rename",
      (_from, to) => to === venueFile(),
      Object.assign(new Error("injected placement failure"), { code: "EIO" }),
      () => restoreFromArtifact(makeRestoreDeps({ beforeDatabaseMove })),
    );
    expect(thrown).toMatchObject({
      code: "restore.placement_failed",
      params: { kept: "set_aside" },
    });
    expect(await readFile(join(stateDir, "trading.env"), "utf8")).toBe(OLD_IDENTITY);
    expect(await stagedOrPrevious()).toEqual([]);
    expect(beforeDatabaseMove).toHaveBeenCalledOnce();
  });

  it("an older trading.env.replaced does not survive a database move that put the old database back", async () => {
    await seedOldBox();
    await writeFile(join(stateDir, "trading.env.replaced"), "OLDER IDENTITY\n");
    const thrown = await failingOn(
      "rename",
      (from, to) => from === incomingFile() && to === venueFile(),
      Object.assign(new Error("injected placement failure"), { code: "EIO" }),
      () => restoreFromArtifact(makeRestoreDeps()),
    );
    expect(thrown).toMatchObject({
      code: "restore.placement_failed",
      params: { kept: "previous" },
    });
    expect(await readFile(venueFile())).toEqual(OLD_VENUE);
    expect(await readFile(join(stateDir, "trading.env"), "utf8")).toBe(OLD_IDENTITY);
    await expect(stat(join(stateDir, "trading.env.replaced"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("a restore whose migration failed finishes when it is run again, the old identity still set aside", async () => {
    const artifact = await retryArtifact();
    await seedOldBox();
    const failing = vi.fn(async () => {
      throw new Error("injected migration failure");
    });
    await expect(
      restoreFromArtifact(makeRestoreDeps({ artifact, migrate: failing })),
    ).rejects.toThrow("injected migration failure");
    await expect(stat(join(stateDir, "trading.env"))).rejects.toMatchObject({ code: "ENOENT" });
    await restoreFromArtifact(makeRestoreDeps({ artifact }));
    await expectVenueRestored();
    expect(await readFile(join(stateDir, "trading.env"), "utf8")).toBe(TRADING_ENV);
    expect(await readFile(join(stateDir, "trading.env.replaced"), "utf8")).toBe(OLD_IDENTITY);
    expect(await stagedOrPrevious()).toEqual([]);
  });

  it("marks placement once before moving the database and migrating it", async () => {
    await seedOldBox();
    const events: string[] = [];
    const beforeDatabaseMove = vi.fn(async () => {
      events.push("marked");
    });
    const migrate = vi.fn(async () => {
      events.push("migrate");
      throw new Error("injected migration failure");
    });
    await expect(
      restoreFromArtifact(makeRestoreDeps({ migrate, beforeDatabaseMove })),
    ).rejects.toThrow("injected migration failure");
    expect(events).toEqual(["marked", "migrate"]);
  });

  it("putIdentityBack never replaces a trading.env that took the identity's place", async () => {
    await writeFile(join(stateDir, "trading.env"), TRADING_ENV);
    await writeFile(join(stateDir, "trading.env.replaced"), OLD_IDENTITY);
    const logged: unknown[] = [];
    const log: Logger = (level, event, fields) => logged.push({ level, event, fields });
    expect(await putIdentityBack(stateDir, log)).toBe(false);
    expect(await readFile(join(stateDir, "trading.env"), "utf8")).toBe(TRADING_ENV);
    expect(await readFile(join(stateDir, "trading.env.replaced"), "utf8")).toBe(OLD_IDENTITY);
    await rm(join(stateDir, "trading.env.replaced"));
    await rm(join(stateDir, "trading.env"));
    expect(await putIdentityBack(stateDir, log)).toBe(false);
    expect(logged).toEqual([
      {
        level: "error",
        event: "restore.identity.put_back_failed",
        fields: { errno: "EEXIST" },
      },
      {
        level: "error",
        event: "restore.identity.put_back_failed",
        fields: { errno: "ENOENT" },
      },
    ]);
  });

  it("a publish that fails after the hooks keeps the restored database and puts back the secrets it renamed", async () => {
    await seedOldBox();
    const failure = Object.assign(new Error("injected publish failure"), { code: "EIO" });
    const beforeDatabaseMove = vi.fn();
    const thrown = await failingOn(
      "rename",
      (_from, to) => to === join(stateDir, "tls/server.pem"),
      failure,
      () =>
        restoreFromArtifact(
          makeRestoreDeps({
            artifact: buildArtifact([
              ...FULL_ENTRIES,
              { name: "secrets/tls/server.pem", bytes: Buffer.from("KEY") },
            ]),
            beforeDatabaseMove,
          }),
        ),
    );
    expect(thrown).toBe(failure);
    await expectVenueRestored();
    expect(await readFile(join(stateDir, "secrets.env"), "utf8")).toBe(OLD_SECRET);
    await expect(stat(join(stateDir, "trading.env"))).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readFile(join(stateDir, "trading.env.replaced"), "utf8")).toBe(OLD_IDENTITY);
    expect(await stagedOrPrevious()).toEqual([]);
    expect(beforeDatabaseMove).toHaveBeenCalledOnce();
  });

  it("a finished restore leaves no staged or previous files", async () => {
    await seedOldBox();
    await mkdir(join(stateDir, "tls"));
    await writeFile(join(stateDir, "tls/server.pem"), "OLD KEY");
    await restoreFromArtifact(
      makeRestoreDeps({
        artifact: buildArtifact([
          ...FULL_ENTRIES,
          { name: "secrets/tls/server.pem", bytes: Buffer.from("KEY") },
        ]),
      }),
    );
    await expectVenueRestored();
    expect(await readFile(join(stateDir, "secrets.env"), "utf8")).toBe(SECRET);
    expect(await readFile(join(stateDir, "tls/server.pem"), "utf8")).toBe("KEY");
    expect(await readFile(join(stateDir, "trading.env"), "utf8")).toBe(TRADING_ENV);
    expect(await stagedOrPrevious()).toEqual([]);
  });

  it("migrates AFTER the venue file is in place and BEFORE any hook; hooks run BEFORE secrets are written", async () => {
    const order: string[] = [];
    const migrate = vi.fn(async () => {
      expect(await readFile(venueFile())).toEqual(VENUE_BYTES);
      order.push("migrate");
    });
    const hook: RestoreHook = async () => {
      order.push("hook");
      await expect(stat(join(stateDir, "secrets.env"))).rejects.toMatchObject({ code: "ENOENT" });
      return { report: "ok" };
    };
    await restoreFromArtifact(
      makeRestoreDeps({ migrate, modules: withHooks({ "fiscal-verifactu": hook }) }),
    );
    expect(order).toEqual(["migrate", "hook"]);
    // The venue DIRECTORY, not a connection string: `applyMigrations` opens the two files itself.
    expect(migrate).toHaveBeenCalledWith(venueDir, expect.any(Array), {
      requireExistingNode: true,
    });
    expect(await readFile(join(stateDir, "secrets.env"), "utf8")).toBe(SECRET);
  });

  it("skipSecrets:true runs NO hook and reads no identity — an artifact with no trading.env restores fine", async () => {
    const hook = vi.fn(async () => ({ report: "must not run" }));
    const noIdentity = FULL_ENTRIES.filter((e) => e.name !== "secrets/trading.env");
    await restoreFromArtifact(
      makeRestoreDeps({
        skipSecrets: true,
        artifact: buildArtifact(noIdentity),
        modules: withHooks({ "fiscal-verifactu": hook }),
      }),
    );
    expect(hook).not.toHaveBeenCalled();
  });

  it("hands each hook (tx, node) with the ids from the ARTIFACT's trading.env, not the target's", async () => {
    await writeFile(
      join(stateDir, "trading.env"),
      formatEnvFile({
        WAITRON_NODE_ID: "stale",
      }),
    );
    const hook = vi.fn(async () => ({ report: "ok" }));
    await restoreFromArtifact(
      makeRestoreDeps({ modules: withHooks({ "fiscal-verifactu": hook }) }),
    );
    expect(hook).toHaveBeenCalledWith(expect.anything(), {
      nodeId: T.nodeId,
    });
    expect(await readFile(join(stateDir, "trading.env"), "utf8")).toBe(TRADING_ENV); // the artifact's, restored over the stale one
  });

  it("sets the identity aside before placing, and puts it back when placement fails", async () => {
    const existing = formatEnvFile({
      ...parseEnvFile(TRADING_ENV),
      WAITRON_NODE_ID: "c0000000-0000-4000-8000-0000000000aa",
    });
    await writeFile(join(stateDir, "trading.env"), existing);
    const blocker = join(stagingDir, "not-a-directory");
    await mkdir(join(blocker, "venue"), { recursive: true });
    const migrate = vi.fn(async () => {});
    const lockVenue = async () => ({ release: () => {} });
    const beforeDatabaseMove = vi.fn();
    const realMkdir = nativeFs.mkdir;
    const duringPlacement: { live: boolean; aside: string }[] = [];
    const placement = vi.spyOn(nativeFs, "mkdir").mockImplementation(async (...args) => {
      if (String(args[0]) === join(blocker, "venue")) {
        duringPlacement.push({
          live: existsSync(join(stateDir, "trading.env")),
          aside: await readFile(join(stateDir, "trading.env.replaced"), "utf8"),
        });
        throw Object.assign(new Error("ENOENT: injected placement mkdir refusal"), {
          code: "ENOENT",
        });
      }
      return realMkdir(...args);
    });
    syncBuiltinESMExports();
    let thrown: unknown;
    try {
      await restoreFromArtifact(
        makeRestoreDeps({
          venueDir: join(blocker, "venue"),
          migrate,
          lockVenue,
          beforeDatabaseMove,
        }),
      );
    } catch (error) {
      thrown = error;
    } finally {
      placement.mockRestore();
      syncBuiltinESMExports();
    }
    expect(String(thrown)).toMatch(/ENOTDIR|ENOENT/);
    expect(duringPlacement).toEqual([{ live: false, aside: existing }]);
    expect(migrate).not.toHaveBeenCalled();
    expect(await readFile(join(stateDir, "trading.env"), "utf8")).toBe(existing);
    await expect(stat(join(stateDir, "trading.env.replaced"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    expect(beforeDatabaseMove).toHaveBeenCalledOnce();
  });

  it("a note that cannot be deleted refuses the restore with the identity where it was", async () => {
    const existing = formatEnvFile({
      ...parseEnvFile(TRADING_ENV),
      WAITRON_NODE_ID: "c0000000-0000-4000-8000-0000000000aa",
    });
    await writeFile(join(stateDir, "trading.env"), existing);
    await mkdir(join(stateDir, BACKUP_ROOM_NOTE_FILE));
    const migrate = vi.fn(async () => {});
    await expect(restoreFromArtifact(makeRestoreDeps({ migrate }))).rejects.toMatchObject({
      code: expect.stringMatching(/^(EISDIR|EPERM)$/),
    });
    expect(migrate).not.toHaveBeenCalled();
    await expectVenueUntouched();
    expect(await readFile(join(stateDir, "trading.env"), "utf8")).toBe(existing);
    await expect(stat(join(stateDir, "trading.env.replaced"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("removes a replaced box's reset marker before the placement's first write", async () => {
    await writeFile(
      join(stateDir, REPLACED_RESET_FILE),
      JSON.stringify({ phase: "wiping", setAside: false }),
    );
    // Something at the note's path that no unlink removes, so the placement's first write fails.
    await mkdir(join(stateDir, BACKUP_ROOM_NOTE_FILE));
    await expect(restoreFromArtifact(makeRestoreDeps())).rejects.toMatchObject({
      code: expect.stringMatching(/^(EISDIR|EPERM)$/),
    });
    await expect(stat(join(stateDir, REPLACED_RESET_FILE))).rejects.toMatchObject({
      code: "ENOENT",
    });
    await expectVenueUntouched();
  });

  it("a restore placed while a replaced reset waits for the venue lock is left alone", async () => {
    await writeFile(
      join(stateDir, REPLACED_RESET_FILE),
      JSON.stringify({ phase: "wiping", setAside: false }),
    );
    let restored = false;
    // The restore takes the lock, places its database and lets go, between the reset's first read
    // of the marker and the reset's own hold.
    const restoreThenLock = async (directory: string) => {
      await restoreFromArtifact(makeRestoreDeps());
      restored = true;
      return lockVenueDatabase(directory);
    };

    await expect(
      finishReplacedReset({ stateDir, venueDir, backupsDir: null, log: noopLog }, restoreThenLock),
    ).resolves.toBe(false);

    expect(restored).toBe(true);
    await expectVenueRestored();
    expect(await readFile(join(stateDir, "trading.env"), "utf8")).toBe(TRADING_ENV);
  });

  it("a failed hook leaves NO trading.env, neither the target's nor the artifact's", async () => {
    const existing = formatEnvFile({
      ...parseEnvFile(TRADING_ENV),
      WAITRON_NODE_ID: "c0000000-0000-4000-8000-0000000000aa",
    });
    await writeFile(join(stateDir, "trading.env"), existing);
    const boom: RestoreHook = async () => {
      throw new AppError("restore.unexpected_entry", { name: "boom" });
    };
    await expect(
      restoreFromArtifact(makeRestoreDeps({ modules: withHooks({ "fiscal-verifactu": boom }) })),
    ).rejects.toMatchObject({
      code: "restore.hook_failed",
      params: { module: "fiscal-verifactu", code: "restore.unexpected_entry" },
    });
    await expectVenueRestored();
    await expect(stat(join(stateDir, "trading.env"))).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readFile(join(stateDir, "trading.env.replaced"), "utf8")).toBe(existing);
    expect(await stagedOrPrevious()).toEqual([]);
  });

  it("a pre-existing identity is UNTOUCHED under skipSecrets", async () => {
    const own = formatEnvFile({ WAITRON_NODE_ID: "own" });
    await writeFile(join(stateDir, "trading.env"), own);
    await restoreFromArtifact(makeRestoreDeps({ skipSecrets: true }));
    expect(await readFile(join(stateDir, "trading.env"), "utf8")).toBe(own);
    await expect(stat(join(stateDir, "trading.env.replaced"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("series returned → old retired + new opened in the SAME transaction, trading.env keeps its node identity", async () => {
    const hook: RestoreHook = async () => ({
      report: "ok",
      series: [
        { code: "FA-9", purpose: "standard" },
        { code: "FF-9", purpose: "full" },
      ],
    });
    await restoreFromArtifact(
      makeRestoreDeps({ modules: withHooks({ "fiscal-verifactu": hook }) }),
    );
    expect(await seriesOfNode()).toEqual([
      { code: "FA", retired: true, next: 1 },
      { code: "FA-9", retired: false, next: 1 },
      { code: "FF", retired: true, next: 1 },
      { code: "FF-9", retired: false, next: 1 },
    ]);
    const written = parseEnvFile(await readFile(join(stateDir, "trading.env"), "utf8"));
    const original = parseEnvFile(TRADING_ENV);
    expect(written).not.toHaveProperty("WAITRON_TILL_SERIES_ID");
    expect(written).toEqual(original);
    expect(Object.keys(written)).toEqual(Object.keys(original)); // order preserved
  });

  it("no series returned → the node must still hold one live standard series, and trading.env is byte-identical", async () => {
    const artifact = await retryArtifact();
    await restoreFromArtifact(
      makeRestoreDeps({
        artifact,
        modules: withHooks({ "fiscal-verifactu": async () => ({ report: "ok" }) }),
      }),
    );
    expect(await readFile(join(stateDir, "trading.env"), "utf8")).toBe(TRADING_ENV);
    // The restored node has NO live standard series (retired in the backup) → refuse, no identity written.
    await suite.db
      .update(invoiceSeries)
      .set({ retiredAt: new Date() })
      .where(eq(invoiceSeries.id, T.seriesId));
    await expect(
      restoreFromArtifact(makeRestoreDeps({ artifact, modules: withHooks({}) })),
    ).rejects.toMatchObject({
      code: "restore.hook_failed",
      params: { module: "core", code: "series.no_standard_for_node" },
    });
    await expect(stat(join(stateDir, "trading.env"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("refuses a restored identity with no full invoice series before publishing trading.env", async () => {
    await suite.db
      .update(invoiceSeries)
      .set({ retiredAt: new Date() })
      .where(eq(invoiceSeries.id, T.fullSeriesId));
    await expect(
      restoreFromArtifact(makeRestoreDeps({ modules: withHooks({}) })),
    ).rejects.toMatchObject({
      code: "restore.hook_failed",
      params: { module: "core", code: "series.no_full_for_node" },
    });
    await expect(stat(join(stateDir, "trading.env"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("no series returned after standard series replacement → env identity is unchanged", async () => {
    await suite.db.insert(invoiceSeries).values({ nodeId: T.nodeId, code: "FB" });
    await suite.db
      .update(invoiceSeries)
      .set({ retiredAt: new Date() })
      .where(eq(invoiceSeries.id, T.seriesId));
    await restoreFromArtifact(makeRestoreDeps({ modules: withHooks({}) }));
    const written = parseEnvFile(await readFile(join(stateDir, "trading.env"), "utf8"));
    const [fb] = await suite.db
      .select({ id: invoiceSeries.id })
      .from(invoiceSeries)
      .where(eq(invoiceSeries.code, "FB"));
    expect(fb!.id).not.toBe(T.seriesId);
    expect(written).toEqual(parseEnvFile(TRADING_ENV));
    expect(written).not.toHaveProperty("WAITRON_TILL_SERIES_ID");
  });

  it("no series returned and TWO live standard series in the restored db → refused (loud), no identity written", async () => {
    await suite.db.insert(invoiceSeries).values({ nodeId: T.nodeId, code: "FB" });
    await expect(restoreFromArtifact(makeRestoreDeps({ modules: withHooks({}) }))).rejects.toThrow(
      /more than one standard series/,
    );
    await expect(stat(join(stateDir, "trading.env"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("a failure AFTER the replacement series were inserted rolls the inserts and the retire back", async () => {
    // Two standard replacements insert fine; the settling read then finds two live standard series
    // and aborts — the inserts and the retire must both be gone.
    const hook: RestoreHook = async () => ({
      report: "ok",
      series: [
        { code: "FA-9", purpose: "standard" },
        { code: "FA-10", purpose: "standard" },
      ],
    });
    await expect(
      restoreFromArtifact(makeRestoreDeps({ modules: withHooks({ "fiscal-verifactu": hook }) })),
    ).rejects.toThrow(/more than one standard series/);
    expect(await seriesOfNode()).toEqual([
      { code: "FA", retired: false, next: 1 },
      { code: "FF", retired: false, next: 1 },
    ]);
    await expect(stat(join(stateDir, "trading.env"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("a colliding replacement code fails AFTER the retire started and rolls everything back", async () => {
    // `FA` is the node's own live code; returning it collides with the retired row → the whole
    // transaction (the retire included) rolls back, and no identity is written.
    const hook: RestoreHook = async () => ({
      report: "ok",
      series: [{ code: "FA", purpose: "standard" }],
    });
    await expect(
      restoreFromArtifact(makeRestoreDeps({ modules: withHooks({ "fiscal-verifactu": hook }) })),
    ).rejects.toMatchObject({
      code: "restore.hook_failed",
      params: { module: "fiscal-verifactu", code: "series.code_collision" },
    });
    expect(await seriesOfNode()).toEqual([
      { code: "FA", retired: false, next: 1 },
      { code: "FF", retired: false, next: 1 },
    ]);
    await expect(stat(join(stateDir, "trading.env"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(stat(join(stateDir, "secrets.env"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("two modules returning series → restore.series_conflict; an empty list → hook_failed wrapping no_standard_for_node", async () => {
    const artifact = await retryArtifact();
    const a: RestoreHook = async () => ({
      report: "a",
      series: [{ code: "FA-1", purpose: "standard" }],
    });
    const b: RestoreHook = async () => ({
      report: "b",
      series: [{ code: "FA-2", purpose: "standard" }],
    });
    await expect(
      restoreFromArtifact(
        makeRestoreDeps({
          artifact,
          modules: withHooks({ core: a, "fiscal-verifactu": b }),
        }),
      ),
    ).rejects.toMatchObject({
      code: "restore.series_conflict",
      params: { modules: "core,fiscal-verifactu" },
    });
    const empty: RestoreHook = async () => ({ report: "a", series: [] });
    await expect(
      restoreFromArtifact(
        makeRestoreDeps({ artifact, modules: withHooks({ "fiscal-verifactu": empty }) }),
      ),
    ).rejects.toMatchObject({
      code: "restore.hook_failed",
      params: { module: "fiscal-verifactu", code: "series.no_standard_for_node" },
    });
  });

  it.each(["key", "file"] as const)(
    "refuses a missing identity %s during validation, with the target intact",
    async (missing) => {
      const existing = formatEnvFile({
        ...parseEnvFile(TRADING_ENV),
        WAITRON_NODE_ID: "c0000000-0000-4000-8000-0000000000aa",
      });
      await writeFile(join(stateDir, "trading.env"), existing);
      const entries = FULL_ENTRIES.filter((e) => e.name !== "secrets/trading.env");
      if (missing === "key") {
        entries.push({
          name: "secrets/trading.env",
          bytes: Buffer.from(formatEnvFile({ ...parseEnvFile(TRADING_ENV), WAITRON_NODE_ID: "" })),
        });
      }
      const migrate = vi.fn(async () => {});
      const restoreDeps = makeRestoreDeps({
        artifact: buildArtifact(entries),
        migrate,
      });
      const error = {
        code: "restore.identity_incomplete",
        params: { missing: missing === "key" ? "WAITRON_NODE_ID" : "trading.env" },
      };

      await expect(restoreFromArtifact(restoreDeps)).rejects.toMatchObject(error);
      await expectVenueUntouched();
      expect.soft(migrate).not.toHaveBeenCalled();
      await expect(readFile(join(stateDir, "trading.env"), "utf8")).resolves.toBe(existing);
      await expect(stat(join(stateDir, "trading.env.replaced"))).rejects.toMatchObject({
        code: "ENOENT",
      });
      await expect(validateArtifact(restoreDeps)).rejects.toMatchObject(error);
    },
  );

  it("identity_incomplete on a missing key or file; identity_unknown on a node the restored db lacks", async () => {
    const base = FULL_ENTRIES.filter((e) => e.name !== "secrets/trading.env");
    const withEnv = (body: string) =>
      buildArtifact([...base, { name: "secrets/trading.env", bytes: Buffer.from(body) }]);
    await expect(
      restoreFromArtifact(
        makeRestoreDeps({
          artifact: withEnv(formatEnvFile({ ...parseEnvFile(TRADING_ENV), WAITRON_NODE_ID: "" })),
        }),
      ),
    ).rejects.toMatchObject({
      code: "restore.identity_incomplete",
      params: { missing: "WAITRON_NODE_ID" },
    });
    await expect(
      restoreFromArtifact(makeRestoreDeps({ artifact: buildArtifact(base) })),
    ).rejects.toMatchObject({
      code: "restore.identity_incomplete",
      params: { missing: "trading.env" },
    });
    await expect(
      restoreFromArtifact(
        makeRestoreDeps({
          artifact: withEnv(
            formatEnvFile({
              ...parseEnvFile(TRADING_ENV),
              WAITRON_NODE_ID: "c0000000-0000-4000-8000-0000000000ff",
            }),
          ),
        }),
      ),
    ).rejects.toMatchObject({ code: "restore.identity_unknown" });
    await expect(stat(join(stateDir, "trading.env"))).rejects.toMatchObject({ code: "ENOENT" });
  });
});

describe("backup settings and the database module list round-trip", () => {
  useTempDirs("waitron-optstate-");
  beforeEach(resetSeries); // the round-trips run the identity phase; re-arm the node's one live series

  const BACKUP_ENV = "ARCHIVE_FOLDER=/mnt/usb\nARCHIVE_RETAIN=7\n";
  const OPTIONAL_ENTRIES: ArchiveEntry[] = [
    { name: "secrets/backup.env", bytes: Buffer.from(BACKUP_ENV) },
  ];

  it("a restored box takes the module list from the archive's database", async () => {
    const source = join(stagingDir, "archive-venue");
    await seedModuleSettings(source, { bookings: false, "fiscal-none": false });
    const bytes = await readFile(join(source, "venue.db"));
    await seedModuleSettings(venueDir, { bookings: true, "fiscal-none": false });
    await restoreFromArtifact(
      makeRestoreDeps({
        skipSecrets: true,
        artifact: buildArtifact(
          FULL_ENTRIES.map((entry) => (entry.name === "db.dump" ? { ...entry, bytes } : entry)),
        ),
        migrate: applyMigrations,
      }),
    );
    const restored = await openVenueDatabase(venueDir);
    try {
      const present = await readModuleConfig(restored.venue);
      expect(fiscalSlot(enabledModules(ALL_MODULES, present), null).id).toBe("verifactu");
      expect([...present.overrides]).toEqual([
        ["bookings", false],
        ["fiscal-none", false],
      ]);
    } finally {
      await restored.close();
    }
  });

  it("a restored venue shows the backup's pack record", async () => {
    const pack = {
      number: 3,
      madeAt: "2026-10-30T09:00:00.000Z",
      madeBy: null,
      cloudQr: true,
      masterKeyPack: 2,
    };
    const source = join(stagingDir, "archive-venue");
    await seedModuleSettings(source, {});
    const archived = await openVenueDatabase(source);
    try {
      await withTransaction(archived.venue, (tx) => savePackRecord(tx, pack, undefined, true));
    } finally {
      await archived.close();
    }
    const bytes = await readFile(join(source, "venue.db"));
    await seedModuleSettings(venueDir, {});
    const destination = await openVenueDatabase(venueDir);
    try {
      await withTransaction(destination.venue, (tx) =>
        savePackRecord(tx, {
          ...pack,
          number: 9,
          cloudQr: false,
          masterKeyPack: 9,
        }),
      );
    } finally {
      await destination.close();
    }
    await restoreFromArtifact(
      makeRestoreDeps({
        skipSecrets: true,
        artifact: buildArtifact(
          FULL_ENTRIES.map((entry) => (entry.name === "db.dump" ? { ...entry, bytes } : entry)),
        ),
        migrate: applyMigrations,
      }),
    );
    const restored = await openVenueDatabase(venueDir);
    try {
      expect(await readPackRecord(restored.venue)).toEqual(pack);
      expect((await readSettings(restored.venue, RECOVERY_PACK_SETTINGS)).doc.pending).toBe(true);
    } finally {
      await restored.close();
    }
  });

  it("restores backup settings onto a FRESH state dir, leaving the box's OWN recovery.json untouched", async () => {
    // `recovery.json` is this box's own escalation counter and is never captured.
    await writeFile(join(stateDir, "recovery.json"), '{"failures":2}\n');
    await restoreFromArtifact(
      makeRestoreDeps({ artifact: buildArtifact([...FULL_ENTRIES, ...OPTIONAL_ENTRIES]) }),
    );
    expect(await readFile(join(stateDir, "backup.env"), "utf8")).toBe(BACKUP_ENV);
    expect(await readFile(join(stateDir, "recovery.json"), "utf8")).toBe('{"failures":2}\n');
  });

  it("omits the old backup destination from a managed Cloud restore", async () => {
    await restoreFromArtifact(
      makeRestoreDeps({
        managedCloud: {
          requestId: "1ea4560a-77ac-4c4b-8abc-06d09fe8c60e",
          pointId: "252998c0-69eb-4bbc-a0f9-a8ba6451db42",
        },
        artifact: buildArtifact([...FULL_ENTRIES, ...OPTIONAL_ENTRIES]),
      }),
    );
    await expect(stat(join(stateDir, "backup.env"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("skipSecrets keeps this box's backup settings", async () => {
    await restoreFromArtifact(
      makeRestoreDeps({
        skipSecrets: true,
        artifact: buildArtifact([...FULL_ENTRIES, ...OPTIONAL_ENTRIES]),
      }),
    );
    await expect(stat(join(stateDir, "backup.env"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("a database with no modules row refuses an ambiguous fiscal slot", async () => {
    const source = join(stagingDir, "archive-venue");
    await applyMigrations(source, migrationOptionsFor(manifestSets(), null));
    const bytes = await readFile(join(source, "venue.db"));
    await seedModuleSettings(venueDir, { "fiscal-none": false });
    await restoreFromArtifact(
      makeRestoreDeps({
        skipSecrets: true,
        artifact: buildArtifact(
          FULL_ENTRIES.map((entry) => (entry.name === "db.dump" ? { ...entry, bytes } : entry)),
        ),
        migrate: applyMigrations,
      }),
    );
    const restored = await openVenueDatabase(venueDir);
    try {
      const missing = await readModuleConfig(restored.venue);
      let ambiguous: unknown;
      try {
        fiscalSlot(enabledModules(ALL_MODULES, missing), null);
      } catch (err) {
        ambiguous = err;
      }
      expect(isAppError(ambiguous) && ambiguous.code).toBe("module.fiscal_slot_ambiguous");
    } finally {
      await restored.close();
    }
  });
});

describe("restore steps — failures part-way", () => {
  useTempDirs("waitron-step-fail-");

  it("restoreDatabase removes its working file and rethrows when the old database cannot be removed", async () => {
    // A venue path that is a non-empty DIRECTORY cannot be removed by a plain file removal.
    await mkdir(join(venueFile(), "held"), { recursive: true });
    const logged: string[] = [];

    await expect(
      restoreDatabase({
        dumpBytes: VENUE_BYTES,
        venueDir,
        log: (_level, event) => logged.push(event),
      }),
    ).rejects.toMatchObject({ code: "ERR_FS_EISDIR" });

    await expect(stat(incomingFile())).rejects.toMatchObject({ code: "ENOENT" });
    expect((await stat(join(venueFile(), "held"))).isDirectory()).toBe(true);
    expect(logged).toEqual(["restore.db.staged"]);
  });

  it("restoreDatabase keeps the OLD database when Litestream's folder cannot be removed", async () => {
    await mkdir(venueDir, { recursive: true });
    await writeFile(venueFile(), "THE-DATABASE-THAT-WAS-ALREADY-THERE");
    // A folder its owner cannot write: the recursive removal cannot unlink the file inside it.
    const locked = join(venueDir, ".venue.db-litestream", "ltx", "0");
    await mkdir(locked, { recursive: true });
    await writeFile(join(locked, "0000000000000005-0000000000000005.ltx"), "old");
    await chmod(locked, 0o500);
    try {
      await expect(
        restoreDatabase({ dumpBytes: VENUE_BYTES, venueDir, log: noopLog }),
      ).rejects.toMatchObject({ code: "EACCES" });
    } finally {
      await chmod(locked, 0o700);
    }
    expect(await readFile(venueFile(), "utf8")).toBe("THE-DATABASE-THAT-WAS-ALREADY-THERE");
    await expect(stat(incomingFile())).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("setAsideExistingIdentity rethrows a failure other than a missing identity, leaving the identity in place", async () => {
    await writeFile(join(stateDir, "trading.env"), TRADING_ENV);
    // A non-empty directory where the set-aside copy goes: the rename cannot replace it.
    await mkdir(join(stateDir, "trading.env.replaced", "held"), { recursive: true });
    const logged: string[] = [];

    await expect(
      setAsideExistingIdentity(stateDir, (_level, event) => logged.push(event)),
    ).rejects.toMatchObject({ code: "EISDIR" });

    expect(await readFile(join(stateDir, "trading.env"), "utf8")).toBe(TRADING_ENV);
    expect(logged).toEqual([]);
  });
});

/**
 * Whatever step of the placement fails, the venue folder ends with the OLD database or the NEW one,
 * never neither. The failures a real filesystem cannot be made to produce on demand are injected
 * through `restoreDatabase`'s `fs` argument.
 */
describe("restoreDatabase keeps one whole database whatever step fails", () => {
  useTempDirs("waitron-place-fail-");

  const OLD = { "": "OLD-MAIN", "-wal": "OLD-WAL", "-shm": "OLD-SHM" } as const;

  async function seedOldSet(): Promise<void> {
    await mkdir(venueDir, { recursive: true });
    for (const [suffix, bytes] of Object.entries(OLD)) {
      await writeFile(`${venueFile()}${suffix}`, bytes);
    }
  }

  async function asideFolders(): Promise<string[]> {
    return (await readdir(venueDir)).filter((name) => name.startsWith(".venue.db-replaced-"));
  }

  function injected(code: string): NodeJS.ErrnoException {
    return Object.assign(new Error(`injected ${code}`), { code });
  }

  /** The real calls, with `rename` refused for the moves `refuse` picks. */
  function renameRefusing(refuse: (from: string, to: string) => boolean) {
    return {
      rm,
      rmdir,
      rename: async (from: string, to: string) => {
        if (refuse(from, to)) throw injected("EIO");
        await rename(from, to);
      },
    };
  }

  it("puts the old database back when a side file is a directory, and says so with a code", async () => {
    await seedOldSet();
    await rm(`${venueFile()}-wal`);
    await mkdir(`${venueFile()}-wal`);

    await expect(
      restoreDatabase({ dumpBytes: VENUE_BYTES, venueDir, log: noopLog }),
    ).rejects.toMatchObject({ code: "restore.placement_failed", params: { kept: "previous" } });

    expect(await readFile(venueFile(), "utf8")).toBe(OLD[""]);
    expect(await readFile(`${venueFile()}-shm`, "utf8")).toBe(OLD["-shm"]);
    expect((await stat(`${venueFile()}-wal`)).isDirectory()).toBe(true);
    await expect(stat(incomingFile())).rejects.toMatchObject({ code: "ENOENT" });
    expect(await asideFolders()).toEqual([]);
  });

  it("puts the whole old set back when the incoming copy cannot be renamed into place", async () => {
    await seedOldSet();

    await expect(
      restoreDatabase({
        dumpBytes: VENUE_BYTES,
        venueDir,
        log: noopLog,
        fs: renameRefusing((from) => from === incomingFile()),
      }),
    ).rejects.toMatchObject({ code: "restore.placement_failed", params: { kept: "previous" } });

    for (const [suffix, bytes] of Object.entries(OLD)) {
      expect(await readFile(`${venueFile()}${suffix}`, "utf8")).toBe(bytes);
    }
    await expect(stat(incomingFile())).rejects.toMatchObject({ code: "ENOENT" });
    expect(await asideFolders()).toEqual([]);
  });

  it("still reports the old set kept when its emptied aside folder cannot be removed", async () => {
    await seedOldSet();

    await expect(
      restoreDatabase({
        dumpBytes: VENUE_BYTES,
        venueDir,
        log: noopLog,
        fs: {
          ...renameRefusing((from) => from === incomingFile()),
          rmdir: async () => {
            throw injected("EBUSY");
          },
        },
      }),
    ).rejects.toMatchObject({ code: "restore.placement_failed", params: { kept: "previous" } });

    for (const [suffix, bytes] of Object.entries(OLD)) {
      expect(await readFile(`${venueFile()}${suffix}`, "utf8")).toBe(bytes);
    }
  });

  it("names the aside folder holding the old database when putting it back fails", async () => {
    await seedOldSet();
    const failure = restoreDatabase({
      dumpBytes: VENUE_BYTES,
      venueDir,
      log: noopLog,
      fs: renameRefusing((from, to) => from === incomingFile() || to === `${venueFile()}-wal`),
    });
    await expect(failure).rejects.toMatchObject({
      code: "restore.placement_failed",
      params: { kept: "set_aside" },
    });

    const [folder] = await asideFolders();
    await expect(failure).rejects.toMatchObject({ params: { folder } });
    const aside = join(venueDir, folder!);
    // The main file stays with the side file that could not go back, never back without it.
    expect(await readFile(join(aside, "venue.db"), "utf8")).toBe(OLD[""]);
    expect(await readFile(join(aside, "venue.db-wal"), "utf8")).toBe(OLD["-wal"]);
    await expect(stat(venueFile())).rejects.toMatchObject({ code: "ENOENT" });
    await expect(stat(incomingFile())).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("keeps the placed database and logs the aside folder when the old copy cannot be removed", async () => {
    await seedOldSet();
    const logged: { level: string; event: string; fields: unknown }[] = [];

    await restoreDatabase({
      dumpBytes: VENUE_BYTES,
      venueDir,
      log: (level, event, fields) => logged.push({ level, event, fields }),
      fs: {
        rename,
        rmdir,
        rm: async (path, options) => {
          if (String(path).includes(".venue.db-replaced-")) throw injected("EACCES");
          await rm(path, options);
        },
      },
    });

    await expectVenueRestored();
    const [folder] = await asideFolders();
    expect(await readFile(join(venueDir, folder!, "venue.db"), "utf8")).toBe(OLD[""]);
    expect(logged).toContainEqual({
      level: "warn",
      event: "restore.db.aside_kept",
      fields: { folder, errno: "EACCES" },
    });
  });

  it("removes a symlink at a side-file path rather than moving it, and places the new database", async () => {
    await seedOldSet();
    const elsewhere = join(stagingDir, "not-the-venue");
    await writeFile(elsewhere, "NOT-DATABASE-CONTENT");
    await rm(`${venueFile()}-shm`);
    await symlink(elsewhere, `${venueFile()}-shm`);

    await restoreDatabase({ dumpBytes: VENUE_BYTES, venueDir, log: noopLog });

    await expectVenueRestored();
    await expect(stat(`${venueFile()}-shm`)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readFile(elsewhere, "utf8")).toBe("NOT-DATABASE-CONTENT");
    expect(await asideFolders()).toEqual([]);
  });

  it("removes a symlink at a side-file path even when the placement fails, so it is not put back", async () => {
    await seedOldSet();
    const elsewhere = join(stagingDir, "not-the-venue");
    await writeFile(elsewhere, "NOT-DATABASE-CONTENT");
    await rm(`${venueFile()}-shm`);
    await symlink(elsewhere, `${venueFile()}-shm`);

    await expect(
      restoreDatabase({
        dumpBytes: VENUE_BYTES,
        venueDir,
        log: noopLog,
        fs: renameRefusing((from) => from === incomingFile()),
      }),
    ).rejects.toMatchObject({ code: "restore.placement_failed", params: { kept: "previous" } });

    expect(await readFile(venueFile(), "utf8")).toBe(OLD[""]);
    expect(await readFile(`${venueFile()}-wal`, "utf8")).toBe(OLD["-wal"]);
    await expect(lstat(`${venueFile()}-shm`)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readFile(elsewhere, "utf8")).toBe("NOT-DATABASE-CONTENT");
    expect(await asideFolders()).toEqual([]);
  });

  it("puts the old database back and says so when the incoming copy cannot be removed either", async () => {
    await seedOldSet();
    await rm(`${venueFile()}-wal`);
    await mkdir(`${venueFile()}-wal`);
    const logged: { level: string; event: string; fields: unknown }[] = [];
    let incomingRemovals = 0;

    await expect(
      restoreDatabase({
        dumpBytes: VENUE_BYTES,
        venueDir,
        log: (level, event, fields) => logged.push({ level, event, fields }),
        fs: {
          rename,
          rmdir,
          rm: async (path, options) => {
            if (path === incomingFile() && ++incomingRemovals === 2) throw injected("EACCES");
            await rm(path, options);
          },
        },
      }),
    ).rejects.toMatchObject({ code: "restore.placement_failed", params: { kept: "previous" } });

    expect(incomingRemovals).toBe(2);
    expect(await readFile(venueFile(), "utf8")).toBe(OLD[""]);
    expect(await readFile(`${venueFile()}-shm`, "utf8")).toBe(OLD["-shm"]);
    expect(await asideFolders()).toEqual([]);
    expect(logged).toContainEqual({
      level: "error",
      event: "restore.db.placement_failed",
      fields: { kept: "previous", errorCode: "unknown", errno: "ERR_FS_EISDIR" },
    });
    expect(logged).toContainEqual({
      level: "warn",
      event: "restore.db.incoming_kept",
      fields: { file: "venue.db.incoming", errno: "EACCES" },
    });
  });

  it("throws the first failure, not the incoming copy's removal, when nothing had moved yet", async () => {
    await seedOldSet();
    let incomingRemovals = 0;

    await expect(
      restoreDatabase({
        dumpBytes: VENUE_BYTES,
        venueDir,
        log: noopLog,
        fs: {
          rename,
          rmdir,
          rm: async (path, options) => {
            if (path.endsWith(".venue.db-litestream")) throw injected("EIO");
            if (path === incomingFile() && ++incomingRemovals === 2) throw injected("EACCES");
            await rm(path, options);
          },
        },
      }),
    ).rejects.toMatchObject({ code: "EIO" });

    expect(incomingRemovals).toBe(2);
    for (const [suffix, bytes] of Object.entries(OLD)) {
      expect(await readFile(`${venueFile()}${suffix}`, "utf8")).toBe(bytes);
    }
  });

  it("logs which file could not go back, by name and errno", async () => {
    await seedOldSet();
    const logged: { level: string; event: string; fields: unknown }[] = [];

    await expect(
      restoreDatabase({
        dumpBytes: VENUE_BYTES,
        venueDir,
        log: (level, event, fields) => logged.push({ level, event, fields }),
        fs: renameRefusing((from, to) => from === incomingFile() || to === `${venueFile()}-wal`),
      }),
    ).rejects.toMatchObject({ params: { kept: "set_aside" } });

    expect(logged).toContainEqual({
      level: "warn",
      event: "restore.db.put_back_failed",
      fields: { file: "venue.db-wal", errno: "EIO" },
    });
  });

  it("leaves no aside folder once the new database is placed over an old set", async () => {
    await seedOldSet();
    await restoreDatabase({ dumpBytes: VENUE_BYTES, venueDir, log: noopLog });
    await expectVenueRestored();
    await expect(stat(`${venueFile()}-wal`)).rejects.toMatchObject({ code: "ENOENT" });
    await expect(stat(`${venueFile()}-shm`)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await asideFolders()).toEqual([]);
  });
});

describe("clearReplacedDatabases", () => {
  useTempDirs("waitron-clear-");
  beforeEach(async () => {
    await mkdir(venueDir, { recursive: true });
    using db = new DatabaseSync(join(venueDir, "venue.db"));
    db.exec("pragma journal_mode = wal; create table venue_copy (marker text)");
  });

  it("leaves a FILE whose name starts like a set-aside folder: no placement makes one", async () => {
    await writeFile(join(venueDir, ".venue.db-replaced-notes"), "an operator's file");
    await clearReplacedDatabases(venueDir, vi.fn());
    expect(await readFile(join(venueDir, ".venue.db-replaced-notes"), "utf8")).toBe(
      "an operator's file",
    );
  });

  it("logs a folder it cannot remove and carries on to the next, rather than failing the start", async () => {
    await mkdir(join(venueDir, ".venue.db-replaced-first"), { recursive: true });
    await mkdir(join(venueDir, ".venue.db-replaced-second"), { recursive: true });
    await writeFile(join(venueDir, ".venue.db-replaced-first", "venue.db"), "saved");
    const log = vi.fn<Logger>();
    const refused = Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
    const fsRm = vi.fn((path: string, options: { recursive?: boolean; force: boolean }) =>
      path.endsWith("first") ? Promise.reject(refused) : rm(path, options),
    );
    const first = join(venueDir, ".venue.db-replaced-first");
    await chmod(first, 0o000);
    try {
      await clearReplacedDatabases(venueDir, log, { rm: fsRm });
    } finally {
      await chmod(first, 0o700);
    }
    expect(existsSync(join(venueDir, ".venue.db-replaced-first"))).toBe(true);
    expect(existsSync(join(venueDir, ".venue.db-replaced-second"))).toBe(false);
    expect(log).toHaveBeenCalledWith("warn", "restore.db.aside_kept", {
      folder: ".venue.db-replaced-first",
      errno: "EACCES",
    });
    expect(log).toHaveBeenCalledWith("info", "restore.db.aside_removed", {
      folder: ".venue.db-replaced-second",
    });
  });
});

describe("transactional series restore identity", () => {
  it("requires only node from the sealed identity", () => {
    const env = formatEnvFile({
      WAITRON_NODE_ID: T.nodeId,
    });
    expect(
      readArtifactIdentity([{ name: "secrets/trading.env", bytes: Buffer.from(env) }]),
    ).toEqual({
      node: { nodeId: T.nodeId },
    });
  });
});

it("resolves an archive node through the read-only source database", async () => {
  const otherNode = "c0000000-0000-4000-8000-000000000009";
  await seedVenueSettings(suite.db, {});
  await seedBusinessDay(suite.db, {});
  await suite.db.insert(nodes).values({ id: otherNode, name: "Other node" });
  try {
    const path = suite.db.all<{ file: string }>(sql`pragma database_list`)[0]!.file;
    const copy = (id: string) => ({
      databasePath: path,
      secretEntries: [
        { name: "secrets/trading.env", bytes: Buffer.from(formatEnvFile({ WAITRON_NODE_ID: id })) },
      ],
    });
    await expect(readArtifactNode(copy(T.nodeId))).resolves.toEqual({
      nodeId: T.nodeId,
    });
    await expect(readArtifactNode(copy(otherNode))).resolves.toEqual({
      nodeId: otherNode,
    });
    const missing = "c0000000-0000-4000-8000-0000000000ff";
    await expect(readArtifactNode(copy(missing))).rejects.toMatchObject({
      code: "restore.identity_unknown",
      params: { nodeId: missing },
    });
  } finally {
    await suite.db.delete(nodes).where(eq(nodes.id, otherNode));
  }
});

it("refuses an archive node when its venue document is missing", async () => {
  const entries = [
    {
      name: "secrets/trading.env",
      bytes: Buffer.from(formatEnvFile({ WAITRON_NODE_ID: T.nodeId })),
    },
  ];
  await expect(resolveArtifactNode(suite.db, entries)).resolves.toEqual({ nodeId: T.nodeId });
  const [venue] = await suite.db.select().from(settings).where(eq(settings.module, "venue"));
  expect(venue).toBeDefined();
  await suite.db.delete(settings).where(eq(settings.module, "venue"));
  try {
    await expect(resolveArtifactNode(suite.db, entries)).rejects.toMatchObject({
      code: "venue.not_found",
    });
  } finally {
    await suite.db.insert(settings).values(venue!);
  }
});
