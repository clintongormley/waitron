import {
  seedPerson,
  seedVenueSettings,
  seedBusinessDay,
  advanceSeriesTo,
} from "@waitron/db/testing/seed.js";
import { nodeDumpEntry } from "./testing/node-copy.js";
import { mkdtempSync, rmSync } from "node:fs";
import * as fs from "node:fs/promises";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { sql } from "drizzle-orm";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { taxpayer, nodes, invoiceSeries, menus } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { ALL_MODULES } from "@waitron/composition";
import { expectedSchemaVersion, migrationOptionsFor } from "@waitron/migrations";
import { orderedMigrationSets, type WaitronModule } from "@waitron/module";
import { migrationsRootWith } from "./testing/migrations-ahead.js";
import { packArchive, type ArchiveEntry } from "./backup-archive.js";
import { encryptArtifact } from "./artifact-cipher.js";
import { buildManifest } from "./backup-manifest.js";
import { validateBackupArtifactFile } from "./backup-verification-archive.js";
import { remarked } from "./testing/backup-mark.js";
import { HELD_BACKUP_FRAME, HELD_MASTER_KEY } from "./testing/recovery-key.js";
import { sealingPublicKey } from "@waitron/credentials";
import { sealNodeState } from "./sealed-state.js";
import { placeBackupData, placeBackupDatabase } from "./backup-data-placement.js";

import { restoreSecrets } from "./restore.js";

vi.mock("node:fs/promises", { spy: true });

/** The path of each opened file or folder synced while `run` runs. */
async function syncs(run: () => Promise<unknown>): Promise<string[]> {
  const synced: string[] = [];
  const real = await vi.importActual<typeof fs>("node:fs/promises");
  vi.mocked(fs.open).mockImplementation(async (...args: Parameters<typeof fs.open>) => {
    const handle = await real.open(...args);
    const realSync = handle.sync.bind(handle);
    handle.sync = async () => {
      synced.push(String(args[0]));
      return realSync();
    };
    return handle;
  });
  try {
    await run();
  } finally {
    vi.mocked(fs.open).mockReset();
  }
  return synced;
}

