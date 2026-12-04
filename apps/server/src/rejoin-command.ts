import { join } from "node:path";
import { SETUP_OPERATION_FILE, venueDirOf } from "@waitron/store";
import { readRestoreFlowPhase } from "@waitron/provisioning";
import {
  lockVenueDatabase,
  openVenueDatabase,
  readNodeMembership,
  type Database,
  type VenueLock,
} from "@waitron/db";
import { AppError, isAppError, readVariable } from "@waitron/shared";
import { applyMigrations, manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { standingOf } from "@waitron/membership";
import { DEFAULT_STATE_ROOT } from "./boot.js";
import type { BootReading } from "./boot-reader.js";
import { CLOUD_RETURN_PAUSED, cloudReturnPaused } from "./cloud-handover-hold.js";
import { deploymentEnvironment, resolveConfigDir } from "./config.js";
import { deleteBackupRoomNote } from "./backup-room-note.js";
import { wipeVenueDatabases } from "./db-wipe.js";
import { isUnset } from "./env-value.js";
import { removeFileDurable } from "./fs-atomic.js";
import { createLogger } from "./logger.js";
import { rejoinAsSecondary, type RejoinDeps, type RejoinResult } from "./rejoin.js";
import { endRestoreFlow } from "./restore-flow.js";
import { removeReplacedResetMarker } from "./replaced-reset.js";
import { clearTradingEnv } from "./trading-config.js";
import { tryLoadNodeIdentity } from "./node-config.js";
import "./errors.js";

type Env = NodeJS.ProcessEnv;

const ACCEPT_LOSS_WARNING =
  "A rejoin with --accept-loss permanently deletes any records still held only on this box.";

/** `close` closes both files: an open handle would hold the directory this command empties. */
async function openVenue(directory: string): Promise<{ db: Database; close(): Promise<void> }> {
  const store = await openVenueDatabase(directory);
  return { db: store.venue, close: () => store.close() };
}

function prepareMigrate(env: Env): (directory: string) => Promise<void> {
  const root = readVariable(env, "WAITRON_MIGRATIONS_DIR");
  const options = migrationOptionsFor(manifestSets(), isUnset(root) ? null : root);
  return (directory) => applyMigrations(directory, options);
}

export async function runRejoin(deps: {
  argv: string[];
  env: Env;
  out: (line: string) => void;
  rejoin?: (d: RejoinDeps) => Promise<RejoinResult>;
  openDb?: (directory: string) => Promise<{ db: Database; close(): Promise<void> }>;
  migrate?: (venueDir: string) => Promise<void>;
  lockVenue?: (directory: string) => Promise<VenueLock>;
  readBoot?: () => BootReading;
}): Promise<number> {
  const [cmd, ...rest] = deps.argv;
  const acceptLoss = rest.includes("--accept-loss");
  const extras = rest.filter((a) => a !== "--accept-loss");
  if (cmd !== "rejoin" || extras.length > 0) {
    deps.out("usage: waitron-rejoin rejoin [--accept-loss]");
    deps.out(ACCEPT_LOSS_WARNING);
    return 2;
  }

  const reportCode = (code: string): number => {
    deps.out(`rejoin failed: ${code}`);
    return 1;
  };
  const failGeneric = (): number => {
    deps.out("rejoin failed");
    return 1;
  };

  let node: ReturnType<typeof tryLoadNodeIdentity>;
  try {
    node = tryLoadNodeIdentity(deps.env);
  } catch (err) {
    return reportCode((err as AppError).code);
  }
  if (node === undefined) {
    deps.out(
      "WAITRON_NODE_ID must be set: rejoin is for a provisioned node, not an unprovisioned box",
    );
    return 1;
  }
  const cfg = node;

  // Validated, not kept: an unreadable or wrong `WAITRON_ENV` must refuse before the wipe, even though
  // nothing on this path now needs the value itself.
  try {
    deploymentEnvironment(deps.env);
  } catch (err) {
    return reportCode((err as AppError).code);
  }

  const stateDir = resolveConfigDir(
    readVariable(deps.env, "WAITRON_STATE_DIR"),
    DEFAULT_STATE_ROOT,
  );
  const venueDir = venueDirOf(deps.env, stateDir);
  const log = createLogger(
    (line) => deps.out(line.trimEnd()),
    () => new Date(),
  );

  // Held from before the pre-wipe read to the end: the wipe empties the folder a running server
  // would be serving. The migrate inside shares the hold.
  let lock: VenueLock;
  try {
    lock = await (deps.lockVenue ?? lockVenueDatabase)(venueDir);
  } catch (err) {
    if (isAppError(err) && err.code === "provisioning.database_in_use") {
      deps.out(
        "rejoin failed: provisioning.database_in_use — another process, usually the Waitron server, is using this venue folder; stop it first",
      );
      return 1;
    }
    return failGeneric();
  }

  try {
    if (await cloudReturnPaused(venueDir, deps.out, deps.readBoot))
      return reportCode(CLOUD_RETURN_PAUSED);
    const open = deps.openDb ?? openVenue;
    const rejoin = deps.rejoin ?? rejoinAsSecondary;

    // Read once: this is the chart the guards run against.
    let opened: { db: Database; close(): Promise<void> };
    let held: Awaited<ReturnType<typeof readNodeMembership>>;
    try {
      opened = await open(venueDir);
    } catch {
      return failGeneric();
    }
    try {
      held = await readNodeMembership(opened.db);
    } catch {
      await opened.close().catch(() => {});
      return failGeneric();
    }

    let closed = false;
    const rejoinDeps: RejoinDeps = {
      held,
      nodeId: cfg.nodeId,
      acceptLoss,
      closePreWipe: () =>
        opened.close().then(() => {
          closed = true;
        }),
      wipeDatabase: async () => {
        // A missing journal must leave the box intact for another attempt.
        const migrate = deps.migrate ?? prepareMigrate(deps.env);
        await removeReplacedResetMarker(stateDir);
        await deleteBackupRoomNote(stateDir);
        await removeFileDurable(join(stateDir, SETUP_OPERATION_FILE));
        const phase = await readRestoreFlowPhase(stateDir);
        if (phase === "first-start" || phase === "unreadable") await endRestoreFlow(stateDir);
        await wipeVenueDatabases(venueDir, stateDir);
        await migrate(venueDir);
        await clearTradingEnv(stateDir);
      },
      log,
    };

    try {
      const result = await rejoin(rejoinDeps);
      deps.out(
        `wiped ${venueDir}; next boot is setup mode — re-adopt from ${result.carrierNodeId}`,
      );
      return 0;
    } catch (err) {
      if (!(err instanceof AppError)) return failGeneric();
      if (err.code === "migrations.set_missing") return reportCode(err.code);
      if (!err.code.startsWith("rejoin.")) return failGeneric();
      const code = reportCode(err.code);
      if (err.code === "rejoin.loss_not_accepted") {
        if (held !== null && standingOf(held, cfg.nodeId) === "sell-only") {
          deps.out(
            "If this box can receive a reset order, use Servers on the main box to check whether the records have arrived.",
          );
        }
        deps.out(ACCEPT_LOSS_WARNING);
      }
      return code;
    } finally {
      // A guard refusal throws before `closePreWipe`, leaving the handle open.
      if (!closed) await opened.close().catch(() => {});
    }
  } finally {
    lock.release();
  }
}
