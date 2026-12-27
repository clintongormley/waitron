import { execFile } from "node:child_process";
import { fileURLToPath, URL } from "node:url";
import { classifyDisk, hasMarker } from "./disk-state.mjs";
import { installerNameNotice } from "./installer-name-notice.mjs";
import { installerStatus } from "./installer-policy.mjs";

function selected(inventory, diskId) {
  return inventory.find((row) => row.observation.diskId === diskId);
}

export async function installerObserved(now, hardware, inventory, notice = installerNameNotice) {
  const event = { kind: "observed", observation: null, sizeBytes: null, venueTag: null };
  try {
    const disks = inventory.map(({ observation }) => ({ ...observation, nameTag: null }));
    const observation = { ...hardware, disks };
    const { kind, diskId } = classifyDisk(observation);
    const target = selected(inventory, diskId);
    const size = target?.sizeBytes;
    let venueTag = null;
    if (kind === "waitron") {
      try {
        venueTag = (await notice(target.path))?.tag ?? null;
      } catch {
        // Only the prompt depends on the name. The disk still holds Waitron.
      }
    }
    return {
      ...event,
      observation,
      sizeBytes: Number.isSafeInteger(size) && size > 0 ? size : null,
      venueTag,
      atMs: now(),
    };
  } catch {
    return { ...event, atMs: now() };
  }
}

export async function inspectReinstall(state, inventory, key, script) {
  const unavailable = { status: "unavailable" };
  if (!key || installerStatus(state).stage !== "reinstall-screen") return unavailable;
  try {
    const target = selected(inventory, state.target.diskId);
    const partition = target.partitionPaths[3];
    const marker = target.observation.partitions.find(hasMarker);
    const uuid = marker.luks.find((header) => header.state === "valid")?.uuid;
    if (!partition || !uuid) return unavailable;
    const { status, lastSaleAt, unsentRecords } = JSON.parse(
      await runInspection([partition, uuid], key, script),
    );
    if (status === "wrong-key" || status === "no-master-slot") return { status };
    if (
      status === "ok" &&
      (lastSaleAt === null ||
        (typeof lastSaleAt === "string" && Number.isFinite(Date.parse(lastSaleAt)))) &&
      (unsentRecords === null || (Number.isSafeInteger(unsentRecords) && unsentRecords >= 0))
    )
      return { status, lastSaleAt, unsentRecords };
  } catch {
    return unavailable;
  }
  return unavailable;
}

function runInspection(
  args,
  key,
  script = fileURLToPath(new URL("./installer-disk-inspection.mjs", import.meta.url)),
) {
  return new Promise((resolve, reject) => {
    const child = execFile(process.execPath, [script, ...args], (error, stdout) =>
      error ? reject(error) : resolve(stdout),
    );
    // Wait for the process to finish cleaning up even if it closed stdin early.
    child.stdin.on("error", () => {});
    child.stdin.end(key);
  });
}
