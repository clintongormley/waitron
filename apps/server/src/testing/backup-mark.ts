import { createHash, createHmac, hkdfSync } from "node:crypto";
import type { ArchiveEntry } from "../backup-archive.js";

const MARK = "backup-mark.json";

/** The secret a backup's mark is made with, from backup key `key`. */
export function markSecret(key: Uint8Array): Buffer {
  return Buffer.from(hkdfSync("sha256", key, "", "waitron.backup-mark.v1", 32));
}

/** The mark of `entries` under backup key `key`. Written out here rather than taken from
 * `backup-mark.ts`, so a change to the format there fails the tests that restore with it. */
export function markUnder(
  entries: readonly ArchiveEntry[],
  key: Uint8Array,
  keyNumber = 1,
): ArchiveEntry {
  const covered = entries
    .filter(({ name }) => name !== MARK && name !== "restore-key.json")
    .map(({ name, bytes }) => [
      name,
      createHash("sha256").update(bytes).digest("hex"),
      bytes.length,
    ]);
  const mac = createHmac("sha256", markSecret(key)).update(JSON.stringify(covered)).digest("hex");
  return { name: MARK, bytes: Buffer.from(JSON.stringify({ version: 1, keyNumber, mac })) };
}

/** `entries` with their mark under `key`, last, in place of any they hold. */
export function remarked(
  entries: readonly ArchiveEntry[],
  key: Uint8Array,
  keyNumber = 1,
): ArchiveEntry[] {
  return [...entries.filter(({ name }) => name !== MARK), markUnder(entries, key, keyNumber)];
}
