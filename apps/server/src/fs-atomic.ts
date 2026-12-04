import { rm } from "node:fs/promises";
import { syncFolderHolding } from "@waitron/provisioning";

export {
  failedAtFolderSync,
  mkdirDurable,
  stagedPath,
  stageFileDurable,
  syncFolderHolding,
  syncNewFolders,
  writeFileDurable,
} from "@waitron/provisioning";

export async function removeFileDurable(path: string): Promise<void> {
  await rm(path, { force: true });
  try {
    await syncFolderHolding(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}