const modules = ALL_MODULES.filter((m) => ["core", "menu"].includes(m.name));
const sets = orderedMigrationSets(modules);
// The backup's database stands one core step behind the code that places it: its own last
// step drops the two columns the code's next step adds back.
const withoutCursor = {
  tag: "9998_drop_collect_cursor",
  sql: "ALTER TABLE `content_suggestion_jobs` DROP COLUMN `collect_cursor`;--> statement-breakpoint\nALTER TABLE `content_suggestion_jobs` DROP COLUMN `collected_refs`;",
};
const withCursor = {
  tag: "9999_content_suggestion_collect_cursor",
  sql: "ALTER TABLE `content_suggestion_jobs` ADD `collect_cursor` integer;--> statement-breakpoint\nALTER TABLE `content_suggestion_jobs` ADD `collected_refs` text DEFAULT '[]' NOT NULL;",
};
const scratchRoot = mkdtempSync(join(tmpdir(), "a850-menu-predecessor-"));
afterAll(() => rmSync(scratchRoot, { recursive: true, force: true }));
const olderRoot = migrationsRootWith(join(scratchRoot, "older"), { core: [withoutCursor] });
const codeRoot = migrationsRootWith(join(scratchRoot, "code"), {
  core: [withoutCursor, withCursor],
});
const node = "20000000-0000-4000-8000-000000000002";
const capturedAt = "2026-10-20T08:00:00.000Z";
const suite = useVenueDb({
  migrations: migrationOptionsFor(sets, olderRoot),
  resetPerTest: false,
  setup: async (db) => {
    await db
      .insert(taxpayer)
      .values({ id: 1, country: "GB", taxId: "TEST-ONLY", legalName: "Placement fixture" });
    await seedVenueSettings(db, {
      name: "Placement venue",
      invoiceLocales: ["en"],
    });
    await seedBusinessDay(db, {});
    await db.insert(nodes).values({ id: node, name: "Placement node" });
    await db.insert(invoiceSeries).values({
      id: "30000000-0000-4000-8000-000000000003",
      nodeId: node,
      code: "KEEP",
    });
    await advanceSeriesTo(db, node, 37);
    await db
      .insert(menus)
      .values({ id: "40000000-0000-4000-8000-000000000004", name: "Captured menu" });
    await seedPerson(db, { id: "operator-one", displayName: "Placement operator" });
    await db.run(sql`insert into menu_versions (id, menu_id, number, document, content_hash, created_at, created_by)
      values ('version-one', '40000000-0000-4000-8000-000000000004', 1, '{"original":true}', 'captured-hash', ${capturedAt}, 'operator-one')`);
    await db.run(sql`insert into content_suggestion_jobs
      (id, run_id, position, state, refusal, fits, failure, cloud_job_id, body, sent, run_total, total, done, failed, dropped, failed_refs, released, created_at, finished_at, opened_at)
      values ('job-one', 'run-one', 4, 'partly_done', null, 1, 'provider', 'remote-one', '{"original":true}', '["one","two"]', null, 8, 5, 2, 1, '["failed-one"]', 1, ${capturedAt}, '2026-10-20T08:01:00.000Z', '2026-10-20T08:02:00.000Z')`);
    await db.run(sql`insert into content_suggestions
      (id, job_id, kind, item_id, language, text, expected, placeholder, created_at)
      values ('suggestion-one', 'job-one', 'product', 'product-one', 'en', 'New name', 'Original name', 0, ${capturedAt})`);
  },
});
const roots: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(roots.splice(0).map((r) => rm(r, { recursive: true, force: true })));
});
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "a850-data-placement-"));
  roots.push(root);
  const stagingDir = join(root, "staging");
  const stateDir = join(root, "private-state");
  const venueDir = join(root, "private-venue");
  await mkdir(stagingDir, { mode: 0o700 });
  const source = join(root, "original.db");
  await suite.db.archiveTo(source);
  const manifest = await buildManifest({
    db: suite.db,
    node: suite.node,
    modules,
    environment: "preproduction",
    now: new Date(capturedAt),
  });
  const entries: ArchiveEntry[] = [
    { name: "manifest.json", bytes: Buffer.from(JSON.stringify(manifest)) },
    { name: "db.dump", bytes: await readFile(source) },
    await nodeDumpEntry(suite.node, root),
    {
      name: "secrets/trading.env",
      bytes: Buffer.from(`WAITRON_NODE_ID=${node}\nWAITRON_ENV=preproduction\n`),
    },
    { name: "secrets/module-evidence/menu/probe.json", bytes: Buffer.from('{"kept":true}') },
    {
      name: "sealed.wsp",
      bytes: sealNodeState(
        [
          {
            name: "secrets/backup.env",
            bytes: Buffer.from(
              "ARCHIVE_FOLDER=/old/private/destination\nWAITRON_BACKUP_RECOVERY_KEY=short\n",
            ),
          },
        ],
        sealingPublicKey(HELD_MASTER_KEY),
      ),
    },
  ];
  const hook = vi.fn(async () => {
    throw new Error("activation attempted");
  });
  return {
    root,
    source,
    entries,
    manifest,
    stagingDir,
    stateDir,
    venueDir,
    artifactPath: join(root, "input.enc"),
    recoveryKey: "archive-key",
    migrationsRoot: codeRoot,
    environment: "preproduction" as const,
    modules: modules.map<WaitronModule>((m) => ({
      ...m,
      backup: {
        ...m.backup,
        restore: hook,
        verification: {
          ...m.backup!.verification!,
          entries: [
            ...m.backup!.verification!.entries,
            ...(m.name === "menu"
              ? [
                  {
                    name: "secrets/module-evidence/menu/probe.json",
                    presence: "optional" as const,
                  },
                ]
              : []),
          ],
        },
      },
    })),
    hook,
    log: vi.fn(),
    expected: {
      archive: {
        manifestVersion: 1,
        modules: manifest.modules,
        environment: "preproduction" as const,
        sha256: "a".repeat(64),
        bytes: 1,
      },
      capturedAt,
      sourceNodeId: node,
    },
  };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;
