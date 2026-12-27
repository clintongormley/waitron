import type { Logger } from "./logger.js";
import { writeFileDurable } from "@waitron/provisioning";
import { CLOUD_CONNECTION_FILE } from "@waitron/store";
import { join } from "node:path";
import { readPrivateCloudState } from "./cloud-client.js";

// A restore can keep both the box id and the Cloud pairing while replacing the accounts.
export async function clearOutsideDashboardForRestore(
  stateDir: string,
  log: Logger,
): Promise<void> {
  const path = join(stateDir, CLOUD_CONNECTION_FILE);
  const state = await readPrivateCloudState(path).catch((error: unknown) => {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
    // A transient read failure could leave a working pairing enabled after restore.
    if (!(error instanceof SyntaxError)) throw error;
    log("warn", "cloud.state_invalid", {});
    return undefined;
  });
  if (state && typeof state === "object" && "outsideDashboardNode" in state) {
    Reflect.deleteProperty(state, "outsideDashboardNode");
    await writeFileDurable(path, JSON.stringify(state), 0o600);
  }
}
