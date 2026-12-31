import { JOURNAL_SUFFIX, WAL_SUFFIX, VENUE_FILE, NODE_FILE } from "./state-layout.js";
import { closeSync, constants, lstatSync, openSync, readSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { archiveTo } from "./archive.js";
import {
  type CommitListener,
  type Connections,
  connectionPair,
  type DiskFullListener,
} from "./connections.js";
import { drizzleNodeSqlite, type NodeSqliteDatabase } from "./node-sqlite-adapter.js";
import { registerSearchFunction } from "./search-function.js";
import { closeQuietly, isLocked, lockVenueDirectory, type VenueLock } from "./venue-lock.js";
import { watchdogStopped } from "./venue-liveness.js";

export type { BackupValue, BackupRow, BackupQuery } from "./backup-query.js";
export { immutableFileUrl, openBackupQuery } from "./backup-query.js";

export {
  appendOnlyTriggerFaults,
  appendOnlyTriggers,
  installAppendOnlyTriggers,
  installTriggers,
  triggerFaults,
} from "./append-only.js";
export type {
  AppendOnlyTrigger,
  ExpectedTrigger,
  CatalogueTarget,
  StatementTarget,
} from "./append-only.js";
export { archiveTo } from "./archive.js";
export { archiveInWorker } from "./archive-worker.js";
export type { CommitListener, DiskFullListener } from "./connections.js";
export { connectionPair } from "./connections.js";
export { drizzleNodeSqlite } from "./node-sqlite-adapter.js";
export type { NodeSqliteDatabase, RawResult } from "./node-sqlite-adapter.js";
export { openLock } from "./migration-lock.js";
export { isLocked, lockVenueDirectory, VENUE_LOCK_FILE, VenueInUseError } from "./venue-lock.js";
export type { VenueLock } from "./venue-lock.js";
export {
  isVenueHolderFresh,
  readVenueHolder,
  readVenueHolderAsync,
  VENUE_HOLDER_FILE,
  VENUE_HOLDER_KINDS,
} from "./venue-holder.js";
export type { VenueHolder, VenueHolderKind } from "./venue-holder.js";
export {
  setVenueCrashReportDirectory,
  setVenueHolderKind,
  setVenueWatchdogLogFile,
} from "./venue-liveness.js";
import { createWriteQueue } from "./write-queue.js";

export const SQLITE_HEADER_BYTES = 100;

// Even a read-only SQLite open can delete the only copy of uncheckpointed invoices.
export function venuePageRisk(file: string): "missing-journal-only" | "unreadable" | null {
  const stat = (name: string) => lstatSync(name, { throwIfNoEntry: false });
  try {
    const main = stat(file);
    if (main && main.size >= SQLITE_HEADER_BYTES) return null;
    if (stat(file + WAL_SUFFIX)?.size) return "unreadable";
    const name = file + JOURNAL_SUFFIX;
    const journal = stat(name);
    if (!journal?.size) return null;
    if (!main?.size && journal.isFile() && journal.size >= 512) {
      const fd = openSync(name, constants.O_RDONLY | constants.O_NOFOLLOW);
      try {
        // Before the first sync SQLite leaves the magic and record count zero.
        const h = Buffer.alloc(28);
        if (
          readSync(fd, h) === h.length &&
          (h.subarray(0, 12).equals(Buffer.alloc(12)) ||
            h.toString("hex", 0, 8) === "d9d505f920a163d7") &&
          h.readUInt32BE(16) === 0 &&
          h.readUInt32BE(20) === journal.size &&
          h.readUInt32BE(24) >= 512
        )
          return null;
      } finally {
        closeSync(fd);
      }
    }
    return main ? "unreadable" : "missing-journal-only";
  } catch {
    return "unreadable";
  }
}

export class IncompleteVenueError extends Error {}

export class MissingNodeFileError extends Error {
  override name = "MissingNodeFileError";
}

export interface VenueStoreConfig<
  TVenueSchema extends Record<string, unknown>,
  TNodeSchema extends Record<string, unknown>,
> {
  /** Where the two files live. Created if it does not exist. */
  directory: string;
  venueSchema: TVenueSchema;
  nodeSchema: TNodeSchema;
  /**
   * Whether this open holds the venue folder against other processes (`./venue-lock.ts`). True
   * unless set to false. False is for a short-lived tool documented to run beside a running
   * server: it takes no lock, so it neither refuses nor is refused.
   */
  exclusive?: boolean;
  requireExistingNode?: boolean;
}

/**
 * `withWriteLock` is per file because the thing it protects is per file — the one WRITE connection.
 * One queue across both files would make a write to one file wait behind a transaction on the
 * other, and would refuse a node write nested inside a venue transaction as re-entering the lock
 * (`./write-queue.ts`).
 */
export type StoreHandle<TSchema extends Record<string, unknown>> = NodeSqliteDatabase<TSchema> & {
  withReadTransaction: <T>(
    body: (view: NodeSqliteDatabase<TSchema>) => Promise<T>,
    lane?: "guest",
  ) => Promise<T>;
  /** Runs `body` as the only write transaction on this file at that moment. */
  withWriteLock: <T>(body: () => Promise<T>) => Promise<T>;
  /**
   * Copies this whole file to `path`. Not callable from inside {@link StoreHandle.withWriteLock} —
   * the engine refuses the copy while a transaction is open on the connection (`./archive.ts`).
   */
  archiveTo: (path: string) => Promise<void>;
  /**
   * Folds this file's write-ahead side file back into it and truncates the side file to nothing.
   * `reclaimed` is false when another connection was still reading it; nothing waits in that case,
   * and the caller tries again later. Not callable from inside {@link StoreHandle.withWriteLock};
   * it waits for those transactions but not for one opened with `transaction()`, and rejects
   * `database table is locked` while one of those is open.
   */
  checkpointTruncate: () => Promise<{ reclaimed: boolean }>;
  /**
   * Registers `listener` for a commit that changed rows, unless the read connection proves the
   * database unchanged since the last report, checkpoint, or first subscription. An inconclusive
   * observation reports the change. Returns the unsubscribe. A transaction that began while no
   * listener was registered is not reported, nor a schema-only commit or a transaction issued as
   * raw begin/commit statements. With a conclusive observation, a same-value update is silent,
   * except immediately after a schema-only commit that left the baseline unchanged.
   */
  onCommit: (listener: CommitListener) => () => void;
  /**
   * Registers `listener` for each statement, `withWriteLock` `begin`, `commit` or `release` on this
   * file the engine refuses because the disk is full, called before `storage.disk_full` is thrown;
   * returns the unsubscribe. A refusal re-thrown after the engine ended the transaction is not reported again.
   */
  onDiskFull: (listener: DiskFullListener) => () => void;
  /** Closes this file's connections. {@link VenueStore.close} closes both files. */
  close: () => Promise<void>;
};

export interface VenueStore<
  TVenueSchema extends Record<string, unknown>,
  TNodeSchema extends Record<string, unknown>,
> {
  venue: StoreHandle<TVenueSchema>;
  node: StoreHandle<TNodeSchema>;
  /** Runs `body` as the only write transaction on the venue file at that moment. */
  withWriteLock: <T>(body: () => Promise<T>) => Promise<T>;
  /** Copies the VENUE file to `path`, and not the node file. */
  archiveTo: (path: string) => Promise<void>;
  close(): Promise<void>;
  close(options: { keepVenueWal: boolean }): Promise<void>;
}

/** How long a statement blocked on another connection waits, and how long the switch below retries. */
const BUSY_TIMEOUT_MS = 5000;

/**
 * The most values one statement may bind on a connection this store opens. It is the limit the
 * official Node v26.13.0 for macOS reported (`limits.variableNumber`), where Homebrew's Node
 * v26.11.1 reported 250000; setting it on every connection makes a run on either refuse the same
 * statements.
 */
export const SQL_VARIABLE_LIMIT = 32766;

const CONNECTION_LIMITS = { limits: { variableNumber: SQL_VARIABLE_LIMIT } };

const WAL_RETRY_INTERVAL_MS = 25;

/**
 * Switches the file into write-ahead mode, waiting out whoever else holds it. `busy_timeout` is no
 * substitute: under a held write, switching a file not yet in write-ahead mode was refused at once
 * with `busy_timeout` at 5000 (measured on Node v26.7.0 against `node:sqlite`). The wait is pinned
 * by `openVenueStore under contention` in `./index.test.ts`.
 */
async function enterWriteAheadMode(connection: DatabaseSync): Promise<void> {
  const deadline = Date.now() + BUSY_TIMEOUT_MS;
  for (;;) {
    try {
      connection.exec("pragma journal_mode = wal");
      return;
    } catch (error) {
      if (!isLocked(error) || Date.now() >= deadline) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, WAL_RETRY_INTERVAL_MS));
  }
}

