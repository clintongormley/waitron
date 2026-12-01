import { allocationRows } from "@waitron/fiscal-verifactu/test/allocation-rows.js";
import { readCloudVenueId, readVenueSettings, saveCloudVenueId } from "@waitron/db";
import { cloudFixture } from "../test/cloud-fixture.js";
import { createCloudConnection } from "./cloud-client.js";
// Every database here is a real venue DIRECTORY migrated by the product's own `applyMigrations`,
// so the append-only triggers on `verifactu_records`, and the schema every assertion reads,
// are the ones a box would carry.
import { nodeDumpEntry } from "./testing/node-copy.js";
import { createHash } from "node:crypto";
import { cp, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, isNull, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mediaBlobs, mediaImages, readImageBytes } from "@waitron/media";
import {
  customerMenuStyles,
  invoiceSeries,
  mediaFonts,
  nodes,
  openVenueDatabase,
  readStandardSeriesId,
  sales,
  stampDeployment,
  taxpayer,
  withTransaction,
  type Database,
  nextInvoiceNumberOf,
} from "@waitron/db";
import {
  FISCAL_RESTORE,
  readChainHead,
  verifactuIdentities,
  verifactuRecords,
} from "@waitron/fiscal-verifactu";
import {
  applyMigrations,
  expectedSchemaVersion,
  manifestSets,
  migrationOptionsFor,
} from "@waitron/migrations";
import { modulesWithSets, type WaitronModule } from "@waitron/module";
import { allocationFixture } from "@waitron/fiscal-verifactu/test/allocation-fixture.js";
import { decodeMasterKeyCode, nodeId } from "@waitron/shared";
import { customerMenuTestFont } from "./testing/customer-menu-font.js";
import { mintMasterKey } from "./testing/master-key.js";
import { packSealedArchive } from "./testing/master-key-archive.js";
import { createRecoveryRestoreRunner } from "./recovery-module-operation.js";
import { ALL_MODULES } from "./modules.js";
import { buildManifest, schemaVersionsByModule } from "./backup-manifest.js";
import type { ArchiveEntry } from "./backup-archive.js";
import { encryptArtifact } from "./artifact-cipher.js";
import {
  restoreFromArtifact,
  validateArtifact,
  writeValidated,
  type RestoreDeps,
} from "./restore.js";
import { formatEnvFile, parseEnvFile } from "./env-file.js";
import type { Logger } from "./logger.js";
import { seedDevice, seedVenueSettings, seedBusinessDay } from "@waitron/db/testing/seed.js";

const RECOVERY_KEY = "s3cr3t-recovery-key-for-fiscal-restore-e2e";
const BASELINE_MEDIA = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const HUELLA = "A".repeat(64);
const noopLog: Logger = () => {};
/** SQLite's `SQLITE_CONSTRAINT_TRIGGER`, which `node:sqlite` puts on the thrown error's `errcode`. */
const SQLITE_CONSTRAINT_TRIGGER = 1811;

const F = {
  seriesId: "c0000000-0000-4000-8000-000000000004",
  saleId: "c0000000-0000-4000-8000-000000000005",
  sifId: "c0000000-0000-4000-8000-000000000006",
  nodeId: "c0000000-0000-4000-8000-000000000008",
};

/**
 * Through the table definitions, not raw SQL: `id` and every `created_at` here is a `$defaultFn`
 * generator that only the insert builder runs, so a hand-written INSERT gets a NOT NULL refusal
 * (`packages/db/src/schema/columns.ts`).
 */
