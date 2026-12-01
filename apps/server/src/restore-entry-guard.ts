import { realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { AppError } from "@waitron/shared";
import { resolveSafeEntryPath } from "./state-secrets.js";
import "./errors.js";

/**
 * Resolves an archive destination without creating directories, or throws
 * `restore.unsafe_entry_path`. An authentic archive proves its bytes, never that its entry names
 * stay inside `destRoot`. It does not refuse two names that alias one path inside `destRoot`.
 *
 * `destRoot` must already exist, for `realpath`. A caller looping over many entries may pass
 * `realDestRoot` computed once.
 */
export async function assertSafeEntryName(
  name: string,
  destRoot: string,
  realDestRoot?: string,
): Promise<string> {
  const realRoot = realDestRoot ?? (await realpath(resolve(destRoot)));
  return resolveSafeEntryPath(
    name,
    destRoot,
    realRoot,
    () => {
      throw new AppError("restore.unsafe_entry_path", { name });
    },
    { createParent: false },
  );
}
