import { diskKey, masterKeyId, sealingPublicKey } from "@waitron/credentials";
import { AppError, decodeMasterKeyCode, readVariable } from "@waitron/shared";
import { isDevMode } from "./config.js";
import { readArtifactNode, type ValidatedArtifact } from "./restore.js";
import { askHost, createHostPlaces, type HostPlaces } from "./box-host-api.js";
import { boxHostRequests, type BoxHostRequests, type DiskMasterSlot } from "./box-host-client.js";
import "./errors.js";

export const DISK_HOST_STATUS = {
  "box_host.busy": 409,
  "box_host.unavailable": 409,
  "box_host.failed": 502,
} as const;

export type WriteDiskMasterKey = (
  boxId: string,
  masterKey: Uint8Array,
  retire: boolean,
  currentMasterKeyId?: string | null,
) => Promise<void>;

function askDiskSlot(host: BoxHostRequests, places: HostPlaces, slot: DiskMasterSlot) {
  const write = host.diskMasterSlot;
  if (write === undefined)
    throw new AppError("box_host.unavailable", {
      reason: "unsupported",
      detail: "unknown_request",
    });
  return askHost(places, () => write(slot), { busy: "box_host.busy" });
}

export function diskMasterKeyWriter(host: BoxHostRequests, places: HostPlaces): WriteDiskMasterKey {
  return async (boxId, masterKey, retire, currentMasterKeyId = null) => {
    const key = diskKey(masterKey, boxId);
    try {
      await askDiskSlot(host, places, {
        boxId,
        masterKeyId: masterKeyId(sealingPublicKey(masterKey)).toString("hex"),
        diskKey: key.toString("hex"),
        retire,
        currentMasterKeyId,
      });
    } finally {
      key.fill(0);
    }
  };
}

export type RetireRestoreDiskKey = (boxId: string, keyId: string) => Promise<void>;

export function restoreDiskHost(env: Readonly<Record<string, string | undefined>>) {
  if (readVariable(env, "WAITRON_INSTALLATION_ORIGIN") !== "usb" || isDevMode(env)) return {};
  const host = boxHostRequests();
  const places = createHostPlaces();
  const retireRestoreDiskKey: RetireRestoreDiskKey = async (boxId, masterKeyId) => {
    await askDiskSlot(host, places, {
      boxId,
      masterKeyId,
      diskKey: null,
      retire: true,
      currentMasterKeyId: null,
    });
  };
  return { write: diskMasterKeyWriter(host, places), retireRestoreDiskKey };
}

export function enrolRestoreDiskKey(write: WriteDiskMasterKey | undefined, masterKey?: string) {
  if (write === undefined || masterKey === undefined) return undefined;
  return async (copy: ValidatedArtifact) => {
    const { nodeId } = await readArtifactNode(copy);
    const bytes = decodeMasterKeyCode(masterKey);
    try {
      await write(nodeId, bytes, false);
    } finally {
      bytes.fill(0);
    }
  };
}

export function localBoxHost(
  config: { installationOrigin?: "usb"; devMode: boolean },
  requests = boxHostRequests(),
) {
  const places = createHostPlaces();
  const writeDiskMasterKey =
    config.installationOrigin === "usb" && !config.devMode
      ? diskMasterKeyWriter(requests, places)
      : undefined;
  return { requests, places, writeDiskMasterKey };
}
