import type { MasterKeyRecord, PackRecord } from "@waitron/db";
import type { CopyPlaces } from "./backup-copy-places.js";

export type PackStatusInput = {
  record: PackRecord | null;
  madeByName: string | null;
  cloudOpen: boolean;
  /** Where the copies are now. */
  places: CopyPlaces;
  backupsUseOlderKey: boolean;
  masterKey: Pick<MasterKeyRecord, "number" | "name" | "madeAt" | "madeBy"> | null;
  /** Read only when there is an earlier master key to name. */
  readKeyName: (number: number) => Promise<string | null>;
};

export type PackStatus = {
  latest: null | { number: number; madeAt: string; madeByName: string | null };
  cloudMissing: boolean;
  /** Also true when the pack names a place no longer used, but false when no copies are set up now;
   * null while the places are unreadable. */
  copiesChanged: boolean | null;
  masterKey: null | { name: string; pack: number | null };
  /** `replacedAt` is when the current master key was made. */
  keep: null | { keyName: string; replacedAt: string };
  backupsUseOlderKey: boolean;
};

/**
 * Backups made before the current master key took over still need the earlier keys, and the box
 * cannot know which of those copies (a kept archive, another box's, a person's own) still exist,
 * so the pack with the key just before the current one is named with no end date. Only a key
 * changed from the Backups card has a maker; a key with none is setup's, and any row before it
 * is a setup attempt whose key nobody was shown.
 */
async function keepOf(input: PackStatusInput): Promise<PackStatus["keep"]> {
  if (input.masterKey === null || input.masterKey.madeBy === null || input.record === null)
    return null;
  const keyName = await input.readKeyName(input.masterKey.number - 1);
  return keyName === null ? null : { keyName, replacedAt: input.masterKey.madeAt.toISOString() };
}

export async function packStatus(input: PackStatusInput): Promise<PackStatus> {
  const { record, places } = input;
  const unreadable = places.copies === "unreadable";
  const cloudMissing = input.cloudOpen && record !== null && !record.cloudQr;
  return {
    latest:
      record === null
        ? null
        : { number: record.number, madeAt: record.madeAt, madeByName: input.madeByName },
    cloudMissing,
    copiesChanged:
      record === null
        ? false
        : unreadable
          ? null
          : places.digest !== undefined && places.digest !== record.copiesDigest,
    masterKey:
      input.masterKey === null
        ? null
        : { name: input.masterKey.name, pack: record?.masterKeyPack ?? null },
    keep: await keepOf(input),
    backupsUseOlderKey: input.backupsUseOlderKey,
  };
}