async function seedFiscalRecord(db: Database): Promise<void> {
  await db
    .insert(taxpayer)
    .values({ id: 1, country: "ES", taxId: "89890001K", legalName: "Waitron SL" });
  await seedVenueSettings(db, {
    name: "Local principal",
    invoiceLocales: ["es"],
  });
  await seedBusinessDay(db, {});
  await seedDevice(db, {});
  await db.insert(nodes).values({ id: F.nodeId, name: "Node 1" });
  await db
    .insert(invoiceSeries)
    .values({ id: F.seriesId, nodeId: F.nodeId, code: "FA", purpose: "standard" });
  await db.insert(invoiceSeries).values({ nodeId: F.nodeId, code: "RE", purpose: "corrective" });
  await db.insert(invoiceSeries).values({ nodeId: F.nodeId, code: "FF", purpose: "full" });
  await stampDeployment(db, "preproduction");
  await db.insert(verifactuIdentities).values({
    id: F.sifId,
    nodeId: F.nodeId,
    nif: "89890001K",
    idSistemaInformatico: "W1",
    numeroInstalacion: "1",
  });
  await db.insert(sales).values({
    id: F.saleId,
    source: "device",
    deviceId: sql`(select id from devices)`,
    nodeId: F.nodeId,
    seriesId: F.seriesId,
    invoiceNumber: 4,
    issuedAt: "2026-07-20T19:20:30+01:00",
    issuedOffsetMinutes: 60,
    total: 0,
    vatBreakdown: [],
    locale: "es",
    invoiceLocales: ["es"],
    fiscalBackend: "verifactu",
    fiscalState: "recorded",
  });
  await db.insert(verifactuRecords).values({
    source: "device",
    deviceId: sql`(select id from devices)`,
    nodeId: F.nodeId,
    sifId: F.sifId,
    saleId: F.saleId,
    secuencia: 1,
    tipoRegistro: "alta",
    idEmisorFactura: "89890001K",
    numSerieFactura: "FA/4",
    fechaExpedicionFactura: "2026-07-20",
    nombreRazonEmisor: "Waitron SL",
    tipoFactura: "F2",
    descripcionOperacion: "Venta en establecimiento",
    desglose: [],
    cuotaTotal: "12.35",
    importeTotal: "123.45",
    primerRegistro: true,
    sistemaInformatico: {},
    fechaHoraHusoGenRegistro: new Date("2026-07-20T19:20:30+01:00"),
    offsetMinutos: 60,
    tipoHuella: "01",
    huella: HUELLA,
  });
}

/** The filename has the shape `media_images_filename_ck` requires: sha256 hex plus an extension. */
async function seedImage(db: Database): Promise<void> {
  const filename = `${createHash("sha256").update(BASELINE_MEDIA).digest("hex")}.jpg`;
  const hash = filename.slice(0, 64);
  await db.insert(mediaBlobs).values({ hash, format: "jpg", bytes: BASELINE_MEDIA });
  await db
    .insert(mediaImages)
    .values({ filename, originalHash: hash, names: { es: "Pan" }, width: 8, height: 6 });
}

let scratchRoot: string;
let migrationsRoot: string;
/** {@link migrationsRoot} plus one extra core migration — see the OLDER-artifact note in `beforeAll`. */
let olderMigrationsRoot: string;
let artifactPath: string;
let olderArtifactPath: string;
const artifactSecrets = new Map<string, string>();

/** A brand-new empty venue directory: this engine's "create a fresh database". */
async function arrangeDirs(): Promise<{ stateDir: string; venueDir: string }> {
  return {
    stateDir: await mkdtemp(join(scratchRoot, "state-")),
    venueDir: await mkdtemp(join(scratchRoot, "venue-")),
  };
}

async function restoreDepsFor(
  dirs: { stateDir: string; venueDir: string },
  artifact = artifactPath,
): Promise<RestoreDeps> {
  const fixture = allocationFixture({
    node: { nodeId: nodeId(F.nodeId) },
    bases: [
      { code: "FA", purpose: "standard" },
      { code: "FF", purpose: "full" },
      { code: "RE", purpose: "corrective" },
    ],
    identity: "P000042",
    recoveryKey: true,
  });
  const held = fixture.request("restore");
  const masterKey = artifactSecrets.get(artifact);
  const modules = ALL_MODULES.map((module) =>
    module.name === "fiscal-verifactu" ? { ...module, operations: held.preparation } : module,
  );
  return {
    withModuleOperations: createRecoveryRestoreRunner(
      modules,
      { binding: held.binding, input: held.input },
      masterKey,
    ),
    artifact: await readFile(artifact),
    recoveryKey: RECOVERY_KEY,
    masterKey,
    ...dirs,
    stagingDir: join(dirs.stateDir, "scratch/restore"),
    // The OLDER artifact is one migration behind ITS root, not behind the shipped one.
    migrationsRoot: artifact === olderArtifactPath ? olderMigrationsRoot : migrationsRoot,
    modules,
    environment: "preproduction",
    log: noopLog,
  };
}

async function drive(dirs: { stateDir: string; venueDir: string }, artifact = artifactPath) {
  return restoreFromArtifact(await restoreDepsFor(dirs, artifact));
}