/**
 * `busy_timeout` is set FIRST because a statement issued before it has none. `foreign_keys` is
 * stated rather than inherited: this driver happens to enable it, where the SQLite library it wraps
 * defaults it off, and without it every `REFERENCES` clause in the schema is decoration.
 *
 * `recursive_triggers` is what makes append-only enforcement whole: the delete that
 * `INSERT OR REPLACE` performs internally fires a `BEFORE DELETE` trigger only with this on, and
 * SQLite's default is off (`./append-only.ts`).
 *
 * Automatic checkpointing stays at SQLite's own default: every 1000 pages, and always PASSIVE, which
 * never invokes the busy handler (https://www.sqlite.org/pragma.html), so it never waits on
 * Litestream. With streaming off nothing else checkpoints, so switching it off would let the
 * write-ahead file grow without limit.
 *
 * `secure_delete` covers the whole connection, not one delete: a password reset for an unknown
 * address writes and deletes a decoy mail, and the change feed's rows naming it are deleted later in
 * the same transaction. "fast" zeroes deleted content on b-tree pages without extra I/O, but not on
 * pages moved to the freelist (https://www.sqlite.org/pragma.html).
 */
async function openConnection(path: string): Promise<DatabaseSync> {
  const connection = new DatabaseSync(path, CONNECTION_LIMITS);
  try {
    connection.exec(`pragma busy_timeout = ${BUSY_TIMEOUT_MS}`);
    await enterWriteAheadMode(connection);
    // Connection settings rather than file operations, so no lock stands between these and success.
    connection.exec("pragma foreign_keys = on");
    connection.exec("pragma recursive_triggers = on");
    connection.exec("pragma secure_delete = fast");
    registerSearchFunction(connection);
  } catch (error) {
    // A file whose bytes are not a database is first refused by the switch into write-ahead mode,
    // with the handle already open; a boot that retries would keep a descriptor per attempt.
    closeQuietly(connection);
    throw error;
  }
  return connection;
}

