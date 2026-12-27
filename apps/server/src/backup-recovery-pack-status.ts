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
};

export type PackStatus = {
  latest: null | { number: number; madeAt: string; madeByName: string | null };
  cloudMissing: boolean;
  /** Also true when the pack names a place no longer used, but false when no copies are set up now;
   * null while the places are unreadable. */
  copiesChanged: boolean | null;
  masterKey: null | { name: string; pack: number | null };
  /** `replacedAt` is when the current master key was made. */
  keep: null | { replacedAt: string };
  backupsUseOlderKey: boolean;
};

// Setup retries can leave earlier numbered keys that nobody was shown.
function keepOf({ masterKey, record }: PackStatusInput): PackStatus["keep"] {
  if (!masterKey || masterKey.number <= 1 || masterKey.madeBy === null || !record) return null;
  return { replacedAt: masterKey.madeAt.toISOString() };
}

export function packStatus(input: PackStatusInput): PackStatus {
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
    keep: keepOf(input),
    backupsUseOlderKey: input.backupsUseOlderKey,
  };
}
