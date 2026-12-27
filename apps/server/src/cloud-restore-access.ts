import { writeFileDurable } from "@waitron/provisioning";
import { CLOUD_CONNECTION_FILE } from "@waitron/store";
import { join } from "node:path";
import { readPrivateCloudState } from "./cloud-client.js";

// A restore can keep both the box id and the Cloud pairing while replacing the accounts.
export async function clearOutsideDashboardForRestore(stateDir: string): Promise<void> {
  const path = join(stateDir, CLOUD_CONNECTION_FILE);
  const state = await readPrivateCloudState(path).catch((error: unknown) => {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  });
  if (state && typeof state === "object" && "outsideDashboardNode" in state) {
    Reflect.deleteProperty(state, "outsideDashboardNode");
    await writeFileDurable(path, JSON.stringify(state), 0o600);
  }
}