/**
 * Opens the read-only connection that runs beside a file's writer.
 *
 * **A misrouted write is refused here**, errcode 8 with nothing written, and
 * `./node-sqlite-adapter.ts` then sends it to the writer instead.
 *
 * **What it refuses is a write to the database FILE, which is narrower than "a write".** A
 * statement that changes the CONNECTION instead — `create temp table`, an `ATTACH` of a file that
 * exists, a connection-scoped pragma — succeeds here, so it lands on this connection and stays
 * there rather than being routed back.
 *
 * `foreign_keys`, `recursive_triggers` and `secure_delete` are not set here because each governs
 * writes to the database file, which this connection cannot make.
 */
function openReadConnection(path: string): DatabaseSync {
  const connection = new DatabaseSync(path, { ...CONNECTION_LIMITS, readOnly: true });
  connection.exec(`pragma busy_timeout = ${BUSY_TIMEOUT_MS}`);
  registerSearchFunction(connection);
  return connection;
}

/**
 * Opens this node's two database files.
 *
 * **Separate handles per file**: a Drizzle SQLite table cannot name a table in an
 * `ATTACH`ed file, because it quotes `node.sessions` as one identifier. An `ATTACH` issued THROUGH
 * THE HANDLE lands on whichever connection the routing picks at that instant, so an attachment
 * belongs on a connection a caller holds itself.
 *
 * **The schemas arrive as arguments rather than as imports.** This package imports only
 * `@waitron/shared` from the workspace; `@waitron/db` imports this package, so
 * `scripts/workspace-cycles.test.ts` fails on the loop an import back would close.
 *
 * **One Drizzle instance over the writer and its ordinary reader**, so that while
 * `withWriteLock` holds a transaction open, a read whose asynchronous context began outside the
 * body sees committed rows only (`./connections.ts`).
 */
export async function openVenueStore<
  TVenueSchema extends Record<string, unknown>,
  TNodeSchema extends Record<string, unknown>,
