import { randomUUID } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { SETUP_BOX_NAME_FILE } from "@waitron/store";
import { boxHostnameFor } from "./box-name.js";
import { errnoOf } from "./errno.js";
import { writeFileDurable } from "./fs-atomic.js";
import type { Logger } from "./logger.js";

/** The box's short name, chosen before its venue exists. No failure of its file reaches a caller. */
export interface SetupBoxName {
  /** `box-` and four characters, as the box's network name begins. */
  read(): Promise<string>;
  /** A new identifier for the venue's node, starting with those four characters. */
  newNodeId(): Promise<string>;
  /** Removes the file once the venue is saved. */
  clear(): Promise<void>;
}

/**
 * The file never holds a whole identifier: a disk copied before the venue is saved would then give
 * two boxes the same one. They still share the short name.
 */
export function createSetupBoxName(stateDir: string, log: Logger): SetupBoxName {
  const path = join(stateDir, SETUP_BOX_NAME_FILE);
  // One per process, so requests at the same time agree and an unwritable file keeps its name.
  let held: Promise<string> | undefined;
  const load = async (): Promise<string> => {
    const saved = await readFile(path, "utf8").catch((error: unknown) => {
      const errno = errnoOf(error) ?? null;
      if (errno !== "ENOENT") log("warn", "setup.box_name_unreadable", { errno });
      return "";
    });
    if (/^[0-9a-f]{4}$/.test(saved)) return saved;
    const made = randomUUID().slice(0, 4);
    try {
      await writeFileDurable(path, made, 0o600);
    } catch (error) {
      log("warn", "setup.box_name_unsaved", { errno: errnoOf(error) ?? null });
    }
    return made;
  };
  const start = () => (held ??= load());
  return {
    read: async () => boxHostnameFor(await start()).split(".")[0]!,
    newNodeId: async () => (await start()) + randomUUID().slice(4),
    clear: async () => {
      try {
        await rm(path, { force: true });
      } catch (error) {
        log("warn", "setup.box_name_not_removed", { errno: errnoOf(error) ?? null });
      }
    },
  };
}