async function seal(f: Fixture) {
  const bytes = encryptArtifact(
    packArchive(remarked(f.entries, HELD_BACKUP_FRAME.backupKey)),
    f.recoveryKey,
  );
  await writeFile(f.artifactPath, bytes);
  return bytes;
}
function readDatabase(path: string) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const data: Record<string, unknown[]> = {};
    for (const { name } of db
      .prepare(
        "select name from sqlite_schema where type = 'table' and name not glob '__drizzle_migrations*' order by name",
      )
      .all() as { name: string }[]) {
      const table = '"' + name.replaceAll('"', '""') + '"';
      data[name] = db
        .prepare("select * from " + table)
        .all()
        .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    }
    return {
      data,
      jobs: db.prepare("select * from content_suggestion_jobs order by id").all(),
      suggestions: db.prepare("select * from content_suggestions order by id").all(),
      series: db
        .prepare(
          "select *, (select coalesce(max(sales.invoice_number), 0) + 1 from sales where sales.series_id = invoice_series.id) as nextNumber from invoice_series order by id",
        )
        .all(),
      nodes: db.prepare("select * from nodes order by id").all(),
      foreignKeys: db.prepare("pragma foreign_key_check").all(),
    };
  } finally {
    db.close();
  }
}
it("places real data without writing any recovery files, running hooks or settling series", async () => {
  const f = await fixture();
  const input = await seal(f);
  const before = readDatabase(f.source);
  const validated = await validateBackupArtifactFile(f);
  try {
    await placeBackupData(validated, f);
    expect(await readdir(f.root)).toContain("private-venue");
    const placed = readDatabase(join(f.venueDir, "venue.db"));
    expect(placed.series).toEqual(before.series);
    expect(placed.nodes).toEqual(before.nodes);
    expect(placed.suggestions).toEqual(before.suggestions);
    expect(placed.foreignKeys).toEqual([]);
    expect(f.hook).not.toHaveBeenCalled();
    expect(
      (await readdir(f.stateDir, { recursive: true, withFileTypes: true })).filter((entry) =>
        entry.isFile(),
      ),
    ).toEqual([]);
    expect((await stat(f.venueDir)).mode & 0o777).toBe(0o700);
    expect((await stat(join(f.venueDir, "venue.db"))).mode & 0o777).toBe(0o600);
    for (const name of ["backup.env", "flows/restore/record.json", "trading.env.replaced"]) {
      await expect(readFile(join(f.stateDir, name))).rejects.toMatchObject({ code: "ENOENT" });
    }
    expect(await readFile(f.artifactPath)).toEqual(input);
    expect(readDatabase(f.source)).toEqual(before);
  } finally {
    await validated.discard();
  }
  expect(await readdir(f.stagingDir)).toEqual([]);
});
it("migrates the populated menu predecessor and preserves every original column and reference", async () => {
  const f = await fixture();
  const before = readDatabase(f.source);
  expect(before.jobs).toHaveLength(1);
  expect(before.jobs[0]).not.toHaveProperty("collect_cursor");
  await placeBackupDatabase(f.source, f);
  expect(await readdir(f.root)).toContain("private-venue");
  const after = readDatabase(join(f.venueDir, "venue.db"));
  expect(after.jobs).toEqual(
    before.jobs.map((row) => ({ ...row, collect_cursor: null, collected_refs: "[]" })),
  );
  expect({ ...after.data, content_suggestion_jobs: before.jobs }).toEqual(before.data);
  expect(after.suggestions).toEqual(before.suggestions);
  expect(after.series).toEqual(before.series);
  expect(after.nodes).toEqual(before.nodes);
  expect(after.foreignKeys).toEqual([]);
  const db = new DatabaseSync(join(f.venueDir, "venue.db"));
  try {
    expect(db.prepare("select count(*) as n from __drizzle_migrations_db").get()).toEqual({
      n: expectedSchemaVersion(modules[0]!.migrations!, f.migrationsRoot),
    });
    expect(() => db.exec("update menu_versions set created_at = null")).toThrow(/append.only/i);
  } finally {
    db.close();
  }
});
it.each([
  ["secrets/../../escape", "restore.unsafe_entry_path"],
  ["secrets/tls/../trading.env", "restore.unsafe_entry_path"],
  ["unexpected", "restore.unexpected_entry"],
  ["secrets/unclaimed.json", "restore.unexpected_entry"],
  ["secrets/cloud/connection.json", "restore.unexpected_entry"],
  ["secrets/cloud/staff.key", "restore.unexpected_entry"],
  ["secrets/not-exported.json", "restore.unexpected_entry"],
  ["secrets/records/choices/1-earlier.json", "restore.unexpected_entry"],
])("refuses %s before placement", async (name, code) => {
  const f = await fixture();
  f.entries.push({ name, bytes: Buffer.from("untrusted") });
  await seal(f);
  await expect(
    (async () => {
      const validated = await validateBackupArtifactFile(f);
      try {
        await placeBackupData(validated, f);
      } finally {
        await validated.discard();
      }
    })(),
  ).rejects.toMatchObject({ code });
  await expect(stat(join(f.venueDir, "venue.db"))).rejects.toMatchObject({ code: "ENOENT" });
  expect(await readdir(f.stagingDir)).toEqual([]);
  expect(f.hook).not.toHaveBeenCalled();
});