>(
  config: VenueStoreConfig<TVenueSchema, TNodeSchema>,
): Promise<VenueStore<TVenueSchema, TNodeSchema>> {
  await mkdir(config.directory, { recursive: true });
  // Before either file is opened, so a refused open leaves the databases untouched.
  const lock: VenueLock =
    config.exclusive === false ? { release: () => {} } : await lockVenueDirectory(config.directory);
  // Whatever is open when an open FAILS has to be closed, or a boot that retries keeps a descriptor
  // per attempt.
  const standing: DatabaseSync[] = [];
  const openBoth = async (path: string): Promise<Connections> => {
    // The writer first: it is what creates a fresh file and converts it into write-ahead mode, and
    // a read-only connection can do neither.
    const write = await openConnection(path);
    standing.push(write);
    const read = openReadConnection(path);
    standing.push(read);
    return connectionPair(write, read);
  };
  let venueFile: Connections;
  let nodeFile: Connections;
  try {
    if (
      config.requireExistingNode &&
      !lstatSync(join(config.directory, NODE_FILE), { throwIfNoEntry: false })?.isFile()
    )
      throw new MissingNodeFileError();
    const file = join(config.directory, VENUE_FILE);
    if (venuePageRisk(file)) throw new IncompleteVenueError("Incomplete venue database");
    venueFile = await openBoth(file);
    nodeFile = await openBoth(join(config.directory, NODE_FILE));
  } catch (error) {
    // The refusal is what the caller needs to see, never a failure from closing up after it.
    for (const connection of standing) closeQuietly(connection);
    lock.release();
    await watchdogStopped();
    throw error;
  }
  const handle = <TSchema extends Record<string, unknown>>(
    connections: Connections,
    schema: TSchema,
    file: string,
  ): StoreHandle<TSchema> & { close(options: { keepVenueWal: boolean }): Promise<void> } => {
    const writes = createWriteQueue(connections);
    const db = drizzleNodeSqlite(connections, { schema });
    // A transaction on the ordinary reader would also freeze unrelated single statements.
    // A guest may search a full year. Payment checks must not queue behind that search.
    const reads = { staff: createWriteQueue(connections), guest: createWriteQueue(connections) };
    let closing: Promise<void> | undefined;
    const openView = () => {
      const reader = openReadConnection(join(config.directory, file));
      reader.exec("pragma query_only = on");
      return { reader, view: drizzleNodeSqlite(connectionPair(reader, reader), { schema }) };
    };
    const snapshots: Partial<Record<keyof typeof reads, ReturnType<typeof openView>>> = {};
    return Object.assign(db, {
      withReadTransaction: async <T>(
        body: (view: NodeSqliteDatabase<TSchema>) => Promise<T>,
        lane: keyof typeof reads = "staff",
      ) => {
        if (closing) throw new Error("store closed");
        return reads[lane].exclusive(async () => {
          const { reader, view } = (snapshots[lane] ??= openView());
          reader.exec("begin deferred");
          try {
            const result = await body(view);
            reader.exec("commit");
            return result;
          } finally {
            if (reader.isTransaction) reader.exec("rollback");
          }
        });
      },
      withWriteLock: <T>(body: () => Promise<T>) => writes.run(body),
      archiveTo: (path: string) => archiveTo(db, path),
      onCommit: (listener: CommitListener) => connections.onCommit(listener),
      onDiskFull: (listener: DiskFullListener) => connections.onDiskFull(listener),
      // With the store's busy wait the checkpoint blocks on the busy handler, and on this
      // synchronous engine the whole process blocks with it.
      checkpointTruncate: () =>
        writes.exclusive(() => {
          connections.write.exec("pragma busy_timeout = 0");
          try {
            const row = connections.write.prepare("pragma wal_checkpoint(truncate)").get() as {
              busy: number;
            };
            connections.sideFileReset();
            return { reclaimed: row.busy === 0 };
          } finally {
            connections.write.exec(`pragma busy_timeout = ${BUSY_TIMEOUT_MS}`);
          }
        }),
      // Idempotent: `node:sqlite` throws "database is not open" on a second close, and a caller
      // that closed one file still has to be able to close the store.
      close: (options?: { keepVenueWal: boolean }) =>
        (closing ??= Promise.all(
          Object.values(reads).map((queue) => queue.exclusive(() => undefined)),
        ).then(() => {
          for (const snapshot of Object.values(snapshots)) snapshot.reader.close();
          if (file === VENUE_FILE && options?.keepVenueWal) {
            try {
              // An idle reader does not keep SQLite from deleting the log Litestream needs to resume.
              try {
                connections.read.prepare("pragma schema_version").get();
              } finally {
                connections.write.close();
              }
            } finally {
              connections.read.close();
            }
            return;
          }
          try {
            connections.read.close();
          } finally {
            connections.write.close();
          }
        })),
    });
  };
  const venue = handle(venueFile, config.venueSchema, VENUE_FILE);
  const node = handle(nodeFile, config.nodeSchema, NODE_FILE);
  return {
    venue,
    node,
    withWriteLock: venue.withWriteLock,
    archiveTo: venue.archiveTo,
    close: async (options?: { keepVenueWal: boolean }) => {
      try {
        await venue.close({ keepVenueWal: options?.keepVenueWal ?? false });
        await node.close();
      } finally {
        lock.release();
        await watchdogStopped();
      }
    },
  };
}

export {
  withVerificationVenueCopy,
  VerificationVenueCopyCleanupError,
} from "./verification-venue-copy.js";

export * from "./state-layout.js";
export { formatEnvFile, parseEnvFile } from "./env-file.js";
