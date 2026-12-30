import "./errors.js";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { nodeSigningPublicKey } from "@waitron/credentials";
import { readNodeMembership, type Database, type DeploymentEnvironment } from "@waitron/db";
import {
  servingPrimaryNodeId,
  verifyMembershipDocument,
  type SignedMembershipDocument,
} from "@waitron/membership";
import { applyMigrations, manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { checkHandoverCopy, type WaitronModule } from "@waitron/module";
import { writeFileDurable } from "@waitron/provisioning";
import { codeOf } from "@waitron/server-kit";
import { AppError, firstCodeInCauseChain, sqliteFailureOf } from "@waitron/shared";
import { openBackupQuery, PAIR_COPY_DIR, SCRATCH_DIR, VENUE_FILE } from "@waitron/store";
import { readArtifactFileHeader } from "./artifact-cipher-file.js";
import type { BackupKeyRecord } from "./backup-env-writer.js";
import {
  headerKeyName,
  headerOpeningKey,
  heldKeyOpens,
  masterKeyHeader,
} from "./backup-file-key.js";
import { COPY_READY_FILE, type SelectedCopy } from "./handover-copy-selection.js";
import { readStoredTrustSet, type StoredTrustDeps } from "./membership-trust.js";
import { readNodeIdentityKey } from "./node-identity.js";
import { assertArchiveNotAhead, validateArtifactFile } from "./restore.js";
import { checkCopyIntegrity } from "./handover-integrity.js";
import { checkCopy } from "./spare-copy.js";
import { reachDisk } from "./sync-path.js";

export type CheckedCopyDeps = StoredTrustDeps & {
  db: Database;
  stateDir: string;
  modules: readonly WaitronModule[];
  migrationsRoot: string | null;
  signal?: AbortSignal;
};

/** Updates `directory`'s venue file, which is never the one placed, to this version's schema. */
async function updateScratchCopy(directory: string, migrationsRoot: string | null): Promise<void> {
  await applyMigrations(directory, migrationOptionsFor(manifestSets(), migrationsRoot)).catch(
    (error: unknown) => {
      const failure = sqliteFailureOf(error);
      throw Object.assign(
        new AppError(
          "handover.copy_check_failed",
          { module: "core" },
          { reason: failure === null ? codeOf(error) : `sqlite errcode ${failure.errcode}` },
        ),
        { cause: error },
      );
    },
  );
}

/**
 * Checks an updated scratch copy, then publishes the received bytes unchanged under `selection`:
 * updating the published copy would put back a missing record protection before the next start
 * could report it. `checkScratch` is given the updated scratch copy's folder after the other
 * checks; if it throws, nothing is published.
 */
export async function stageCheckedCopy(
  deps: CheckedCopyDeps,
  path: string,
  selection: SelectedCopy,
  checkScratch?: (directory: string) => Promise<void>,
): Promise<void> {
  try {
    await checkThenPublish(deps, path, selection, checkScratch);
  } catch (error) {
    // The scratch copy is gone by now, so the disk may no longer measure full when this is answered.
    if (firstCodeInCauseChain(error, (code) => code === "ENOSPC") === null) throw error;
    throw Object.assign(new AppError("storage.disk_full", {}), { cause: error });
  }
}

async function checkThenPublish(
  deps: CheckedCopyDeps,
  path: string,
  selection: SelectedCopy,
  checkScratch?: (directory: string) => Promise<void>,
): Promise<void> {
  if (!(await checkCopyIntegrity(path, { signal: deps.signal })))
    throw new AppError("handover.copy_damaged", {});
  await assertArchiveNotAhead(
    { databasePath: path, nodeDump: new Uint8Array() },
    { skipSecrets: true, migrationsRoot: deps.migrationsRoot },
  );
  const scratch = join(deps.stateDir, SCRATCH_DIR);
  await mkdir(scratch, { recursive: true, mode: 0o700 });
  const directory = await mkdtemp(join(scratch, "handover-check-"));
  try {
    await copyFile(path, join(directory, VENUE_FILE));
    await updateScratchCopy(directory, deps.migrationsRoot);
    await checkUpdatedCopy(deps, join(directory, VENUE_FILE));
    await checkScratch?.(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
  const folder = join(deps.stateDir, PAIR_COPY_DIR);
  await mkdir(folder, { recursive: true, mode: 0o700 });
  deps.signal?.throwIfAborted();
  // A stopped replacement must never leave an old marker vouching for partial new bytes.
  await rm(join(folder, COPY_READY_FILE), { force: true });
  await reachDisk(folder);
  try {
    await copyFile(path, join(folder, VENUE_FILE));
    await reachDisk(join(folder, VENUE_FILE));
    await writeFileDurable(join(folder, COPY_READY_FILE), JSON.stringify(selection), 0o600);
  } catch (error) {
    // A published marker still owns a whole checked copy, even if its folder sync failed.
    if (!existsSync(join(folder, COPY_READY_FILE)))
      await rm(join(folder, VENUE_FILE), { force: true }).catch(() => {});
    throw error;
  }
}

async function checkUpdatedCopy(deps: CheckedCopyDeps, path: string): Promise<void> {
  const publicKey = nodeSigningPublicKey(
    await readNodeIdentityKey(deps.node, deps.ring, deps.nodeId),
  );
  if (!(await checkCopy(path, deps.nodeId, publicKey, deps.migrationsRoot)))
    throw new AppError("handover.copy_predates_destination", {});
  const opened = await openBackupQuery(path);
  try {
    let chart: SignedMembershipDocument | null = null;
    for await (const row of opened.query.rows("select document from node_membership where id = 1"))
      chart = JSON.parse(String(row.document)) as SignedMembershipDocument;
    const heldChart = await readNodeMembership(deps.db);
    const source = heldChart === null ? undefined : servingPrimaryNodeId(heldChart);
    if (
      chart === null ||
      !verifyMembershipDocument(chart, await readStoredTrustSet(deps)).valid ||
      source === undefined ||
      servingPrimaryNodeId(chart) !== source ||
      !chart.body.nodes.some(
        (node) => node.nodeId === deps.nodeId && node.standing === "serving-secondary",
      )
    )
      throw new AppError("handover.copy_predates_destination", {});
    const checked = await checkHandoverCopy(deps.modules, opened.query);
    if (!checked.ok) throw new AppError("handover.chain_broken", { module: checked.module });
  } finally {
    await opened.close();
  }
}

/** Opens the file with the box's held backup key when its header names that key, and otherwise
 * only with the typed master key it names. */
export async function stageBackupAsCopy(
  deps: CheckedCopyDeps & {
    artifactPath: string;
    masterKey?: string;
    readBackupKey(): Promise<Omit<BackupKeyRecord, "masterKeyDay"> | undefined>;
    environment: DeploymentEnvironment;
  },
): Promise<SelectedCopy> {
  const header = masterKeyHeader(await readArtifactFileHeader(deps.artifactPath));
  let recoveryKey: string;
  if (deps.masterKey !== undefined) {
    recoveryKey = headerOpeningKey(header, deps.masterKey);
  } else {
    const held = await deps.readBackupKey();
    if (held === undefined || !heldKeyOpens(header, held))
      throw new AppError("handover.backup_needs_master_key", {
        keyName: headerKeyName(header),
      });
    recoveryKey = held.key;
  }
  const validated = await validateArtifactFile({
    ...deps,
    recoveryKey,
    stagingDir: join(deps.stateDir, SCRATCH_DIR),
    skipSecrets: true,
  });
  try {
    const selection: SelectedCopy = { source: "selected-backup", sourceId: validated.sourceId };
    await stageCheckedCopy(deps, validated.databasePath, selection);
    return selection;
  } finally {
    await validated.discard();
  }
}
