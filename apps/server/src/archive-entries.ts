import { NODE_FILE, TRADING_ENV_FILE } from "@waitron/store";
import type { ArchiveReadBudget } from "./archive-read-budget.js";
import type { WaitronModule } from "@waitron/module";
import type { ArchiveEntry } from "./backup-archive.js";
import type { BackupManifest } from "./backup-manifest.js";
import { OPTIONAL_BACKUP_STATE, collectOptionalStateFiles } from "./backup-optional-state.js";
import { collectModuleNonDbState } from "./backup-sources.js";
import { collectStateSecrets } from "./state-secrets.js";
import {
  ARTIFACT_TAG_BYTES,
  parseArtifactHeader,
  readModulePreparationHistory,
  readModuleRecord,
  startBackupKeyFrame,
  type BackupKeyFrameInput,
} from "@waitron/provisioning";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";

export const SEALED_RECOVERY_ENTRY = "sealed.wsp";
/** In a Waitron Cloud copy only. A restore ignores its contents. */
export const COPY_KEY_ENTRY = "restore-key.json";
/** A keyed checksum of the backup's other entries, except `restore-key.json`. */
export const BACKUP_MARK_ENTRY = "backup-mark.json";
export const TRADING_ENV_ENTRY = `secrets/${TRADING_ENV_FILE}`;

/** Everything a backup archive carries besides its manifest and the database copy, read off disk. */
export interface StateParts {
  readonly nodeDump: Uint8Array;
  readonly nonDbState: ArchiveEntry[];
  readonly secrets: Record<string, string>;
  readonly optionalState: Record<string, string>;
}

/** Throws `recovery.state_incomplete` when a `RECOVERY_FILES` path is missing; a missing optional
 * file is skipped. */
export async function collectStateParts(
  deps: {
    readonly stateDir: string;
    readonly venueDir?: string;
    readonly modules: readonly WaitronModule[];
    readonly resolvers: Record<string, string>;
    readonly snapshotNode: () => Promise<Uint8Array>;
  },
  budget?: ArchiveReadBudget,
): Promise<StateParts> {
  // Every part settles before any failure is thrown, so a caller's clean-up of the node copy's
  // folder never runs while the copy is still writing into it.
  const [node, secrets, nonDbState, optionalState] = await Promise.allSettled([
    deps.snapshotNode(),
    collectStateSecrets(deps.stateDir, budget),
    collectModuleNonDbState(deps.modules, deps.resolvers, budget, {
      read: (module) =>
        readModulePreparationHistory(
          { stateDir: deps.stateDir, venueDir: deps.venueDir ?? deps.stateDir },
          module,
        ),
      readRetained: async (module, source) => {
        const value = (await readModuleRecord(deps.stateDir, module)).retained[source];
        return value === undefined ? [] : [value];
      },
    }),
    collectOptionalStateFiles(deps.stateDir, OPTIONAL_BACKUP_STATE, budget),
  ]);
  // The state reads report before the node copy: a missing recovery file names what to put back.
  const parts: StateParts = {
    secrets: valueOf(secrets),
    nonDbState: valueOf(nonDbState),
    optionalState: valueOf(optionalState),
    nodeDump: valueOf(node),
  };
  budget?.addEntry("node.dump", parts.nodeDump.length);
  return parts;
}

function valueOf<T>(part: PromiseSettledResult<T>): T {
  if (part.status === "rejected") throw part.reason;
  return part.value;
}

/** A whole copy of node.db, taken through a scratch folder under `parent` that is removed after. */
export function snapshotNodeDatabase(
  node: { archiveTo(path: string): Promise<void> },
  parent: string,
): () => Promise<Uint8Array> {
  return async () => {
    await mkdir(parent, { recursive: true, mode: 0o700 });
    const scratch = await mkdtemp(join(parent, "waitron-node-copy-"));
    try {
      const path = join(scratch, NODE_FILE);
      await node.archiveTo(path);
      return await readFile(path);
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  };
}

/** A null `dump` leaves out `db.dump`. The bucket row seals all of these entries together. */
export function assembleArchiveEntries(
  manifest: BackupManifest,
  dump: Uint8Array | null,
  parts: StateParts,
  sealRecovery?: (entries: ArchiveEntry[]) => Uint8Array,
): ArchiveEntry[] {
  const stateEntries = Object.entries({ ...parts.secrets, ...parts.optionalState }).map(
    ([name, contents]) => ({ name: `secrets/${name}`, bytes: Buffer.from(contents) }),
  );
  const entries = [
    { name: "manifest.json", bytes: Buffer.from(JSON.stringify(manifest)) },
    ...(dump === null ? [] : [{ name: "db.dump", bytes: dump }]),
    // Not copied with db.dump: a change spanning both files between the two copies is in only one.
    { name: "node.dump", bytes: parts.nodeDump },
    ...parts.nonDbState,
  ];
  if (sealRecovery === undefined) return [...entries, ...stateEntries];
  return [
    ...entries,
    ...stateEntries.filter(({ name }) => name === TRADING_ENV_ENTRY),
    {
      name: SEALED_RECOVERY_ENTRY,
      bytes: sealRecovery(stateEntries.filter(({ name }) => name !== TRADING_ENV_ENTRY)),
    },
  ];
}

/** The header fields and frame key of one version 2 backup file under a fresh salt, for Waitron
 * Cloud to write that file. Every file written with it needs a fresh nonce. Whoever holds it can
 * also change the other entries in a file that the venue's master key opens, but cannot make the
 * `backup-mark.json` for them, so a restore refuses it. */
export function cloudCopyKeyEntry(backupKey: BackupKeyFrameInput): ArchiveEntry {
  const { authenticated, key } = startBackupKeyFrame(backupKey);
  const { salt } = parseArtifactHeader(
    Buffer.concat([authenticated, Buffer.alloc(ARTIFACT_TAG_BYTES)]),
  );
  return {
    name: COPY_KEY_ENTRY,
    bytes: Buffer.from(
      JSON.stringify({
        version: 1,
        masterKeyId: Buffer.from(backupKey.masterKeyId).toString("hex"),
        masterKeyDay: backupKey.masterKeyDay,
        keyNumber: backupKey.keyNumber,
        salt: salt.toString("base64url"),
        key: key.toString("base64url"),
      }),
    ),
  };
}
