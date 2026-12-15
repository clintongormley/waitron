import { NODE_FILE, VENUE_FILE, WAL_SUFFIX, JOURNAL_SUFFIX, SHM_SUFFIX } from "@waitron/store";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";

/**
 * Copies the database and whichever of its side files exist from `venueDir` into the empty `scratch`
 * folder, so a reader can open the copy and SQLite never rebuilds a journal in the original.
 * Returns false for an absent database. Non-files and orphaned side files call `refuse`.
 * Only a copy made under the venue lock can decide placement.
 */
export async function copyVenueFiles(
  venueDir: string,
  scratch: string,
  refuse: () => never,
  file: typeof VENUE_FILE | typeof NODE_FILE = VENUE_FILE,
): Promise<boolean> {
  async function copy(name: string): Promise<boolean> {
    let input;
    try {
      input = await open(
        join(venueDir, name),
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (code === "ENOENT") return false;
      // O_NOFOLLOW refuses a link with ELOOP.
      if (code === "ELOOP") refuse();
      throw error;
    }
    try {
      if (!(await input.stat()).isFile()) refuse();
      const output = await open(join(scratch, name), "wx", 0o600);
      try {
        await pipeline(input.createReadStream(), output.createWriteStream());
      } finally {
        await output.close();
      }
      return true;
    } finally {
      await input.close();
    }
  }
  const present = await copy(file);
  let sidecar = false;
  for (const suffix of [WAL_SUFFIX, JOURNAL_SUFFIX, SHM_SUFFIX])
    sidecar = (await copy(`${file}${suffix}`)) || sidecar;
  if (!present && sidecar) refuse();
  return present;
}
