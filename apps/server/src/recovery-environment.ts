import { SetupDatabaseReadFailed } from "./setup-database-read-failed.js";
import type { Logger } from "./logger.js";
import type { Hono } from "hono";
import { readRestoreAdminVerifiers } from "./restore-request.js";
import { withBackupReadScratch } from "./admin-shutdown-backup.js";
import { copyVenueFiles } from "./venue-private-copy.js";
import { DatabaseSync } from "node:sqlite";
import { damageOf } from "./first-setup-database-holdings.js";
import { access, constants, lstat } from "node:fs/promises";
import { join } from "node:path";
import { type Database, readDeploymentEnvironment } from "@waitron/db";
import { enabledModules, fiscalSlot } from "@waitron/module";
import { readModuleConfig } from "./module-config.js";
import { lockVenueDatabase } from "@waitron/db";
import { ALL_MODULES } from "@waitron/composition";
import {
  connectionPair,
  drizzleNodeSqlite,
  VENUE_FILE,
  NODE_FILE,
  SQLITE_HEADER_BYTES,
  JOURNAL_SUFFIX,
} from "@waitron/store";
import {
  errnoOf,
  canonicalFirstSetupRoots,
  openImmutableWhenWalEmpty,
  openWalInPlace,
  beginEnvironmentMove,
  resumeEnvironmentMove,
  finishEnvironmentMove,
} from "@waitron/provisioning";
import { AppError, hasCode, isAppError, readVariable } from "@waitron/shared";
import { assertDeploymentMatches } from "./deployment-guard.js";
import { deploymentEnvironment } from "./config.js";
import { loadBoxEnv } from "./box-env.js";
import {
  readRecoveryState,
  writeRecoveryState,
  updateRecoveryState,
  cleared,
} from "./recovery-state.js";
import { withRecoveryLock } from "./recovery-lock.js";
import { requireSuccessorGone } from "./restore-handover.js";
import { writeRelinquishmentMark } from "./stop-mark.js";
import { movedFolder } from "./recovery-start-again.js";
import {
  mountAdministratorChoice,
  type AdministratorView,
  type AuthorizeAdministrator,
} from "./recovery-administrator.js";

type Roots = { stateDir: string; venueDir: string };

export async function checkMoveFiles(roots: Roots) {
  const readable = new Set<string>();
  for (const name of [VENUE_FILE, NODE_FILE] as const) {
    const file = join(roots.venueDir, name);
    const info = await venueFile(roots, name);
    if (!info) continue;
    if (!info.isFile()) throw new AppError("setup.not_ready", {});
    try {
      // Immutable reads and private copies miss an exclusive lock. Never open a short file beside its log.
      if (info.size < SQLITE_HEADER_BYTES) await access(file, constants.R_OK);
      else {
        using db = new DatabaseSync(file, { readOnly: true });
        const query = "SELECT 1 FROM sqlite_schema LIMIT 1";
        try {
          db.exec(query);
        } catch (error) {
          // SQLITE_READONLY_ROLLBACK means only a private copy can replay the journal.
          if ((error as { errcode?: number }).errcode !== 776) throw error;
          await withBackupReadScratch(roots.stateDir, "move-", async (scratch) => {
            if (
              !(await copyVenueFiles(
                roots.venueDir,
                scratch,
                () => {
                  throw error;
                },
                name,
              ))
            )
              throw error;
            using copy = new DatabaseSync(join(scratch, name));
            copy.exec(query);
          });
        }
        readable.add(name);
      }
    } catch (error) {
      if (!damageOf(error)) throw new SetupDatabaseReadFailed("move read failed", error);
    }
  }
  return readable;
}

export async function venueFile(
  roots: Roots,
  name: typeof NODE_FILE | typeof VENUE_FILE = VENUE_FILE,
) {
  return lstat(join(roots.venueDir, name)).catch((error: unknown) => {
    if (errnoOf(error) === "ENOENT") return null;
    throw new SetupDatabaseReadFailed("venue file check failed", error);
  });
}

export async function readRecoveryDatabase<T>(
  roots: Roots,
  body: (db: Database) => Promise<T>,
  file: typeof VENUE_FILE | typeof NODE_FILE = VENUE_FILE,
): Promise<T> {
  const path = join(roots.venueDir, file);
  const info = await lstat(path);
  if (!info.isFile()) throw new AppError("setup.not_ready", {});
  if (
    await lstat(`${path}${JOURNAL_SUFFIX}`).then(
      () => true,
      (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return false;
        throw error;
      },
    )
  )
    throw new AppError("setup.not_ready", {});
  const immutable = await openImmutableWhenWalEmpty(path);
  const opened = immutable.kind === "wal" ? await openWalInPlace(path) : immutable;
  if (opened.kind !== "open") throw new AppError("setup.not_ready", {});
  try {
    const db = drizzleNodeSqlite(connectionPair(opened.connection, opened.connection), {
      schema: {},
    });
    // This handle goes only to read seats; the underlying connection refuses every write.
    return await body(db as unknown as Database);
  } finally {
    opened.connection.close();
  }
}

