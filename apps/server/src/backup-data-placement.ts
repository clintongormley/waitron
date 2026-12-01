import { applyMigrations, migrationOptionsFor } from "@waitron/migrations";
import { orderedMigrationSets, type WaitronModule } from "@waitron/module";
import { AppError } from "@waitron/shared";
import { TRADING_ENV_ENTRY } from "./archive-entries.js";
import type { Logger } from "./logger.js";
import { readArtifactNode, type ValidatedArtifact } from "./restore.js";
import { restoreDatabase } from "./restore-file-placement.js";
import "./errors.js";

interface PlacementInput {
  venueDir: string;
  stateDir: string;
  modules: readonly WaitronModule[];
  migrationsRoot: string | null;
  log: Logger;
}

export async function placeBackupDatabase(
  databasePath: string,
  input: PlacementInput,
  nodeDump?: Uint8Array,
): Promise<void> {
  await restoreDatabase({
    databasePath,
    ...(nodeDump === undefined ? {} : { nodeDump }),
    venueDir: input.venueDir,
    stateDir: input.stateDir,
    log: input.log,
    durable: false,
  });
  await applyMigrations(
    input.venueDir,
    migrationOptionsFor(orderedMigrationSets(input.modules), input.migrationsRoot),
  );
}

export async function placeBackupData(
  validated: ValidatedArtifact,
  input: PlacementInput,
): Promise<void> {
  const allowed = new Set([
    TRADING_ENV_ENTRY,
    ...input.modules.flatMap(
      (module) => module.backup?.verification?.entries.map((entry) => entry.name) ?? [],
    ),
  ]);
  for (const entry of validated.secretEntries) {
    if (!allowed.has(entry.name))
      throw new AppError("restore.unexpected_entry", { name: entry.name });
  }
  await readArtifactNode(validated);
  await placeBackupDatabase(validated.databasePath, input, validated.nodeDump);
}
