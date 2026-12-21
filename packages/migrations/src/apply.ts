import { readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
  openVenueDatabase,
  removeChangeFeed,
  runMigrations,
  type Database,
  type OpenVenueOptions,
} from "@waitron/db";
import { AppError, sqliteFailureOf } from "@waitron/shared";
import {
  installAppendOnlyTriggers,
  installTriggers,
  openLock,
  MIGRATIONS_LOCK_FILE,
} from "@waitron/store";
import type { VenueMigrationOptions } from "./manifest.js";
import { appliedSchemaVersion, type MigrationFiles } from "./schema-version.js";
import "./errors.js";

/**
 * The file two migrating processes queue on, beside the two database files it protects.
 *
 * SQLite's own locking serialises the writes and is not enough: drizzle reads the journal to decide
 * what is pending OUTSIDE the transaction it then writes in, so a second migrator can plan from a
 * journal the first is about to change and replay what the first applied. Measured in #489.
 *
 * A SQLite `begin immediate` rather than an exclusively-created lock file, because closing the
 * connection or killing the holder releases it; a lock file would survive a crash and wedge every
 * later boot.
 */
const LOCK_FILE = MIGRATIONS_LOCK_FILE;

/**
 * How long a second migrator waits before SQLite refuses it with `database is locked`: a bound on
 * the longest migration a box can run, not a preference. The full manifest has not been timed.
 */
const LOCK_WAIT_MS = 120_000;

/**
 * Applies every set in order under `directory`, each to the file its `database` names: `node.db`
 * for a set marked `"node"`, `venue.db` for every other set.
 *
 * It also installs the append-only triggers on `venue.db`, set by set, from each venue set's
 * `appendOnlyTables`, which a `migrationOptionsFor(...)` result carries. A caller that hands over
 * no `appendOnlyTables` gets a migrated database with no triggers on it
 * (`scripts/apply-migrations-callers.test.ts`).
 *
 * It removes the change feed first and does not put it back, because a migration cannot drop a
 * column the feed's update trigger names; `installChangeFeed` in
 * `apps/server/src/boot.ts` installs it again.
 */
export async function applyMigrations(
  directory: string,
  options: readonly VenueMigrationOptions[],
  openOptions?: Pick<OpenVenueOptions, "requireExistingNode">,
): Promise<void> {
  for (const set of options) assertNoNodeAppendOnly(set);
  // Before the venue file is opened, not after: the store's open takes `venue.lock`, which refuses a
  // second process at once instead of making it wait.
  await mkdir(directory, { recursive: true });
  const lock = openLock(join(directory, LOCK_FILE), LOCK_WAIT_MS);
  try {
    await migrateEverySet(directory, options, openOptions);
  } finally {
    // No commit: nothing was written, and closing releases the lock.
    lock.release();
  }
}

/**
 * node.db never gets append-only triggers, so a node set that names tables for them is refused.
 * Only a fault in Waitron produces it: the node set in `migrations.manifest.json` names none.
 */
function assertNoNodeAppendOnly(set: VenueMigrationOptions): void {
  const tables = [
    ...(set.appendOnlyTables ?? []),
    ...(set.expectedTriggers ?? []).map((trigger) => trigger.table),
  ];
  if (set.database === "node" && tables.length > 0) {
    throw new AppError("migrations.node_append_only", {
      set: set.migrationsTable,
      tables: [...tables],
    });
  }
}

async function migrateEverySet(
  directory: string,
  options: readonly VenueMigrationOptions[],
  openOptions?: Pick<OpenVenueOptions, "requireExistingNode">,
): Promise<void> {
  const store = await openVenueDatabase(directory, openOptions);
  try {
    await removeChangeFeed(store.venue);
    // Sets apply in the order the caller passes. Boot derives it from each module's declared
    // `requires` (`orderedMigrationSets`, which refuses a missing dependency or a cycle). Core must
    // come before media, whose triggers are on core's `products`.
    for (const set of options) {
      await runSet(set.database === "node" ? store.node : store.venue, set);
      await assertSetApplied(store, set);
      // Inside the loop, not once at the end, so a set already migrated is protected even when a
      // LATER set aborts the run.
      if (set.database !== "node") {
        installAppendOnlyTriggers(store.venue, set.appendOnlyTables ?? []);
        installTriggers(store.venue, set.expectedTriggers ?? []);
      }
    }
  } finally {
    await store.close();
  }
}

/**
 * Drizzle runs a set's pending migrations in one transaction and rolls it back when one fails.
 * Pinned by "undoes every migration the set applied in the same run, not only the refused one"
 * (`apply-failed.test.ts`).
 */
async function runSet(db: Database, set: VenueMigrationOptions): Promise<void> {
  try {
    await runMigrations(db, set);
  } catch (error) {
    if (sqliteFailureOf(error) === null) throw error;
    throw Object.assign(new AppError("migrations.apply_failed", { set: set.migrationsTable }), {
      cause: error,
    });
  }
}

/**
 * Refuses a set that reported success with fewer migrations applied than its folder ships.
 *
 * Drizzle decides what to apply from `max(created_at)` alone, so a migration whose `when` sits below
 * a value the database already recorded is skipped, and nothing is raised.
 *
 * `applied < expected`, not `!==`: a journal holding MORE rows than this image ships was written by
 * a different version, a fault with its own code (`provisioning.database_ahead`).
 *
 * `expected` is read from `set.migrationsFolder` exactly as drizzle's migrator reads it, not through
 * `expectedSchemaVersion`, which would resolve a relative folder against the parent of this
 * module's directory rather than the working directory drizzle uses.
 */
async function assertSetApplied(files: MigrationFiles, set: VenueMigrationOptions): Promise<void> {
  // `MigrationOptions` carries no set NAME, only a folder and a table, so the table names the set
  // here and in the thrown params.
  const migrationSet = {
    name: set.migrationsTable,
    table: set.migrationsTable,
    from: set.migrationsFolder,
    database: set.database,
  };
  const applied = await appliedSchemaVersion(files, migrationSet);
  const journal = JSON.parse(
    readFileSync(join(set.migrationsFolder, "meta", "_journal.json"), "utf8"),
  ) as { entries: unknown[] };
  const expected = journal.entries.length;
  if (applied < expected) {
    throw new AppError("migrations.incomplete", {
      set: set.migrationsTable,
      applied,
      expected,
    });
  }
}