export async function recoveryOutbox(db: Database) {
  return fiscalSlot(enabledModules(ALL_MODULES, await readModuleConfig(db)), null).outbox;
}

export async function unsentOnDisk(roots: Roots, log?: Logger) {
  return readRecoveryDatabase(roots, async (db) => {
    if ((await readDeploymentEnvironment(db)) !== "production") return;
    return (await recoveryOutbox(db))?.countUnsent(db);
  }).catch(() => {
    log?.("warn", "recovery.unsent_count_failed");
    return "unknown" as const;
  });
}

async function mismatch(roots: Roots, baseEnv: NodeJS.ProcessEnv): Promise<AppError | undefined> {
  const environment = deploymentEnvironment(await loadBoxEnv(baseEnv, roots.stateDir));
  try {
    await readRecoveryDatabase(roots, (db) =>
      assertDeploymentMatches(
        db,
        environment,
        ALL_MODULES.flatMap((module) => (module.fiscal === undefined ? [] : [module.fiscal])),
      ),
    );
  } catch (error) {
    if (isAppError(error) && hasCode(error, "deployment.environment_mismatch")) return error;
    throw error;
  }
  return undefined;
}

export interface EnvironmentRecoveryDeps {
  roots: Roots;
  baseEnv: NodeJS.ProcessEnv;
  onFinished: () => Promise<void>;
  /** Whether the restaurant sells, or may sell, on another box, where the move is refused. */
  elsewhere?: () => Promise<boolean>;
}

export async function clearMove(stateDir: string) {
  await updateRecoveryState(
    { read: readRecoveryState, write: writeRecoveryState, lock: withRecoveryLock },
    stateDir,
    cleared,
  );
  await finishEnvironmentMove(stateDir);
}

export async function resumeEnvironmentRecovery(
  roots: Roots & { log?: Logger },
): Promise<Roots | null> {
  const moved = await resumeEnvironmentMove(roots);
  if (moved === null) return null;
  roots.log?.("info", "recovery.files_set_aside", moved.setAside);
  await clearMove(moved.roots.stateDir);
  return moved.roots;
}

async function chooseEnvironmentMove(
  deps: EnvironmentRecoveryDeps,
  authorize: AuthorizeAdministrator,
) {
  if (await deps.elsewhere?.()) throw new AppError("setup.not_ready", {});
  const roots = await canonicalFirstSetupRoots(deps.roots);
  const hold = await lockVenueDatabase(roots.venueDir);
  try {
    if ((await mismatch(roots, deps.baseEnv)) === undefined)
      throw new AppError("setup.not_ready", {});
    const hashes = await readRestoreAdminVerifiers(join(roots.venueDir, VENUE_FILE)).catch(
      () => [],
    );
    await authorize(hashes);
    // The move takes the evidence away, and a later restore must still ask about the other box.
    const id = readVariable(await loadBoxEnv(deps.baseEnv, roots.stateDir), "WAITRON_NODE_ID");
    if (id)
      await requireSuccessorGone(roots, id, false).catch(() =>
        writeRelinquishmentMark(roots.stateDir, id),
      );
    const result = await beginEnvironmentMove(roots);
    try {
      await clearMove(roots.stateDir);
    } catch {
      throw new AppError("setup.environment_move_unfinished", {});
    }
    return movedFolder(result.setAside);
  } finally {
    hold.release();
  }
}

export type { AdministratorView as EnvironmentView } from "./recovery-administrator.js";

export function mountEnvironmentChoice(
  app: Hono,
  deps: EnvironmentRecoveryDeps,
  render: (view: AdministratorView) => Promise<string>,
  log?: Logger,
) {
  mountAdministratorChoice(
    app,
    {
      path: "/recovery-api/environment/start-again",
      stateDir: deps.roots.stateDir,
      throttleId: "cbb18594-6a29-4a73-a4fd-f9968577e439",
      unexpectedFailure: "failed",
      choose: (authorize) => chooseEnvironmentMove(deps, authorize),
      onFinished: deps.onFinished,
    },
    render,
    log,
  );
}
