import { AppError } from "@waitron/shared";
import type { BackupManifest } from "./backup-manifest.js";
import type { DeploymentEnvironment } from "./config.js";
import "./errors.js";

/** `"copy"` takes whatever environment the opened copy names. */
export type RestoreTarget = DeploymentEnvironment | "copy";

/**
 * The environment the copy must name (or `"copy"`), and the schema version each module's own
 * migrations bring a fresh database to.
 */
export type RestoreCompat = {
  readonly environment: RestoreTarget;
  readonly expectedVersions: Record<string, number>;
};

/**
 * Pure, so a restore can call it before anything in the venue directory is changed. A copy naming
 * another environment than a named target is refused whatever the versions; a `"copy"` target is
 * not compared here, and the next start's `assertDeploymentMatches` refuses a box whose environment
 * differs from the restored database's. A module the target does not run is deliberately ignored:
 * its tables restore inert.
 */
export function checkRestoreCompatibility(manifest: BackupManifest, target: RestoreCompat): void {
  if (target.environment !== "copy" && manifest.environment !== target.environment) {
    throw new AppError("restore.environment_mismatch", {
      backup: manifest.environment,
      target: target.environment,
    });
  }

  for (const [module, backupVersion] of Object.entries(manifest.modules)) {
    const targetVersion = target.expectedVersions[module];
    if (targetVersion !== undefined && backupVersion > targetVersion) {
      throw new AppError("restore.schema_too_new", {
        module,
        backup: backupVersion,
        target: targetVersion,
      });
    }
  }
}