async function seriesOfNode(
  db: Database,
): Promise<{ code: string; retired: boolean; next: number }[]> {
  const rows = await db
    .select({
      code: invoiceSeries.code,
      retiredAt: invoiceSeries.retiredAt,
      next: nextInvoiceNumberOf(invoiceSeries.id),
    })
    .from(invoiceSeries)
    .where(eq(invoiceSeries.nodeId, F.nodeId))
    .orderBy(invoiceSeries.code);
  return rows.map(({ code, retiredAt, next }) => ({ code, retired: retiredAt !== null, next }));
}

async function retiredSeriesCount(db: Database): Promise<number> {
  const rows = await db.select({ retiredAt: invoiceSeries.retiredAt }).from(invoiceSeries);
  return rows.filter((row) => row.retiredAt !== null).length;
}

/**
 * Builds one encrypted backup artifact from a real migrated venue directory.
 *
 * `older: true` builds the SAME database and then drops `invoice_series.retired_at` from it, so the
 * artifact is genuinely one migration behind `olderMigrationsRoot` (which re-adds that column).
 */
async function buildArtifact(older: boolean, artifact: string): Promise<void> {
  const baselineDir = await mkdtemp(join(scratchRoot, older ? "baseline-older-" : "baseline-"));
  await applyMigrations(baselineDir, migrationOptionsFor(manifestSets(), null));
  const store = await openVenueDatabase(baselineDir);
  try {
    await seedFiscalRecord(store.venue);
    const { secret: masterKey } = await mintMasterKey(store.venue);
    artifactSecrets.set(artifact, masterKey);
    await seedImage(store.venue);
    const font = customerMenuTestFont();
    await store.venue.insert(mediaFonts).values(font);
    await store.venue.insert(customerMenuStyles).values({
      name: "Restore style",
      nameKey: "restore style",
      isDefault: true,
      appearance: {},
      headingFontHash: font.hash,
    });
    const head = await withTransaction(store.venue, (tx) => readChainHead(tx, nodeId(F.nodeId)));
    expect(head).toMatchObject({ secuencia: 1, ultimaHuella: HUELLA });
    // The journal table is left alone: this database is at the head of the SHIPPED chain and one
    // behind `olderMigrationsRoot`, which is what the artifact's manifest then records.
    if (older) {
      store.venue.run(sql`drop trigger invoice_series_guard_update`);
      store.venue.run(sql.raw(`alter table invoice_series drop column retired_at`));
    }
    const manifest = await buildManifest({
      db: store.venue,
      node: store.node,
      modules: ALL_MODULES,
      environment: "preproduction",
      now: new Date(),
    });
    const core = ALL_MODULES.find((m) => m.name === "core")!;
    expect(manifest.modules.core).toBe(
      expectedSchemaVersion(core.migrations!, older ? olderMigrationsRoot : migrationsRoot) -
        (older ? 1 : 0),
    );

    const dumpPath = join(scratchRoot, `baseline-${older}.dump`);
    await store.venue.archiveTo(dumpPath);
    const entries: ArchiveEntry[] = [
      { name: "manifest.json", bytes: Buffer.from(JSON.stringify(manifest)) },
      { name: "db.dump", bytes: await readFile(dumpPath) },
      await nodeDumpEntry(store.node, scratchRoot),
      {
        name: "secrets/trading.env",
        bytes: Buffer.from(
          formatEnvFile({
            WAITRON_NODE_ID: F.nodeId,
            WAITRON_ENV: "preproduction",
          }),
        ),
      },
      { name: "secrets/secrets.env", bytes: Buffer.from("WAITRON_CREDENTIALS_KEY=deadbeef\n") },
    ];
    await writeFile(
      artifact,
      encryptArtifact(packSealedArchive(entries, decodeMasterKeyCode(masterKey)), RECOVERY_KEY),
    );
  } finally {
    await store.close();
  }
}

