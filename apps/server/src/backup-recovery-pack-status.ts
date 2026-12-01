import type { MasterKeyRecord, PackRecord } from "@waitron/db";

export type PackStatusInput = {
  record: PackRecord | null;
  madeByName: string | null;
  cloudOpen: boolean;
  backupsUseOlderKey: boolean;
  masterKey: Pick<MasterKeyRecord, "number" | "name"> | null;
  /** Read only when there is an earlier master key to name. */
  readKeyName: (number: number) => Promise<string | null>;
};

export type PackStatus = {
  latest: null | { number: number; madeAt: string; madeByName: string | null };
  cloudMissing: boolean;
  masterKey: null | { name: string; pack: number | null };
  keep: null | { keyName: string; since: string };
  backupsUseOlderKey: boolean;
};

/**
 * Backups made before the current master key took over still need the earlier keys, and the box
 * cannot know which of those copies (a kept archive, another box's, a person's own) still exist,
 * so the pack with the key just before the current one is named with no end date.
 */
async function keepOf(input: PackStatusInput): Promise<PackStatus["keep"]> {
  if (input.masterKey === null || input.masterKey.number <= 1 || input.record === null) return null;
  const keyName = await input.readKeyName(input.masterKey.number - 1);
  return keyName === null ? null : { keyName, since: input.record.masterKeySince };
}

export async function packStatus(input: PackStatusInput): Promise<PackStatus> {
  const { record } = input;
  const cloudMissing = input.cloudOpen && record !== null && !record.cloudQr;
  return {
    latest:
      record === null
        ? null
        : { number: record.number, madeAt: record.madeAt, madeByName: input.madeByName },
    cloudMissing,
    masterKey:
      input.masterKey === null
        ? null
        : { name: input.masterKey.name, pack: record?.masterKeyPack ?? null },
    keep: await keepOf(input),
    backupsUseOlderKey: input.backupsUseOlderKey,
  };
}
