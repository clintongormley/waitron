import { join } from "node:path";
import { setImmediate as nextTurn } from "node:timers/promises";
import { recordIncidentOnce } from "@waitron/core";
import { withTransaction, type Database } from "@waitron/db";
import { migrationOptionsFor } from "@waitron/migrations";
import { checkHandoverCopy, orderedMigrationSets, type WaitronModule } from "@waitron/module";
import { executeTarget, openImmutable } from "@waitron/provisioning";
import { codeOf } from "@waitron/server-kit";
import { AppError, backupOrigin } from "@waitron/shared";
import { openBackupQuery, VENUE_FILE, type BackupQuery } from "@waitron/store";
import { missingTriggers } from "./append-only-watch.js";
import "./errors.js";
import type { Logger } from "./logger.js";

const ROWS_PER_TURN = 500;

/** Read before the copy is migrated, because migrating puts a missing protection back. */
export function missingProtections(
  databasePath: string,
  deps: { modules: readonly WaitronModule[]; migrationsRoot: string | null; log: Logger },
): string[] {
  try {
    using copy = openImmutable(databasePath);
    const sets = migrationOptionsFor(orderedMigrationSets(deps.modules), deps.migrationsRoot);
    return missingTriggers(
      executeTarget(copy),
      sets.flatMap((set) => set.appendOnlyTables ?? []),
      sets.flatMap((set) => set.expectedTriggers ?? []),
    );
  } catch (error) {
    logFailure(deps.log, "protections", error);
    return [];
  }
}

/**
 * An error in either check, or in storing an alert, is logged and the recovery goes on; each fact is
 * logged before its alert.
 */
export async function warnAboutRestoredRecords(
  db: Database,
  venueDir: string,
  missing: readonly string[],
  deps: { modules: readonly WaitronModule[]; log: Logger },
): Promise<void> {
  const { log } = deps;
  if (missing.length > 0) {
    log("warn", "append_only.triggers_restored", { triggers: missing });
    await storeAlert(db, "append_only.triggers_restored", log);
  }
  try {
    const copy = await openBackupQuery(join(venueDir, VENUE_FILE));
    const result = await checkHandoverCopy(deps.modules, inTurns(copy.query)).finally(copy.close);
    log(result.ok ? "info" : "warn", "restore.records_checked", result);
    if (!result.ok) await storeAlert(db, "chain.restored_records_faulty", log);
  } catch (error) {
    logFailure(log, "invoices", error);
  }
}

/** Without a pause, a long history would keep the venue watchdog waiting until it ends the process. */
function inTurns(query: BackupQuery): BackupQuery {
  let read = 0;
  return {
    async *rows(sql, values) {
      for await (const row of query.rows(sql, values)) {
        if (++read % ROWS_PER_TURN === 0) await nextTurn();
        yield row;
      }
    },
  };
}

async function storeAlert(
  db: Database,
  code: "append_only.triggers_restored" | "chain.restored_records_faulty",
  log: Logger,
): Promise<void> {
  try {
    await withTransaction(db, (tx) =>
      recordIncidentOnce(tx, {
        origin: backupOrigin(),
        error: new AppError(code, {}),
        severity: "warning",
        detectedAt: new Date(),
      }),
    );
  } catch (error) {
    log("warn", "restore.record_alert_failed", { code, errorCode: codeOf(error) });
  }
}

function logFailure(log: Logger, check: "protections" | "invoices", error: unknown): void {
  log("warn", "restore.record_check_failed", { check, errorCode: codeOf(error) });
}