it("places the throwaway copy without a single sync, where a real restore of it syncs", async () => {
  const f = await fixture();
  await seal(f);
  const validated = await validateBackupArtifactFile(f);
  try {
    expect(await syncs(() => placeBackupData(validated, f))).toEqual([]);
    expect(
      (await readdir(f.stateDir, { recursive: true, withFileTypes: true })).filter((entry) =>
        entry.isFile(),
      ),
    ).toEqual([]);
    const restored = join(f.root, "restored-state");
    const synced = await syncs(() =>
      restoreSecrets({ entries: validated.secretEntries, stateDir: restored, log: f.log }),
    );
    expect(synced).toContain(join(restored, "trading.env.tmp"));
  } finally {
    await validated.discard();
  }
});

it("allows modules without private entry obligations in the database rehearsal", async () => {
  const f = await fixture();
  f.modules = f.modules.map((module, index) =>
    index === 0 ? { ...module, backup: undefined } : module,
  );
  await seal(f);
  const validated = await validateBackupArtifactFile(f);
  try {
    await placeBackupData(validated, f);
    expect(readDatabase(join(f.venueDir, "venue.db")).jobs).toHaveLength(1);
    await expect(stat(join(f.stateDir, "backup.env"))).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    await validated.discard();
  }
});
it("restores the target's append-only protection when the private source lacks its triggers", async () => {
  const f = await fixture();
  const source = new DatabaseSync(f.source);
  try {
    source.exec(
      "drop trigger menu_versions_append_only_update; drop trigger menu_versions_append_only_delete",
    );
  } finally {
    source.close();
  }
  await placeBackupDatabase(f.source, f);
  const db = new DatabaseSync(join(f.venueDir, "venue.db"));
  try {
    expect(
      db.prepare("select document, content_hash from menu_versions where id = 'version-one'").get(),
    ).toEqual({ document: '{"original":true}', content_hash: "captured-hash" });
    expect(() =>
      db.exec("update menu_versions set content_hash = 'changed' where id = 'version-one'"),
    ).toThrow("menu_versions is append-only");
    expect(() => db.exec("delete from menu_versions where id = 'version-one'")).toThrow(
      "menu_versions is append-only",
    );
    expect(
      db.prepare("select content_hash from menu_versions where id = 'version-one'").get(),
    ).toEqual({ content_hash: "captured-hash" });
  } finally {
    db.close();
  }
});
