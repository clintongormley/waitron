import type { MasterKeyRecord, PackRecord } from "@waitron/db";
import type { BackupSchedule } from "./backup-config.js";

const DAY = 24 * 60 * 60 * 1000;
/** How long the bucket copy keeps what it sent under an older key. */
const BUCKET_COPY_KEEP = 7 * DAY;

export type PackStatusInput = {
  record: PackRecord | null;
  madeByName: string | null;
  cloudOpen: boolean;
  backupsUseOlderKey: boolean;
  masterKey: Pick<MasterKeyRecord, "number" | "name" | "madeAt"> | null;
  /** Read only while the pack with the earlier key should still be kept. */
  readKeyName: (number: number) => Promise<string | null>;
  retention: { count: number; days: number } | undefined;
  schedule: BackupSchedule | undefined;
  now: Date;
};

export type PackStatus = {
  latest: null | { number: number; madeAt: string; madeByName: string | null };
  cloudMissing: boolean;
  masterKey: null | { name: string; pack: number | null };
  keep: null | { keyName: string; until: string };
  /** Until when a pack made before a master-key change now should be kept. */
  keepOldPackUntil: string;
  backupsUseOlderKey: boolean;
};

/** The longest wait between two backups the schedule asks for. */
function interval(schedule: BackupSchedule): number {
  if (schedule.kind === "interval") return schedule.ms;
  if (schedule.days === "daily") return DAY;
  const days = schedule.days;
  let longest = 7 - days[days.length - 1]! + days[0]!;
  for (let i = 1; i < days.length; i++) longest = Math.max(longest, days[i]! - days[i - 1]!);
  return longest * DAY;
}

/**
 * When a pack made before a master-key change now could be thrown away: archives made before it
 * still need the old master key until the sweep, which keeps the `count` newest archives and none
 * older than `days`, checked after each new one is stored, has removed the last of them. Taking the
 * change itself for the newest archive made with the old key errs later.
 */
export function keepOldPackUntil(input: {
  /** The archives' keeping settings and schedule; `undefined` when the box makes none. */
  retention: { count: number; days: number } | undefined;
  schedule: BackupSchedule | undefined;
  now: Date;
}): string {
  const changedAt = input.now.getTime();
  let until = changedAt + BUCKET_COPY_KEEP;
  if (input.retention !== undefined && input.schedule !== undefined) {
    const every = interval(input.schedule);
    const gone =
      Math.min(changedAt + input.retention.count * every, changedAt + input.retention.days * DAY) +
      every;
    until = Math.max(until, gone);
  }
  return new Date(until).toISOString();
}

/** The pack with the earlier master key is kept until the archives made under it should be gone,
 * counted from when the current key was made. */
async function keepOf(input: PackStatusInput): Promise<PackStatus["keep"]> {
  if (input.masterKey === null || input.masterKey.number <= 1) return null;
  const until = keepOldPackUntil({
    retention: input.retention,
    schedule: input.schedule,
    now: input.masterKey.madeAt,
  });
  if (input.now.getTime() >= Date.parse(until)) return null;
  const keyName = await input.readKeyName(input.masterKey.number - 1);
  return keyName === null ? null : { keyName, until };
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
    keepOldPackUntil: keepOldPackUntil(input),
    backupsUseOlderKey: input.backupsUseOlderKey,
  };
}