beforeAll(async () => {
  const fromSource = migrationOptionsFor(manifestSets(), null);
  scratchRoot = await mkdtemp(join(tmpdir(), "waitron-restore-fiscal-e2e-"));
  migrationsRoot = join(scratchRoot, "migrations");
  for (const [index, set] of manifestSets().entries()) {
    await cp(fromSource[index]!.migrationsFolder, join(migrationsRoot, set.name), {
      recursive: true,
    });
  }

  // The OLDER artifact needs a database one core migration behind the code it is restored with,
  // and no shipped core migration adds `invoice_series.retired_at` (the baseline creates it). So
  // the older restore gets its OWN root: the shipped sets plus one extra core step re-adding it.
  olderMigrationsRoot = join(scratchRoot, "migrations-older");
  await cp(migrationsRoot, olderMigrationsRoot, { recursive: true });
  const coreSet = ALL_MODULES.find((m) => m.name === "core")!.migrations!;
  const extraTag = "9999_readd_retired_at";
  const olderCoreDir = join(olderMigrationsRoot, coreSet.name);
  await writeFile(
    join(olderCoreDir, `${extraTag}.sql`),
    `ALTER TABLE "invoice_series" ADD COLUMN "retired_at" text;`,
  );
  const journalPath = join(olderCoreDir, "meta", "_journal.json");
  const journal = JSON.parse(await readFile(journalPath, "utf8")) as {
    entries: { idx: number; version: string; when: number; tag: string; breakpoints: boolean }[];
  };
  journal.entries.push({
    idx: journal.entries.length,
    version: "6",
    // Drizzle replays an entry only when its `when` is later than the newest applied row's
    // created_at, and every shipped `when` is in the past
    // (`drizzle-orm@0.45.4/sqlite-core/dialect.js:660`).
    when: Date.now(),
    tag: extraTag,
    breakpoints: true,
  });
  await writeFile(journalPath, JSON.stringify(journal));

  artifactPath = join(scratchRoot, "baseline.backup.enc");
  olderArtifactPath = join(scratchRoot, "older.backup.enc");
  await buildArtifact(false, artifactPath);
  await buildArtifact(true, olderArtifactPath);
}, 300_000);

afterAll(async () => {
  if (scratchRoot !== undefined) await rm(scratchRoot, { recursive: true, force: true });
});

describe("fiscal restore, end to end", () => {
  it("connects again after restoring an archive made before Cloud pairing", async () => {
    const f = await cloudFixture();
    const dirs = { stateDir: f.stateDir, venueDir: join(f.stateDir, "venue") };
    let store: Awaited<ReturnType<typeof openVenueDatabase>> | undefined;
    try {
      await drive(dirs);
      store = await openVenueDatabase(dirs.venueDir);
      const options = {
        ...f.options,
        readVenueId: () => readCloudVenueId(store!.venue),
        readVenueName: async () => (await readVenueSettings(store!.venue)).doc.name,
        recordVenueId: (id: string) =>
          withTransaction(store!.venue, (tx) => saveCloudVenueId(tx, id)),
      };
      const client = createCloudConnection(options);
      await client.start();
      f.approve();
      const approved = await client.check();
      const choice = {
        requestId: approved.requestId!,
        organisationId: f.organisationId,
        legalBusinessId: f.legalBusinessId,
      };
      await client.complete(choice, async () => {});
      expect(await readCloudVenueId(store.venue)).toBe(f.venueId);
      const path = join(f.stateDir, "cloud/connection.json");
      const before = await readFile(path, "utf8");
      await store.close();
      store = undefined;
      await drive(dirs);
      store = await openVenueDatabase(dirs.venueDir);
      expect(await readCloudVenueId(store.venue)).toBeNull();
      const restarted = createCloudConnection(options);
      expect((await restarted.status()).state).toBe("not_connected");
      expect(await readCloudVenueId(store.venue)).toBeNull();
      expect(await readFile(path, "utf8")).toBe(before);
      f.patchReply({ state: "awaiting_cloud", registration: undefined });
      const fresh = await restarted.start();
      expect(fresh.requestId).not.toBe(approved.requestId);
      expect(f.requests.at(-1)![5]).toBe("");
      f.patchReply({ state: "awaiting_local", registration: undefined });
      await restarted.check();
      f.patchReply({});
      expect(
        (await restarted.complete({ ...choice, requestId: fresh.requestId! }, async () => {}))
          .state,
      ).toBe("complete");
      expect(await readCloudVenueId(store.venue)).toBe(f.venueId);
    } finally {
      await store?.close();
      await f.close();
    }
  });

  it("restores the SIF, replaces series, publishes trading identity, and keeps the ledger immutable", async () => {
    const dirs = await arrangeDirs();
    await drive(dirs);

    const store = await openVenueDatabase(dirs.venueDir);
    const db = store.venue;
    try {
      const sifs = await db
        .select({
          numeroInstalacion: verifactuIdentities.numeroInstalacion,
          revocadoEn: verifactuIdentities.revocadoEn,
        })
        .from(verifactuIdentities)
        .where(eq(verifactuIdentities.nodeId, F.nodeId))
        .orderBy(verifactuIdentities.numeroInstalacion);
      expect(sifs).toHaveLength(2);
      expect(sifs[0]).toMatchObject({ numeroInstalacion: "1" });
      expect(sifs[0]?.revocadoEn).not.toBeNull();
      expect(sifs[1]?.revocadoEn).toBeNull();
      expect(sifs[1]!.numeroInstalacion).toBe("P000042");
      expect(sifs[1]!.numeroInstalacion).not.toBe(sifs[0]!.numeroInstalacion);
      const n = sifs[1]!.numeroInstalacion;
      const head = await withTransaction(db, (tx) => readChainHead(tx, nodeId(F.nodeId)));
      expect(head).toEqual({ secuencia: 1, ultimoRegistroId: null, ultimaHuella: null });
      expect(await seriesOfNode(db)).toEqual([
        { code: "FA", retired: true, next: 5 },
        { code: `FA-${n}`, retired: false, next: 1 },
        { code: "FF", retired: true, next: 1 },
        { code: `FF-${n}`, retired: false, next: 1 },
        { code: "RE", retired: true, next: 1 },
        { code: `RE-${n}`, retired: false, next: 1 },
      ]);
      const env = parseEnvFile(await readFile(join(dirs.stateDir, "trading.env"), "utf8"));
      expect(env).not.toHaveProperty("WAITRON_TILL_SERIES_ID");
      expect(await readStandardSeriesId(db, F.nodeId)).not.toBe(F.seriesId);
      expect(env.WAITRON_NODE_ID).toBe(F.nodeId);
      // The restored identity keeps the deployment environment.
      expect(env.WAITRON_ENV).toBe("preproduction");
      expect(env).not.toHaveProperty(["WAITRON", "LOCATION", "ID"].join("_"));
      expect(await db.select({ id: nodes.id }).from(nodes).where(eq(nodes.id, F.nodeId))).toEqual([
        { id: F.nodeId },
      ]);
      expect(await readFile(join(dirs.stateDir, "secrets.env"), "utf8")).toBe(
        "WAITRON_CREDENTIALS_KEY=deadbeef\n",
      );
      await withTransaction(db, async (tx) => {
        // Through the table definition: `names` is a JSON column, and a raw `select` hands it
        // back as the TEXT it is stored as, so the assertion below would be comparing a string
        // with an object.
        const images = await tx
          .select({
            filename: mediaImages.filename,
            names: mediaImages.names,
          })
          .from(mediaImages);
        expect(images).toHaveLength(1);
        expect(images[0]).toMatchObject({ names: { es: "Pan" } });
        const restored = await readImageBytes(tx, images[0]!.filename);
        expect(restored?.bytes).toEqual(new Uint8Array(BASELINE_MEDIA));
        const font = customerMenuTestFont();
        const stored = await tx
          .select()
          .from(mediaFonts)
          .where(eq(mediaFonts.hash, font.hash))
          .get();
        expect(stored?.name).toBe(font.name);
        expect(stored && createHash("sha256").update(stored.bytes).digest("hex")).toBe(font.hash);
        const style = await tx
          .select()
          .from(customerMenuStyles)
          .where(eq(customerMenuStyles.isDefault, true))
          .get();
        expect(style?.headingFontHash).toBe(font.hash);
      });
      const ledger = await db.select({ huella: verifactuRecords.huella }).from(verifactuRecords);
      expect(ledger).toHaveLength(1);
      // `execute()` throws the engine's error itself; drizzle's `run()` wraps it, so
      // `restore-fiscal-receipt.test.ts` reads `.cause` instead.
      const blocked = ((): { errcode?: number; message?: string } | undefined => {
        try {
          db.execute(sql`update verifactu_records set huella = ${"E".repeat(64)}`);
          return undefined;
        } catch (error) {
          return error as { errcode?: number; message?: string };
        }
      })();
      expect(
        blocked,
        "the restored ledger accepted an UPDATE — the append-only trigger is inert",
      ).toBeDefined();
      expect(blocked?.errcode).toBe(SQLITE_CONSTRAINT_TRIGGER);
      expect(blocked?.message).toMatch(/verifactu_records is append-only/);
      expect(await schemaVersionsByModule(store, ALL_MODULES)).toEqual(
        Object.fromEntries(
          modulesWithSets(ALL_MODULES).map((m) => [
            m.name,
            expectedSchemaVersion(m.migrations, migrationsRoot),
          ]),
        ),
      );
    } finally {
      await store.close();
    }
    await expect(stat(join(dirs.stateDir, "scratch/restore", "db.dump"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  }, 120_000);

  it("an OLDER artifact (one core migration behind) is migrated before the hook runs — and is NOT without the migrate step", async () => {
    const dirs = await arrangeDirs();
    await drive(dirs, olderArtifactPath);
    const store = await openVenueDatabase(dirs.venueDir);
    try {
      expect(await schemaVersionsByModule(store, ALL_MODULES)).toEqual(
        Object.fromEntries(
          modulesWithSets(ALL_MODULES).map((m) => [
            m.name,
            expectedSchemaVersion(m.migrations, olderMigrationsRoot),
          ]),
        ),
      );
      expect(await retiredSeriesCount(store.venue)).toBe(3);
    } finally {
      await store.close();
    }
    // Control: with the migrate step stubbed out the hook reads a column the older dump lacks.
    const controlDirs = await arrangeDirs();
    // `errcode: 1` is SQLite's catch-all `SQL logic error`, shared with a syntax error and a
    // missing table, so the column NAME in the message is what discriminates.
    await expect(
      restoreFromArtifact({
        ...(await restoreDepsFor(controlDirs, olderArtifactPath)),
        migrate: async () => {},
      }),
    ).rejects.toMatchObject({
      errcode: 1,
      message: expect.stringContaining("retired_at"),
    });
    await expect(stat(join(controlDirs.stateDir, "trading.env"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  }, 120_000);

  it("NEGATIVE CONTROL — skipSecrets:true leaves SIF, series and stateDir untouched", async () => {
    const dirs = await arrangeDirs();
    await restoreFromArtifact({ ...(await restoreDepsFor(dirs)), skipSecrets: true });
    const store = await openVenueDatabase(dirs.venueDir);
    try {
      const live = await store.venue
        .select({ numeroInstalacion: verifactuIdentities.numeroInstalacion })
        .from(verifactuIdentities)
        .where(isNull(verifactuIdentities.revocadoEn));
      expect(live).toEqual([{ numeroInstalacion: "1" }]);
      expect(await retiredSeriesCount(store.venue)).toBe(0);
    } finally {
      await store.close();
    }
    await expect(stat(join(dirs.stateDir, "trading.env"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  }, 120_000);

  it("a failure AFTER the fiscal hook minted and the series were retired rolls everything back and writes no identity", async () => {
    // The real fiscal hook runs, then its outcome is replaced by a code the node already holds — the
    // orchestrator's insert collides after the retire, and the whole transaction (SIF included) must roll back.
    const sabotaged: WaitronModule[] = ALL_MODULES.map((m) =>
      m.name === "fiscal-verifactu"
        ? {
            ...m,
            backup: {
              ...m.backup,
              restore: async (tx, node, operation) => ({
                ...(await FISCAL_RESTORE(tx, node, operation)),
                series: [{ code: "FA", purpose: "standard" }],
              }),
            },
          }
        : m,
    );
    const dirs = await arrangeDirs();
    const rd = await restoreDepsFor(dirs);
    const preparedSabotage = rd.modules.map((module) =>
      module.name === "fiscal-verifactu"
        ? {
            ...module,
            backup: sabotaged.find((candidate) => candidate.name === module.name)!.backup,
          }
        : module,
    );
    const validated = await validateArtifact(rd);
    try {
      await expect(
        writeValidated(validated, { ...rd, modules: preparedSabotage }),
      ).rejects.toMatchObject({
        code: "restore.hook_failed",
        params: { module: "fiscal-verifactu", code: "series.code_collision" },
      });
    } finally {
      await validated.discard();
    }
    const store = await openVenueDatabase(dirs.venueDir);
    try {
      const sifs = await store.venue
        .select({ numeroInstalacion: verifactuIdentities.numeroInstalacion })
        .from(verifactuIdentities);
      expect(sifs).toHaveLength(1); // the hook's new row rolled back
      expect(sifs).toEqual([{ numeroInstalacion: "1" }]);
      expect(await allocationRows(store.venue)).toEqual([]);
      expect(await retiredSeriesCount(store.venue)).toBe(0);
    } finally {
      await store.close();
    }
    await expect(stat(join(dirs.stateDir, "trading.env"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    await expect(stat(join(dirs.stateDir, "secrets.env"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  }, 120_000);
});
